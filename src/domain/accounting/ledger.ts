import type { ScenarioPack } from '../schema/scenarioPack';
import { formatCurrencyPence, roundPence } from './money';
import {
  cashDebitPence,
  equityPence,
  estimateWeeklyCarry,
  gmvPence,
  grossLeverage,
  initialMarginRequiredPence,
  lmvPence,
  maintenanceMarginRequiredPence,
  marginCushionPct,
  singleStockLiquidationPrice,
  smvPence,
} from './selectors';
import type {
  LiquidationAutopsyRecord,
  LiquidationResult,
  PortfolioMetricsSnapshot,
  PortfolioState,
  Position,
  RedemptionResult,
  TickerCarrySettlement,
  TradePreview,
  TradeRequest,
  TradeResult,
  WeeklyCarrySettlement,
} from './types';

function buildMetricsSnapshot(
  state: PortfolioState,
  pack: ScenarioPack,
  ticker: string,
): PortfolioMetricsSnapshot {
  const carry = estimateWeeklyCarry(state, pack);
  return {
    equityPence: equityPence(state),
    cashPence: state.cashPence,
    cashDebitPence: cashDebitPence(state),
    lmvPence: lmvPence(state),
    smvPence: smvPence(state),
    gmvPence: gmvPence(state),
    initialMarginRequiredPence: initialMarginRequiredPence(state, pack),
    maintenanceMarginRequiredPence: maintenanceMarginRequiredPence(state, pack),
    marginCushionPct: marginCushionPct(state, pack),
    grossLeverage: grossLeverage(state),
    weeklyCarryPence: carry.totalCarryCostPence,
    singleStockLiquidationPricePence: singleStockLiquidationPrice(
      state,
      pack,
      ticker,
    ),
  };
}

function setPosition(
  positions: Readonly<Record<string, Position>>,
  ticker: string,
  nextPosition: Position | null,
): Record<string, Position> {
  const next: Record<string, Position> = { ...positions };
  if (nextPosition === null || nextPosition.shares === 0) {
    delete next[ticker];
  } else {
    next[ticker] = nextPosition;
  }
  return next;
}

/**
 * Pure trade execution transition.
 *
 * - Enforces integer non-zero deltaShares and valid ticker/price.
 * - Enforces pack.mechanics.allowShorting.
 * - Deducts flat commission (commissionBps) from cashPence.
 * - Splits cross-zero flips internally into a close leg followed by an open leg
 *   so average entry price and realized P&L remain exact.
 * - Always permits strictly risk-reducing trades (shrinking magnitude toward zero);
 *   enforces initial margin and maxLeverage on all other trades.
 */
