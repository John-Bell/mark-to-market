import type { MarketRegime } from '../schema/scenarioPack';

export interface RegimeProfile {
  readonly regime: MarketRegime;
  readonly label: string;
  readonly marketDriftPct: number;
  readonly marketVolPct: number;
  readonly idiosyncraticVolMult: number;
  readonly downsideTailProb: number;
  readonly downsideTailRangePct: readonly [number, number];
  readonly squeezeWeightMult: number;
  readonly borrowPressureAprPct: number;
}

export interface ScheduledGuaranteedCatalyst {
  readonly catalystId: string;
  readonly fireWeek: number;
  readonly companyId: string;
  readonly ticker: string;
}

export interface PendingCatalyst {
  readonly instanceId: string;
  readonly catalystId: string;
  readonly companyId: string;
  readonly ticker: string;
  readonly headline: string;
  readonly previewReport: string;
  readonly whyItMoved: string;
  readonly telegraphedWeek: number;
  readonly fireWeek: number;
  readonly isSqueeze: boolean;
  readonly priceShockRangePct: readonly [number, number];
  readonly borrowSpikeRangePct?: readonly [number, number];
  readonly guaranteed: boolean;
}

export interface ResolvedCatalyst {
  readonly instanceId: string;
  readonly catalystId: string;
  readonly companyId: string;
  readonly ticker: string;
  readonly headline: string;
  readonly whyItMoved: string;
  readonly week: number;
  readonly shockPct: number;
  readonly borrowSpikePct: number;
  readonly isSqueeze: boolean;
  readonly guaranteed: boolean;
}

export interface TickerDividendInfo {
  readonly exDivNextWeek: boolean;
  readonly upcomingDividendPence: number;
  readonly nextExDivWeek: number | null;
  readonly cadenceWeeks: number;
}

export interface TickerMoveDetail {
  readonly ticker: string;
  readonly previousPricePence: number;
  readonly newPricePence: number;
  readonly returnPct: number;
  readonly previousBorrowRateAprPct: number;
  readonly newBorrowRateAprPct: number;
}

export interface MarketTickResult {
  readonly pricesPence: Readonly<Record<string, number>>;
  readonly borrowRatesAprPct: Readonly<Record<string, number>>;
  readonly marketFactorPct: number;
  readonly movesByTicker: Readonly<Record<string, TickerMoveDetail>>;
  readonly resolvedCatalysts: readonly ResolvedCatalyst[];
  readonly remainingPendingCatalysts: readonly PendingCatalyst[];
}
