import type { PlayerProfile, StoredRun } from '../db/types';
import {
  cashDebitPence,
  equityPence,
  estimateWeeklyCarry,
  gmvPence,
  grossLeverage,
  initialMarginRequiredPence,
  lmvPence,
  maintenanceMarginRequiredPence,
  majorToPence,
  marginCushionPct,
  normalizeZero,
  previewTrade,
  roundPct2,
  singleStockLiquidationPrice,
  smvPence,
  type PortfolioMetricsSnapshot,
  type TradePreview,
  type TradeRejectionCode,
  type WeeklyCarryEstimate,
} from '../domain/accounting';
import {
  computeRunSummary,
  INITIAL_NAV_INDEX,
  type RunState,
  type RunSummary,
} from '../domain/engine';
import type { PendingCatalyst } from '../domain/market/types';
import type {
  CompanyArchetype,
  ScenarioPack,
  SqueezeRisk,
} from '../domain/schema/scenarioPack';
import {
  computePackStatuses,
  mergePackLists,
  type PackStatusEntry,
} from '../services/packRegistry';

export interface PortfolioMetricsViewModel {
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
  readonly weeklyCarry: WeeklyCarryEstimate;
  readonly navIndex: number;
  readonly navReturnPct: number;
  readonly aumChangePct: number;
}

export interface PositionCardViewModel {
  readonly ticker: string;
  readonly name: string;
  readonly sector: string;
  readonly side: 'long' | 'short';
  readonly shares: number;
  readonly absShares: number;
  readonly avgEntryPricePence: number;
  readonly currentPricePence: number;
  readonly marketValuePence: number;
  readonly unrealizedPnlPence: number;
  readonly unrealizedPnlPct: number;
  readonly realizedPnlPence: number;
  readonly borrowRateAprPct: number;
  readonly weeklyBorrowFeePence: number;
  readonly liquidationPricePence: number | null;
  readonly exDivNextWeek: boolean;
  readonly upcomingDividendPence: number;
  readonly pendingCatalysts: readonly PendingCatalyst[];
}

export interface MarketRowViewModel {
  readonly id: string;
  readonly ticker: string;
  readonly name: string;
  readonly sector: string;
  readonly archetype: CompanyArchetype;
  readonly summary: string;
  readonly currentPricePence: number;
  readonly previousPricePence: number;
  readonly weeklyReturnPct: number;
  readonly priceHistoryPence: readonly number[];
  readonly borrowRateAprPct: number;
  readonly squeezeRisk: SqueezeRisk;
  readonly positionShares: number;
  readonly exDivNextWeek: boolean;
  readonly upcomingDividendPence: number;
  readonly pendingCatalysts: readonly PendingCatalyst[];
}

export type TurnWarningCode =
  | 'LOW_MARGIN_CUSHION'
  | 'IMMINENT_CATALYST'
  | 'EX_DIV_SHORT_OBLIGATION';

export interface TurnWarning {
  readonly code: TurnWarningCode;
  readonly severity: 'danger' | 'caution';
  readonly ticker?: string;
  readonly title: string;
  readonly message: string;
}

export type TradePreviewRejectionCode = TradeRejectionCode | 'RUN_NOT_ACTIVE';

export type TradePreviewViewModel =
  | (Extract<TradePreview, { readonly ok: true }> & {
      readonly exDivThisTurn: boolean;
      readonly upcomingDividendCashFlowPence: number;
      readonly upcomingDividendCashFlowDeltaPence: number;
    })
  | {
      readonly ok: false;
      readonly code: TradePreviewRejectionCode;
      readonly reason: string;
      readonly before: PortfolioMetricsSnapshot;
      readonly exDivThisTurn: boolean;
      readonly upcomingDividendCashFlowPence: number;
      readonly upcomingDividendCashFlowDeltaPence: number;
    };

export function selectPortfolioMetrics(
  run: RunState,
  pack: ScenarioPack,
): PortfolioMetricsViewModel {
  const equity = equityPence(run.portfolio);
  const startAum = majorToPence(pack.rules.startingCash);

  return {
    equityPence: equity,
    cashPence: run.portfolio.cashPence,
    cashDebitPence: cashDebitPence(run.portfolio),
    lmvPence: lmvPence(run.portfolio),
    smvPence: smvPence(run.portfolio),
    gmvPence: gmvPence(run.portfolio),
    initialMarginRequiredPence: initialMarginRequiredPence(run.portfolio, pack),
    maintenanceMarginRequiredPence: maintenanceMarginRequiredPence(
      run.portfolio,
      pack,
    ),
    marginCushionPct: marginCushionPct(run.portfolio, pack),
    grossLeverage: grossLeverage(run.portfolio),
    weeklyCarry: estimateWeeklyCarry(run.portfolio, pack),
    navIndex: roundPct2(run.navIndex),
    navReturnPct: roundPct2(
      ((run.navIndex - INITIAL_NAV_INDEX) / INITIAL_NAV_INDEX) * 100,
    ),
    aumChangePct:
      startAum > 0 ? roundPct2(((equity - startAum) / startAum) * 100) : 0,
  };
}