export function executeTrade(
  state: PortfolioState,
  pack: ScenarioPack,
  request: TradeRequest,
): TradeResult {
  const { ticker, deltaShares } = request;

  if (!Number.isInteger(deltaShares)) {
    return {
      ok: false,
      code: 'NON_INTEGER_QUANTITY',
      reason: `Trade quantity must be an integer (received ${deltaShares}).`,
    };
  }

  if (deltaShares === 0) {
    return {
      ok: false,
      code: 'ZERO_QUANTITY',
      reason: 'Trade quantity must be non-zero.',
    };
  }

  const pricePence = state.pricesPence[ticker];
  if (pricePence === undefined) {
    return {
      ok: false,
      code: 'UNKNOWN_TICKER',
      reason: `Unknown ticker "${ticker}".`,
    };
  }

  if (!Number.isInteger(pricePence) || pricePence <= 0) {
    return {
      ok: false,
      code: 'INVALID_PRICE',
      reason: `Invalid price (${pricePence}) for ticker "${ticker}".`,
    };
  }

  const existing = state.positions[ticker];
  const oldShares = existing?.shares ?? 0;
  const oldAvg = existing?.avgEntryPricePence ?? 0;
  const oldRealized = existing?.realizedPnlPence ?? 0;
  const newShares = oldShares + deltaShares;

  if (!pack.mechanics.allowShorting && newShares < 0 && newShares < oldShares) {
    return {
      ok: false,
      code: 'SHORTING_DISABLED',
      reason: `Short selling is disabled in "${pack.title}".`,
    };
  }

  const isRiskReducing =
    (oldShares > 0 && deltaShares < 0 && newShares >= 0) ||
    (oldShares < 0 && deltaShares > 0 && newShares <= 0);

  let nextPosition: Position | null;
  let realizedPnlDeltaPence = 0;
  let flippedAcrossZero = false;

  if (oldShares === 0) {
    nextPosition = {
      shares: newShares,
      avgEntryPricePence: pricePence,
      realizedPnlPence: 0,
    };
  } else if (
    (oldShares > 0 && deltaShares > 0) ||
    (oldShares < 0 && deltaShares < 0)
  ) {
    const absOld = Math.abs(oldShares);
    const absDelta = Math.abs(deltaShares);
    const weightedAvg = roundPence(
      (absOld * oldAvg + absDelta * pricePence) / (absOld + absDelta),
    );
    nextPosition = {
      shares: newShares,
      avgEntryPricePence: weightedAvg,
      realizedPnlPence: oldRealized,
    };
  } else if (isRiskReducing) {
    const closedQty = Math.abs(deltaShares);
    realizedPnlDeltaPence =
      oldShares > 0
        ? closedQty * (pricePence - oldAvg)
        : closedQty * (oldAvg - pricePence);

    nextPosition =
      newShares === 0
        ? null
        : {
            shares: newShares,
            avgEntryPricePence: oldAvg,
            realizedPnlPence: oldRealized + realizedPnlDeltaPence,
          };
  } else {
    // Flip across zero: split internally into closing (oldShares -> 0) then opening (0 -> newShares)
    flippedAcrossZero = true;
    const closedQty = Math.abs(oldShares);
    realizedPnlDeltaPence =
      oldShares > 0
        ? closedQty * (pricePence - oldAvg)
        : closedQty * (oldAvg - pricePence);

    nextPosition = {
      shares: newShares,
      avgEntryPricePence: pricePence,
      realizedPnlPence: 0,
    };
  }

  const notionalPence = Math.abs(deltaShares) * pricePence;
  const commissionPence =
    pack.mechanics.commissionBps > 0
      ? roundPence((notionalPence * pack.mechanics.commissionBps) / 10_000)
      : 0;

  // Buying (deltaShares > 0) spends cash; selling/shorting (deltaShares < 0) credits cash.
  const nextCashPence = state.cashPence - deltaShares * pricePence - commissionPence;
  const nextPositions = setPosition(state.positions, ticker, nextPosition);

  const nextState: PortfolioState = {
    ...state,
    cashPence: nextCashPence,
    positions: nextPositions,
  };

  if (!isRiskReducing) {
    const postEquity = equityPence(nextState);
    if (postEquity <= 0) {
      return {
        ok: false,
        code: 'INSOLVENT',
        reason: 'Trade would leave fund equity at or below zero.',
      };
    }

    const postGmv = gmvPence(nextState);
    const ruleImRequired = roundPence(
      (pack.rules.initialMarginPct / 100) * postGmv,
    );
    const effectiveImRequired = initialMarginRequiredPence(nextState, pack);

    if (postEquity < ruleImRequired) {
      return {
        ok: false,
        code: 'INSUFFICIENT_MARGIN',
        reason: `Post-trade equity (${formatCurrencyPence(postEquity, pack.rules.currencySymbol)}) is below required initial margin (${formatCurrencyPence(ruleImRequired, pack.rules.currencySymbol)}).`,
      };
    }

    const maxAllowedGmvPence = Math.floor(
      postEquity * pack.mechanics.maxLeverage + 1e-6,
    );
    if (postGmv > maxAllowedGmvPence || postEquity < effectiveImRequired) {
      return {
        ok: false,
        code: 'LEVERAGE_EXCEEDED',
        reason: `Post-trade gross exposure (${formatCurrencyPence(postGmv, pack.rules.currencySymbol)}) exceeds max leverage (${pack.mechanics.maxLeverage}x) on equity (${formatCurrencyPence(postEquity, pack.rules.currencySymbol)}).`,
      };
    }
  }

  return {
    ok: true,
    state: nextState,
    fill: {
      ticker,
      deltaShares,
      pricePence,
      notionalPence,
      commissionPence,
      realizedPnlDeltaPence,
      flippedAcrossZero,
    },
  };
}

