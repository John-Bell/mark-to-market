import { useEffect, useMemo, useState } from 'react';
import type { PlayerProfile } from '../../db/types';
import type { RunState } from '../../domain/engine/types';
import type { ScenarioPack } from '../../domain/schema/scenarioPack';
import type { SubmitTradeResult } from '../../store/gameStore';
import {
  selectRiskOfficerNudge,
  selectTickerBorrowRateDeltaAprPct,
  selectTickerCatalystPreviews,
  selectTradePreview,
  selectTradeSizingPresets,
} from '../../store/selectors';
import {
  formatMoney,
  formatPercent,
  formatShares,
  getBorrowRateTrendMeta,
  getCushionDisplay,
} from '../format';
import {
  CloseIcon,
  MinusIcon,
  PlusIcon,
  WarningIcon,
} from '../components/Icons';
import { TermButton } from '../components/TermButton';
import type { GlossaryTermId } from '../glossary';

interface TradeDrawerProps {
  readonly ticker: string;
  readonly run: RunState;
  readonly pack: ScenarioPack;
  readonly profile: PlayerProfile;
  readonly isSaving: boolean;
  readonly onClose: () => void;
  readonly onSubmitTrade: (
    ticker: string,
    deltaShares: number,
  ) => Promise<SubmitTradeResult>;
  readonly onDismissNudge: (nudgeId: string) => void;
  readonly onInspectTerm?: (termId: GlossaryTermId) => void;
}

