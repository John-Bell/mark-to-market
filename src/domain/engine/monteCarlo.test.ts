import { describe, expect, it } from 'vitest';
import { assertAccountingInvariants } from '../__tests__/fixtures';
import {
  equityPence,
  executeTrade,
  gmvPence,
  majorToPence,
} from '../accounting';
import { createRng, nextInt, pickOne } from '../rng';
import type { ScenarioPack } from '../schema/scenarioPack';
import { getPackById } from '../../packs';
import {
  advanceTurn,
  computeRunSummary,
  createRun,
  type RunState,
} from './index';

type StrategyName = 'idle-cash' | 'balanced-ls' | 'naive-htb-short';

interface StrategyStats {
  readonly strategy: StrategyName;
  readonly runs: number;
  readonly wins: number;
  readonly blowupsOrShutdowns: number;
  readonly medianFinalAumPence: number;
  readonly medianNavReturnPct: number;
  readonly avgLiquidationsPerRun: number;
  readonly avgSqueezesPer52w: number;
  readonly minFinalStockPricePence: number;
  readonly maxFinalStockPricePence: number;
}

function medianFloat(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!;
}

function runStrategyBatch(
  pack: ScenarioPack,
  strategy: StrategyName,
  runCount: number,
  seedPrefix: string,
): StrategyStats {
  const longCandidates = pack.companies
    .filter((c) => c.archetype === 'cash-cow' || c.archetype === 'defensive')
    .map((c) => c.ticker);
  const shortCandidates = pack.companies
    .filter((c) => c.archetype === 'overvalued-hype' || c.archetype === 'cyclical')
    .map((c) => c.ticker);
  const htbShortCandidates = pack.companies
    .filter((c) => c.archetype === 'crowded-short')
    .map((c) => c.ticker);

  let wins = 0;
  let blowupsOrShutdowns = 0;
  let totalLiquidations = 0;
  let totalSqueezes = 0;
  let totalWeeksSimulated = 0;
  const finalAums: number[] = [];
  const finalNavReturns: number[] = [];
  let minFinalPrice = Number.POSITIVE_INFINITY;
  let maxFinalPrice = 0;

  for (let i = 0; i < runCount; i += 1) {
    let state: RunState = createRun(
      pack,
      `${seedPrefix}-${i}`,
      `${seedPrefix}-run-${i}`,
    );
    let botRng = createRng(`${seedPrefix}-bot-${i}`);

    while (state.status === 'active') {
      const currentEquity = equityPence(state.portfolio);

      if (
        strategy === 'balanced-ls' &&
        state.week % 4 === 1 &&
        currentEquity > 0
      ) {
        const targetLongNotional = Math.floor(currentEquity * 0.35);
        const targetShortNotional = Math.floor(currentEquity * 0.18);

        const longPick = pickOne(botRng, longCandidates);
        botRng = longPick.next;
        const shortPick = pickOne(botRng, shortCandidates);
        botRng = shortPick.next;

        const longPrice = state.portfolio.pricesPence[longPick.value]!;
        const existingLong =
          state.portfolio.positions[longPick.value]?.shares ?? 0;
        const desiredLong = Math.floor(targetLongNotional / longPrice);
        const longDelta = desiredLong - existingLong;
        if (longDelta !== 0) {
          const res = executeTrade(state.portfolio, pack, {
            ticker: longPick.value,
            deltaShares: longDelta,
          });
          if (res.ok) {
            state = { ...state, portfolio: res.state };
          }
        }

        const shortPrice = state.portfolio.pricesPence[shortPick.value]!;
        const existingShort =
          state.portfolio.positions[shortPick.value]?.shares ?? 0;
        const desiredShort = -Math.floor(targetShortNotional / shortPrice);
        const shortDelta = desiredShort - existingShort;
        if (shortDelta !== 0) {
          const res = executeTrade(state.portfolio, pack, {
            ticker: shortPick.value,
            deltaShares: shortDelta,
          });
          if (res.ok) {
            state = { ...state, portfolio: res.state };
          }
        }
      } else if (strategy === 'naive-htb-short' && currentEquity > 0) {
        const currentGmv = gmvPence(state.portfolio);
        const targetGross = Math.floor(currentEquity * 2.3);
        if (currentGmv < currentEquity * 1.95) {
          const shortfall = targetGross - currentGmv;
          const pick = pickOne(botRng, htbShortCandidates);
          botRng = pick.next;
          const jitter = nextInt(botRng, 85, 100);
          botRng = jitter.next;
          const price = state.portfolio.pricesPence[pick.value]!;
          const sharesToShort = Math.floor(
            ((shortfall * jitter.value) / 100) / price,
          );
          if (sharesToShort > 0) {
            const res = executeTrade(state.portfolio, pack, {
              ticker: pick.value,
              deltaShares: -sharesToShort,
            });
            if (res.ok) {
              state = { ...state, portfolio: res.state };
            }
          }
        }
      }

      const step = advanceTurn(state, pack);
      state = step.state;
      totalWeeksSimulated += 1;

      assertAccountingInvariants(state.portfolio, pack);
      for (const price of Object.values(state.portfolio.pricesPence)) {
        if (!Number.isFinite(price) || price <= 0) {
          throw new Error(`Invalid price encountered: ${price}`);
        }
      }

      if (step.report) {
        if (step.report.liquidations.length > 0) {
          totalLiquidations += 1;
        }
        for (const cat of step.report.catalystsResolved) {
          if (cat.isSqueeze) {
            totalSqueezes += 1;
          }
        }
      }
    }

    const summary = computeRunSummary(state, pack);
    finalAums.push(summary.finalAumPence);
    finalNavReturns.push(summary.totalReturnPct);

    if (state.status === 'won') {
      wins += 1;
    }
    if (state.status === 'insolvent' || state.status === 'shutdown') {
      blowupsOrShutdowns += 1;
    }

    for (const price of Object.values(state.portfolio.pricesPence)) {
      if (price < minFinalPrice) minFinalPrice = price;
      if (price > maxFinalPrice) maxFinalPrice = price;
    }
  }

  return {
    strategy,
    runs: runCount,
    wins,
    blowupsOrShutdowns,
    medianFinalAumPence: Math.round(medianFloat(finalAums)),
    medianNavReturnPct: Math.round(medianFloat(finalNavReturns) * 100) / 100,
    avgLiquidationsPerRun:
      Math.round((totalLiquidations / runCount) * 100) / 100,
    avgSqueezesPer52w:
      totalWeeksSimulated > 0
        ? Math.round(((totalSqueezes / totalWeeksSimulated) * 52) * 100) / 100
        : 0,
    minFinalStockPricePence: minFinalPrice,
    maxFinalStockPricePence: maxFinalPrice,
  };
}

