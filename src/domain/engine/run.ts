import { createInitialPortfolio, equityPence } from '../accounting';
import {
  getDividendScheduleSnapshot,
  pickInitialRegime,
  queueCatalystsForUpcomingWeek,
  scheduleGuaranteedCatalysts,
} from '../market';
import { createRng } from '../rng';
import type { ScenarioPack } from '../schema/scenarioPack';
import type { RunState } from './types';

const SQUEEZE_TELEGRAPH_BORROW_BUMP_APR = 12;
const MAX_BORROW_APR_PCT = 95;
export const INITIAL_NAV_INDEX = 100.0;

export function applyTelegraphBorrowWarnings(
  borrowRatesAprPct: Readonly<Record<string, number>>,
  newlyTelegraphedTickers: readonly string[],
  enableBorrowFees: boolean,
): Readonly<Record<string, number>> {
  if (!enableBorrowFees || newlyTelegraphedTickers.length === 0) {
    return borrowRatesAprPct;
  }

  const next: Record<string, number> = { ...borrowRatesAprPct };
  for (const ticker of newlyTelegraphedTickers) {
    const current = next[ticker] ?? 0;
    next[ticker] =
      Math.round(
        Math.min(MAX_BORROW_APR_PCT, current + SQUEEZE_TELEGRAPH_BORROW_BUMP_APR) *
          10,
      ) / 10;
  }
  return next;
}

/**
 * Initializes a strictly deterministic, JSON-serializable `RunState` for a pack and seed.
 */
export function createRun(
  pack: ScenarioPack,
  seed: string | number,
  runId: string,
): RunState {
  let rng = createRng(seed);
  const initialPortfolio = createInitialPortfolio(pack);
  const startingEquity = equityPence(initialPortfolio);

  const initialRegime = pickInitialRegime(rng, pack);
  rng = initialRegime.nextRng;

  const guaranteed = scheduleGuaranteedCatalysts(rng, pack);
  rng = guaranteed.nextRng;

  const queued = queueCatalystsForUpcomingWeek(
    rng,
    pack,
    1,
    initialRegime.regime,
    guaranteed.scheduled,
    [],
  );
  rng = queued.nextRng;

  const squeezeTelegraphedTickers = queued.newlyTelegraphed
    .filter((c) => c.isSqueeze)
    .map((c) => c.ticker);

  const portfolio = {
    ...initialPortfolio,
    borrowRatesAprPct: applyTelegraphBorrowWarnings(
      initialPortfolio.borrowRatesAprPct,
      squeezeTelegraphedTickers,
      pack.mechanics.enableBorrowFees,
    ),
  };

  const priceHistoryPence: Record<string, readonly number[]> = {};
  for (const company of pack.companies) {
    const initialPrice = portfolio.pricesPence[company.ticker];
    if (initialPrice !== undefined) {
      priceHistoryPence[company.ticker] = [initialPrice];
    }
  }

  const dividendSchedule = getDividendScheduleSnapshot(pack, 1);

  return {
    runId,
    packId: pack.packId,
    packVersion: pack.packVersion,
    seed,
    rngState: rng,
    week: 1,
    weeksCompleted: 0,
    status: 'active',
    currentRegime: initialRegime.regime,
    regimeWeeksRemaining: initialRegime.regimeWeeksRemaining,
    portfolio,
    priceHistoryPence,
    dividendSchedule,
    pendingCatalysts: queued.pendingCatalysts,
    scheduledGuaranteedIds: guaranteed.scheduled,
    navIndex: INITIAL_NAV_INDEX,
    navHistory: [INITIAL_NAV_INDEX],
    peakNavIndex: INITIAL_NAV_INDEX,
    quarterStartNavIndex: INITIAL_NAV_INDEX,
    equityHistoryPence: [startingEquity],
    quarterStartEquityPence: startingEquity,
    peakEquityPence: startingEquity,
    maxDrawdownPct: 0,
    cumulativeCarryPence: 0,
    cumulativeDividendsReceivedPence: 0,
    cumulativeDividendsPaidPence: 0,
    totalRedemptionsPence: 0,
    totalInflowsPence: 0,
    liquidationCount: 0,
    lastWeekReport: null,
  };
}
