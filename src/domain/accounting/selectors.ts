import type { ScenarioPack } from '../schema/scenarioPack';
import { roundPence } from './money';
import type {
  PortfolioState,
  TickerCarryEstimate,
  WeeklyCarryEstimate,
} from './types';

const WEEKS_PER_YEAR = 52;

function getRequiredPricePence(
  portfolio: PortfolioState,
  ticker: string,
): number {
  const price = portfolio.pricesPence[ticker];
  if (price === undefined || !Number.isFinite(price) || price < 0) {
    throw new Error(`Missing or invalid price for ticker "${ticker}"`);
  }
  return price;
}

/** Long Market Value in integer pence: sum of shares * price for shares > 0. */
export function lmvPence(portfolio: PortfolioState): number {
  let total = 0;
  for (const [ticker, pos] of Object.entries(portfolio.positions)) {
    if (pos.shares > 0) {
      total += pos.shares * getRequiredPricePence(portfolio, ticker);
    }
  }
  return total;
}

/** Short Market Value in integer pence: sum of |shares| * price for shares < 0. */
export function smvPence(portfolio: PortfolioState): number {
  let total = 0;
  for (const [ticker, pos] of Object.entries(portfolio.positions)) {
    if (pos.shares < 0) {
      total += Math.abs(pos.shares) * getRequiredPricePence(portfolio, ticker);
    }
  }
  return total;
}

/** Gross Market Value in integer pence: LMV + SMV. */
export function gmvPence(portfolio: PortfolioState): number {
  return lmvPence(portfolio) + smvPence(portfolio);
}

/** Net Asset Value / Equity in integer pence: cash + LMV - SMV. */
export function equityPence(portfolio: PortfolioState): number {
  return portfolio.cashPence + lmvPence(portfolio) - smvPence(portfolio);
}

/** Margin loan / cash debit in integer pence: max(0, SMV - cash). */
export function cashDebitPence(portfolio: PortfolioState): number {
  return Math.max(0, smvPence(portfolio) - portfolio.cashPence);
}

/**
 * Effective initial margin percentage taking both initialMarginPct and
 * maxLeverage cap (100 / maxLeverage) into account.
 */
export function effectiveInitialMarginPct(pack: ScenarioPack): number {
  const leverageImpliedPct = 100 / pack.mechanics.maxLeverage;
  return Math.max(pack.rules.initialMarginPct, leverageImpliedPct);
}

/** Required initial margin in integer pence, respecting both initialMarginPct and maxLeverage. */
export function initialMarginRequiredPence(
  portfolio: PortfolioState,
  pack: ScenarioPack,
): number {
  const gmv = gmvPence(portfolio);
  if (gmv === 0) {
    return 0;
  }
  return roundPence((effectiveInitialMarginPct(pack) / 100) * gmv);
}

/** Required maintenance margin in integer pence: (maintenanceMarginPct / 100) * GMV. */
export function maintenanceMarginRequiredPence(
  portfolio: PortfolioState,
  pack: ScenarioPack,
): number {
  const gmv = gmvPence(portfolio);
  if (gmv === 0) {
    return 0;
  }
  return roundPence((pack.rules.maintenanceMarginPct / 100) * gmv);
}

/**
 * Margin cushion as a percentage of GMV: ((equity - maintenanceMargin) / gmv) * 100.
 * Returns null when GMV is zero (no open positions) to avoid division by zero / NaN.
 */
export function marginCushionPct(
  portfolio: PortfolioState,
  pack: ScenarioPack,
): number | null {
  const gmv = gmvPence(portfolio);
  if (gmv === 0) {
    return null;
  }
  const equity = equityPence(portfolio);
  const mm = maintenanceMarginRequiredPence(portfolio, pack);
  return ((equity - mm) / gmv) * 100;
}

/**
 * Gross leverage ratio: GMV / equity.
 * Returns 0 when GMV is 0, and null when equity <= 0 (with open exposure).
 */
export function grossLeverage(portfolio: PortfolioState): number | null {
  const gmv = gmvPence(portfolio);
  if (gmv === 0) {
    return 0;
  }
  const equity = equityPence(portfolio);
  if (equity <= 0) {
    return null;
  }
  return gmv / equity;
}

/**
 * Exact break-even price (in integer pence) where `ticker` moving alone breaches
 * maintenance margin: E(p) = (maintenanceMarginPct / 100) * G(p).
 *
 * Returns null if the position is zero, ticker has no valid price, or no finite
 * positive price crosses the maintenance margin threshold.
 */
export function singleStockLiquidationPrice(
  portfolio: PortfolioState,
  pack: ScenarioPack,
  ticker: string,
): number | null {
  const position = portfolio.positions[ticker];
  if (!position || position.shares === 0) {
    return null;
  }
  const currentPrice = portfolio.pricesPence[ticker];
  if (currentPrice === undefined || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return null;
  }

  const q = position.shares;
  const absQ = Math.abs(q);
  const m = pack.rules.maintenanceMarginPct / 100;

  const totalEquity = equityPence(portfolio);
  const totalGmv = gmvPence(portfolio);

  const equityOther = totalEquity - q * currentPrice;
  const gmvOther = totalGmv - absQ * currentPrice;

  // Solve: equityOther + q * p = m * (gmvOther + |q| * p)
  // => (q - m * |q|) * p = m * gmvOther - equityOther
  const denom = q - m * absQ;
  if (denom === 0) {
    return null;
  }

  const rawPrice = (m * gmvOther - equityOther) / denom;
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
    return null;
  }

  return Math.max(1, roundPence(rawPrice));
}

/**
 * Itemized projected weekly carry cost (margin interest + per-stock short borrow fees).
 */
export function estimateWeeklyCarry(
  portfolio: PortfolioState,
  pack: ScenarioPack,
): WeeklyCarryEstimate {
  const debit = cashDebitPence(portfolio);
  const marginInterestPence =
    debit > 0 && pack.mechanics.marginInterestAprPct > 0
      ? roundPence(
          (debit * (pack.mechanics.marginInterestAprPct / 100)) / WEEKS_PER_YEAR,
        )
      : 0;

  const byTicker: Record<string, TickerCarryEstimate> = {};
  let borrowFeesPence = 0;

  for (const [ticker, pos] of Object.entries(portfolio.positions)) {
    if (pos.shares >= 0) {
      continue;
    }
    const price = getRequiredPricePence(portfolio, ticker);
    const positionSmv = Math.abs(pos.shares) * price;
    const rateAprPct = portfolio.borrowRatesAprPct[ticker] ?? 0;
    const fee =
      pack.mechanics.enableBorrowFees && rateAprPct > 0
        ? roundPence((positionSmv * (rateAprPct / 100)) / WEEKS_PER_YEAR)
        : 0;

    borrowFeesPence += fee;
    byTicker[ticker] = {
      smvPence: positionSmv,
      borrowRateAprPct: rateAprPct,
      borrowFeePence: fee,
    };
  }

  return {
    marginInterestPence,
    borrowFeesPence,
    totalCarryCostPence: marginInterestPence + borrowFeesPence,
    byTicker,
  };
}