describe('500-Season Monte Carlo Balance Verification (career-52.json)', () => {
  it('verifies accounting invariants, NAV/AUM separation, redemption discipline, HTB risk asymmetry, and squeeze frequency across 500 simulated 52-week runs', () => {
    const career52 = getPackById('career-52')!;
    const startingCashPence = majorToPence(career52.rules.startingCash);

    const idleStats = runStrategyBatch(career52, 'idle-cash', 100, 'mc-idle');
    const balancedStats = runStrategyBatch(
      career52,
      'balanced-ls',
      200,
      'mc-balanced',
    );
    const naiveHtbStats = runStrategyBatch(
      career52,
      'naive-htb-short',
      200,
      'mc-htb-short',
    );

    const allStats = [idleStats, balancedStats, naiveHtbStats];
    console.info(
      '\n[Monte Carlo 500-Run Summary — career-52.json (Unit NAV vs. AUM)]\n' +
        allStats
          .map(
            (s) =>
              `  ${s.strategy.padEnd(16)} | runs=${s.runs} | wins=${s.wins} | blowup/shutdown=${((s.blowupsOrShutdowns / s.runs) * 100).toFixed(1)}% | medianAUM=£${(s.medianFinalAumPence / 100).toFixed(0)} | medianNAV=${s.medianNavReturnPct >= 0 ? '+' : ''}${s.medianNavReturnPct.toFixed(2)}% | avgLiqWeeks/run=${s.avgLiquidationsPerRun} | avgSqueezes/52w=${s.avgSqueezesPer52w} | priceRange=[£${(s.minFinalStockPricePence / 100).toFixed(2)}, £${(s.maxFinalStockPricePence / 100).toFixed(2)}]`,
          )
          .join('\n'),
    );

    // 1. 100% idle cash CANNOT win passively — redemptions trigger 100% shutdown via AUM floor while NAV stays 0.00%
    expect(idleStats.wins).toBe(0);
    expect(idleStats.medianFinalAumPence).toBeLessThan(startingCashPence);
    expect(idleStats.medianNavReturnPct).toBe(0);
    expect(idleStats.blowupsOrShutdowns).toBe(idleStats.runs);

    // 2. Aggressive naive 2.2x–2.5x HTB shorting suffers materially higher liquidation / blowup rates than balanced trading
    expect(
      naiveHtbStats.blowupsOrShutdowns / naiveHtbStats.runs,
    ).toBeGreaterThan(
      balancedStats.blowupsOrShutdowns / balancedStats.runs + 0.15,
    );
    expect(naiveHtbStats.avgLiquidationsPerRun).toBeGreaterThan(
      balancedStats.avgLiquidationsPerRun,
    );
    expect(balancedStats.medianNavReturnPct).toBeGreaterThan(
      naiveHtbStats.medianNavReturnPct,
    );

    // 3. Squeezes occur at playable frequencies across full 52-week seasons
    expect(balancedStats.avgSqueezesPer52w).toBeGreaterThanOrEqual(1.0);
    expect(balancedStats.avgSqueezesPer52w).toBeLessThanOrEqual(8.0);

    // 4. Stock prices stay realistic across all 500 runs
    for (const stats of allStats) {
      expect(stats.minFinalStockPricePence).toBeGreaterThanOrEqual(10);
      expect(stats.maxFinalStockPricePence).toBeLessThanOrEqual(200_000);
    }
  }, 15_000);
});