/**
 * Pure What-If trade preview wrapper returning before/after portfolio metrics.
 */
export function previewTrade(
  state: PortfolioState,
  pack: ScenarioPack,
  request: TradeRequest,
): TradePreview {
  const before = buildMetricsSnapshot(state, pack, request.ticker);
  const result = executeTrade(state, pack, request);

  if (!result.ok) {
    return {
      ok: false,
      code: result.code,
      reason: result.reason,
      before,
    };
  }

  const after = buildMetricsSnapshot(result.state, pack, request.ticker);
  return {
    ok: true,
    fill: result.fill,
    before,
    after,
    nextState: result.state,
  };
}

/**
 * Settles weekly carry costs (margin interest on cashDebit, short borrow fees)
 * and weekly dividends (longs receive cash, shorts pay cash).
 */
export function settleWeeklyCarry(
  state: PortfolioState,
  pack: ScenarioPack,
  dividendsPenceByTicker: Readonly<Record<string, number>>,
): WeeklyCarrySettlement {
  const carryEstimate = estimateWeeklyCarry(state, pack);
  const byTicker: Record<string, TickerCarrySettlement> = {};

  let dividendsReceivedPence = 0;
  let dividendsPaidPence = 0;

  for (const [ticker, pos] of Object.entries(state.positions)) {
    const borrowFeePence = carryEstimate.byTicker[ticker]?.borrowFeePence ?? 0;

    let dividendCashDeltaPence = 0;
    if (pack.mechanics.enableDividends) {
      const divPerSharePence = dividendsPenceByTicker[ticker] ?? 0;
      if (divPerSharePence < 0 || !Number.isInteger(divPerSharePence)) {
        throw new RangeError(
          `Dividend for "${ticker}" must be a non-negative integer in pence (received ${divPerSharePence})`,
        );
      }
      if (divPerSharePence > 0) {
        if (pos.shares > 0) {
          const received = pos.shares * divPerSharePence;
          dividendsReceivedPence += received;
          dividendCashDeltaPence = received;
        } else if (pos.shares < 0) {
          const paid = Math.abs(pos.shares) * divPerSharePence;
          dividendsPaidPence += paid;
          dividendCashDeltaPence = -paid;
        }
      }
    }

    if (borrowFeePence > 0 || dividendCashDeltaPence !== 0) {
      byTicker[ticker] = {
        borrowFeePence,
        dividendCashDeltaPence,
      };
    }
  }

  const netCashDeltaPence =
    dividendsReceivedPence -
    dividendsPaidPence -
    carryEstimate.marginInterestPence -
    carryEstimate.borrowFeesPence;

  const nextState: PortfolioState = {
    ...state,
    cashPence: state.cashPence + netCashDeltaPence,
  };

  return {
    state: nextState,
    marginInterestPence: carryEstimate.marginInterestPence,
    borrowFeesPence: carryEstimate.borrowFeesPence,
    dividendsReceivedPence,
    dividendsPaidPence,
    netCashDeltaPence,
    byTicker,
  };
}

interface LiquidationCandidate {
  readonly ticker: string;
  readonly position: Position;
  readonly side: 'short' | 'long';
  readonly marketPricePence: number;
  readonly grossExposurePence: number;
  readonly unrealizedLossPence: number;
  readonly borrowRateAprPct: number;
}