export function selectPositionCards(
  run: RunState,
  pack: ScenarioPack,
): readonly PositionCardViewModel[] {
  const companyByTicker = new Map(pack.companies.map((c) => [c.ticker, c]));
  const carry = estimateWeeklyCarry(run.portfolio, pack);
  const cards: PositionCardViewModel[] = [];

  for (const [ticker, pos] of Object.entries(run.portfolio.positions)) {
    if (pos.shares === 0) continue;
    const company = companyByTicker.get(ticker);
    const currentPricePence = run.portfolio.pricesPence[ticker] ?? 0;
    const absShares = Math.abs(pos.shares);
    const side = pos.shares > 0 ? 'long' : 'short';
    const marketValuePence = absShares * currentPricePence;
    const costBasisPence = absShares * pos.avgEntryPricePence;
    const unrealizedPnlPence =
      side === 'long'
        ? absShares * (currentPricePence - pos.avgEntryPricePence)
        : absShares * (pos.avgEntryPricePence - currentPricePence);
    const unrealizedPnlPct =
      costBasisPence > 0
        ? roundPct2((unrealizedPnlPence / costBasisPence) * 100)
        : 0;
    const divInfo = run.dividendSchedule[ticker];
    const pending = run.pendingCatalysts.filter((c) => c.ticker === ticker);

    cards.push({
      ticker,
      name: company?.name ?? ticker,
      sector: company?.sector ?? 'Equity',
      side,
      shares: pos.shares,
      absShares,
      avgEntryPricePence: pos.avgEntryPricePence,
      currentPricePence,
      marketValuePence,
      unrealizedPnlPence,
      unrealizedPnlPct,
      realizedPnlPence: pos.realizedPnlPence,
      borrowRateAprPct: run.portfolio.borrowRatesAprPct[ticker] ?? 0,
      weeklyBorrowFeePence: carry.byTicker[ticker]?.borrowFeePence ?? 0,
      liquidationPricePence: singleStockLiquidationPrice(
        run.portfolio,
        pack,
        ticker,
      ),
      exDivNextWeek: divInfo?.exDivNextWeek ?? false,
      upcomingDividendPence: divInfo?.upcomingDividendPence ?? 0,
      pendingCatalysts: pending,
    });
  }

  // Shorts first (highest gross exposure), then longs (highest gross exposure)
  cards.sort((a, b) => {
    if (a.side !== b.side) {
      return a.side === 'short' ? -1 : 1;
    }
    if (b.marketValuePence !== a.marketValuePence) {
      return b.marketValuePence - a.marketValuePence;
    }
    return a.ticker.localeCompare(b.ticker);
  });

  return cards;
}

export function selectMarketRows(
  run: RunState,
  pack: ScenarioPack,
): readonly MarketRowViewModel[] {
  return pack.companies.map((company) => {
    const history = run.priceHistoryPence[company.ticker] ?? [];
    const currentPricePence =
      run.portfolio.pricesPence[company.ticker] ??
      majorToPence(company.initialPrice);
    const previousPricePence =
      history.length >= 2 ? history[history.length - 2]! : currentPricePence;
    const weeklyReturnPct =
      previousPricePence > 0
        ? roundPct2(
            ((currentPricePence - previousPricePence) / previousPricePence) *
              100,
          )
        : 0;
    const divInfo = run.dividendSchedule[company.ticker];
    const pending = run.pendingCatalysts.filter(
      (c) => c.ticker === company.ticker,
    );

    return {
      id: company.id,
      ticker: company.ticker,
      name: company.name,
      sector: company.sector,
      archetype: company.archetype,
      summary: company.summary,
      currentPricePence,
      previousPricePence,
      weeklyReturnPct,
      priceHistoryPence: history,
      borrowRateAprPct:
        run.portfolio.borrowRatesAprPct[company.ticker] ??
        company.baseBorrowRatePct,
      squeezeRisk: company.squeezeRisk,
      positionShares: run.portfolio.positions[company.ticker]?.shares ?? 0,
      exDivNextWeek: divInfo?.exDivNextWeek ?? false,
      upcomingDividendPence: divInfo?.upcomingDividendPence ?? 0,
      pendingCatalysts: pending,
    };
  });
}

