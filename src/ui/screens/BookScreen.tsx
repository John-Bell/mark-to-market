import type { ScenarioPack } from '../../domain/schema/scenarioPack';
import type {
  PortfolioMetricsViewModel,
  PositionCardViewModel,
} from '../../store/selectors';
import {
  formatLeverage,
  formatMoney,
  formatMoneyCompact,
  formatPercent,
  formatShares,
  getBorrowRateTrendMeta,
  getMoneyChangeDirection,
} from '../format';
import { ChevronDownIcon, CloseIcon, WarningIcon } from '../components/Icons';
import { TermButton } from '../components/TermButton';
import type { GlossaryTermId } from '../glossary';

interface BookScreenProps {
  readonly metrics: PortfolioMetricsViewModel;
  readonly positions: readonly PositionCardViewModel[];
  readonly pack: ScenarioPack;
  readonly onSelectTicker: (ticker: string) => void;
  readonly onGoToMarket: () => void;
  readonly onInspectTerm?: (termId: GlossaryTermId) => void;
  readonly showShortLedgerNudge?: boolean;
  readonly onDismissShortLedgerNudge?: () => void;
}

export function BookScreen({
  metrics,
  positions,
  pack,
  onSelectTicker,
  onGoToMarket,
  onInspectTerm,
  showShortLedgerNudge = false,
  onDismissShortLedgerNudge,
}: BookScreenProps) {
  const sym = pack.rules.currencySymbol;
  const carryActive =
    pack.mechanics.enableBorrowFees || pack.mechanics.marginInterestAprPct > 0;
  const carryCost = metrics.weeklyCarry.totalCarryCostPence;

  return (
    <main className="flex-1 px-page-margin pt-gutter-lg pb-tabbar-safe flex flex-col gap-gutter-lg">
      {/* Compact 3-Stat Strip */}
      <section
        aria-label="Book Summary"
        className="grid grid-cols-3 gap-gutter-sm bg-surface border border-outline rounded-md p-gutter-md"
      >
        <div className="flex flex-col items-start gap-gutter-xs min-w-0">
          <TermButton
            termId="gross-exposure"
            onInspectTerm={onInspectTerm}
            className="font-sans text-label-sm text-on-surface-variant"
          >
            Gross Exposure
          </TermButton>
          <span className="font-mono text-mono-md text-on-surface tabular-nums truncate w-full">
            {formatMoneyCompact(metrics.gmvPence, sym)} (
            {formatLeverage(metrics.grossLeverage)})
          </span>
        </div>

        <div className="flex flex-col items-start gap-gutter-xs border-x border-outline px-gutter-sm min-w-0">
          <TermButton
            termId="weekly-carry"
            onInspectTerm={onInspectTerm}
            className="font-sans text-label-sm text-on-surface-variant"
          >
            Weekly Carry
          </TermButton>
          <span
            className={`font-mono text-mono-md tabular-nums truncate w-full ${
              !carryActive
                ? 'text-on-surface-muted'
                : carryCost > 0
                  ? 'text-danger'
                  : 'text-on-surface'
            }`}
          >
            {!carryActive
              ? 'None'
              : carryCost > 0
                ? formatMoney(-carryCost, sym, { decimals: 0 })
                : formatMoney(0, sym, { decimals: 0 })}
          </span>
        </div>

        <div className="flex flex-col items-end gap-gutter-xs text-right min-w-0">
          <TermButton
            termId="cash-debit"
            onInspectTerm={onInspectTerm}
            className="font-sans text-label-sm text-on-surface-variant"
          >
            Cash Debit
          </TermButton>
          <span className="font-mono text-mono-md text-on-surface tabular-nums truncate w-full">
            {formatMoneyCompact(metrics.cashDebitPence, sym)}
          </span>
        </div>
      </section>

      {/* One-time Risk Officer Note explaining Single-Ledger Short Cash */}
      {showShortLedgerNudge && (
        <div
          role="note"
          data-testid="short-ledger-nudge"
          className="bg-caution-container border border-caution/40 rounded-md p-gutter-md flex items-start justify-between gap-gutter-sm"
        >
          <div className="flex items-start gap-gutter-sm min-w-0">
            <WarningIcon size={18} className="text-caution shrink-0 mt-0.5" />
            <p className="font-body text-body-sm text-on-caution-container leading-relaxed">
              Short sale proceeds sit inside Ledger Cash, so Cash can appear higher than Net Equity. Your true fund value is Net Equity (Cash + Longs − Shorts).
            </p>
          </div>
          {onDismissShortLedgerNudge && (
            <button
              type="button"
              aria-label="Dismiss short ledger note"
              onClick={onDismissShortLedgerNudge}
              className="min-w-[44px] min-h-[44px] -my-2 -mr-2 inline-flex items-center justify-center text-on-caution-container/80 hover:text-on-caution-container shrink-0"
            >
              <CloseIcon size={16} />
            </button>
          )}
        </div>
      )}

      {/* Open Positions */}
      <section aria-label="Open Positions" className="flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between gap-gutter-sm">
          <h1 className="font-sans text-title-md font-semibold text-on-background">
            Open Positions ({positions.length})
          </h1>
          {positions.length > 0 && (() => {
            const netPnlDir = getMoneyChangeDirection(
              metrics.netUnrealizedPnlPence,
            );
            const netPnlToneClass =
              netPnlDir === 'positive'
                ? 'text-profit'
                : netPnlDir === 'negative'
                  ? 'text-danger'
                  : 'text-on-surface-muted';
            return (
              <span
                className={`font-mono text-mono-sm tabular-nums ${netPnlToneClass}`}
              >
                Net P&amp;L{' '}
                {formatMoney(metrics.netUnrealizedPnlPence, sym, {
                  decimals: 0,
                  signed: netPnlDir !== 'flat',
                })}
              </span>
            );
          })()}
        </div>

        {positions.length === 0 ? (
          <div className="bg-surface border border-outline rounded-md p-gutter-xl flex flex-col items-center text-center gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-sans text-headline-md font-semibold text-on-surface">
                Book is Flat
              </h2>
              <p className="font-body text-body-md text-on-surface-variant max-w-xs">
                All capital sits in cash with zero market exposure. Review the Market tape to size your first position.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToMarket}
              className="inline-flex items-center justify-center min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold hover:opacity-90"
            >
              Browse Market →
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-gutter-md">
            {positions.map((pos) => {
              const isShort = pos.side === 'short';
              const pnlDir = getMoneyChangeDirection(pos.unrealizedPnlPence);
              const pnlToneClass =
                pnlDir === 'positive'
                  ? 'text-profit'
                  : pnlDir === 'negative'
                    ? 'text-danger'
                    : 'text-on-surface-muted';
              const isHtb = pos.borrowRateAprPct >= 15;
              const borrowTrend =
                isShort &&
                pack.uiUnlocks.showBorrowBadges &&
                pack.mechanics.enableBorrowFees
                  ? getBorrowRateTrendMeta(pos.borrowRateDeltaAprPct)
                  : null;
              const showBorrow =
                isShort &&
                pack.uiUnlocks.showBorrowBadges &&
                pack.mechanics.enableBorrowFees &&
                (isHtb || borrowTrend?.direction === 'up');
              const showSqueezeRisk =
                isShort &&
                pack.mechanics.enableSqueezes &&
                (pos.squeezeRisk === 'high' ||
                  pos.pendingCatalysts.some((c) => c.isSqueeze));
              const showExDiv =
                pack.mechanics.enableDividends &&
                pos.exDivNextWeek &&
                pos.upcomingDividendPence > 0;
              const primaryCatalyst = pos.pendingCatalysts[0];

              return (
                <button
                  key={pos.ticker}
                  type="button"
                  onClick={() => onSelectTicker(pos.ticker)}
                  data-position-side={pos.side}
                  className={`w-full text-left bg-surface border border-outline border-l-4 ${
                    isShort ? 'border-l-short' : 'border-l-long'
                  } rounded-md p-gutter-lg flex flex-col gap-gutter-sm hover:border-outline-variant transition-colors duration-100 ease-out`}
                >
                  <header className="flex items-start justify-between gap-gutter-sm">
                    <div className="flex flex-col gap-gutter-xs min-w-0 flex-1">
                      <div className="flex items-center gap-gutter-sm min-w-0">
                        <span
                          className={`px-gutter-sm py-gutter-xs rounded-sm font-sans text-label-sm font-semibold shrink-0 ${
                            isShort
                              ? 'bg-short-container text-on-short-container'
                              : 'bg-long-container text-on-long-container'
                          }`}
                        >
                          {isShort ? 'SHORT' : 'LONG'}
                        </span>
                        <span className="font-mono text-mono-md font-semibold text-on-surface shrink-0">
                          {pos.ticker}
                        </span>
                        <span className="font-sans text-title-md text-on-surface-variant truncate">
                          {pos.name}
                        </span>
                      </div>

                      <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                        Gross {formatMoneyCompact(pos.marketValuePence, sym)} ·{' '}
                        {formatShares(pos.absShares)} sh @{' '}
                        {formatMoney(pos.currentPricePence, sym, {
                          decimals: 2,
                        })}
                      </span>
                    </div>

                    <div
                      className={`font-mono text-mono-md tabular-nums text-right shrink-0 ${pnlToneClass}`}
                    >
                      <div>
                        {formatMoney(pos.unrealizedPnlPence, sym, {
                          decimals: 0,
                          signed: pnlDir !== 'flat',
                        })}
                      </div>
                      <div className="text-mono-sm">
                        ({formatPercent(pos.unrealizedPnlPct, { signed: true })})
                      </div>
                    </div>
                  </header>

                  {(showBorrow || showSqueezeRisk || showExDiv || primaryCatalyst) && (
                    <div className="flex flex-wrap items-center gap-gutter-xs">
                      {showBorrow && (
                        <span
                          className={`inline-flex items-center gap-1 px-gutter-sm py-gutter-xs rounded-sm font-sans text-label-sm font-semibold tabular-nums ${
                            isHtb
                              ? 'bg-caution-container text-on-caution-container'
                              : 'bg-surface-elevated text-on-surface-variant'
                          }`}
                        >
                          <span>
                            {isHtb
                              ? `HTB ${pos.borrowRateAprPct.toFixed(0)}%`
                              : `GC · ${pos.borrowRateAprPct.toFixed(0)}%`}
                          </span>
                          {borrowTrend && (
                            <span
                              data-testid={`book-borrow-trend-${pos.ticker}`}
                              aria-label={borrowTrend.ariaLabel}
                              className={
                                borrowTrend.direction === 'up'
                                  ? borrowTrend.isSharpSpike
                                    ? 'text-on-danger-container font-bold'
                                    : isHtb
                                      ? 'font-bold'
                                      : 'text-caution font-bold'
                                  : 'opacity-75'
                              }
                            >
                              {borrowTrend.label}
                            </span>
                          )}
                        </span>
                      )}
                      {showSqueezeRisk && (
                        <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm border border-danger text-danger bg-danger-container font-sans text-label-sm font-semibold">
                          Squeeze Risk
                        </span>
                      )}
                      {showExDiv && (
                        <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-surface-elevated border border-outline text-on-surface-variant font-sans text-label-sm font-semibold">
                          Ex-Div This Turn
                        </span>
                      )}
                      {primaryCatalyst && (
                        <span
                          className={`inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm font-sans text-label-sm font-semibold tabular-nums ${
                            primaryCatalyst.isSqueeze
                              ? 'border border-danger/50 bg-danger-container text-on-danger-container'
                              : 'border border-caution/40 bg-caution-container text-on-caution-container'
                          }`}
                        >
                          {primaryCatalyst.isSqueeze
                            ? `Squeeze Risk · Wk ${primaryCatalyst.fireWeek}`
                            : `Event Pending · Wk ${primaryCatalyst.fireWeek}`}
                        </span>
                      )}
                    </div>
                  )}

                  {primaryCatalyst && (
                    <p
                      className={`font-body text-body-sm line-clamp-1 ${
                        primaryCatalyst.isSqueeze
                          ? 'text-danger'
                          : 'text-caution'
                      }`}
                    >
                      {primaryCatalyst.headline}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Collapsible Free Cash & Collateral Summary */}
      <section aria-label="Collateral Summary">
        <details className="bg-surface border border-outline rounded-md group">
          <summary className="flex items-center justify-between min-h-[44px] px-gutter-lg py-gutter-md cursor-pointer list-none">
            <span className="font-sans text-label-md font-semibold text-on-surface">
              Free Cash &amp; Collateral Summary
            </span>
            <ChevronDownIcon
              size={18}
              className="text-on-surface-variant group-open:rotate-180 transition-transform duration-100 ease-out"
            />
          </summary>

          <dl className="px-gutter-lg pb-gutter-lg pt-gutter-sm border-t border-outline grid grid-cols-2 gap-y-gutter-sm gap-x-gutter-sm">
            <dt className="font-body text-body-sm text-on-surface-variant">
              <TermButton termId="single-ledger-cash" onInspectTerm={onInspectTerm}>
                Ledger Cash
              </TermButton>
            </dt>
            <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums">
              {formatMoney(metrics.cashPence, sym, { decimals: 2 })}
            </dd>

            <dt className="font-body text-body-sm text-on-surface-variant">
              <TermButton termId="lmv-smv" onInspectTerm={onInspectTerm}>
                Long Market Value (LMV)
              </TermButton>
            </dt>
            <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums">
              {formatMoney(metrics.lmvPence, sym, { decimals: 2 })}
            </dd>

            <dt className="font-body text-body-sm text-on-surface-variant">
              <TermButton termId="lmv-smv" onInspectTerm={onInspectTerm}>
                Short Market Value (SMV)
              </TermButton>
            </dt>
            <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums">
              {formatMoney(metrics.smvPence, sym, { decimals: 2 })}
            </dd>

            <dt className="font-body text-body-sm text-on-surface-variant">
              <TermButton termId="cash-debit" onInspectTerm={onInspectTerm}>
                Cash Debit
              </TermButton>
            </dt>
            <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums">
              {formatMoney(metrics.cashDebitPence, sym, { decimals: 2 })}
            </dd>

            <dt className="font-body text-body-sm text-on-surface-variant">
              <TermButton termId="net-equity" onInspectTerm={onInspectTerm}>
                Net Equity
              </TermButton>
            </dt>
            <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums font-semibold">
              {formatMoney(metrics.equityPence, sym, { decimals: 2 })}
            </dd>

            <dt className="font-body text-body-sm text-on-surface-variant">
              <TermButton termId="initial-margin" onInspectTerm={onInspectTerm}>
                Initial Margin Req.
              </TermButton>
            </dt>
            <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums">
              {formatMoney(metrics.initialMarginRequiredPence, sym, {
                decimals: 2,
              })}
            </dd>

            <dt className="font-body text-body-sm text-on-surface-variant">
              <TermButton termId="maintenance-margin" onInspectTerm={onInspectTerm}>
                Maintenance Margin Req.
              </TermButton>
            </dt>
            <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums">
              {formatMoney(metrics.maintenanceMarginRequiredPence, sym, {
                decimals: 2,
              })}
            </dd>
          </dl>
        </details>
      </section>
    </main>
  );
}
