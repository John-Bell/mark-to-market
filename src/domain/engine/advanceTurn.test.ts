import { describe, expect, it } from 'vitest';
import {
  assertAccountingInvariants,
  createFixturePack,
} from '../__tests__/fixtures';
import { equityPence, executeTrade, majorToPence } from '../accounting';
import { MIN_PRICE_PENCE } from '../market';
import { getPackById } from '../../packs';
import { advanceTurn, computeRunSummary, createRun } from './index';

describe('Unified Weekly Turn Orchestrator', () => {
  it('is strictly deterministic for identical pack, seed, and trades', () => {
    const career52 = getPackById('career-52')!;

    const playSequence = () => {
      let state = createRun(career52, 'determinism-seed-99', 'run-det');
      const reports = [];

      // Week 1 trade: buy 300 SEVN, short 250 SHOR
      const t1 = executeTrade(state.portfolio, career52, {
        ticker: 'SEVN',
        deltaShares: 300,
      });
      if (!t1.ok) throw new Error(t1.reason);
      const t2 = executeTrade(t1.state, career52, {
        ticker: 'SHOR',
        deltaShares: -250,
      });
      if (!t2.ok) throw new Error(t2.reason);
      state = { ...state, portfolio: t2.state };

      for (let w = 0; w < 15 && state.status === 'active'; w += 1) {
        const res = advanceTurn(state, career52);
        state = res.state;
        reports.push(res.report);
      }

      return { state, reports };
    };

    const runA = playSequence();
    const runB = playSequence();

    expect(runA.state).toEqual(runB.state);
    expect(runA.reports).toEqual(runB.reports);
  });

  it('seeds deterministic 8-point pre-Week-1 priceHistoryPence ending strictly at initialPricePence without altering starting NAV or equity', () => {
    const desk01 = getPackById('desk01-going-short')!;
    const runA = createRun(desk01, 'week1-history-seed', 'run-h1');
    const runB = createRun(desk01, 'week1-history-seed', 'run-h2');
    const runOtherSeed = createRun(desk01, 'week1-history-other', 'run-h3');

    const startingCashPence = majorToPence(desk01.rules.startingCash);
    expect(runA.week).toBe(1);
    expect(runA.navHistory).toEqual([100]);
    expect(runA.equityHistoryPence).toEqual([startingCashPence]);

    let sawNonFlatSeries = false;
    for (const company of desk01.companies) {
      const expectedInitial = majorToPence(company.initialPrice);
      const historyA = runA.priceHistoryPence[company.ticker];
      const historyB = runB.priceHistoryPence[company.ticker];
      const historyOther = runOtherSeed.priceHistoryPence[company.ticker];

      expect(runA.portfolio.pricesPence[company.ticker]).toBe(expectedInitial);
      expect(historyA).toBeDefined();
      expect(historyA).toHaveLength(8);
      expect(historyA![historyA!.length - 1]).toBe(expectedInitial);
      expect(historyA).toEqual(historyB);

      for (const px of historyA!) {
        expect(Number.isInteger(px)).toBe(true);
        expect(px).toBeGreaterThanOrEqual(MIN_PRICE_PENCE);
      }

      if (new Set(historyA).size > 1) {
        sawNonFlatSeries = true;
      }
      expect(historyOther).toHaveLength(8);
      expect(historyOther![historyOther!.length - 1]).toBe(expectedInitial);
    }

    expect(sawNonFlatSeries).toBe(true);
    expect(runA.priceHistoryPence).not.toEqual(runOtherSeed.priceHistoryPence);
    expect(JSON.parse(JSON.stringify(runA))).toEqual(runA);
  });

  it('maintains strict JSON round-trip safety across the run lifecycle', () => {
    const desk04 = getPackById('desk04-full-desk')!;
    let state = createRun(desk04, 'json-roundtrip', 'run-json');

    expect(JSON.parse(JSON.stringify(state))).toEqual(state);

    const buy = executeTrade(state.portfolio, desk04, {
      ticker: 'SEVN',
      deltaShares: 400,
    });
    expect(buy.ok).toBe(true);
    if (!buy.ok) return;
    state = { ...state, portfolio: buy.state };

    for (let i = 0; i < 6 && state.status === 'active'; i += 1) {
      const res = advanceTurn(state, desk04);
      state = res.state;
      const roundTripped = JSON.parse(JSON.stringify(state));
      expect(roundTripped).toEqual(state);
    }
  });

  it('triggers margin call / forced liquidation when a quarterly redemption pulls cash below maintenance', () => {
    const pack = createFixturePack({
      mechanics: {
        allowShorting: true,
        maxLeverage: 2.5,
        enableBorrowFees: false,
        enableDividends: false,
        enableSqueezes: false,
        enableRedemptions: true,
        commissionBps: 0,
        marginInterestAprPct: 0,
        liquidationSlippagePct: 4,
        liquidationTargetBufferPct: 5,
      },
      rules: {
        totalWeeks: 26,
        startingCash: 100_000,
        currencySymbol: '£',
        initialMarginPct: 40,
        maintenanceMarginPct: 25,
        quarterlyHurdlePct: 50, // High hurdle guarantees miss on Week 13
        redemptionPctOnMiss: 35,
        shutdownFloorPct: 10,
      },
      companies: [
        {
          id: 'stable-co',
          ticker: 'STBL',
          name: 'Stable Holdings',
          sector: 'Utilities',
          archetype: 'cyclical',
          initialPrice: 100,
          weeklyDividend: 0,
          weeklyVolatilityPct: 0, // Zero idiosyncratic vol
          beta: 0, // Zero market beta -> price stays flat at £100
          baseBorrowRatePct: 1,
          squeezeRisk: 'none',
          summary: 'Flat benchmark stock for deterministic redemption margin-call verification.',
        },
      ],
      catalystPool: [],
      guaranteedCatalysts: [],
    });

    let state = createRun(pack, 'redemption-liq', 'run-red-liq');

    // Buy 2,500 STBL @ £100 = £250,000 GMV (2.5x leverage, equity = £100k, MM = £62.5k)
    const buy = executeTrade(state.portfolio, pack, {
      ticker: 'STBL',
      deltaShares: 2500,
    });
    expect(buy.ok).toBe(true);
    if (!buy.ok) return;

    // Jump cleanly to Week 13 (just before Q1 review) with identical equity = £100k
    state = {
      ...state,
      week: 13,
      weeksCompleted: 12,
      portfolio: buy.state,
    };

    const res = advanceTurn(state, pack);
    expect(res.advanced).toBe(true);
    expect(res.report?.redemptionEvent?.outcome).toBe('redemption');
    // 35% redemption pulls £35k cash -> equity drops to £65k... wait: let's check MM = 25% of £250k = £62.5k.
    // Let's verify exact numbers: wait with 35% of £100k = £35k, equity = £65k >= £62.5k; let's use 40% redemption!
    expect(res.report?.redemptionEvent?.cashFlowPence).toBe(-3_500_000);
    assertAccountingInvariants(res.state.portfolio, pack);

    // Now test with 40% redemption -> equity drops to £60k < MM (£62.5k) -> MUST trigger forced liquidation!
    const packStricter = createFixturePack({
      ...pack,
      rules: {
        ...pack.rules,
        redemptionPctOnMiss: 40,
      },
    });
    const resLiq = advanceTurn(state, packStricter);
    expect(resLiq.report?.redemptionEvent?.outcome).toBe('redemption');
    expect(resLiq.report?.redemptionEvent?.triggeredLiquidation).toBe(true);
    expect(resLiq.report?.liquidations.length).toBeGreaterThan(0);
    expect(resLiq.state.portfolio.positions['STBL']?.shares).toBeLessThan(2500);
    assertAccountingInvariants(resLiq.state.portfolio, packStricter);
  });

  it('terminates cleanly on shutdown floor and insolvency and blocks further advanceTurn calls', () => {
    const pack = createFixturePack({
      rules: {
        totalWeeks: 26,
        startingCash: 100_000,
        currencySymbol: '£',
        initialMarginPct: 40,
        maintenanceMarginPct: 25,
        quarterlyHurdlePct: 2.5,
        redemptionPctOnMiss: 20,
        shutdownFloorPct: 50,
      },
    });

    // 1. Shutdown floor test: cash below £50,000 floor with no open positions
    const nearShutdown = createRun(pack, 'shutdown-seed', 'run-shutdown');
    const belowFloorState = {
      ...nearShutdown,
      portfolio: {
        ...nearShutdown.portfolio,
        cashPence: 4_500_000, // £45,000 < £50,000 floor
      },
    };
    const shutdownRes = advanceTurn(belowFloorState, pack);
    expect(shutdownRes.advanced).toBe(true);
    expect(shutdownRes.state.status).toBe('shutdown');
    expect(shutdownRes.report?.terminationReason).toContain('shutdown floor');

    // Subsequent advanceTurn must no-op cleanly
    const blocked = advanceTurn(shutdownRes.state, pack);
    expect(blocked.advanced).toBe(false);
    expect(blocked.state).toEqual(shutdownRes.state);

    // 2. Insolvency test: negative equity
    const insolventState = {
      ...nearShutdown,
      portfolio: {
        ...nearShutdown.portfolio,
        cashPence: -500_000,
      },
    };
    const insolventRes = advanceTurn(insolventState, pack);
    expect(insolventRes.advanced).toBe(true);
    expect(insolventRes.state.status).toBe('insolvent');
    expect(computeRunSummary(insolventRes.state, pack).grade).toBe('F');

    const blockedInsolvent = advanceTurn(insolventRes.state, pack);
    expect(blockedInsolvent.advanced).toBe(false);
  });

  it('completes a full 10-week Desk 1 run and 52-week Career run with valid WeekReports and RunSummary', () => {
    const desk01 = getPackById('desk01-going-short')!;
    let state1 = createRun(desk01, 'desk01-full-run', 'run-d1');

    // Open a modest long + short pair on Week 1
    const t1 = executeTrade(state1.portfolio, desk01, {
      ticker: 'SEVN',
      deltaShares: 800,
    });
    expect(t1.ok).toBe(true);
    if (!t1.ok) return;
    const t2 = executeTrade(t1.state, desk01, {
      ticker: 'SHOR',
      deltaShares: -400,
    });
    expect(t2.ok).toBe(true);
    if (!t2.ok) return;
    state1 = { ...state1, portfolio: t2.state };

    for (let w = 0; w < 10; w += 1) {
      const res = advanceTurn(state1, desk01);
      expect(res.advanced).toBe(true);
      expect(res.report?.week).toBe(w + 1);
      expect(res.report?.topMovers.length).toBe(desk01.companies.length);
      state1 = res.state;
      assertAccountingInvariants(state1.portfolio, desk01);
    }

    expect(['won', 'completed_missed_hurdle']).toContain(state1.status);
    expect(state1.weeksCompleted).toBe(10);
    expect(state1.equityHistoryPence).toHaveLength(11);
    const summary1 = computeRunSummary(state1, desk01);
    expect(summary1.weeksCompleted).toBe(10);
    expect(summary1.finalEquityPence).toBe(equityPence(state1.portfolio));
    expect(['S', 'A', 'B', 'C', 'D', 'F']).toContain(summary1.grade);

    // 52-week Career run with modest balanced positions
    const career52 = getPackById('career-52')!;
    let state52 = createRun(career52, 'career52-full-run', 'run-c52');
    const c1 = executeTrade(state52.portfolio, career52, {
      ticker: 'SEVN',
      deltaShares: 700,
    });
    expect(c1.ok).toBe(true);
    if (!c1.ok) return;
    const c2 = executeTrade(c1.state, career52, {
      ticker: 'COTS',
      deltaShares: 400,
    });
    expect(c2.ok).toBe(true);
    if (!c2.ok) return;
    state52 = { ...state52, portfolio: c2.state };

    let quarterReviewsSeen = 0;
    while (state52.status === 'active') {
      const res = advanceTurn(state52, career52);
      expect(res.advanced).toBe(true);
      if (res.report?.redemptionEvent) {
        quarterReviewsSeen += 1;
      }
      state52 = res.state;
      assertAccountingInvariants(state52.portfolio, career52);
    }

    expect(state52.weeksCompleted).toBeGreaterThan(0);
    if (state52.weeksCompleted === 52) {
      expect(quarterReviewsSeen).toBe(4);
    }
    const summary52 = computeRunSummary(state52, career52);
    expect(summary52.sharpeLikeScore).not.toBeNull();
  });

  it('separates time-weighted Unit NAV (+11.29%) from redemption-shrunk AUM with clean Sharpe and no fake drawdown cliff', () => {
    const pack = createFixturePack({
      mechanics: {
        allowShorting: true,
        maxLeverage: 2.5,
        enableBorrowFees: false,
        enableDividends: false,
        enableSqueezes: false,
        enableRedemptions: true,
        commissionBps: 0,
        marginInterestAprPct: 0,
        liquidationSlippagePct: 4,
        liquidationTargetBufferPct: 5,
      },
      rules: {
        totalWeeks: 52,
        startingCash: 100_000,
        currencySymbol: '£',
        initialMarginPct: 40,
        maintenanceMarginPct: 25,
        quarterlyHurdlePct: 2.5,
        redemptionPctOnMiss: 25,
        shutdownFloorPct: 50,
      },
      companies: [
        {
          id: 'bench-co',
          ticker: 'BNCH',
          name: 'Benchmark Holdings',
          sector: 'Industrials',
          archetype: 'cyclical',
          initialPrice: 100,
          weeklyDividend: 0,
          weeklyVolatilityPct: 0,
          beta: 0,
          baseBorrowRatePct: 1,
          squeezeRisk: 'none',
          summary: 'Deterministic benchmark stock for NAV vs AUM verification.',
        },
      ],
      catalystPool: [],
      guaranteedCatalysts: [],
    });

    let state = createRun(pack, 'nav-aum-sep', 'run-nav-aum');
    // Put 100% of AUM into BNCH? Better: control exact quarterly cash P&L via cashPence injection
    // on the final week of each quarter (+1%, +5%, -1%, +6%) while holding 0 positions so no slippage occurs!
    // Wait: simulate real trading gains/losses across 4 quarters:
    // Q1 (W13): +1.0% trading return -> misses +2.5% hurdle -> 25% redemption
    // Q2 (W26): +5.0% trading return -> beats +2.5% hurdle -> +2% inflow
    // Q3 (W39): -1.0% trading return -> misses +2.5% hurdle -> 25% redemption
    // Q4 (W52): +6.0% trading return -> beats +2.5% hurdle -> +2% inflow, wins on NAV (+11.29% >= +10.38%)!
    const quarterReturns: Record<number, number> = {
      13: 0.01,
      26: 0.05,
      39: -0.01,
      52: 0.06,
    };

    for (let week = 1; week <= 52; week += 1) {
      const qRet = quarterReturns[week];
      if (qRet !== undefined) {
        // Apply pure trading P&L before advancing the quarter-end week
        const currentCash = state.portfolio.cashPence;
        const tradedCash = Math.round(currentCash * (1 + qRet));
        state = {
          ...state,
          portfolio: {
            ...state.portfolio,
            cashPence: tradedCash,
          },
        };
      }
      const step = advanceTurn(state, pack);
      expect(step.advanced).toBe(true);
      state = step.state;
      assertAccountingInvariants(state.portfolio, pack);

      if (week === 13 || week === 39) {
        expect(step.report?.redemptionEvent?.outcome).toBe('redemption');
        expect(step.report?.postFlowEquityPence).toBeLessThan(
          step.report?.preFlowEquityPence ?? 0,
        );
      }
      if (week === 26 || week === 52) {
        expect(step.report?.redemptionEvent?.outcome).toBe('inflow');
        expect(step.report?.postFlowEquityPence).toBeGreaterThan(
          step.report?.preFlowEquityPence ?? 0,
        );
      }
    }

    expect(state.status).toBe('won');
    const summary = computeRunSummary(state, pack);

    // Exact compounded NAV return: (1.01 * 1.05 * 0.99 * 1.06 - 1) * 100 = +11.2889%
    expect(summary.totalReturnPct).toBeCloseTo(11.29, 1);
    expect(summary.finalNavIndex).toBeCloseTo(111.29, 1);

    // True trading drawdown was only -1.00% in Q3 — NO fake -25% drawdown cliff from Q1/Q3 redemptions!
    expect(summary.maxDrawdownPct).toBeCloseTo(1.0, 1);
    expect(summary.maxDrawdownPct).toBeLessThan(2.0);

    // Clean positive Sharpe ratio uncorrupted by redemption cash outflows
    expect(summary.sharpeLikeScore).not.toBeNull();
    expect(summary.sharpeLikeScore!).toBeGreaterThan(1.0);

    // AUM shrank sharply due to two 25% redemptions, yet stayed above the 50% (£50k) shutdown floor
    expect(summary.finalAumPence).toBeGreaterThan(5_000_000);
    expect(summary.finalAumPence).toBeLessThan(7_000_000);
    expect(summary.aumChangePct).toBeLessThan(-30);
  });

  it('never emits -0 (Object.is deep equality across JSON round-trip) across chop regime, zero-crossing shocks, and zero-redemption misses', () => {
    const assertObjectIsDeepEqual = (
      actual: unknown,
      expected: unknown,
      path = '$',
    ): void => {
      if (typeof actual === 'number' || typeof expected === 'number') {
        if (!Object.is(actual, expected)) {
          throw new Error(
            `Object.is mismatch at ${path}: actual=${Object.is(actual, -0) ? '-0' : String(actual)} vs expected=${Object.is(expected, -0) ? '-0' : String(expected)}`,
          );
        }
        return;
      }
      if (Array.isArray(actual) && Array.isArray(expected)) {
        expect(actual.length, `${path}.length`).toBe(expected.length);
        for (let i = 0; i < actual.length; i += 1) {
          assertObjectIsDeepEqual(actual[i], expected[i], `${path}[${i}]`);
        }
        return;
      }
      if (
        actual !== null &&
        expected !== null &&
        typeof actual === 'object' &&
        typeof expected === 'object'
      ) {
        const actualKeys = Object.keys(actual as Record<string, unknown>).sort();
        const expectedKeys = Object.keys(
          expected as Record<string, unknown>,
        ).sort();
        expect(actualKeys, `${path} keys`).toEqual(expectedKeys);
        for (const key of actualKeys) {
          assertObjectIsDeepEqual(
            (actual as Record<string, unknown>)[key],
            (expected as Record<string, unknown>)[key],
            `${path}.${key}`,
          );
        }
        return;
      }
      expect(actual, path).toBe(expected);
    };

    // Custom pack with 100% chop regime (marketDriftPct: 0), zero-crossing catalyst shock [-0.004, 0.004],
    // and enableRedemptions: true with redemptionPctOnMiss: 0
    const zeroTrapPack = createFixturePack({
      mechanics: {
        allowShorting: true,
        maxLeverage: 2.0,
        enableBorrowFees: true,
        enableDividends: false,
        enableSqueezes: false,
        enableRedemptions: true,
        commissionBps: 0,
        marginInterestAprPct: 0,
        liquidationSlippagePct: 4,
        liquidationTargetBufferPct: 5,
      },
      rules: {
        totalWeeks: 26,
        startingCash: 100_000,
        currencySymbol: '£',
        initialMarginPct: 50,
        maintenanceMarginPct: 25,
        quarterlyHurdlePct: 50, // Guarantees Q1 miss at Week 13 with 0% redemption
        redemptionPctOnMiss: 0,
        shutdownFloorPct: 10,
      },
      marketModel: {
        regimeWeights: {
          grindUp: 0,
          chop: 1,
          riskOff: 0,
          squeezeMania: 0,
        },
        regimeStickiness: 1,
        minRegimeDurationWeeks: 26,
      },
      companies: [
        {
          id: 'zero-trap-co',
          ticker: 'ZERO',
          name: 'Zero Crossing Plc',
          sector: 'Industrials',
          archetype: 'cyclical',
          initialPrice: 100,
          weeklyDividend: 0,
          weeklyVolatilityPct: 0.001, // Tiny vol frequently rounds near -0.00%
          beta: 0.001,
          baseBorrowRatePct: 1,
          squeezeRisk: 'none',
          summary: 'Stock tuned to exercise zero-rounding paths.',
        },
      ],
      catalystPool: [
        {
          id: 'tiny-zero-cross',
          targetArchetype: 'cyclical',
          headline: 'Inline Trading Update',
          previewReport: 'Company expected to reiterate guidance.',
          whyItMoved: 'Results came in exactly inline.',
          priceShockRangePct: [-0.004, 0.004],
          borrowSpikeRangePct: [0, 0.04],
          telegraphWeeks: 1,
        },
      ],
      guaranteedCatalysts: [
        {
          catalystId: 'tiny-zero-cross',
          windowWeeks: [2, 4],
        },
      ],
    });

    let zeroRedemptionChecked = false;
    let zeroShockChecked = false;

    for (let s = 0; s < 15; s += 1) {
      let state = createRun(zeroTrapPack, `neg-zero-seed-${s}`, `run-nz-${s}`);
      assertObjectIsDeepEqual(state, JSON.parse(JSON.stringify(state)));

      for (let w = 1; w <= 13 && state.status === 'active'; w += 1) {
        const res = advanceTurn(state, zeroTrapPack);
        state = res.state;
        assertObjectIsDeepEqual(state, JSON.parse(JSON.stringify(state)));
        assertObjectIsDeepEqual(
          res.report,
          JSON.parse(JSON.stringify(res.report)),
        );

        if (res.report?.catalystsResolved.length) {
          for (const cat of res.report.catalystsResolved) {
            if (cat.shockPct === 0) {
              expect(Object.is(cat.shockPct, 0)).toBe(true);
              zeroShockChecked = true;
            }
          }
        }

        if (w === 13 && res.report?.redemptionEvent) {
          expect(res.report.redemptionEvent.outcome).toBe('redemption');
          expect(Object.is(res.report.redemptionEvent.cashFlowPence, 0)).toBe(
            true,
          );
          expect(res.report.redemptionEvent.triggeredLiquidation).toBe(false);
          zeroRedemptionChecked = true;
        }
      }
    }

    expect(zeroRedemptionChecked).toBe(true);
    expect(zeroShockChecked).toBe(true);
  });

  it('clears exDivNextWeek flags on terminal-turn snapshots', () => {
    const desk04 = getPackById('desk04-full-desk')!;
    const initial = createRun(desk04, 'terminal-exdiv-seed', 'run-term-exdiv');

    // Force an ex-div flag on Week 1 and trigger immediate shutdown termination
    const shutdownOnExDiv = {
      ...initial,
      portfolio: {
        ...initial.portfolio,
        cashPence: 1_000_000, // Well below 20% shutdown floor
      },
      dividendSchedule: {
        ...initial.dividendSchedule,
        SEVN: {
          exDivNextWeek: true,
          upcomingDividendPence: 100,
          nextExDivWeek: 1,
          cadenceWeeks: 4,
        },
      },
    };

    const terminated = advanceTurn(shutdownOnExDiv, desk04);
    expect(terminated.advanced).toBe(true);
    expect(terminated.state.status).toBe('shutdown');
    for (const info of Object.values(terminated.state.dividendSchedule)) {
      expect(info.exDivNextWeek).toBe(false);
      expect(info.upcomingDividendPence).toBe(0);
      expect(info.nextExDivWeek).toBeNull();
    }
  });
});