export function selectTradePreview(
  run: RunState,
  pack: ScenarioPack,
  ticker: string,
  deltaShares: number,
): TradePreviewViewModel {
  if (run.status !== 'active') {
    const baseline = previewTrade(run.portfolio, pack, {
      ticker,
      deltaShares: 0,
    });
    return {
      ok: false,
      code: 'RUN_NOT_ACTIVE',
      reason: `Cannot trade while run status is "${run.status}".`,
      before: baseline.before,
      exDivThisTurn: false,
      upcomingDividendCashFlowPence: 0,
      upcomingDividendCashFlowDeltaPence: 0,
    };
  }

  const divInfo = run.dividendSchedule[ticker];
  const exDivThisTurn =
    pack.mechanics.enableDividends &&
    Boolean(divInfo?.exDivNextWeek) &&
    (divInfo?.upcomingDividendPence ?? 0) > 0;
  const divPerSharePence = exDivThisTurn
    ? (divInfo?.upcomingDividendPence ?? 0)
    : 0;

  const preview = previewTrade(run.portfolio, pack, { ticker, deltaShares });
  if (!preview.ok) {
    const currentShares = run.portfolio.positions[ticker]?.shares ?? 0;
    return {
      ...preview,
      exDivThisTurn,
      upcomingDividendCashFlowPence: normalizeZero(
        currentShares * divPerSharePence,
      ),
      upcomingDividendCashFlowDeltaPence: 0,
    };
  }

  const postShares = preview.nextState.positions[ticker]?.shares ?? 0;
  return {
    ...preview,
    exDivThisTurn,
    upcomingDividendCashFlowPence: normalizeZero(postShares * divPerSharePence),
    upcomingDividendCashFlowDeltaPence: normalizeZero(
      deltaShares * divPerSharePence,
    ),
  };
}

export function selectCurrentSummary(
  run: RunState,
  pack: ScenarioPack,
): RunSummary {
  return computeRunSummary(run, pack);
}

export function selectPackListItems(
  bundledPacks: readonly ScenarioPack[],
  customPacks: readonly ScenarioPack[],
  profile: PlayerProfile,
  activeRuns: readonly StoredRun[],
): readonly PackStatusEntry[] {
  const merged = mergePackLists(bundledPacks, customPacks);
  const bundledIds = new Set(bundledPacks.map((p) => p.packId));
  return computePackStatuses(merged, profile, activeRuns, bundledIds);
}

/**
 * Surfaces actionable Risk Officer turn warnings before advancing the week:
 * - Low margin cushion (< 10%)
 * - Imminent catalysts firing on the upcoming turn resolution
 * - Ex-dividend short obligations settling on the upcoming turn
 */
export function selectTurnWarnings(
  run: RunState,
  pack: ScenarioPack,
): readonly TurnWarning[] {
  if (run.status !== 'active') {
    return [];
  }

  const warnings: TurnWarning[] = [];

  // 1. Low margin cushion (< 10%)
  const cushion = marginCushionPct(run.portfolio, pack);
  if (cushion !== null && cushion < 10) {
    warnings.push({
      code: 'LOW_MARGIN_CUSHION',
      severity: cushion < 5 ? 'danger' : 'caution',
      title: 'Low Margin Cushion',
      message: `Margin cushion is ${roundPct2(cushion)}%. An adverse weekly move could trigger forced partial liquidation.`,
    });
  }

  // 2. Imminent catalysts firing on this week's turn resolution
  for (const cat of run.pendingCatalysts) {
    if (cat.fireWeek !== run.week) {
      continue;
    }
    const pos = run.portfolio.positions[cat.ticker];
    const isShortSqueezeRisk = cat.isSqueeze && pos !== undefined && pos.shares < 0;
    warnings.push({
      code: 'IMMINENT_CATALYST',
      severity: isShortSqueezeRisk ? 'danger' : 'caution',
      ticker: cat.ticker,
      title: cat.isSqueeze
        ? `Imminent Squeeze Alert: ${cat.ticker}`
        : `Imminent Catalyst: ${cat.ticker}`,
      message: cat.previewReport,
    });
  }

  // 3. Ex-dividend short obligations
  if (pack.mechanics.enableDividends) {
    for (const [ticker, pos] of Object.entries(run.portfolio.positions)) {
      if (pos.shares >= 0) continue;
      const divInfo = run.dividendSchedule[ticker];
      if (!divInfo || !divInfo.exDivNextWeek || divInfo.upcomingDividendPence <= 0) {
        continue;
      }
      const totalOutflowPence =
        Math.abs(pos.shares) * divInfo.upcomingDividendPence;
      const pounds = (totalOutflowPence / 100).toFixed(2);
      warnings.push({
        code: 'EX_DIV_SHORT_OBLIGATION',
        severity: 'caution',
        ticker,
        title: `Short Ex-Dividend Obligation: ${ticker}`,
        message: `Holding ${Math.abs(pos.shares)} short shares through ex-div will deduct ${pack.rules.currencySymbol}${pounds} from cash.`,
      });
    }
  }

  return warnings;
}
