import type { PlayerProfile, StoredRun } from '../db/types';
import {
  cashDebitPence,
  equityPence,
  estimateWeeklyCarry,
  formatCurrencyPence,
  gmvPence,
  grossLeverage,
  initialMarginRequiredPence,
  lmvPence,
  maintenanceMarginRequiredPence,
  majorToPence,
  marginCushionPct,
  normalizeZero,
  previewTrade,
  roundPct2,
  singleStockLiquidationPrice,
  smvPence,
  type PortfolioMetricsSnapshot,
  type TradePreview,
  type TradeRejectionCode,
  type WeeklyCarryEstimate,
} from '../domain/accounting';
import {
  computeRunSummary,
  INITIAL_NAV_INDEX,
  type RunGrade,
  type RunState,
  type RunStatus,
  type RunSummary,
} from '../domain/engine';
import { getRegimeProfile } from '../domain/market';
import {
  MARKET_REGIMES,
  type MarketRegime,
  type ScenarioPack,
  type SqueezeRisk,
} from '../domain/schema/scenarioPack';
import {
  computePackStatuses,
  mergePackLists,
  type PackStatusEntry,
} from '../services/packRegistry';

export interface PortfolioMetricsViewModel {
  readonly equityPence: number;
  readonly cashPence: number;
  readonly cashDebitPence: number;
  readonly lmvPence: number;
  readonly smvPence: number;
  readonly gmvPence: number;
  readonly netUnrealizedPnlPence: number;
  readonly initialMarginRequiredPence: number;
  readonly maintenanceMarginRequiredPence: number;
  readonly marginCushionPct: number | null;
  readonly grossLeverage: number | null;
  readonly weeklyCarry: WeeklyCarryEstimate;
  readonly navIndex: number;
  readonly navReturnPct: number;
  readonly aumChangePct: number;
}

export interface CatalystPreviewViewModel {
  readonly instanceId: string;
  readonly headline: string;
  readonly previewReport: string;
  readonly fireWeek: number;
  readonly isSqueeze: boolean;
}

export interface PositionCardViewModel {
  readonly ticker: string;
  readonly name: string;
  readonly sector: string;
  readonly side: 'long' | 'short';
  readonly shares: number;
  readonly absShares: number;
  readonly avgEntryPricePence: number;
  readonly currentPricePence: number;
  readonly marketValuePence: number;
  readonly unrealizedPnlPence: number;
  readonly unrealizedPnlPct: number;
  readonly realizedPnlPence: number;
  readonly borrowRateAprPct: number;
  readonly borrowRateDeltaAprPct: number;
  readonly squeezeRisk: SqueezeRisk;
  readonly weeklyBorrowFeePence: number;
  readonly liquidationPricePence: number | null;
  readonly exDivNextWeek: boolean;
  readonly upcomingDividendPence: number;
  readonly pendingCatalysts: readonly CatalystPreviewViewModel[];
}

export interface MarketRowViewModel {
  readonly id: string;
  readonly ticker: string;
  readonly name: string;
  readonly sector: string;
  readonly beta: number;
  readonly weeklyVolatilityPct: number;
  readonly summary: string;
  readonly currentPricePence: number;
  readonly previousPricePence: number;
  readonly weeklyReturnPct: number;
  readonly priceHistoryPence: readonly number[];
  readonly borrowRateAprPct: number;
  readonly borrowRateDeltaAprPct: number;
  readonly squeezeRisk: SqueezeRisk;
  readonly positionShares: number;
  readonly exDivNextWeek: boolean;
  readonly upcomingDividendPence: number;
  readonly pendingCatalysts: readonly CatalystPreviewViewModel[];
}

export type TurnWarningCode =
  | 'LOW_MARGIN_CUSHION'
  | 'IMMINENT_CATALYST'
  | 'EX_DIV_SHORT_OBLIGATION';

export interface TurnWarning {
  readonly code: TurnWarningCode;
  readonly severity: 'danger' | 'caution';
  readonly ticker?: string;
  readonly title: string;
  readonly message: string;
}