export function TradeDrawer({
  ticker,
  run,
  pack,
  profile,
  isSaving,
  onClose,
  onSubmitTrade,
  onDismissNudge,
  onInspectTerm,
}: TradeDrawerProps) {
  const company = pack.companies.find((c) => c.ticker === ticker);
  const existingPos = run.portfolio.positions[ticker];
  const initialShares = existingPos?.shares ?? 0;

  const [side, setSide] = useState<'long' | 'short'>(() => {
    if (initialShares < 0 && pack.mechanics.allowShorting) {
      return 'short';
    }
    return 'long';
  });
  const [sharesText, setSharesText] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  // Reset state if ticker changes while open
  useEffect(() => {
    const pos = run.portfolio.positions[ticker];
    const sh = pos?.shares ?? 0;
    setSide(sh < 0 && pack.mechanics.allowShorting ? 'short' : 'long');
    setSharesText('');
    setSubmitError(null);
  }, [ticker, pack.mechanics.allowShorting]);

  const sym = pack.rules.currencySymbol;
  const borrowRate = run.portfolio.borrowRatesAprPct[ticker] ?? 0;
  const borrowDelta = useMemo(
    () => selectTickerBorrowRateDeltaAprPct(run, pack, ticker),
    [run, pack, ticker],
  );
  const borrowTrend =
    pack.uiUnlocks.showBorrowBadges && pack.mechanics.enableBorrowFees
      ? getBorrowRateTrendMeta(borrowDelta)
      : null;
  const isHtb = borrowRate >= 15;
  const showBorrowPill =
    pack.uiUnlocks.showBorrowBadges &&
    pack.mechanics.enableBorrowFees &&
    (isHtb || borrowTrend?.direction === 'up');

  const presets = useMemo(
    () => selectTradeSizingPresets(run, pack, ticker, side),
    [run, pack, ticker, side],
  );

  const parsedQty = (() => {
    const trimmed = sharesText.trim();
    if (!trimmed) return 0;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= 0 ? n : 0;
  })();

  const deltaShares = side === 'long' ? parsedQty : -parsedQty;

  const preview = useMemo(
    () => selectTradePreview(run, pack, ticker, deltaShares),
    [run, pack, ticker, deltaShares],
  );

  const nudge = useMemo(
    () => selectRiskOfficerNudge(run, pack, profile, ticker, side, preview),
    [run, pack, profile, ticker, side, preview],
  );

  const catalystPreviews = useMemo(
    () => selectTickerCatalystPreviews(run, ticker),
    [run, ticker],
  );

  const isReducingShort =
    presets.currentShares < 0 &&
    deltaShares > 0 &&
    deltaShares <= Math.abs(presets.currentShares);
  const isReducingLong =
    presets.currentShares > 0 &&
    deltaShares < 0 &&
    Math.abs(deltaShares) <= presets.currentShares;

  const shortTabDisabled =
    !pack.mechanics.allowShorting && presets.currentShares <= 0;

  const handleClose = () => {
    setClosing(true);
    setTimeout(onClose, 150);
  };

  const handleSelectSide = (nextSide: 'long' | 'short') => {
    if (nextSide === 'short' && shortTabDisabled) {
      return;
    }
    setSide(nextSide);
    setSubmitError(null);
  };

  const handleStep = (delta: number) => {
    const next = Math.max(0, parsedQty + delta);
    setSharesText(next > 0 ? String(next) : '');
    setSubmitError(null);
  };

  const handleCoverClose = () => {
    if (presets.currentShares === 0) return;
    if (presets.currentShares < 0) {
      setSide('long');
      setSharesText(String(Math.abs(presets.currentShares)));
    } else {
      setSide('short');
      setSharesText(String(presets.currentShares));
    }
    setSubmitError(null);
  };

  const handleConfirm = async () => {
    if (parsedQty <= 0 || !preview.ok || isSaving) {
      return;
    }
    setSubmitError(null);
    const res = await onSubmitTrade(ticker, deltaShares);
    if (!res.ok) {
      setSubmitError(res.reason);
      return;
    }
    onClose();
  };

  const beforeCushion = getCushionDisplay(preview.before.marginCushionPct);
  const afterCushion = preview.ok
    ? getCushionDisplay(preview.after.marginCushionPct)
    : null;

  const afterCushionToneClass =
    afterCushion === null
      ? 'text-on-surface-variant'
      : afterCushion.tone === 'long'
        ? 'text-long'
        : afterCushion.tone === 'caution'
          ? 'text-caution'
          : afterCushion.tone === 'danger'
            ? 'text-danger'
            : 'text-on-surface-variant';

  const confirmLabel = (() => {
    if (parsedQty <= 0) {
      return side === 'short' ? 'Enter Shares to Short' : 'Enter Shares to Buy';
    }
    const unit = parsedQty === 1 ? 'Share' : 'Shares';
    if (isReducingShort) {
      return `Confirm Cover · ${formatShares(parsedQty)} ${unit}`;
    }
    if (isReducingLong) {
      return `Confirm Close · ${formatShares(parsedQty)} ${unit}`;
    }
    return side === 'short'
      ? `Confirm Short · ${formatShares(parsedQty)} ${unit}`
      : `Confirm Long · ${formatShares(parsedQty)} ${unit}`;
  })();

  const confirmButtonClass =
    isReducingShort || isReducingLong
      ? 'bg-primary text-on-primary'
      : side === 'short'
        ? 'bg-short text-on-short'
        : 'bg-long text-on-long';

  const showExDivRow =
    preview.exDivThisTurn || preview.upcomingDividendCashFlowPence !== 0;

  const inlineError =
    submitError ??
    (parsedQty > 0 && !preview.ok ? preview.reason : null);

  return (
    <div className="fixed inset-0 z-40 isolate flex items-end justify-center">
      {/* Dark Scrim */}
      <div
        className="absolute inset-0 bg-background/80 animate-scrim-enter"
        aria-hidden="true"
        onClick={handleClose}
      />

      {/* Bottom Sheet (~82–88dvh) */}
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="trade-drawer-title"
        className={`relative z-10 w-full max-w-[440px] mx-auto max-h-[88dvh] bg-surface border-t border-x border-outline-variant rounded-t-xl flex flex-col ${
          closing ? 'animate-sheet-exit' : 'animate-sheet-enter'
        }`}
      >
        {/* Scrollable Sheet Body */}
        <div className="overflow-y-auto px-page-margin pt-gutter-md pb-gutter-lg flex flex-col gap-gutter-md">
          {/* Drag Handle */}
          <div className="flex justify-center">
            <span
              className="w-10 h-1 rounded-full bg-outline-variant"
              aria-hidden="true"
            />
          </div>

          {/* Stock Header */}
          <header className="flex items-start justify-between gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs min-w-0">
              <h1
                id="trade-drawer-title"
                className="font-sans text-headline-lg font-bold text-on-surface tabular-nums flex items-baseline gap-gutter-xs flex-wrap"
              >
                <span className="font-mono">{ticker}</span>
                <span className="text-on-surface-variant">·</span>
                <span>
                  {formatMoney(presets.pricePence, sym, { decimals: 2 })}
                </span>
              </h1>
              <div className="flex flex-wrap items-center gap-gutter-xs">
                {company && (
                  <>
                    <span className="px-gutter-sm py-0.5 rounded-sm bg-surface-elevated text-on-surface-variant font-sans text-label-sm">
                      {company.sector}
                    </span>
                    <TermButton
                      termId="beta"
                      onInspectTerm={onInspectTerm}
                      variant="pill"
                      showIcon
                      className="px-gutter-sm py-0.5 bg-surface-muted border border-outline text-on-surface-muted font-mono text-mono-sm tabular-nums"
                    >
                      Beta {company.beta.toFixed(1)}
                    </TermButton>
                    <TermButton
                      termId="volatility"
                      onInspectTerm={onInspectTerm}
                      variant="pill"
                      showIcon
                      className="px-gutter-sm py-0.5 bg-surface-muted border border-outline text-on-surface-muted font-mono text-mono-sm tabular-nums"
                    >
                      Vol {company.weeklyVolatilityPct.toFixed(1)}%
                    </TermButton>
                  </>
                )}
                {showBorrowPill && (
                  <TermButton
                    termId="borrow-fees"
                    onInspectTerm={onInspectTerm}
                    variant="pill"
                    showIcon
                    className={`px-gutter-sm py-0.5 font-sans text-label-sm font-semibold tabular-nums ${
                      isHtb
                        ? 'bg-caution-container text-on-caution-container'
                        : 'bg-surface-elevated text-on-surface-variant'
                    }`}
                  >
                    <span>
                      {isHtb
                        ? `HTB ${borrowRate.toFixed(0)}% APR`
                        : `GC · ${borrowRate.toFixed(0)}% APR`}
                    </span>
                    {borrowTrend && (
                      <span
                        data-testid="trade-drawer-borrow-trend"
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
                  </TermButton>
                )}
                {preview.exDivThisTurn && (
                  <TermButton
                    termId="short-dividends"
                    onInspectTerm={onInspectTerm}
                    variant="pill"
                    showIcon
                    className="px-gutter-sm py-0.5 bg-long-container text-on-long-container font-sans text-label-sm font-semibold"
                  >
                    Ex-Div This Turn
                  </TermButton>
                )}
              </div>
              {company?.summary && (
                <p
                  data-testid="trade-drawer-company-summary"
                  className="font-body text-body-sm text-on-surface-variant leading-snug pt-0.5"
                >
                  {company.summary}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Close trade drawer"
              className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-full bg-surface-elevated border border-outline text-on-surface hover:border-outline-variant shrink-0"
            >
              <CloseIcon size={20} />
            </button>
          </header>

          {/* Queued Catalyst Research Dispatch */}
          {catalystPreviews.length > 0 && (
            <div
              data-testid="trade-drawer-catalyst-preview"
              className="flex flex-col gap-gutter-sm"
            >
              {catalystPreviews.map((cat) => (
                <div
                  key={cat.instanceId}
                  className={`rounded-md border px-gutter-md py-gutter-sm flex flex-col gap-gutter-xs ${
                    cat.isSqueeze
                      ? 'bg-danger-container/80 border-danger/40'
                      : 'bg-caution-container/60 border-caution/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span
                      className={`font-sans text-label-sm font-semibold uppercase tracking-wider ${
                        cat.isSqueeze
                          ? 'text-on-danger-container'
                          : 'text-on-caution-container'
                      }`}
                    >
                      {cat.isSqueeze ? 'Squeeze Risk' : 'Event Pending'} · Week{' '}
                      {cat.fireWeek}
                    </span>
                  </div>
                  <p
                    className={`font-sans text-label-md font-semibold ${
                      cat.isSqueeze
                        ? 'text-on-danger-container'
                        : 'text-on-surface'
                    }`}
                  >
                    {cat.headline}
                  </p>
                  <p
                    className={`font-body text-body-sm ${
                      cat.isSqueeze
                        ? 'text-on-danger-container/90'
                        : 'text-on-caution-container/95'
                    }`}
                  >
                    {cat.previewReport}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Held Position Banner + One-Tap Cover / Close */}
          {presets.currentShares !== 0 && (
            <div className="flex items-center justify-between gap-gutter-sm bg-surface-elevated border border-outline rounded-md px-gutter-md py-gutter-sm">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  Current:{' '}
                  <strong
                    className={
                      presets.currentShares < 0 ? 'text-short' : 'text-long'
                    }
                  >
                    {presets.currentShares < 0 ? 'SHORT' : 'LONG'}{' '}
                    {formatShares(presets.currentShares)}
                  </strong>
                </span>
                <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                  Avg{' '}
                  {formatMoney(presets.avgEntryPricePence, sym, {
                    decimals: 2,
                  })}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCoverClose}
                className="min-h-[40px] px-gutter-md rounded-full bg-surface border border-outline-variant text-on-surface font-sans text-label-sm font-semibold hover:bg-surface-muted shrink-0"
              >
                Cover / Close
              </button>
            </div>
          )}

          {/* Segmented Direction Toggle: LONG | SHORT */}
          <div className="flex flex-col gap-gutter-xs">
            <div
              role="tablist"
              aria-label="Position direction"
              className="grid grid-cols-2 p-gutter-xs rounded-md bg-surface-muted border border-outline gap-gutter-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={side === 'long'}
                onClick={() => handleSelectSide('long')}
                className={`min-h-[44px] rounded-sm font-sans text-label-md font-semibold transition-colors duration-100 ease-out ${
                  side === 'long'
                    ? 'bg-long text-on-long'
                    : 'text-long hover:bg-long-container/50'
                }`}
              >
                {presets.currentShares < 0 ? 'BUY / COVER' : 'LONG'}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={side === 'short'}
                disabled={shortTabDisabled}
                onClick={() => handleSelectSide('short')}
                className={`min-h-[44px] rounded-sm font-sans text-label-md font-semibold transition-colors duration-100 ease-out disabled:opacity-40 disabled:cursor-not-allowed ${
                  side === 'short'
                    ? 'bg-short text-on-short'
                    : 'text-short hover:bg-short-container/50'
                }`}
              >
                {!pack.mechanics.allowShorting && presets.currentShares > 0
                  ? 'SELL / CLOSE'
                  : 'SHORT'}
              </button>
            </div>

            {!pack.mechanics.allowShorting && (
              <p className="font-body text-body-sm text-on-surface-variant">
                Short selling is disabled in this scenario.
              </p>
            )}
          </div>

          {/* Share Stepper / Input & Quick Sizing Chips */}
          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm bg-surface-muted border border-outline rounded-md px-gutter-md py-gutter-md">
              <div className="flex items-center gap-gutter-sm flex-1 min-w-0">
                <button
                  type="button"
                  aria-label="Decrease shares"
                  onClick={() => handleStep(-10)}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-sm bg-surface-elevated border border-outline text-on-surface hover:border-outline-variant shrink-0"
                >
                  <MinusIcon size={16} />
                </button>
                <div className="flex flex-col flex-1 min-w-0">
                  <label
                    htmlFor="trade-shares-input"
                    className="font-sans text-label-sm text-on-surface-variant"
                  >
                    Shares
                  </label>
                  <input
                    id="trade-shares-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={sharesText}
                    onChange={(e) => {
                      const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                      setSharesText(digitsOnly);
                      setSubmitError(null);
                    }}
                    placeholder="0"
                    className="w-full bg-transparent font-sans text-headline-lg font-bold text-on-surface tabular-nums focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  aria-label="Increase shares"
                  onClick={() => handleStep(10)}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-sm bg-surface-elevated border border-outline text-on-surface hover:border-outline-variant shrink-0"
                >
                  <PlusIcon size={16} />
                </button>
              </div>

              <div className="flex flex-col items-end gap-gutter-xs shrink-0 pl-gutter-sm border-l border-outline">
                <TermButton
                  termId="notional"
                  onInspectTerm={onInspectTerm}
                  className="font-sans text-label-sm text-on-surface-variant"
                >
                  Notional
                </TermButton>
                <span className="font-mono text-mono-md text-on-surface tabular-nums">
                  {formatMoney(preview.notionalPence, sym, { decimals: 0 })}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <div className="grid grid-cols-5 gap-gutter-xs">
                {(
                  [
                    { label: '10%', value: presets.pct10Shares },
                    { label: '25%', value: presets.pct25Shares },
                    { label: '50%', value: presets.pct50Shares },
                    { label: 'Max Safe', value: presets.maxSafeShares },
                    { label: 'Max', value: presets.maxShares },
                  ] as const
                ).map((chip) => {
                  const isActive =
                    chip.value > 0 && parsedQty === chip.value;
                  const activeChipClass =
                    side === 'short'
                      ? 'bg-short-container border-short text-on-short-container'
                      : 'bg-long-container border-long text-on-long-container';

                  return (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={chip.value <= 0}
                      onClick={() => {
                        setSharesText(String(chip.value));
                        setSubmitError(null);
                      }}
                      className={`min-h-[44px] px-1 rounded-sm border font-sans text-label-sm font-semibold tabular-nums transition-colors duration-100 ease-out disabled:opacity-40 disabled:cursor-not-allowed ${
                        isActive
                          ? activeChipClass
                          : 'bg-surface-elevated border-outline text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center">
                <TermButton
                  termId="sizing-capacity"
                  onInspectTerm={onInspectTerm}
                  className="font-body text-body-sm text-on-surface-muted"
                >
                  Presets size by {presets.basisLabel} · Max Safe targets ≥15% cushion
                </TermButton>
              </div>
            </div>
          </div>

          {/* Dismissible 2-line Amber Risk Officer Nudge */}
          {nudge && (
            <div
              role="alert"
              className="bg-caution-container border border-caution/40 rounded-md p-gutter-md flex items-start justify-between gap-gutter-sm"
            >
              <div className="flex items-start gap-gutter-sm min-w-0">
                <WarningIcon
                  size={18}
                  className="text-caution shrink-0 mt-0.5"
                />
                <p className="font-body text-body-sm text-on-caution-container">
                  {nudge.message}
                </p>
              </div>
              <button
                type="button"
                aria-label="Dismiss nudge"
                onClick={() => onDismissNudge(nudge.id)}
                className="min-w-[44px] min-h-[44px] -my-2 -mr-2 inline-flex items-center justify-center text-on-caution-container/80 hover:text-on-caution-container shrink-0"
              >
                <CloseIcon size={16} />
              </button>
            </div>
          )}

          {/* Live Before -> After Risk Impact Preview Box */}
          <div className="bg-surface-muted border border-outline rounded-md p-gutter-lg flex flex-col gap-gutter-md">
            <span className="font-sans text-label-sm font-semibold text-on-surface-variant uppercase tracking-wider">
              Risk Impact Preview
            </span>

            <dl className="flex flex-col gap-gutter-sm">
              {pack.uiUnlocks.showMarginCushion && (
                <div className="flex items-center justify-between gap-gutter-sm">
                  <dt className="font-body text-body-md text-on-surface-variant">
                    <TermButton termId="margin-cushion" onInspectTerm={onInspectTerm}>
                      Margin Cushion
                    </TermButton>
                  </dt>
                  <dd
                    className={`font-mono text-mono-md tabular-nums text-right ${afterCushionToneClass}`}
                  >
                    {beforeCushion.valueLabel}
                    {afterCushion ? ` → ${afterCushion.valueLabel}` : ''}
                  </dd>
                </div>
              )}

              <div className="flex items-center justify-between gap-gutter-sm">
                <dt className="font-body text-body-md text-on-surface-variant">
                  <TermButton termId="weekly-carry" onInspectTerm={onInspectTerm}>
                    Weekly Carry
                  </TermButton>
                </dt>
                <dd className="font-mono text-mono-md text-on-surface tabular-nums text-right">
                  {preview.before.weeklyCarryPence > 0
                    ? `${formatMoney(-preview.before.weeklyCarryPence, sym, { decimals: 0 })}/wk`
                    : `${formatMoney(0, sym, { decimals: 0 })}/wk`}
                  {preview.ok
                    ? ` → ${
                        preview.after.weeklyCarryPence > 0
                          ? `${formatMoney(-preview.after.weeklyCarryPence, sym, { decimals: 0 })}/wk`
                          : `${formatMoney(0, sym, { decimals: 0 })}/wk`
                      }`
                    : ''}
                </dd>
              </div>

              {showExDivRow && (
                <div
                  className="flex items-center justify-between gap-gutter-sm"
                  data-testid="trade-preview-ex-div"
                >
                  <dt className="font-body text-body-md text-on-surface-variant">
                    <TermButton termId="short-dividends" onInspectTerm={onInspectTerm}>
                      Ex-Div This Turn
                    </TermButton>
                  </dt>
                  <dd
                    className={`font-mono text-mono-md tabular-nums text-right ${
                      preview.upcomingDividendCashFlowPence > 0
                        ? 'text-profit'
                        : preview.upcomingDividendCashFlowPence < 0
                          ? 'text-danger'
                          : 'text-on-surface-variant'
                    }`}
                  >
                    {preview.upcomingDividendCashFlowPence === 0
                      ? formatMoney(0, sym, { decimals: 2 })
                      : formatMoney(preview.upcomingDividendCashFlowPence, sym, {
                          decimals: 2,
                          signed: true,
                        })}
                  </dd>
                </div>
              )}

              <div className="flex items-center justify-between gap-gutter-sm">
                <dt className="font-body text-body-md text-on-surface-variant">
                  <TermButton termId="liquidation-price" onInspectTerm={onInspectTerm}>
                    Liquidation Price
                  </TermButton>
                </dt>
                <dd className="font-mono text-mono-md text-caution tabular-nums text-right">
                  {preview.ok
                    ? preview.after.singleStockLiquidationPricePence !== null
                      ? `${formatMoney(
                          preview.after.singleStockLiquidationPricePence,
                          sym,
                          { decimals: 2 },
                        )}${
                          preview.liquidationPriceMovePct !== null
                            ? ` (${formatPercent(preview.liquidationPriceMovePct, { signed: true })})`
                            : ''
                        }`
                      : 'Unreachable'
                    : preview.before.singleStockLiquidationPricePence !== null
                      ? formatMoney(
                          preview.before.singleStockLiquidationPricePence,
                          sym,
                          { decimals: 2 },
                        )
                      : 'Unreachable'}
                </dd>
              </div>

              {pack.mechanics.commissionBps > 0 && preview.ok && (
                <div className="flex items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-outline">
                  <dt className="font-body text-body-sm text-on-surface-variant">
                    <TermButton termId="commission" onInspectTerm={onInspectTerm}>
                      Est. Commission ({pack.mechanics.commissionBps} bps)
                    </TermButton>
                  </dt>
                  <dd className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                    {formatMoney(preview.fill.commissionPence, sym, {
                      decimals: 2,
                    })}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {/* Inline Validation / Rejection Error */}
          {inlineError && (
            <div
              role="alert"
              className="rounded-md bg-danger-container border border-danger/50 px-gutter-md py-gutter-sm"
            >
              <p className="font-body text-body-sm text-on-danger-container">
                {inlineError}
              </p>
            </div>
          )}
        </div>

        {/* Sticky Confirm Footer */}
        <footer className="px-page-margin pt-gutter-sm pb-safe-bottom border-t border-outline bg-surface">
          <button
            type="button"
            disabled={parsedQty <= 0 || !preview.ok || isSaving}
            onClick={handleConfirm}
            className={`w-full min-h-[48px] px-gutter-lg py-gutter-md rounded-full font-sans text-label-md font-semibold hover:opacity-90 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-opacity duration-100 ease-out ${confirmButtonClass}`}
          >
            {isSaving ? 'Executing…' : confirmLabel}
          </button>
        </footer>
      </section>
    </div>
  );
}
