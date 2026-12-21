export interface Position {
  /** Signed integer share count: > 0 for long, < 0 for short. Never 0 inside PortfolioState.positions. */
  readonly shares: number;
  /** Weighted average entry price in integer minor units (pence). */
  readonly avgEntryPricePence: number;
  /** Cumulative realized P&L on the current open position leg in integer pence. */
  readonly realizedPnlPence: number;
}

export interface PortfolioState {
  /** Single prime-brokerage cash balance in integer pence (can be negative when borrowing on margin). */
  readonly cashPence: number;
  /** Open non-zero positions keyed by ticker. Zero-share positions are omitted. */
  readonly positions: Readonly<Record<string, Position>>;
  /** Current mark-to-market price per share in integer pence, keyed by ticker. */
  readonly pricesPence: Readonly<Record<string, number>>;
  /** Annualized short borrow fee rate (%) keyed by ticker. */
  readonly borrowRatesAprPct: Readonly<Record<string, number>>;
}

export interface TradeRequest {
  readonly ticker: string;
  /** Signed integer share delta: > 0 to buy/cover, < 0 to sell/short. */
  readonly deltaShares: number;
}

export type TradeRejectionCode =
  | 'ZERO_QUANTITY'
  | 'NON_INTEGER_QUANTITY'
  | 'UNKNOWN_TICKER'
  | 'INVALID_PRICE'
  | 'SHORTING_DISABLED'
  | 'INSUFFICIENT_MARGIN'
  | 'LEVERAGE_EXCEEDED'
  | 'INSOLVENT';

export interface TradeFill {
  readonly ticker: string;
  readonly deltaShares: number;
  readonly pricePence: number;
  readonly notionalPence: number;
  readonly commissionPence: number;
  readonly realizedPnlDeltaPence: number;
  readonly flippedAcrossZero: boolean;
}

export type TradeResult =
  | {
      readonly ok: true;
      readonly state: PortfolioState;
      readonly fill: TradeFill;
    }
  | {
      readonly ok: false;
      readonly code: TradeRejectionCode;
      readonly reason: string;
    };

export interface PortfolioMetricsSnapshot {
  readonly equityPence: number;
  readonly cashPence: number;
  readonly cashDebitPence: number;
  readonly lmvPence: number;
  readonly smvPence: number;
  readonly gmvPence: number;
  readonly initialMarginRequiredPence: number;
  readonly maintenanceMarginRequiredPence: number;
  readonly marginCushionPct: number | null;
  readonly grossLeverage: number | null;
  readonly weeklyCarryPence: number;
  readonly singleStockLiquidationPricePence: number | null;
}

export type TradePreview =
  | {
      readonly ok: true;
      readonly fill: TradeFill;
      readonly before: PortfolioMetricsSnapshot;
      readonly after: PortfolioMetricsSnapshot;
      readonly nextState: PortfolioState;
    }
  | {
      readonly ok: false;
      readonly code: TradeRejectionCode;
      readonly reason: string;
      readonly before: PortfolioMetricsSnapshot;
    };

export interface TickerCarryEstimate {
  readonly smvPence: number;
  readonly borrowRateAprPct: number;
  readonly borrowFeePence: number;
}

export interface WeeklyCarryEstimate {
  readonly marginInterestPence: number;
  readonly borrowFeesPence: number;
  readonly totalCarryCostPence: number;
  readonly byTicker: Readonly<Record<string, TickerCarryEstimate>>;
}

export interface TickerCarrySettlement {
  readonly borrowFeePence: number;
  readonly dividendCashDeltaPence: number;
}

export interface WeeklyCarrySettlement {
  readonly state: PortfolioState;
  readonly marginInterestPence: number;
  readonly borrowFeesPence: number;
  readonly dividendsReceivedPence: number;
  readonly dividendsPaidPence: number;
  readonly netCashDeltaPence: number;
  readonly byTicker: Readonly<Record<string, TickerCarrySettlement>>;
}

export interface LiquidationAutopsyRecord {
  readonly ticker: string;
  readonly side: 'short' | 'long';
  readonly sharesClosed: number;
  readonly marketPricePence: number;
  readonly fillPricePence: number;
  readonly slippageCostPence: number;
  readonly realizedPnlPence: number;
  readonly reason: string;
}

export interface LiquidationResult {
  readonly status: 'ok' | 'liquidated' | 'insolvent';
  readonly state: PortfolioState;
  readonly autopsy: readonly LiquidationAutopsyRecord[];
  readonly initialEquityPence: number;
  readonly finalEquityPence: number;
  readonly totalSlippageCostPence: number;
}

export interface RedemptionResult {
  readonly state: PortfolioState;
  readonly redemptionPence: number;
  readonly applied: boolean;
}
