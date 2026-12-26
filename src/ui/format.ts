import { formatCurrencyPence } from '../domain/accounting/money';
import type {
  MarketRegime,
  ScenarioPack,
} from '../domain/schema/scenarioPack';

export type ChangeDirection = 'positive' | 'negative' | 'flat';

export interface FormatMoneyOptions {
  readonly decimals?: 0 | 2;
  readonly signed?: boolean;
}

function addThousandsSeparators(numericPart: string): string {
  const [intPart = '0', decPart] = numericPart.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
}

/**
 * Formats integer minor-unit amounts using the active pack's currency symbol,
 * built directly on `formatCurrencyPence` with optional thousand separators,
 * whole-unit rounding for headlines, and explicit `+`/`-` sign.
 */
export function formatMoney(
  amountPence: number,
  currencySymbol: string,
  options: FormatMoneyOptions = {},
): string {
  const { decimals = 2, signed = false } = options;
  const safe = Number.isFinite(amountPence) ? amountPence : 0;
  const normalized = safe === 0 ? 0 : safe;

  const base = formatCurrencyPence(Math.abs(normalized), currencySymbol);
  const rawNum = base.slice(currencySymbol.length);

  let formattedNum: string;
  if (decimals === 0) {
    const roundedMajor = Math.round(Math.abs(normalized) / 100);
    formattedNum = addThousandsSeparators(String(roundedMajor));
  } else {
    formattedNum = addThousandsSeparators(rawNum);
  }

  const sign =
    normalized < 0 ? '-' : signed && normalized > 0 ? '+' : signed ? '+' : '';
  return `${sign}${currencySymbol}${formattedNum}`;
}

/**
 * Compact currency formatter for tight stat strips (e.g., £215k, $39.0k, £1.25M).
 */
export function formatMoneyCompact(
  amountPence: number,
  currencySymbol: string,
  signed: boolean = false,
): string {
  const safe = Number.isFinite(amountPence) ? amountPence : 0;
  const normalized = safe === 0 ? 0 : safe;
  const absMajor = Math.abs(normalized) / 100;
  const sign = normalized < 0 ? '-' : signed ? '+' : '';

  if (absMajor >= 1_000_000) {
    return `${sign}${currencySymbol}${(absMajor / 1_000_000).toFixed(2)}M`;
  }
  if (absMajor >= 100_000) {
    return `${sign}${currencySymbol}${(absMajor / 1_000).toFixed(0)}k`;
  }
  if (absMajor >= 10_000) {
    return `${sign}${currencySymbol}${(absMajor / 1_000).toFixed(1)}k`;
  }
  return formatMoney(normalized, currencySymbol, { decimals: 0, signed });
}

export function formatPercent(
  value: number,
  options: { readonly signed?: boolean; readonly decimals?: number } = {},
): string {
  const { signed = false, decimals = 1 } = options;
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Number(safe.toFixed(decimals));
  const normalized = rounded === 0 ? 0 : rounded;
  const absStr = Math.abs(normalized).toFixed(decimals);

  if (normalized < 0) {
    return `-${absStr}%`;
  }
  if (signed && normalized > 0) {
    return `+${absStr}%`;
  }
  return `${absStr}%`;
}

export function getPercentChangeDirection(
  value: number,
  decimals: number = 1,
): ChangeDirection {
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = Number(safe.toFixed(decimals));
  if (rounded > 0) {
    return 'positive';
  }
  if (rounded < 0) {
    return 'negative';
  }
  return 'flat';
}

export function getMoneyChangeDirection(amountPence: number): ChangeDirection {
  const safe = Number.isFinite(amountPence) ? amountPence : 0;
  if (safe > 0) {
    return 'positive';
  }
  if (safe < 0) {
    return 'negative';
  }
  return 'flat';
}

export interface BorrowRateTrendMeta {
  readonly direction: 'up' | 'down';
  readonly deltaPts: number;
  readonly label: string;
  readonly ariaLabel: string;
  readonly isSharpSpike: boolean;
}

/**
 * Formats meaningful 1-week borrow-rate changes (>= 2 APR pts) so players can spot
 * crowding spikes or easing carry without visual noise from tiny sub-1% drift.
 */