function rankLiquidationCandidates(
  state: PortfolioState,
): LiquidationCandidate[] {
  const candidates: LiquidationCandidate[] = [];

  for (const [ticker, position] of Object.entries(state.positions)) {
    if (position.shares === 0) {
      continue;
    }
    const marketPricePence = state.pricesPence[ticker];
    if (marketPricePence === undefined || marketPricePence <= 0) {
      throw new Error(`Invalid market price for ticker "${ticker}" during liquidation`);
    }
    const absShares = Math.abs(position.shares);
    const side = position.shares < 0 ? 'short' : 'long';
    const grossExposurePence = absShares * marketPricePence;
    const unrealizedLossPence =
      side === 'short'
        ? absShares * (marketPricePence - position.avgEntryPricePence)
        : absShares * (position.avgEntryPricePence - marketPricePence);

    candidates.push({
      ticker,
      position,
      side,
      marketPricePence,
      grossExposurePence,
      unrealizedLossPence,
      borrowRateAprPct: state.borrowRatesAprPct[ticker] ?? 0,
    });
  }

  candidates.sort((a, b) => {
    // 1. Short positions first
    if (a.side !== b.side) {
      return a.side === 'short' ? -1 : 1;
    }
    if (a.side === 'short') {
      // Highest unrealized loss first
      if (b.unrealizedLossPence !== a.unrealizedLossPence) {
        return b.unrealizedLossPence - a.unrealizedLossPence;
      }
      // Tie-breaker: highest borrow rate
      if (b.borrowRateAprPct !== a.borrowRateAprPct) {
        return b.borrowRateAprPct - a.borrowRateAprPct;
      }
      // Secondary tie-breaker: largest gross exposure
      if (b.grossExposurePence !== a.grossExposurePence) {
        return b.grossExposurePence - a.grossExposurePence;
      }
    } else {
      // Longs: largest gross exposure first
      if (b.grossExposurePence !== a.grossExposurePence) {
        return b.grossExposurePence - a.grossExposurePence;
      }
    }
    // Deterministic code-unit tie-breaker
    return a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0;
  });

  return candidates;
}

function targetMarginForGmv(gmv: number, pack: ScenarioPack): number {
  if (gmv === 0) {
    return 0;
  }
  const targetPct =
    pack.rules.maintenanceMarginPct +
    pack.mechanics.liquidationTargetBufferPct;
  return roundPence((targetPct / 100) * gmv);
}

/**
 * Checks maintenance margin and performs deterministic partial forced liquidation
 * with penalty slippage if equity is below maintenance margin.
 */
