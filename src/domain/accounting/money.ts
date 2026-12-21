import type { ScenarioPack } from '../schema/scenarioPack';
import type { PortfolioState } from './types';

/**
 * Single canonical rounding helper used across the entire accounting engine.
 * Rounds finite floating-point minor unit calculations to the nearest integer pence
 * using standard Math.round (half toward +Infinity) and normalizes -0 to 0.
 */
export function roundPence(value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`roundPence received non-finite value: ${value}`);
  }
  const rounded = Math.round(value);
  return rounded === 0 ? 0 : rounded;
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
