import { equityPence, majorToPence, roundPct2 } from '../accounting';
import type { ScenarioPack } from '../schema/scenarioPack';
import { INITIAL_NAV_INDEX } from './run';
import type { RunGrade, RunState, RunSummary } from './types';

/**
 * Computes compounded target return (%) over the pack's full duration based on `quarterlyHurdlePct`.
 */
export function computeTargetReturnPct(pack: ScenarioPack): number {
  if (pack.rules.quarterlyHurdlePct <= 0) {
    return 0;
  }
  const quarters = pack.rules.totalWeeks / 13;
  return (Math.pow(1 + pack.rules.quarterlyHurdlePct / 100, quarters) - 1) * 100;
}

function computeSharpeLikeScore(
  navHistory: readonly number[],
): number | null {
  if (navHistory.length < 3) {
    return null;
  }

  const weeklyReturns: number[] = [];
  for (let i = 1; i < navHistory.length; i += 1) {
    const prev = navHistory[i - 1]!;
    const curr = navHistory[i]!;
    if (prev <= 0) {
      continue;
    }
    weeklyReturns.push((curr - prev) / prev);
  }

  if (weeklyReturns.length < 2) {
    return null;
  }

  const mean =
    weeklyReturns.reduce((acc, r) => acc + r, 0) / weeklyReturns.length;
  const variance =
    weeklyReturns.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) /
    (weeklyReturns.length - 1);
  const stdDev = Math.sqrt(variance);

  if (!Number.isFinite(stdDev) || stdDev < 1e-9) {
    return null;
  }

  return roundPct2((mean / stdDev) * Math.sqrt(52));
}

function computeGrade(
  state: RunState,
  totalReturnPct: number,
  targetReturnPct: number,
): RunGrade {
  if (state.status === 'insolvent' || state.status === 'shutdown') {
    return 'F';
  }

  const beatThreshold = Math.max(targetReturnPct, 2);
  if (
    totalReturnPct >= beatThreshold * 2 &&
    state.maxDrawdownPct <= 15 &&
    (state.status === 'won' || state.status === 'active')
  ) {
    return 'S';
  }
  if (
    totalReturnPct >= beatThreshold * 1.4 &&
    state.maxDrawdownPct <= 25 &&
    (state.status === 'won' || state.status === 'active')
  ) {
    return 'A';
  }
  if (state.status === 'won' || totalReturnPct >= targetReturnPct) {
    return 'B';
  }
  if (totalReturnPct >= 0) {
    return 'C';
  }
  return 'D';
}

/**
 * Computes fund performance summary from time-weighted Unit NAV (`navHistory` / `navIndex`),
 * while reporting AUM (`finalAumPence`, `aumChangePct`) separately.
 */
export function computeRunSummary(
  state: RunState,
  pack: ScenarioPack,
): RunSummary {
  const startingEquityPence = majorToPence(pack.rules.startingCash);
  const finalAumPence = equityPence(state.portfolio);
  const aumChangePct =
    startingEquityPence > 0
      ? ((finalAumPence - startingEquityPence) / startingEquityPence) * 100
      : 0;

  const navRatio = state.navIndex / INITIAL_NAV_INDEX;
  const totalReturnPct = (navRatio - 1) * 100;
  const targetReturnPct = computeTargetReturnPct(pack);

  let annualizedReturnPct = 0;
  let avgQuarterlyReturnPct = 0;
  if (state.weeksCompleted > 0) {
    if (navRatio <= 0) {
      annualizedReturnPct = -100;
      avgQuarterlyReturnPct = -100;
    } else {
      annualizedReturnPct =
        (Math.pow(navRatio, 52 / state.weeksCompleted) - 1) * 100;
      avgQuarterlyReturnPct =
        (Math.pow(navRatio, 13 / state.weeksCompleted) - 1) * 100;
    }
  }

  return {
    status: state.status,
    weeksCompleted: state.weeksCompleted,
    totalWeeks: pack.rules.totalWeeks,
    startingEquityPence,
    finalEquityPence: finalAumPence,
    finalAumPence,
    aumChangePct: roundPct2(aumChangePct),
    finalNavIndex: roundPct2(state.navIndex),
    totalReturnPct: roundPct2(totalReturnPct),
    targetReturnPct: roundPct2(targetReturnPct),
    annualizedReturnPct: roundPct2(annualizedReturnPct),
    avgQuarterlyReturnPct: roundPct2(avgQuarterlyReturnPct),
    maxDrawdownPct: roundPct2(state.maxDrawdownPct),
    sharpeLikeScore: computeSharpeLikeScore(state.navHistory),
    liquidationCount:
      state.liquidationCount ?? state.lastWeekReport?.liquidations.length ?? 0,
    grade: computeGrade(state, totalReturnPct, targetReturnPct),
  };
}