export function checkAndLiquidate(
  state: PortfolioState,
  pack: ScenarioPack,
): LiquidationResult {
  const initialEquity = equityPence(state);
  if (initialEquity <= 0) {
    return {
      status: 'insolvent',
      state,
      autopsy: [],
      initialEquityPence: initialEquity,
      finalEquityPence: initialEquity,
      totalSlippageCostPence: 0,
    };
  }

  const mmRequired = maintenanceMarginRequiredPence(state, pack);
  if (initialEquity >= mmRequired) {
    return {
      status: 'ok',
      state,
      autopsy: [],
      initialEquityPence: initialEquity,
      finalEquityPence: initialEquity,
      totalSlippageCostPence: 0,
    };
  }

  const targetRate =
    (pack.rules.maintenanceMarginPct +
      pack.mechanics.liquidationTargetBufferPct) /
    100;
  const slipRate = pack.mechanics.liquidationSlippagePct / 100;

  let currentState = state;
  const autopsy: LiquidationAutopsyRecord[] = [];
  let totalSlippageCostPence = 0;

  const ranked = rankLiquidationCandidates(currentState);

  for (const candidate of ranked) {
    const currentEquity = equityPence(currentState);
    const currentGmv = gmvPence(currentState);

    if (currentEquity <= 0) {
      return {
        status: 'insolvent',
        state: currentState,
        autopsy,
        initialEquityPence: initialEquity,
        finalEquityPence: currentEquity,
        totalSlippageCostPence,
      };
    }

    if (currentEquity >= targetMarginForGmv(currentGmv, pack)) {
      break;
    }

    const pos = currentState.positions[candidate.ticker];
    if (!pos || pos.shares === 0) {
      continue;
    }

    const maxShares = Math.abs(pos.shares);
    const marketPricePence = candidate.marketPricePence;

    const fillPricePence =
      candidate.side === 'short'
        ? roundPence(marketPricePence * (1 + slipRate))
        : Math.max(0, roundPence(marketPricePence * (1 - slipRate)));

    const slippagePerShare =
      candidate.side === 'short'
        ? fillPricePence - marketPricePence
        : marketPricePence - fillPricePence;

    const deficit = targetRate * currentGmv - currentEquity;
    const gainPerShare = targetRate * marketPricePence - slippagePerShare;

    let sharesToClose: number;
    if (gainPerShare <= 0) {
      // Slippage exceeds margin relief per share; close whole position to eliminate exposure.
      sharesToClose = maxShares;
    } else {
      sharesToClose = Math.min(
        maxShares,
        Math.max(1, Math.ceil(deficit / gainPerShare)),
      );

      // Fine-tune by +/- 1 share for integer rounding of targetMarginForGmv.
      while (sharesToClose > 1) {
        const testShares = sharesToClose - 1;
        const testEquity = currentEquity - testShares * slippagePerShare;
        const testGmv = currentGmv - testShares * marketPricePence;
        if (testEquity >= targetMarginForGmv(testGmv, pack)) {
          sharesToClose = testShares;
        } else {
          break;
        }
      }

      while (sharesToClose < maxShares) {
        const testEquity = currentEquity - sharesToClose * slippagePerShare;
        const testGmv = currentGmv - sharesToClose * marketPricePence;
        if (
          testEquity <= 0 ||
          testEquity >= targetMarginForGmv(testGmv, pack)
        ) {
          break;
        }
        sharesToClose += 1;
      }
    }

    const slippageCostPence = sharesToClose * slippagePerShare;
    const realizedPnlPence =
      candidate.side === 'short'
        ? sharesToClose * (pos.avgEntryPricePence - fillPricePence)
        : sharesToClose * (fillPricePence - pos.avgEntryPricePence);

    // Covering a short spends cash at fillPricePence; selling a long receives cash at fillPricePence.
    const nextCashPence =
      candidate.side === 'short'
        ? currentState.cashPence - sharesToClose * fillPricePence
        : currentState.cashPence + sharesToClose * fillPricePence;

    const remainingShares =
      candidate.side === 'short'
        ? pos.shares + sharesToClose
        : pos.shares - sharesToClose;

    const nextPosition: Position | null =
      remainingShares === 0
        ? null
        : {
            shares: remainingShares,
            avgEntryPricePence: pos.avgEntryPricePence,
            realizedPnlPence: pos.realizedPnlPence + realizedPnlPence,
          };

    currentState = {
      ...currentState,
      cashPence: nextCashPence,
      positions: setPosition(
        currentState.positions,
        candidate.ticker,
        nextPosition,
      ),
    };

    totalSlippageCostPence += slippageCostPence;
    autopsy.push({
      ticker: candidate.ticker,
      side: candidate.side,
      sharesClosed: sharesToClose,
      marketPricePence,
      fillPricePence,
      slippageCostPence,
      realizedPnlPence,
      reason:
        candidate.side === 'short'
          ? 'Forced short cover to restore maintenance margin buffer'
          : 'Forced long liquidation to restore maintenance margin buffer',
    });

    if (equityPence(currentState) <= 0) {
      return {
        status: 'insolvent',
        state: currentState,
        autopsy,
        initialEquityPence: initialEquity,
        finalEquityPence: equityPence(currentState),
        totalSlippageCostPence,
      };
    }
  }

  const finalEquity = equityPence(currentState);
  return {
    status: finalEquity <= 0 ? 'insolvent' : 'liquidated',
    state: currentState,
    autopsy,
    initialEquityPence: initialEquity,
    finalEquityPence: finalEquity,
    totalSlippageCostPence,
  };
}

/**
 * Applies an investor redemption by deducting `redemptionPct` of current fund equity
 * directly from `cashPence`. This intentionally increases cashDebit and/or pushes
 * equity below maintenance margin so the resulting state feeds straight into `checkAndLiquidate`.
 */
export function applyRedemption(
  state: PortfolioState,
  pack: ScenarioPack,
  redemptionPct: number,
): RedemptionResult {
  if (!Number.isFinite(redemptionPct) || redemptionPct < 0 || redemptionPct > 100) {
    throw new RangeError(
      `redemptionPct must be between 0 and 100 (received ${redemptionPct})`,
    );
  }

  if (!pack.mechanics.enableRedemptions || redemptionPct === 0) {
    return {
      state,
      redemptionPence: 0,
      applied: false,
    };
  }

  const equity = equityPence(state);
  if (equity <= 0) {
    return {
      state,
      redemptionPence: 0,
      applied: false,
    };
  }

  const redemptionPence = roundPence((equity * redemptionPct) / 100);
  if (redemptionPence <= 0) {
    return {
      state,
      redemptionPence: 0,
      applied: false,
    };
  }

  return {
    state: {
      ...state,
      cashPence: state.cashPence - redemptionPence,
    },
    redemptionPence,
    applied: true,
  };
}