export function getBorrowRateTrendMeta(
  deltaAprPct: number,
): BorrowRateTrendMeta | null {
  if (!Number.isFinite(deltaAprPct) || Math.abs(deltaAprPct) < 2) {
    return null;
  }
  const rounded = Math.round(deltaAprPct);
  if (rounded === 0) {
    return null;
  }
  if (rounded > 0) {
    return {
      direction: 'up',
      deltaPts: rounded,
      label: `↑+${rounded}`,
      ariaLabel: `up ${rounded} points from last week`,
      isSharpSpike: rounded >= 8,
    };
  }
  return {
    direction: 'down',
    deltaPts: rounded,
    label: `↓${rounded}`,
    ariaLabel: `down ${Math.abs(rounded)} points from last week`,
    isSharpSpike: false,
  };
}

export function formatLeverage(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toFixed(1)}x`;
}

export function formatShares(shares: number): string {
  return addThousandsSeparators(String(Math.abs(Math.trunc(shares))));
}

export function formatWeekCounter(week: number, totalWeeks: number): string {
  return `Week ${week} / ${totalWeeks}`;
}

export function formatWeekShort(week: number, totalWeeks: number): string {
  return `Wk ${week}/${totalWeeks}`;
}

export interface RegimeDisplayMeta {
  readonly label: string;
  readonly hint: string;
  readonly tone: 'long' | 'neutral' | 'danger' | 'caution';
}

export function getRegimeMeta(regime: MarketRegime): RegimeDisplayMeta {
  switch (regime) {
    case 'grindUp':
      return {
        label: 'Grind Up',
        hint: 'Steady upward drift · Low volatility',
        tone: 'long',
      };
    case 'chop':
      return {
        label: 'Choppy Tape',
        hint: 'Range-bound · Stock-picking market',
        tone: 'neutral',
      };
    case 'riskOff':
      return {
        label: 'Risk-Off',
        hint: 'Downside volatility · Selling pressure',
        tone: 'danger',
      };
    case 'squeezeMania':
      return {
        label: 'Squeeze Mania',
        hint: 'Elevated short risk · Rising borrow',
        tone: 'caution',
      };
  }
}

export interface CushionDisplayMeta {
  readonly tone: 'neutral' | 'long' | 'caution' | 'danger';
  readonly bandLabel: string;
  readonly valueLabel: string;
  readonly barWidthPct: number;
}

export function getCushionDisplay(
  cushionPct: number | null,
): CushionDisplayMeta {
  if (cushionPct === null || !Number.isFinite(cushionPct)) {
    return {
      tone: 'neutral',
      bandLabel: 'Flat Book',
      valueLabel: 'No Exposure',
      barWidthPct: 0,
    };
  }

  const clampedBar = Math.max(4, Math.min(100, (cushionPct / 35) * 100));
  if (cushionPct > 15) {
    return {
      tone: 'long',
      bandLabel: '>15% Healthy',
      valueLabel: `${cushionPct.toFixed(1)}%`,
      barWidthPct: clampedBar,
    };
  }
  if (cushionPct >= 5) {
    return {
      tone: 'caution',
      bandLabel: '5–15% Caution',
      valueLabel: `${cushionPct.toFixed(1)}%`,
      barWidthPct: clampedBar,
    };
  }
  return {
    tone: 'danger',
    bandLabel: '<5% Danger',
    valueLabel: `${cushionPct.toFixed(1)}%`,
    barWidthPct: Math.max(4, clampedBar),
  };
}

/**
 * Derives concise mechanic badges strictly from pack configuration (never packId).
 */
export function derivePackMechanicTags(pack: ScenarioPack): readonly string[] {
  const tags: string[] = [];

  tags.push(`${pack.rules.totalWeeks}w`);
  tags.push(pack.mechanics.allowShorting ? 'Shorting' : 'Long Only');

  if (pack.mechanics.maxLeverage > 1) {
    tags.push(`${pack.mechanics.maxLeverage}x Leverage`);
  } else {
    tags.push('1.0x Cap');
  }

  if (pack.mechanics.enableBorrowFees) {
    tags.push('Borrow Fees');
  }
  if (pack.mechanics.enableDividends) {
    tags.push('Dividends');
  }
  if (pack.mechanics.enableSqueezes) {
    tags.push('Squeezes');
  }
  if (pack.mechanics.enableRedemptions) {
    tags.push('Redemptions');
  }

  return tags;
}