export type TradePreviewRejectionCode = TradeRejectionCode | 'RUN_NOT_ACTIVE';

export type TradePreviewViewModel =
  | (Extract<TradePreview, { readonly ok: true }> & {
      readonly exDivThisTurn: boolean;
      readonly upcomingDividendCashFlowPence: number;
      readonly upcomingDividendCashFlowDeltaPence: number;
      readonly liquidationPriceMovePct: number | null;
      readonly notionalPence: number;
    })
  | {
      readonly ok: false;
      readonly code: TradePreviewRejectionCode;
      readonly reason: string;
      readonly before: PortfolioMetricsSnapshot;
      readonly exDivThisTurn: boolean;
      readonly upcomingDividendCashFlowPence: number;
      readonly upcomingDividendCashFlowDeltaPence: number;
      readonly liquidationPriceMovePct: null;
      readonly notionalPence: number;
    };

export interface TradeSizingPresetsViewModel {
  readonly ticker: string;
  readonly side: 'long' | 'short';
  readonly pricePence: number;
  readonly currentShares: number;
  readonly avgEntryPricePence: number;
  readonly coverDeltaShares: number;
  readonly maxShares: number;
  readonly maxSafeShares: number;
  readonly pct10Shares: number;
  readonly pct25Shares: number;
  readonly pct50Shares: number;
  readonly basisLabel: string;
}

export type RiskNudgeId = 'first-short' | 'first-htb' | 'low-cushion';

export interface RiskNudgeViewModel {
  readonly id: RiskNudgeId;
  readonly message: string;
}

export interface NavChartPointViewModel {
  readonly week: number;
  readonly navIndex: number;
  readonly hurdleNavIndex: number;
}

export interface QuarterlyReviewViewModel {
  readonly enabled: boolean;
  readonly quarterNumber: number;
  readonly nextReviewWeek: number | null;
  readonly weeksLeft: number;
  readonly trailingQuarterlyNavReturnPct: number;
  readonly hurdlePct: number;
  readonly gapToHurdlePct: number;
  readonly progressPct: number;
  readonly redemptionPctOnMiss: number;
}

export interface RegimeOddsItemViewModel {
  readonly regime: MarketRegime;
  readonly label: string;
  readonly pct: number;
  readonly isCurrent: boolean;
}

export interface DeskPerformanceViewModel {
  readonly navSeries: readonly NavChartPointViewModel[];
  readonly quarterlyReview: QuarterlyReviewViewModel;
  readonly regimeOdds: readonly RegimeOddsItemViewModel[];
}

export interface ActiveRunCardViewModel {
  readonly runId: string;
  readonly packId: string;
  readonly packTitle: string;
  readonly currencySymbol: string;
  readonly week: number;
  readonly totalWeeks: number;
  readonly equityPence: number;
  readonly marginCushionPct: number | null;
  readonly showMarginCushion: boolean;
  readonly currentRegime: MarketRegime;
  readonly currentRegimeLabel: string;
  readonly navReturnPct: number;
  readonly updatedAt: number;
}

export interface CompletedRunCardViewModel {
  readonly runId: string;
  readonly packId: string;
  readonly packTitle: string;
  readonly currencySymbol: string;
  readonly status: RunStatus;
  readonly grade: RunGrade;
  readonly weeksCompleted: number;
  readonly totalWeeks: number;
  readonly totalReturnPct: number;
  readonly finalAumPence: number;
  readonly aumChangePct: number;
  readonly updatedAt: number;
}

