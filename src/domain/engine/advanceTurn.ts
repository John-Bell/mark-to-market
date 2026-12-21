import {
  applyRedemption,
  checkAndLiquidate,
  equityPence,
  majorToPence,
  marginCushionPct,
  normalizeZero,
  roundPct2,
  roundPence,
  settleWeeklyCarry,
  type LiquidationAutopsyRecord,
  type PortfolioState,
} from '../accounting';
import {
  generateMarketTick,
  getDividendsForWeek,
  getDividendScheduleSnapshot,
  queueCatalystsForUpcomingWeek,
  transitionRegime,
  type TickerDividendInfo,
  type TickerMoveDetail,
} from '../market';
import type { ScenarioPack } from '../schema/scenarioPack';
import { computeTargetReturnPct } from './metrics';
import { applyTelegraphBorrowWarnings, INITIAL_NAV_INDEX } from './run';
import type {
  AdvanceTurnResult,
  RedemptionEventReport,
  RunState,
  RunStatus,
  WeekReport,
} from './types';

/** Modest quarterly AUM inflow awarded when trailing quarterly return beats the hurdle. */
export const PERFORMANCE_INFLOW_PCT_ON_BEAT = 2;

function clearDividendScheduleFlags(
  schedule: Readonly<Record<string, TickerDividendInfo>>,
): Readonly<Record<string, TickerDividendInfo>> {
  const cleared: Record<string, TickerDividendInfo> = {};
  for (const [ticker, info] of Object.entries(schedule)) {
    cleared[ticker] = {
      exDivNextWeek: false,
      upcomingDividendPence: 0,
      nextExDivWeek: null,
      cadenceWeeks: info.cadenceWeeks,
    };
  }
  return cleared;
}

function updateNavDrawdownMetrics(
  peakNavIndex: number,
  maxDrawdownPct: number,
  currentNavIndex: number,
): { readonly peakNavIndex: number; readonly maxDrawdownPct: number } {
  const nextPeak = Math.max(peakNavIndex, currentNavIndex);
  if (nextPeak <= 0) {
    return { peakNavIndex: nextPeak, maxDrawdownPct };
  }
  const currentDd =
    currentNavIndex < nextPeak
      ? ((nextPeak - currentNavIndex) / nextPeak) * 100
      : 0;
  return {
    peakNavIndex: nextPeak,
    maxDrawdownPct: Math.max(maxDrawdownPct, roundPct2(currentDd)),
  };
}

function rankTopMovers(
  movesByTicker: Readonly<Record<string, TickerMoveDetail>>,
): readonly TickerMoveDetail[] {
  return Object.values(movesByTicker).sort((a, b) => {
    const absDiff = Math.abs(b.returnPct) - Math.abs(a.returnPct);
    if (absDiff !== 0) {
      return absDiff;
    }
    return a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0;
  });
}

/**
 * Executes ONE deterministic weekly turn in strict prime-brokerage sequence:
 * 1. Guard active status
 * 2. Weekly carry & ex-div settlement on held positions at start-of-tick prices
 * 3. Market tick (catalyst resolution, price & borrow generation)
 * 4. Mark-to-market update
 * 5. Margin check & forced partial liquidation
 *    -> Compute pre-flow Unit NAV update (unaffected by LP inflows/redemptions)
 * 6. Shutdown floor check (on AUM / equity)
 * 7. Quarterly investor review (every 13th week when redemptions enabled)
 *    -> Uses quarterStartNavIndex vs navIndex; LP flows hit cashPence / equityPence directly
 * 8. Final week completion check (NAV total return vs compounded hurdle)
 * 9. Next week preview (regime transition, new catalyst telegraphs, ex-div snapshot)
 */
