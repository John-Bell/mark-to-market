import type { ScenarioPack } from '../schema/scenarioPack';
import type { PortfolioState } from './types';

/**
 * Normalizes IEEE-754 negative zero (-0) to +0 while leaving all other numbers unchanged.
 */
export function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Single canonical rounding helper used across the entire accounting engine.
 * Rounds finite floating-point minor unit calculations to the nearest integer pence
 * using standard Math.round (half toward +Infinity) and normalizes -0 to 0.
 */
export function roundPence(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`roundPence received non-finite value: ${value}`);
  }
  return normalizeZero(Math.round(value));
}

/** Rounds a finite percentage/decimal value to 2 decimal places and normalizes -0 to 0. */
export function roundPct2(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`roundPct2 received non-finite value: ${value}`);
  }
  return normalizeZero(Math.round(value * 100) / 100);
}

/** Formats an integer minor-unit amount in major units prefixed with the pack's currency symbol. */
export function formatCurrencyPence(
  amountPence: number,
  currencySymbol: string,
): string {
  const normalized = normalizeZero(amountPence);
  const sign = normalized < 0 ? '-' : '';
  return `${sign}${currencySymbol}${(Math.abs(normalized) / 100).toFixed(2)}`;
}

/** Converts major currency units (e.g. GBP pounds) to integer minor units (pence). */
export function majorToPence(majorUnits: number): number {
  return roundPence(majorUnits * 100);
}

/** Creates the starting PortfolioState for a validated ScenarioPack. */
export function createInitialPortfolio(pack: ScenarioPack): PortfolioState {
  const pricesPence: Record<string, number> = {};
  const borrowRatesAprPct: Record<string, number> = {};

  for (const company of pack.companies) {
    pricesPence[company.ticker] = majorToPence(company.initialPrice);
    borrowRatesAprPct[company.ticker] = company.baseBorrowRatePct;
  }

  return {
    cashPence: majorToPence(pack.rules.startingCash),
    positions: {},
    pricesPence,
    borrowRatesAprPct,
  };
}