export function selectPortfolioMetrics(
  run: RunState,
  pack: ScenarioPack,
): PortfolioMetricsViewModel {
  const equity = equityPence(run.portfolio);
  const startAum = majorToPence(pack.rules.startingCash);

  let netUnrealizedPnlPence = 0;
  for (const [ticker, pos] of Object.entries(run.portfolio.positions)) {
    if (pos.shares === 0) continue;
    const price = run.portfolio.pricesPence[ticker] ?? 0;
    const absShares = Math.abs(pos.shares);
    netUnrealizedPnlPence +=
      pos.shares > 0
        ? absShares * (price - pos.avgEntryPricePence)
        : absShares * (pos.avgEntryPricePence - price);
  }

  return {
    equityPence: equity,
    cashPence: run.portfolio.cashPence,
    cashDebitPence: cashDebitPence(run.portfolio),
    lmvPence: lmvPence(run.portfolio),
    smvPence: smvPence(run.portfolio),
    gmvPence: gmvPence(run.portfolio),
    netUnrealizedPnlPence: normalizeZero(netUnrealizedPnlPence),
    initialMarginRequiredPence: initialMarginRequiredPence(run.portfolio, pack),
    maintenanceMarginRequiredPence: maintenanceMarginRequiredPence(
      run.portfolio,
      pack,
    ),
    marginCushionPct: marginCushionPct(run.portfolio, pack),
    grossLeverage: grossLeverage(run.portfolio),
    weeklyCarry: estimateWeeklyCarry(run.portfolio, pack),
    navIndex: roundPct2(run.navIndex),
    navReturnPct: roundPct2(
      ((run.navIndex - INITIAL_NAV_INDEX) / INITIAL_NAV_INDEX) * 100,
    ),
    aumChangePct:
      startAum > 0 ? roundPct2(((equity - startAum) / startAum) * 100) : 0,
  };
}

/**
 * Exposes player-safe queued catalyst previews for a single ticker without
 * leaking future shock ranges, borrow spikes, or post-resolution explanations.
 */
export function selectTickerCatalystPreviews(
  run: RunState,
  ticker: string,
): readonly CatalystPreviewViewModel[] {
  return run.pendingCatalysts
    .filter((c) => c.ticker === ticker)
    .map((c) => ({
      instanceId: c.instanceId,
      headline: c.headline,
      previewReport: c.previewReport,
      fireWeek: c.fireWeek,
      isSqueeze: c.isSqueeze,
    }));
}

/**
 * Computes the net 1-week borrow-rate change (in APR percentage points) for a ticker,
 * capturing both market-tick spikes/reversion and newly telegraphed squeeze bumps
 * without requiring extra fields on persisted `RunState`.
 */
export function selectTickerBorrowRateDeltaAprPct(
  run: RunState,
  pack: ScenarioPack,
  ticker: string,
): number {
  if (!pack.mechanics.enableBorrowFees) {
    return 0;
  }

  const company = pack.companies.find((c) => c.ticker === ticker);
  const currentBorrow =
    run.portfolio.borrowRatesAprPct[ticker] ?? company?.baseBorrowRatePct ?? 0;

  let previousBorrow: number | undefined;
  if (run.lastWeekReport) {
    const move = run.lastWeekReport.topMovers.find((m) => m.ticker === ticker);
    previousBorrow = move?.previousBorrowRateAprPct;
  } else {
    previousBorrow = company?.baseBorrowRatePct;
  }

  if (previousBorrow === undefined) {
    return 0;
  }

  return normalizeZero(Math.round((currentBorrow - previousBorrow) * 10) / 10);
}