export function advanceTurn(
  state: RunState,
  pack: ScenarioPack,
): AdvanceTurnResult {
  // 1. Guard inactive run
  if (state.status !== 'active') {
    return {
      state,
      report: state.lastWeekReport,
      advanced: false,
    };
  }

  const resolvingWeek = state.week;
  const startingCashPence = majorToPence(pack.rules.startingCash);
  const shutdownFloorPence = roundPence(
    (startingCashPence * pack.rules.shutdownFloorPct) / 100,
  );
  const equityBeforePence = equityPence(state.portfolio);
  const prevPostFlowEquityPence =
    state.equityHistoryPence[state.equityHistoryPence.length - 1] ??
    equityBeforePence;
  const prevNavIndex = state.navIndex;
  const marginCushionBeforePct = marginCushionPct(state.portfolio, pack);
  const regimeBefore = state.currentRegime;

  // 2. Carry & Ex-Div Settlement on committed held positions at start-of-tick prices
  const weekDividends = getDividendsForWeek(pack, resolvingWeek);
  const carrySettlement = settleWeeklyCarry(
    state.portfolio,
    pack,
    weekDividends,
  );
  let portfolio: PortfolioState = carrySettlement.state;

  const cumulativeCarryPence =
    state.cumulativeCarryPence +
    carrySettlement.marginInterestPence +
    carrySettlement.borrowFeesPence;
  const cumulativeDividendsReceivedPence =
    state.cumulativeDividendsReceivedPence +
    carrySettlement.dividendsReceivedPence;
  const cumulativeDividendsPaidPence =
    state.cumulativeDividendsPaidPence + carrySettlement.dividendsPaidPence;

  // 3. Market Tick
  const marketStep = generateMarketTick(
    state.rngState,
    pack,
    resolvingWeek,
    state.currentRegime,
    portfolio.pricesPence,
    portfolio.borrowRatesAprPct,
    state.pendingCatalysts,
  );
  let rng = marketStep.nextRng;
  const { tick } = marketStep;

  const nextPriceHistory: Record<string, readonly number[]> = {};
  for (const company of pack.companies) {
    const prevSeries = state.priceHistoryPence[company.ticker] ?? [];
    const newPrice = tick.pricesPence[company.ticker];
    nextPriceHistory[company.ticker] =
      newPrice !== undefined ? [...prevSeries, newPrice] : prevSeries;
  }

  // 4. Mark-to-Market
  portfolio = {
    ...portfolio,
    pricesPence: tick.pricesPence,
    borrowRatesAprPct: tick.borrowRatesAprPct,
  };

  const allLiquidations: LiquidationAutopsyRecord[] = [];
  let totalLiquidationSlippagePence = 0;
  let redemptionEvent: RedemptionEventReport | null = null;
  let totalRedemptionsPence = state.totalRedemptionsPence;
  let totalInflowsPence = state.totalInflowsPence;
  let quarterStartEquityPence = state.quarterStartEquityPence;
  let quarterStartNavIndex = state.quarterStartNavIndex;
  let pendingCatalysts = tick.remainingPendingCatalysts;

  const topMovers = rankTopMovers(tick.movesByTicker);

  // 5. Margin Check & Forced Liquidation
  const liq1 = checkAndLiquidate(portfolio, pack);
  portfolio = liq1.state;
  allLiquidations.push(...liq1.autopsy);
  totalLiquidationSlippagePence += liq1.totalSlippageCostPence;

  const preFlowEquityPence = equityPence(portfolio);

  // Update Unit NAV strictly from pre-LP-flow trading ratio
  let navIndex =
    prevPostFlowEquityPence <= 0 ||
    preFlowEquityPence <= 0 ||
    liq1.status === 'insolvent'
      ? 0
      : Math.max(0, prevNavIndex * (preFlowEquityPence / prevPostFlowEquityPence));

  const finalizeRun = (
    statusAfter: RunStatus,
    terminationReason: string | null,
    nextRegime = regimeBefore,
    nextRegimeWeeksRemaining = state.regimeWeeksRemaining,
    regimeChanged = false,
    newlyTelegraphedCatalysts: readonly (typeof pendingCatalysts)[number][] = [],
    nextWeek = resolvingWeek,
  ): AdvanceTurnResult => {
    const postFlowEquityPence = equityPence(portfolio);
    const nextPeakEquity = Math.max(state.peakEquityPence, postFlowEquityPence);
    const navDd = updateNavDrawdownMetrics(
      state.peakNavIndex,
      state.maxDrawdownPct,
      navIndex,
    );
    const weeklyNavReturnPct =
      prevNavIndex > 0
        ? roundPct2(((navIndex - prevNavIndex) / prevNavIndex) * 100)
        : 0;
    const nextDividendSchedule =
      statusAfter === 'active'
        ? getDividendScheduleSnapshot(pack, nextWeek)
        : clearDividendScheduleFlags(state.dividendSchedule);

    const report: WeekReport = {
      week: resolvingWeek,
      regimeBefore,
      regimeAfter: nextRegime,
      regimeChanged,
      marketFactorPct: tick.marketFactorPct,
      carry: {
        marginInterestPence: carrySettlement.marginInterestPence,
        borrowFeesPence: carrySettlement.borrowFeesPence,
        dividendsReceivedPence: carrySettlement.dividendsReceivedPence,
        dividendsPaidPence: carrySettlement.dividendsPaidPence,
        netCashDeltaPence: carrySettlement.netCashDeltaPence,
        byTicker: carrySettlement.byTicker,
      },
      catalystsResolved: tick.resolvedCatalysts,
      newlyTelegraphedCatalysts,
      liquidations: allLiquidations,
      totalLiquidationSlippagePence,
      redemptionEvent,
      equityBeforePence,
      preFlowEquityPence,
      postFlowEquityPence,
      equityAfterPence: postFlowEquityPence,
      equityDeltaPence: postFlowEquityPence - equityBeforePence,
      navIndex,
      weeklyNavReturnPct,
      marginCushionBeforePct,
      marginCushionAfterPct: marginCushionPct(portfolio, pack),
      topMovers,
      statusAfter,
      terminationReason,
    };

    const nextState: RunState = {
      ...state,
      rngState: rng,
      week: nextWeek,
      weeksCompleted: state.weeksCompleted + 1,
      status: statusAfter,
      currentRegime: nextRegime,
      regimeWeeksRemaining: nextRegimeWeeksRemaining,
      portfolio,
      priceHistoryPence: nextPriceHistory,
      dividendSchedule: nextDividendSchedule,
      pendingCatalysts,
      navIndex,
      navHistory: [...state.navHistory, navIndex],
      peakNavIndex: navDd.peakNavIndex,
      quarterStartNavIndex,
      equityHistoryPence: [...state.equityHistoryPence, postFlowEquityPence],
      quarterStartEquityPence,
      peakEquityPence: nextPeakEquity,
      maxDrawdownPct: navDd.maxDrawdownPct,
      cumulativeCarryPence,
      cumulativeDividendsReceivedPence,
      cumulativeDividendsPaidPence,
      totalRedemptionsPence,
      totalInflowsPence,
      liquidationCount: (state.liquidationCount ?? 0) + allLiquidations.length,
      lastWeekReport: report,
    };

    return {
      state: nextState,
      report,
      advanced: true,
    };
  };

  if (liq1.status === 'insolvent') {
    navIndex = 0;
    return finalizeRun(
      'insolvent',
      'Fund equity fell to or below zero after mark-to-market losses and margin liquidation.',
    );
  }

  // 6. Shutdown Floor Check (on AUM / equity)
  if (
    pack.rules.shutdownFloorPct > 0 &&
    preFlowEquityPence < shutdownFloorPence
  ) {
    return finalizeRun(
      'shutdown',
      `Fund AUM breached the ${pack.rules.shutdownFloorPct}% shutdown floor.`,
    );
  }

  // 7. Quarterly Investor Review (every 13th week when redemptions enabled)
  if (pack.mechanics.enableRedemptions && resolvingWeek % 13 === 0) {
    const quarterlyReturnPct =
      quarterStartNavIndex > 0
        ? ((navIndex - quarterStartNavIndex) / quarterStartNavIndex) * 100
        : -100;
    const quarterNumber = resolvingWeek / 13;

    if (quarterlyReturnPct < pack.rules.quarterlyHurdlePct) {
      const redemption = applyRedemption(
        portfolio,
        pack,
        pack.rules.redemptionPctOnMiss,
      );
      portfolio = redemption.state;
      totalRedemptionsPence += redemption.redemptionPence;

      if (redemption.applied && redemption.redemptionPence > 0) {
        const postRedemptionPreLiqEquity = equityPence(portfolio);

        // Immediately re-run margin check because cash redemption can trigger forced liquidation!
        const postRedLiq = checkAndLiquidate(portfolio, pack);
        portfolio = postRedLiq.state;
        allLiquidations.push(...postRedLiq.autopsy);
        totalLiquidationSlippagePence += postRedLiq.totalSlippageCostPence;

        // Forced liquidation slippage caused by the redemption impacts remaining unit holders' NAV
        if (postRedLiq.status === 'insolvent' || equityPence(portfolio) <= 0) {
          navIndex = 0;
        } else if (
          postRedLiq.totalSlippageCostPence > 0 &&
          postRedemptionPreLiqEquity > 0
        ) {
          navIndex = Math.max(
            0,
            navIndex * (equityPence(portfolio) / postRedemptionPreLiqEquity),
          );
        }

        redemptionEvent = {
          quarterNumber,
          outcome: 'redemption',
          quarterlyReturnPct: roundPct2(quarterlyReturnPct),
          hurdlePct: pack.rules.quarterlyHurdlePct,
          cashFlowPence: normalizeZero(-redemption.redemptionPence),
          triggeredLiquidation:
            postRedLiq.status === 'liquidated' ||
            postRedLiq.status === 'insolvent',
        };

        if (postRedLiq.status === 'insolvent') {
          return finalizeRun(
            'insolvent',
            'Investor redemption triggered forced liquidation and wiped out remaining equity.',
          );
        }

        if (
          pack.rules.shutdownFloorPct > 0 &&
          equityPence(portfolio) < shutdownFloorPence
        ) {
          return finalizeRun(
            'shutdown',
            `Investor redemption pushed fund AUM below the ${pack.rules.shutdownFloorPct}% shutdown floor.`,
          );
        }
      } else {
        redemptionEvent = {
          quarterNumber,
          outcome: 'redemption',
          quarterlyReturnPct: roundPct2(quarterlyReturnPct),
          hurdlePct: pack.rules.quarterlyHurdlePct,
          cashFlowPence: 0,
          triggeredLiquidation: false,
        };
      }
    } else {
      const inflowPence = roundPence(
        (preFlowEquityPence * PERFORMANCE_INFLOW_PCT_ON_BEAT) / 100,
      );
      portfolio = {
        ...portfolio,
        cashPence: portfolio.cashPence + inflowPence,
      };
      totalInflowsPence += inflowPence;

      redemptionEvent = {
        quarterNumber,
        outcome: 'inflow',
        quarterlyReturnPct: roundPct2(quarterlyReturnPct),
        hurdlePct: pack.rules.quarterlyHurdlePct,
        cashFlowPence: normalizeZero(inflowPence),
        triggeredLiquidation: false,
      };
    }

    quarterStartEquityPence = equityPence(portfolio);
    quarterStartNavIndex = navIndex;
  }

  // 8. Final Completion Check (evaluated on time-weighted NAV return)
  if (resolvingWeek >= pack.rules.totalWeeks) {
    const navTotalReturnPct =
      ((navIndex - INITIAL_NAV_INDEX) / INITIAL_NAV_INDEX) * 100;
    const targetReturnPct = computeTargetReturnPct(pack);
    const finalStatus: RunStatus =
      navTotalReturnPct >= targetReturnPct ? 'won' : 'completed_missed_hurdle';

    return finalizeRun(
      finalStatus,
      finalStatus === 'won'
        ? null
        : `Finished ${roundPct2(navTotalReturnPct)}% NAV return vs ${roundPct2(targetReturnPct)}% target hurdle.`,
    );
  }

  // 9. Advance Next Week Preview
  const nextWeek = resolvingWeek + 1;
  const regimeStep = transitionRegime(
    rng,
    state.currentRegime,
    state.regimeWeeksRemaining,
    pack,
  );
  rng = regimeStep.nextRng;

  const queued = queueCatalystsForUpcomingWeek(
    rng,
    pack,
    nextWeek,
    regimeStep.regime,
    state.scheduledGuaranteedIds,
    pendingCatalysts,
  );
  rng = queued.nextRng;
  pendingCatalysts = queued.pendingCatalysts;

  const squeezeTelegraphedTickers = queued.newlyTelegraphed
    .filter((c) => c.isSqueeze)
    .map((c) => c.ticker);

  if (squeezeTelegraphedTickers.length > 0) {
    portfolio = {
      ...portfolio,
      borrowRatesAprPct: applyTelegraphBorrowWarnings(
        portfolio.borrowRatesAprPct,
        squeezeTelegraphedTickers,
        pack.mechanics.enableBorrowFees,
      ),
    };
  }

  return finalizeRun(
    'active',
    null,
    regimeStep.regime,
    regimeStep.regimeWeeksRemaining,
    regimeStep.changed,
    queued.newlyTelegraphed,
    nextWeek,
  );
}
