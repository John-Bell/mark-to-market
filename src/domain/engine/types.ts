import type {
  LiquidationAutopsyRecord,
  PortfolioState,
  TickerCarrySettlement,
} from '../accounting/types';
import type {
  PendingCatalyst,
  ResolvedCatalyst,
  ScheduledGuaranteedCatalyst,
  TickerDividendInfo,
  TickerMoveDetail,
} from '../market/types';
import type { RngState } from '../rng';
import type { MarketRegime } from '../schema/scenarioPack';

export type RunStatus =
  | 'active'
  | 'won'
  | 'completed_missed_hurdle'
  | 'insolvent'
  | 'shutdown';

export type RunGrade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export interface RedemptionEventReport {
  readonly quarterNumber: number;
  readonly outcome: 'redemption' | 'inflow';
  readonly quarterlyReturnPct: number;
  readonly hurdlePct: number;
  readonly cashFlowPence: number;
  readonly triggeredLiquidation: boolean;
}

export interface WeekCarrySummary {
  readonly marginInterestPence: number;
  readonly borrowFeesPence: number;
  readonly dividendsReceivedPence: number;
  readonly dividendsPaidPence: number;
  readonly netCashDeltaPence: number;
  readonly byTicker: Readonly<Record<string, TickerCarrySettlement>>;
}

export interface WeekReport {
  readonly week: number;
  readonly regimeBefore: MarketRegime;
  readonly regimeAfter: MarketRegime;
  readonly regimeChanged: boolean;
  readonly marketFactorPct: number;
  readonly carry: WeekCarrySummary;
  readonly catalystsResolved: readonly ResolvedCatalyst[];
  readonly newlyTelegraphedCatalysts: readonly PendingCatalyst[];
  readonly liquidations: readonly LiquidationAutopsyRecord[];
  readonly totalLiquidationSlippagePence: number;
  readonly redemptionEvent: RedemptionEventReport | null;
  readonly equityBeforePence: number;
  readonly preFlowEquityPence: number;
  readonly postFlowEquityPence: number;
  readonly equityAfterPence: number;
  readonly equityDeltaPence: number;
  readonly navIndex: number;
  readonly weeklyNavReturnPct: number;
  readonly marginCushionBeforePct: number | null;
  readonly marginCushionAfterPct: number | null;
  readonly topMovers: readonly TickerMoveDetail[];
  readonly statusAfter: RunStatus;
  readonly terminationReason: string | null;
}

/**
 * Strictly JSON-serializable run state (plain objects, arrays, numbers, strings,
 * booleans, and null only — no Maps, Sets, class instances, or functions).
 */
export interface RunState {
  readonly runId: string;
  readonly packId: string;
  readonly packVersion: string;
  readonly seed: string | number;
  readonly rngState: RngState;
  /** 1-indexed current active week (1..totalWeeks). Remains at final resolved week once ended. */
  readonly week: number;
  /** Count of resolved weekly turns (0..totalWeeks). */
  readonly weeksCompleted: number;
  readonly status: RunStatus;
  readonly currentRegime: MarketRegime;
  readonly regimeWeeksRemaining: number;
  readonly portfolio: PortfolioState;
  readonly priceHistoryPence: Readonly<Record<string, readonly number[]>>;
  readonly dividendSchedule: Readonly<Record<string, TickerDividendInfo>>;
  readonly pendingCatalysts: readonly PendingCatalyst[];
  readonly scheduledGuaranteedIds: readonly ScheduledGuaranteedCatalyst[];
  /** Time-weighted Unit NAV index starting at 100.0 (unaffected by LP inflows/redemptions). */
  readonly navIndex: number;
  readonly navHistory: readonly number[];
  readonly peakNavIndex: number;
  readonly quarterStartNavIndex: number;
  /** AUM (equity in pence) history and peak tracked alongside shutdown floor. */
  readonly equityHistoryPence: readonly number[];
  readonly quarterStartEquityPence: number;
  readonly peakEquityPence: number;
  /** Peak-to-trough trading drawdown (%) computed strictly from navIndex vs peakNavIndex. */
  readonly maxDrawdownPct: number;
  readonly cumulativeCarryPence: number;
  readonly cumulativeDividendsReceivedPence: number;
  readonly cumulativeDividendsPaidPence: number;
  readonly totalRedemptionsPence: number;
  readonly totalInflowsPence: number;
  readonly liquidationCount?: number;
  readonly lastWeekReport: WeekReport | null;
}

export interface AdvanceTurnResult {
  readonly state: RunState;
  readonly report: WeekReport | null;
  readonly advanced: boolean;
}

export interface RunSummary {
  readonly status: RunStatus;
  readonly weeksCompleted: number;
  readonly totalWeeks: number;
  readonly startingEquityPence: number;
  readonly finalEquityPence: number;
  readonly finalAumPence: number;
  readonly aumChangePct: number;
  readonly finalNavIndex: number;
  readonly totalReturnPct: number;
  readonly targetReturnPct: number;
  readonly annualizedReturnPct: number;
  readonly avgQuarterlyReturnPct: number;
  readonly maxDrawdownPct: number;
  readonly sharpeLikeScore: number | null;
  readonly liquidationCount: number;
  readonly grade: RunGrade;
}