export function selectPositionCards(
  run: RunState,
  pack: ScenarioPack,
): readonly PositionCardViewModel[] {
  const companyByTicker = new Map(pack.companies.map((c) => [c.ticker, c]));
  const carry = estimateWeeklyCarry(run.portfolio, pack);
  const cards: PositionCardViewModel[] = [];

  for (const [ticker, pos] of Object.entries(run.portfolio.positions)) {
    if (pos.shares === 0) continue;
    const company = companyByTicker.get(ticker);
    const currentPricePence = run.portfolio.pricesPence[ticker] ?? 0;
    const absShares = Math.abs(pos.shares);
    const side = pos.shares > 0 ? 'long' : 'short';
    const marketValuePence = absShares * currentPricePence;
    const costBasisPence = absShares * pos.avgEntryPricePence;
    const unrealizedPnlPence =
      side === 'long'
        ? absShares * (currentPricePence - pos.avgEntryPricePence)
        : absShares * (pos.avgEntryPricePence - currentPricePence);
    const unrealizedPnlPct =
      costBasisPence > 0
        ? roundPct2((unrealizedPnlPence / costBasisPence) * 100)
        : 0;
    const divInfo = run.dividendSchedule[ticker];
    const pending = selectTickerCatalystPreviews(run, ticker);

    cards.push({
      ticker,
      name: company?.name ?? ticker,
      sector: company?.sector ?? 'Equity',
      side,
      shares: pos.shares,
      absShares,
      avgEntryPricePence: pos.avgEntryPricePence,
      currentPricePence,
      marketValuePence,
      unrealizedPnlPence,
      unrealizedPnlPct,
      realizedPnlPence: pos.realizedPnlPence,
      borrowRateAprPct: run.portfolio.borrowRatesAprPct[ticker] ?? 0,
      borrowRateDeltaAprPct: selectTickerBorrowRateDeltaAprPct(
        run,
        pack,
        ticker,
      ),
      squeezeRisk: company?.squeezeRisk ?? 'none',
      weeklyBorrowFeePence: carry.byTicker[ticker]?.borrowFeePence ?? 0,
      liquidationPricePence: singleStockLiquidationPrice(
        run.portfolio,
        pack,
        ticker,
      ),
      exDivNextWeek: divInfo?.exDivNextWeek ?? false,
      upcomingDividendPence: divInfo?.upcomingDividendPence ?? 0,
      pendingCatalysts: pending,
    });
  }

  // Shorts first (highest gross exposure), then longs (highest gross exposure)
  cards.sort((a, b) => {
    if (a.side !== b.side) {
      return a.side === 'short' ? -1 : 1;
    }
    if (b.marketValuePence !== a.marketValuePence) {
      return b.marketValuePence - a.marketValuePence;
    }
    return a.ticker.localeCompare(b.ticker);
  });

  return cards;
}

