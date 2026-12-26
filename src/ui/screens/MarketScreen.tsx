import { useState } from 'react';
import type {
  MarketRegime,
  ScenarioPack,
} from '../../domain/schema/scenarioPack';
import type { MarketRowViewModel } from '../../store/selectors';
import {
  formatMoney,
  formatPercent,
  getBorrowRateTrendMeta,
  getPercentChangeDirection,
  getRegimeMeta,
} from '../format';
import { Sparkline } from '../components/Sparkline';
import { CloseIcon, InfoIcon, WarningIcon } from '../components/Icons';
import type { GlossaryTermId } from '../glossary';

type MarketFilter = 'all' | 'htb' | 'dividends' | 'events';

interface MarketScreenProps {
  readonly rows: readonly MarketRowViewModel[];
  readonly currentRegime: MarketRegime;
  readonly pack: ScenarioPack;
  readonly onSelectTicker: (ticker: string) => void;
  readonly onInspectTerm?: (termId: GlossaryTermId) => void;
  readonly showEventNudge?: boolean;
  readonly onDismissEventNudge?: () => void;
}

export function MarketScreen({
  rows,
  currentRegime,
  pack,
  onSelectTicker,
  onInspectTerm,
  showEventNudge = false,
  onDismissEventNudge,
}: MarketScreenProps) {
  const [filter, setFilter] = useState<MarketFilter>('all');
  const sym = pack.rules.currencySymbol;
  const regimeMeta = getRegimeMeta(currentRegime);

  const showHtbFilter =
    pack.mechanics.enableBorrowFees || pack.mechanics.enableSqueezes;
  const showDividendsFilter = pack.mechanics.enableDividends;
  const showEventsFilter = pack.catalystPool.length > 0;

  const activeFilter: MarketFilter =
    (filter === 'htb' && !showHtbFilter) ||
    (filter === 'dividends' && !showDividendsFilter) ||
    (filter === 'events' && !showEventsFilter)
      ? 'all'
      : filter;

  const matchesFilter = (row: MarketRowViewModel, target: MarketFilter): boolean => {
    switch (target) {
      case 'all':
        return true;
      case 'htb':
        return (
          (pack.mechanics.enableBorrowFees && row.borrowRateAprPct >= 15) ||
          (pack.mechanics.enableSqueezes &&
            (row.squeezeRisk === 'medium' || row.squeezeRisk === 'high'))
        );
      case 'dividends':
        return row.exDivNextWeek && row.upcomingDividendPence > 0;
      case 'events':
        return row.pendingCatalysts.length > 0;
    }
  };

  const htbCount = showHtbFilter
    ? rows.filter((row) => matchesFilter(row, 'htb')).length
    : 0;
  const dividendsCount = showDividendsFilter
    ? rows.filter((row) => matchesFilter(row, 'dividends')).length
    : 0;
  const eventsCount = showEventsFilter
    ? rows.filter((row) => matchesFilter(row, 'events')).length
    : 0;

  const filteredRows = rows.filter((row) => matchesFilter(row, activeFilter));

  const regimeContainerClass =
    regimeMeta.tone === 'caution'
      ? 'bg-caution-container border-caution/30 text-on-caution-container'
      : regimeMeta.tone === 'danger'
        ? 'bg-danger-container border-danger/30 text-on-danger-container'
        : regimeMeta.tone === 'long'
          ? 'bg-long-container border-long/30 text-on-long-container'
          : 'bg-surface border-outline text-on-surface-variant';

  const regimeDotClass =
    regimeMeta.tone === 'caution'
      ? 'bg-caution'
      : regimeMeta.tone === 'danger'
        ? 'bg-danger'
        : regimeMeta.tone === 'long'
          ? 'bg-long'
          : 'bg-on-surface-variant';

  return (
    <main className="flex-1 px-page-margin pt-gutter-lg pb-tabbar-safe flex flex-col gap-gutter-md">
      {/* Regime Banner Chip (tappable to explain Market Regimes) */}
      {pack.uiUnlocks.showRegimeBanner &&
        (onInspectTerm ? (
          <button
            type="button"
            onClick={() => onInspectTerm('market-regime')}
            aria-label={`Explain market regime: ${regimeMeta.label}`}
            className={`w-full text-left flex items-center justify-between gap-gutter-sm min-h-[44px] px-gutter-md py-gutter-sm rounded-md border transition-opacity duration-100 ease-out active:opacity-85 ${regimeContainerClass}`}
          >
            <div className="flex items-start gap-gutter-sm min-w-0">
              <span
                className={`w-2 h-2 mt-[4px] rounded-full shrink-0 ${regimeDotClass}`}
                aria-hidden="true"
              />
              <span className="font-sans text-label-sm font-semibold">
                REGIME: {regimeMeta.label} · {regimeMeta.hint}
              </span>
            </div>
            <InfoIcon size={15} className="opacity-80 shrink-0" />
          </button>
        ) : (
          <div
            className={`flex items-start gap-gutter-sm px-gutter-md py-gutter-sm rounded-md border ${regimeContainerClass}`}
          >
            <span
              className={`w-2 h-2 mt-[3px] rounded-full shrink-0 ${regimeDotClass}`}
              aria-hidden="true"
            />
            <span className="font-sans text-label-sm font-semibold">
              REGIME: {regimeMeta.label} · {regimeMeta.hint}
            </span>
          </div>
        ))}

      {/* Mechanic-Gated Filter Pills */}
      <div
        role="tablist"
        aria-label="Market filters"
        className="flex items-center gap-gutter-sm overflow-x-auto pb-gutter-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeFilter === 'all'}
          onClick={() => setFilter('all')}
          className={`min-h-[44px] px-gutter-md rounded-full font-sans text-label-sm font-semibold shrink-0 transition-colors duration-100 ease-out ${
            activeFilter === 'all'
              ? 'bg-primary text-on-primary'
              : 'bg-surface border border-outline text-on-surface-variant hover:text-on-surface'
          }`}
        >
          All ({rows.length})
        </button>

        {showHtbFilter && (
          <button
            type="button"
            role="tab"
            aria-selected={activeFilter === 'htb'}
            onClick={() => setFilter('htb')}
            className={`min-h-[44px] px-gutter-md rounded-full font-sans text-label-sm font-semibold shrink-0 transition-colors duration-100 ease-out ${
              activeFilter === 'htb'
                ? 'bg-primary text-on-primary'
                : 'bg-surface border border-outline text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {htbCount > 0 ? `HTB / Squeeze (${htbCount})` : 'HTB / Squeeze'}
          </button>
        )}

        {showDividendsFilter && (
          <button
            type="button"
            role="tab"
            aria-selected={activeFilter === 'dividends'}
            onClick={() => setFilter('dividends')}
            className={`min-h-[44px] px-gutter-md rounded-full font-sans text-label-sm font-semibold shrink-0 transition-colors duration-100 ease-out ${
              activeFilter === 'dividends'
                ? 'bg-primary text-on-primary'
                : 'bg-surface border border-outline text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {dividendsCount > 0 ? `Dividends (${dividendsCount})` : 'Dividends'}
          </button>
        )}

        {showEventsFilter && (
          <button
            type="button"
            role="tab"
            aria-selected={activeFilter === 'events'}
            onClick={() => setFilter('events')}
            className={`inline-flex items-center gap-1.5 min-h-[44px] px-gutter-md rounded-full font-sans text-label-sm font-semibold shrink-0 transition-colors duration-100 ease-out ${
              activeFilter === 'events'
                ? 'bg-primary text-on-primary'
                : 'bg-surface border border-outline text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {eventsCount > 0 && activeFilter !== 'events' && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-caution shrink-0"
                aria-hidden="true"
              />
            )}
            <span>{eventsCount > 0 ? `Events (${eventsCount})` : 'Events'}</span>
          </button>
        )}
      </div>

      {/* One-time Risk Officer Note explaining Event Pending telegraphed alerts */}
      {showEventNudge && (
        <div
          role="note"
          data-testid="event-pending-nudge"
          className="bg-caution-container border border-caution/40 rounded-md p-gutter-md flex items-start justify-between gap-gutter-sm"
        >
          <div className="flex items-start gap-gutter-sm min-w-0">
            <WarningIcon size={18} className="text-caution shrink-0 mt-0.5" />
            <p className="font-body text-body-sm text-on-caution-container leading-relaxed">
              Amber Event Pending alerts flag a catalyst firing soon. Tap a stock to check the event brief and position Long or Short before advancing.
            </p>
          </div>
          {onDismissEventNudge && (
            <button
              type="button"
              aria-label="Dismiss event alert note"
              onClick={onDismissEventNudge}
              className="min-w-[44px] min-h-[44px] -my-2 -mr-2 inline-flex items-center justify-center text-on-caution-container/80 hover:text-on-caution-container shrink-0"
            >
              <CloseIcon size={16} />
            </button>
          )}
        </div>
      )}

      {/* Curated Ticker Tape Stack */}
      <section aria-label="Curated Ticker Tape" className="flex flex-col gap-gutter-sm">
        {filteredRows.length === 0 ? (
          <div className="bg-surface border border-outline rounded-md p-gutter-xl text-center">
            <p className="font-body text-body-md text-on-surface-variant">
              No stocks match this filter for the current week.
            </p>
          </div>
        ) : (
          filteredRows.map((row) => {
            const hasPreview = row.pendingCatalysts.length > 0;
            const changeDir = getPercentChangeDirection(row.weeklyReturnPct);
            const changePillClass =
              changeDir === 'positive'
                ? 'bg-profit-container text-on-profit-container'
                : changeDir === 'negative'
                  ? 'bg-danger-container text-on-danger-container'
                  : 'bg-surface-elevated text-on-surface-muted';
            const heldSide =
              row.positionShares > 0
                ? 'long'
                : row.positionShares < 0
                  ? 'short'
                  : null;
            const showBorrow =
              pack.uiUnlocks.showBorrowBadges && pack.mechanics.enableBorrowFees;
            const isHtb = row.borrowRateAprPct >= 15;
            const borrowTrend = showBorrow
              ? getBorrowRateTrendMeta(row.borrowRateDeltaAprPct)
              : null;
            const showExDiv =
              pack.mechanics.enableDividends &&
              row.exDivNextWeek &&
              row.upcomingDividendPence > 0;
            const primaryEvent = row.pendingCatalysts[0];

            return (
              <button
                key={row.ticker}
                type="button"
                onClick={() => onSelectTicker(row.ticker)}
                className="w-full text-left bg-surface border border-outline rounded-md p-gutter-md flex flex-col gap-gutter-sm hover:border-outline-variant transition-colors duration-100 ease-out"
              >
                <div className="flex items-center justify-between gap-gutter-sm w-full">
                  <div className="flex flex-col gap-gutter-xs min-w-0 flex-1">
                    <div className="flex items-center gap-gutter-xs flex-wrap">
                      {hasPreview && (
                        <span
                          className="w-2.5 h-2.5 rounded-full bg-caution shrink-0"
                          role="status"
                          aria-label="Queued preview report"
                        />
                      )}
                      <span className="font-mono text-mono-md font-semibold text-on-surface shrink-0">
                        {row.ticker}
                      </span>
                      <span className="px-gutter-sm py-0.5 rounded-sm bg-surface-elevated text-on-surface-variant font-sans text-label-sm shrink-0">
                        {row.sector}
                      </span>
                      {heldSide && (
                        <span
                          className={`px-1.5 py-0.5 rounded-sm font-sans text-[11px] font-semibold shrink-0 ${
                            heldSide === 'short'
                              ? 'bg-short-container text-on-short-container'
                              : 'bg-long-container text-on-long-container'
                          }`}
                        >
                          {heldSide === 'short' ? 'SHORT' : 'LONG'}
                        </span>
                      )}
                    </div>

                    <span className="font-body text-body-sm text-on-surface-variant truncate">
                      {row.name}
                    </span>

                    {(showBorrow || showExDiv || primaryEvent) && (
                      <div className="flex flex-wrap items-center gap-gutter-xs pt-0.5">
                        {showBorrow && (
                          <span
                            className={`inline-flex items-center gap-1 px-gutter-sm py-0.5 rounded-sm font-sans text-label-sm font-semibold tabular-nums ${
                              isHtb
                                ? 'bg-caution-container text-on-caution-container'
                                : 'bg-surface-elevated text-on-surface-variant'
                            }`}
                          >
                            <span>
                              {isHtb
                                ? `HTB ${row.borrowRateAprPct.toFixed(0)}%`
                                : `GC · ${row.borrowRateAprPct.toFixed(0)}% Borrow`}
                            </span>
                            {borrowTrend && (
                              <span
                                data-testid={`borrow-trend-${row.ticker}`}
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

                        {showExDiv && (
                          <span className="px-gutter-sm py-0.5 rounded-sm bg-long-container text-on-long-container font-sans text-label-sm font-semibold tabular-nums">
                            Ex-Div This Turn ·{' '}
                            {formatMoney(row.upcomingDividendPence, sym, {
                              decimals: 2,
                            })}
                          </span>
                        )}

                        {primaryEvent && (
                          <span
                            className={`px-gutter-sm py-0.5 rounded-sm font-sans text-label-sm font-semibold tabular-nums ${
                              primaryEvent.isSqueeze
                                ? 'border border-danger/50 bg-danger-container text-on-danger-container'
                                : 'border border-caution/40 bg-caution-container text-on-caution-container'
                            }`}
                          >
                            {primaryEvent.isSqueeze
                              ? `Squeeze Risk · Wk ${primaryEvent.fireWeek}`
                              : `Event Pending · Wk ${primaryEvent.fireWeek}`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-gutter-sm shrink-0">
                    <div className="flex flex-col items-center gap-0.5">
                      <Sparkline values={row.priceHistoryPence} />
                      <span className="font-mono text-[10px] leading-none text-on-surface-muted">
                        8w
                      </span>
                    </div>
                    <div className="flex flex-col items-end gap-gutter-xs min-w-[80px]">
                      <span className="font-mono text-mono-md text-on-surface tabular-nums">
                        {formatMoney(row.currentPricePence, sym, { decimals: 2 })}
                      </span>
                      <span
                        className={`px-gutter-sm py-0.5 rounded-sm font-mono text-mono-sm tabular-nums ${changePillClass}`}
                      >
                        {formatPercent(row.weeklyReturnPct, { signed: true })}
                      </span>
                    </div>
                  </div>
                </div>

                {row.summary && (
                  <p className="font-body text-body-sm text-on-surface-muted line-clamp-1">
                    {row.summary}
                  </p>
                )}

                {primaryEvent && (
                  <p
                    className={`font-body text-body-sm line-clamp-1 border-t border-outline/60 pt-gutter-xs ${
                      primaryEvent.isSqueeze
                        ? 'text-on-danger-container/90'
                        : 'text-on-caution-container/90'
                    }`}
                  >
                    {primaryEvent.headline}
                  </p>
                )}
              </button>
            );
          })
        )}
      </section>
    </main>
  );
}