export function selectMarketRows(
  run: RunState,
  pack: ScenarioPack,
): readonly MarketRowViewModel[] {
  const rows = pack.companies.map((company) => {
    const history = run.priceHistoryPence[company.ticker] ?? [];
    const currentPricePence =
      run.portfolio.pricesPence[company.ticker] ??
      majorToPence(company.initialPrice);
    const previousPricePence =
      history.length >= 2 ? history[history.length - 2]! : currentPricePence;
    const weeklyReturnPct =
      previousPricePence > 0
        ? normalizeZero(
            roundPct2(
              ((currentPricePence - previousPricePence) / previousPricePence) *
                100,
            ),
          )
        : 0;
    const divInfo = run.dividendSchedule[company.ticker];
    const pending = selectTickerCatalystPreviews(run, company.ticker);

    return {
      id: company.id,
      ticker: company.ticker,
      name: company.name,
      sector: company.sector,
      beta: company.beta,
      weeklyVolatilityPct: company.weeklyVolatilityPct,
      summary: company.summary,
      currentPricePence,
      previousPricePence,
      weeklyReturnPct,
      priceHistoryPence: history,
      borrowRateAprPct:
        run.portfolio.borrowRatesAprPct[company.ticker] ??
        company.baseBorrowRatePct,
      borrowRateDeltaAprPct: selectTickerBorrowRateDeltaAprPct(
        run,
        pack,
        company.ticker,
      ),
      squeezeRisk: company.squeezeRisk,
      positionShares: run.portfolio.positions[company.ticker]?.shares ?? 0,
      exDivNextWeek: divInfo?.exDivNextWeek ?? false,
      upcomingDividendPence: divInfo?.upcomingDividendPence ?? 0,
      pendingCatalysts: pending,
    };
  });

  // Neutral alphabetical ticker order avoids clustering HTB/crowded names at the top of the tape
  return rows.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

export function selectTradePreview(
  run: RunState,
  pack: ScenarioPack,
  ticker: string,
  deltaShares: number,
): TradePreviewViewModel {
  const pricePence = run.portfolio.pricesPence[ticker] ?? 0;
  const notionalPence = normalizeZero(
    Number.isFinite(deltaShares) ? Math.abs(deltaShares) * pricePence : 0,
  );

  if (run.status !== 'active') {
    const baseline = previewTrade(run.portfolio, pack, {
      ticker,
      deltaShares: 0,
    });
    return {
      ok: false,
      code: 'RUN_NOT_ACTIVE',
      reason: `Cannot trade while run status is "${run.status}".`,
      before: baseline.before,
      exDivThisTurn: false,
      upcomingDividendCashFlowPence: 0,
      upcomingDividendCashFlowDeltaPence: 0,
      liquidationPriceMovePct: null,
      notionalPence,
    };
  }

  const divInfo = run.dividendSchedule[ticker];
  const exDivThisTurn =
    pack.mechanics.enableDividends &&
    Boolean(divInfo?.exDivNextWeek) &&
    (divInfo?.upcomingDividendPence ?? 0) > 0;
  const divPerSharePence = exDivThisTurn
    ? (divInfo?.upcomingDividendPence ?? 0)
    : 0;

  const preview = previewTrade(run.portfolio, pack, { ticker, deltaShares });
  if (!preview.ok) {
    const currentShares = run.portfolio.positions[ticker]?.shares ?? 0;
    return {
      ...preview,
      exDivThisTurn,
      upcomingDividendCashFlowPence: normalizeZero(
        currentShares * divPerSharePence,
      ),
      upcomingDividendCashFlowDeltaPence: 0,
      liquidationPriceMovePct: null,
      notionalPence,
    };
  }

  const postShares = preview.nextState.positions[ticker]?.shares ?? 0;
  const liqPrice = preview.after.singleStockLiquidationPricePence;
  const liquidationPriceMovePct =
    liqPrice !== null && pricePence > 0
      ? roundPct2(((liqPrice - pricePence) / pricePence) * 100)
      : null;

  return {
    ...preview,
    exDivThisTurn,
    upcomingDividendCashFlowPence: normalizeZero(postShares * divPerSharePence),
    upcomingDividendCashFlowDeltaPence: normalizeZero(
      deltaShares * divPerSharePence,
    ),
    liquidationPriceMovePct,
    notionalPence: preview.fill.notionalPence,
  };
}

/**
 * Computes exact integer share presets for the What-If Trade Drawer without
 * duplicating any accounting or margin math in React components.
 */
export function selectTradeSizingPresets(
  run: RunState,
  pack: ScenarioPack,
  ticker: string,
  side: 'long' | 'short',
): TradeSizingPresetsViewModel {
  const pricePence = run.portfolio.pricesPence[ticker] ?? 0;
  const existing = run.portfolio.positions[ticker];
  const currentShares = existing?.shares ?? 0;
  const avgEntryPricePence = existing?.avgEntryPricePence ?? 0;
  const coverDeltaShares = currentShares !== 0 ? -currentShares : 0;

  if (run.status !== 'active' || pricePence <= 0) {
    return {
      ticker,
      side,
      pricePence,
      currentShares,
      avgEntryPricePence,
      coverDeltaShares,
      maxShares: 0,
      maxSafeShares: 0,
      pct10Shares: 0,
      pct25Shares: 0,
      pct50Shares: 0,
      basisLabel: '% of remaining capacity',
    };
  }

  const sign = side === 'long' ? 1 : -1;
  const eq = Math.max(0, equityPence(run.portfolio));
  const theoreticalUpper =
    Math.ceil((eq * pack.mechanics.maxLeverage) / pricePence) +
    Math.abs(currentShares) +
    2;

  const isTradeValid = (qty: number): boolean => {
    if (qty <= 0) return false;
    return previewTrade(run.portfolio, pack, {
      ticker,
      deltaShares: sign * qty,
    }).ok;
  };

  // Binary search exact maxShares allowed by initial margin & maxLeverage
  let lo = 0;
  let hi = Math.max(0, theoreticalUpper);
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (isTradeValid(mid)) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const maxShares = lo;

  // Binary search maxSafeShares keeping post-trade marginCushionPct >= 15% (or null)
  const isTradeSafe = (qty: number): boolean => {
    if (qty <= 0) return false;
    const res = previewTrade(run.portfolio, pack, {
      ticker,
      deltaShares: sign * qty,
    });
    if (!res.ok) return false;
    return (
      res.after.marginCushionPct === null || res.after.marginCushionPct >= 15
    );
  };

  let safeLo = 0;
  let safeHi = maxShares;
  while (safeLo < safeHi) {
    const mid = Math.floor((safeLo + safeHi + 1) / 2);
    if (isTradeSafe(mid)) {
      safeLo = mid;
    } else {
      safeHi = mid - 1;
    }
  }
  const maxSafeShares = safeLo;

  const scalePreset = (fraction: number): number => {
    if (maxShares <= 0) return 0;
    return Math.min(maxShares, Math.max(1, Math.floor(maxShares * fraction)));
  };

  return {
    ticker,
    side,
    pricePence,
    currentShares,
    avgEntryPricePence,
    coverDeltaShares,
    maxShares,
    maxSafeShares,
    pct10Shares: scalePreset(0.1),
    pct25Shares: scalePreset(0.25),
    pct50Shares: scalePreset(0.5),
    basisLabel: '% of remaining capacity',
  };
}

/**
 * Selects the single highest-priority Risk Officer nudge for the Trade Drawer,
 * respecting `profile.settings.riskNudgesEnabled` and `profile.dismissedNudges`.
 */
export function selectRiskOfficerNudge(
  run: RunState,
  pack: ScenarioPack,
  profile: PlayerProfile,
  ticker: string,
  side: 'long' | 'short',
  preview: TradePreviewViewModel,
): RiskNudgeViewModel | null {
  if (!profile.settings.riskNudgesEnabled) {
    return null;
  }

  const dismissed = new Set(profile.dismissedNudges);

  if (
    preview.ok &&
    pack.uiUnlocks.showMarginCushion &&
    preview.after.marginCushionPct !== null &&
    preview.after.marginCushionPct < 10 &&
    !dismissed.has('low-cushion')
  ) {
    return {
      id: 'low-cushion',
      message: `Post-trade margin cushion drops to ${roundPct2(preview.after.marginCushionPct)}%. An adverse weekly move could trigger forced partial liquidation.`,
    };
  }

  const borrowRate = run.portfolio.borrowRatesAprPct[ticker] ?? 0;
  if (
    side === 'short' &&
    pack.mechanics.allowShorting &&
    pack.mechanics.enableBorrowFees &&
    borrowRate >= 20 &&
    !dismissed.has('first-htb')
  ) {
    const projectedCarry = preview.ok
      ? Math.max(0, preview.after.weeklyCarryPence - preview.before.weeklyCarryPence)
      : 0;
    const carryText =
      projectedCarry > 0
        ? ` (~${formatCurrencyPence(projectedCarry, pack.rules.currencySymbol)}/wk incremental carry)`
        : '';
    return {
      id: 'first-htb',
      message: `Hard-to-borrow stock (${borrowRate.toFixed(0)}% APR): shorting ${ticker} adds ongoing borrow drag${carryText} and carries elevated squeeze risk.`,
    };
  }

  if (
    side === 'short' &&
    pack.mechanics.allowShorting &&
    !dismissed.has('first-short')
  ) {
    return {
      id: 'first-short',
      message: `Shorting sells borrowed shares into cash; profits rise when ${ticker} falls, while upside price moves create uncapped mark-to-market losses.`,
    };
  }

  return null;
}

export function selectDeskPerformance(
  run: RunState,
  pack: ScenarioPack,
): DeskPerformanceViewModel {
  const navSeries: NavChartPointViewModel[] = run.navHistory.map(
    (navIndex, idx) => {
      const hurdleNavIndex =
        pack.rules.quarterlyHurdlePct > 0
          ? INITIAL_NAV_INDEX *
            Math.pow(1 + pack.rules.quarterlyHurdlePct / 100, idx / 13)
          : INITIAL_NAV_INDEX;
      return {
        week: idx,
        navIndex: roundPct2(navIndex),
        hurdleNavIndex: roundPct2(hurdleNavIndex),
      };
    },
  );

  const reviewEnabled =
    pack.uiUnlocks.showRedemptionTracker && pack.mechanics.enableRedemptions;
  const currentQuarterIndex = Math.floor(run.weeksCompleted / 13);
  const candidateReviewWeek = (currentQuarterIndex + 1) * 13;
  const nextReviewWeek =
    candidateReviewWeek <= pack.rules.totalWeeks ? candidateReviewWeek : null;
  const weeksLeft =
    nextReviewWeek !== null
      ? Math.max(0, nextReviewWeek - run.weeksCompleted)
      : 0;
  const trailingQuarterlyNavReturnPct =
    run.quarterStartNavIndex > 0
      ? roundPct2(
          ((run.navIndex - run.quarterStartNavIndex) /
            run.quarterStartNavIndex) *
            100,
        )
      : 0;
  const hurdlePct = pack.rules.quarterlyHurdlePct;
  const gapToHurdlePct = roundPct2(
    Math.max(0, hurdlePct - trailingQuarterlyNavReturnPct),
  );
  const progressPct =
    hurdlePct > 0
      ? Math.max(
          0,
          Math.min(100, (trailingQuarterlyNavReturnPct / hurdlePct) * 100),
        )
      : trailingQuarterlyNavReturnPct >= 0
        ? 100
        : 0;

  const rawWeights = pack.marketModel.regimeWeights;
  const effectiveWeights: Record<MarketRegime, number> = {
    grindUp: rawWeights.grindUp,
    chop: rawWeights.chop,
    riskOff: rawWeights.riskOff,
    squeezeMania: pack.mechanics.enableSqueezes ? rawWeights.squeezeMania : 0,
  };
  const weightSum = MARKET_REGIMES.reduce(
    (acc, r) => acc + effectiveWeights[r],
    0,
  );
  const regimeOdds: RegimeOddsItemViewModel[] = MARKET_REGIMES.map((regime) => {
    const pct =
      weightSum > 0 ? Math.round((effectiveWeights[regime] / weightSum) * 100) : 0;
    return {
      regime,
      label: getRegimeProfile(regime).label,
      pct,
      isCurrent: run.currentRegime === regime,
    };
  });

  return {
    navSeries,
    quarterlyReview: {
      enabled: reviewEnabled,
      quarterNumber: currentQuarterIndex + 1,
      nextReviewWeek,
      weeksLeft,
      trailingQuarterlyNavReturnPct,
      hurdlePct,
      gapToHurdlePct,
      progressPct: roundPct2(progressPct),
      redemptionPctOnMiss: pack.rules.redemptionPctOnMiss,
    },
    regimeOdds,
  };
}

export function selectActiveRunCards(
  activeRuns: readonly StoredRun[],
): readonly ActiveRunCardViewModel[] {
  return activeRuns.map((stored) => {
    const { state, packSnapshot } = stored;
    const eq = equityPence(state.portfolio);
    const cushion = marginCushionPct(state.portfolio, packSnapshot);
    return {
      runId: stored.runId,
      packId: stored.packId,
      packTitle: packSnapshot.title,
      currencySymbol: packSnapshot.rules.currencySymbol,
      week: state.week,
      totalWeeks: packSnapshot.rules.totalWeeks,
      equityPence: eq,
      marginCushionPct: cushion !== null ? roundPct2(cushion) : null,
      showMarginCushion: packSnapshot.uiUnlocks.showMarginCushion,
      currentRegime: state.currentRegime,
      currentRegimeLabel: getRegimeProfile(state.currentRegime).label,
      navReturnPct: roundPct2(
        ((state.navIndex - INITIAL_NAV_INDEX) / INITIAL_NAV_INDEX) * 100,
      ),
      updatedAt: stored.updatedAt,
    };
  });
}

export function selectCompletedRunCards(
  completedRuns: readonly StoredRun[],
): readonly CompletedRunCardViewModel[] {
  return completedRuns.map((stored) => {
    const summary = computeRunSummary(stored.state, stored.packSnapshot);
    return {
      runId: stored.runId,
      packId: stored.packId,
      packTitle: stored.packSnapshot.title,
      currencySymbol: stored.packSnapshot.rules.currencySymbol,
      status: summary.status,
      grade: summary.grade,
      weeksCompleted: summary.weeksCompleted,
      totalWeeks: summary.totalWeeks,
      totalReturnPct: summary.totalReturnPct,
      finalAumPence: summary.finalAumPence,
      aumChangePct: summary.aumChangePct,
      updatedAt: stored.updatedAt,
    };
  });
}

export function selectCurrentSummary(
  run: RunState,
  pack: ScenarioPack,
): RunSummary {
  return computeRunSummary(run, pack);
}

export function selectPackListItems(
  bundledPacks: readonly ScenarioPack[],
  customPacks: readonly ScenarioPack[],
  profile: PlayerProfile,
  activeRuns: readonly StoredRun[],
): readonly PackStatusEntry[] {
  const merged = mergePackLists(bundledPacks, customPacks);
  const bundledIds = new Set(bundledPacks.map((p) => p.packId));
  return computePackStatuses(merged, profile, activeRuns, bundledIds);
}

/**
 * Surfaces actionable Risk Officer turn warnings before advancing the week:
 * - Low margin cushion (< 10%)
 * - Imminent catalysts firing on the upcoming turn resolution
 * - Ex-dividend short obligations settling on the upcoming turn
 */
export function selectTurnWarnings(
  run: RunState,
  pack: ScenarioPack,
): readonly TurnWarning[] {
  if (run.status !== 'active') {
    return [];
  }

  const warnings: TurnWarning[] = [];

  // 1. Low margin cushion (< 10%)
  const cushion = marginCushionPct(run.portfolio, pack);
  if (cushion !== null && cushion < 10) {
    warnings.push({
      code: 'LOW_MARGIN_CUSHION',
      severity: cushion < 5 ? 'danger' : 'caution',
      title: 'Low Margin Cushion',
      message: `Margin cushion is ${roundPct2(cushion)}%. An adverse weekly move could trigger forced partial liquidation.`,
    });
  }

  // 2. Imminent catalysts firing on this week's turn resolution
  for (const cat of run.pendingCatalysts) {
    if (cat.fireWeek !== run.week) {
      continue;
    }
    const pos = run.portfolio.positions[cat.ticker];
    const isShortSqueezeRisk = cat.isSqueeze && pos !== undefined && pos.shares < 0;
    warnings.push({
      code: 'IMMINENT_CATALYST',
      severity: isShortSqueezeRisk ? 'danger' : 'caution',
      ticker: cat.ticker,
      title: cat.isSqueeze
        ? `Imminent Squeeze Alert: ${cat.ticker}`
        : `Imminent Catalyst: ${cat.ticker}`,
      message: cat.previewReport,
    });
  }

  // 3. Ex-dividend short obligations
  if (pack.mechanics.enableDividends) {
    for (const [ticker, pos] of Object.entries(run.portfolio.positions)) {
      if (pos.shares >= 0) continue;
      const divInfo = run.dividendSchedule[ticker];
      if (!divInfo || !divInfo.exDivNextWeek || divInfo.upcomingDividendPence <= 0) {
        continue;
      }
      const totalOutflowPence =
        Math.abs(pos.shares) * divInfo.upcomingDividendPence;
      warnings.push({
        code: 'EX_DIV_SHORT_OBLIGATION',
        severity: 'caution',
        ticker,
        title: `Short Ex-Dividend Obligation: ${ticker}`,
        message: `Holding ${Math.abs(pos.shares)} short shares through ex-div will deduct ${formatCurrencyPence(totalOutflowPence, pack.rules.currencySymbol)} from cash.`,
      });
    }
  }

  return warnings;
}
