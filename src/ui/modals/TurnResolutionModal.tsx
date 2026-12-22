import { createPortal } from 'react-dom';
import type {
  RunState,
  RunSummary,
  WeekReport,
} from '../../domain/engine/types';
import type { ScenarioPack } from '../../domain/schema/scenarioPack';
import type { TurnWarning } from '../../store/selectors';
import {
  formatMoney,
  formatPercent,
  formatShares,
  formatWeekCounter,
  getCushionDisplay,
  getPercentChangeDirection,
  getRegimeMeta,
} from '../format';
import {
  CheckCircleIcon,
  GavelIcon,
  WarningIcon,
} from '../components/Icons';

interface PreTurnWarningModalProps {
  readonly warnings: readonly TurnWarning[];
  readonly week: number;
  readonly totalWeeks: number;
  readonly isSaving: boolean;
  readonly onCancel: () => void;
  readonly onConfirmAdvance: () => void;
}

export function PreTurnWarningModal({
  warnings,
  week,
  totalWeeks,
  isSaving,
  onCancel,
  onConfirmAdvance,
}: PreTurnWarningModalProps) {
  const hasDanger = warnings.some((w) => w.severity === 'danger');

  const modalContent = (
    <div className="fixed inset-0 z-50 isolate flex items-center justify-center px-page-margin pt-safe-top pb-safe-bottom">
      <div
        className="absolute inset-0 bg-background/80 animate-scrim-enter"
        aria-hidden="true"
        onClick={onCancel}
      />

      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="pre-turn-warning-title"
        className={`relative z-10 w-full max-w-[408px] mx-auto max-h-[86dvh] overflow-y-auto bg-surface border border-outline-variant border-t-2 ${
          hasDanger ? 'border-t-danger' : 'border-t-caution'
        } rounded-lg p-gutter-xl flex flex-col gap-gutter-lg animate-modal-enter`}
      >
        <header className="flex flex-col gap-gutter-xs">
          <div className="flex items-center gap-gutter-sm">
            <WarningIcon
              size={18}
              className={hasDanger ? 'text-danger' : 'text-caution'}
            />
            <span
              className={`font-sans text-label-sm font-semibold uppercase tracking-wider ${
                hasDanger ? 'text-danger' : 'text-caution'
              }`}
            >
              Risk Officer Check · {formatWeekCounter(week, totalWeeks)}
            </span>
          </div>
          <h1
            id="pre-turn-warning-title"
            className="font-sans text-headline-lg font-bold text-on-surface"
          >
            Confirm Turn Advance
          </h1>
        </header>

        <ul className="flex flex-col gap-gutter-sm">
          {warnings.map((w, idx) => (
            <li
              key={`${w.code}-${w.ticker ?? idx}`}
              className={`rounded-md border p-gutter-md flex flex-col gap-gutter-xs ${
                w.severity === 'danger'
                  ? 'bg-danger-container border-danger/40'
                  : 'bg-caution-container border-caution/40'
              }`}
            >
              <span
                className={`font-sans text-label-sm font-semibold ${
                  w.severity === 'danger'
                    ? 'text-on-danger-container'
                    : 'text-on-caution-container'
                }`}
              >
                {w.title}
              </span>
              <p
                className={`font-body text-body-sm ${
                  w.severity === 'danger'
                    ? 'text-on-danger-container/90'
                    : 'text-on-caution-container/90'
                }`}
              >
                {w.message}
              </p>
            </li>
          ))}
        </ul>

        <footer className="grid grid-cols-2 gap-gutter-sm">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[48px] rounded-full bg-surface-elevated border border-outline text-on-surface font-sans text-label-md font-semibold hover:border-outline-variant"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onConfirmAdvance}
            className={`min-h-[48px] rounded-full font-sans text-label-md font-semibold disabled:opacity-40 ${
              hasDanger
                ? 'bg-danger text-on-danger'
                : 'bg-primary text-on-primary'
            }`}
          >
            {isSaving ? 'Advancing…' : 'Advance Week'}
          </button>
        </footer>
      </section>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}

interface TurnResolutionModalProps {
  readonly report: WeekReport;
  readonly run: RunState;
  readonly pack: ScenarioPack;
  readonly summary: RunSummary | null;
  readonly isSaving: boolean;
  readonly onContinue: () => void;
  readonly onReplay: () => void;
  readonly onBackToDesks: () => void;
}

export function TurnResolutionModal({
  report,
  run,
  pack,
  summary,
  isSaving,
  onContinue,
  onReplay,
  onBackToDesks,
}: TurnResolutionModalProps) {
  const sym = pack.rules.currencySymbol;
  const isTerminal = report.statusAfter !== 'active';
  const hasLiquidation = report.liquidations.length > 0;
  const hasRedemption = report.redemptionEvent !== null;

  // Semantic top hairline priority: terminal danger / liquidation -> won -> missed hurdle / redemption -> neutral
  const hairlineClass = (() => {
    if (
      report.statusAfter === 'insolvent' ||
      report.statusAfter === 'shutdown' ||
      hasLiquidation
    ) {
      return 'border-t-danger';
    }
    if (report.statusAfter === 'won') {
      return 'border-t-long';
    }
    if (
      report.statusAfter === 'completed_missed_hurdle' ||
      report.redemptionEvent?.outcome === 'redemption'
    ) {
      return 'border-t-caution';
    }
    if (report.redemptionEvent?.outcome === 'inflow') {
      return 'border-t-long';
    }
    return 'border-t-outline-variant';
  })();

  const totalWeeklyCarryCostPence =
    report.carry.borrowFeesPence + report.carry.marginInterestPence;

  const postCushion = getCushionDisplay(report.marginCushionAfterPct);
  const triggeringCatalyst = report.catalystsResolved[0] ?? null;
  const triggeringMover = report.topMovers[0] ?? null;

  const terminalMeta = (() => {
    switch (report.statusAfter) {
      case 'won':
        return {
          kicker: 'Run Cleared',
          title: `Target Hurdle Beaten — ${pack.title}`,
          toneClass: 'text-profit',
          badgeClass: 'bg-long-container text-on-long-container',
        };
      case 'completed_missed_hurdle':
        return {
          kicker: 'Run Completed',
          title: `Missed Target Hurdle — ${pack.title}`,
          toneClass: 'text-caution',
          badgeClass: 'bg-caution-container text-on-caution-container',
        };
      case 'insolvent':
        return {
          kicker: 'Fund Blowup',
          title: `Insolvent — Week ${report.week}`,
          toneClass: 'text-danger',
          badgeClass: 'bg-danger-container text-on-danger-container',
        };
      case 'shutdown':
        return {
          kicker: 'Fund Shutdown',
          title: `AUM Floor Breached — Week ${report.week}`,
          toneClass: 'text-danger',
          badgeClass: 'bg-danger-container text-on-danger-container',
        };
      default:
        return null;
    }
  })();

  const modalContent = (
    <div className="fixed inset-0 z-50 isolate flex items-center justify-center px-page-margin pt-safe-top pb-safe-bottom">
      <div
        className="absolute inset-0 bg-background/80 animate-scrim-enter"
        aria-hidden="true"
      />

      <section
        role={hasLiquidation || isTerminal ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="turn-resolution-title"
        className={`relative z-10 w-full max-w-[408px] mx-auto max-h-[88dvh] bg-surface border border-outline-variant border-t-2 ${hairlineClass} rounded-lg flex flex-col animate-modal-enter`}
      >
        <div className="overflow-y-auto p-gutter-xl flex flex-col gap-gutter-lg">
          {/* 1. Primary Header (Terminal OR Liquidation OR Quarterly OR Normal Week) */}
          {isTerminal && terminalMeta && summary ? (
            <header className="flex flex-col gap-gutter-xs">
              <div className="flex items-center justify-between gap-gutter-sm">
                <div className="flex items-center gap-gutter-sm">
                  {report.statusAfter === 'won' ? (
                    <CheckCircleIcon size={18} className="text-profit" />
                  ) : (
                    <GavelIcon size={18} className={terminalMeta.toneClass} />
                  )}
                  <span
                    className={`font-sans text-label-sm font-semibold uppercase tracking-wider ${terminalMeta.toneClass}`}
                  >
                    {terminalMeta.kicker}
                  </span>
                </div>
                <span
                  className={`px-gutter-sm py-gutter-xs rounded-sm font-mono text-mono-md font-bold ${terminalMeta.badgeClass}`}
                >
                  Grade {summary.grade}
                </span>
              </div>
              <h1
                id="turn-resolution-title"
                className="font-sans text-headline-lg font-bold text-on-surface"
              >
                {terminalMeta.title}
              </h1>
              {report.terminationReason && (
                <p className={`font-body text-body-sm ${terminalMeta.toneClass}`}>
                  {report.terminationReason}
                </p>
              )}
            </header>
          ) : hasLiquidation ? (
            <header className="flex flex-col gap-gutter-xs">
              <div className="flex items-center gap-gutter-sm">
                <GavelIcon size={18} className="text-danger" />
                <span className="font-sans text-label-sm font-semibold text-danger uppercase tracking-wider">
                  End-of-Turn Margin Event
                </span>
              </div>
              <h1
                id="turn-resolution-title"
                className="font-sans text-headline-lg font-bold text-on-surface"
              >
                Forced Partial Liquidation — Week {report.week}
              </h1>
              <p className="font-body text-body-sm text-danger">
                Maintenance Margin Breached · Penalty Slippage Applied (
                {pack.mechanics.liquidationSlippagePct}%)
              </p>
            </header>
          ) : (
            <header className="flex flex-col gap-gutter-xs">
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-sans text-label-sm font-semibold text-on-surface-variant uppercase tracking-wider">
                  Week Recap · {formatWeekCounter(report.week, pack.rules.totalWeeks)}
                </span>
                <span
                  className={`font-mono text-mono-md font-semibold tabular-nums ${
                    (() => {
                      const dir = getPercentChangeDirection(
                        report.weeklyNavReturnPct,
                      );
                      return dir === 'positive'
                        ? 'text-profit'
                        : dir === 'negative'
                          ? 'text-danger'
                          : 'text-on-surface-muted';
                    })()
                  }`}
                >
                  {formatPercent(report.weeklyNavReturnPct, { signed: true })}{' '}
                  NAV
                </span>
              </div>
              <h1
                id="turn-resolution-title"
                className="font-sans text-headline-lg font-bold text-on-surface"
              >
                Week {report.week} Resolved
              </h1>
              {report.regimeChanged && (
                <p className="font-body text-body-sm text-caution">
                  Regime shifted: {getRegimeMeta(report.regimeBefore).label} →{' '}
                  {getRegimeMeta(report.regimeAfter).label}
                </p>
              )}
            </header>
          )}

          {/* Terminal Run Summary Scorecard */}
          {isTerminal && summary && (
            <section
              aria-label="Run Scorecard"
              className="bg-surface-muted border border-outline rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <h2 className="font-sans text-label-sm font-semibold text-on-surface-variant uppercase tracking-wider">
                Run Performance Summary
              </h2>

              <dl className="grid grid-cols-2 gap-y-gutter-sm gap-x-gutter-md">
                <dt className="font-body text-body-sm text-on-surface-variant">
                  Total NAV Return
                </dt>
                <dd
                  className={`font-mono text-mono-md text-right tabular-nums ${
                    summary.totalReturnPct >= summary.targetReturnPct
                      ? 'text-profit'
                      : 'text-danger'
                  }`}
                >
                  {formatPercent(summary.totalReturnPct, { signed: true })} (vs{' '}
                  {formatPercent(summary.targetReturnPct, { signed: true })})
                </dd>

                <dt className="font-body text-body-sm text-on-surface-variant">
                  Max Drawdown
                </dt>
                <dd className="font-mono text-mono-md text-danger text-right tabular-nums">
                  -{formatPercent(summary.maxDrawdownPct)}
                </dd>

                <dt className="font-body text-body-sm text-on-surface-variant">
                  Sharpe-Like Score
                </dt>
                <dd className="font-mono text-mono-md text-on-surface text-right tabular-nums">
                  {summary.sharpeLikeScore !== null
                    ? summary.sharpeLikeScore.toFixed(2)
                    : '—'}
                </dd>

                <dt className="font-body text-body-sm text-on-surface-variant">
                  Final AUM
                </dt>
                <dd className="font-mono text-mono-md text-on-surface text-right tabular-nums">
                  {formatMoney(summary.finalAumPence, sym, { decimals: 0 })} (
                  {formatPercent(summary.aumChangePct, { signed: true })})
                </dd>

                <dt className="font-body text-body-sm text-on-surface-variant">
                  Forced Liquidations
                </dt>
                <dd
                  className={`font-mono text-mono-md text-right tabular-nums ${
                    summary.liquidationCount > 0
                      ? 'text-danger'
                      : 'text-on-surface'
                  }`}
                >
                  {summary.liquidationCount}
                </dd>
              </dl>
            </section>
          )}

          {/* 2. Forced Partial Liquidation Autopsy Section (3-Bullet Breakdown) */}
          {hasLiquidation && (
            <section
              aria-label="Liquidation Autopsy"
              className="bg-surface-muted border border-danger/40 rounded-md p-gutter-lg flex flex-col gap-gutter-md"
            >
              <h2 className="font-sans text-label-sm font-semibold text-on-surface-variant uppercase tracking-wider">
                Autopsy Breakdown
              </h2>

              <ul className="flex flex-col gap-gutter-md">
                {/* Bullet 1: Weekly Carry Drain */}
                <li className="flex flex-col gap-gutter-xs">
                  <span className="font-sans text-label-sm text-on-surface-variant">
                    Weekly Carry Drain
                  </span>
                  <span className="font-mono text-mono-md text-danger tabular-nums">
                    {totalWeeklyCarryCostPence > 0
                      ? formatMoney(-totalWeeklyCarryCostPence, sym, {
                          decimals: 0,
                        })
                      : formatMoney(0, sym, { decimals: 0 })}{' '}
                    (Borrow + Margin Interest)
                  </span>
                </li>

                {/* Bullet 2: Triggering Move */}
                <li className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-outline">
                  <span className="font-sans text-label-sm text-on-surface-variant">
                    Triggering Move
                  </span>
                  {triggeringCatalyst ? (
                    <>
                      <span className="font-mono text-mono-md text-danger tabular-nums">
                        {triggeringCatalyst.ticker}{' '}
                        {formatPercent(triggeringCatalyst.shockPct, {
                          signed: true,
                        })}
                      </span>
                      <p className="font-body text-body-sm text-on-surface">
                        {triggeringCatalyst.headline} —{' '}
                        {triggeringCatalyst.whyItMoved}
                      </p>
                    </>
                  ) : triggeringMover ? (
                    <span className="font-mono text-mono-md text-danger tabular-nums">
                      {triggeringMover.ticker}{' '}
                      {formatPercent(triggeringMover.returnPct, {
                        signed: true,
                      })}
                    </span>
                  ) : (
                    <span className="font-body text-body-sm text-on-surface">
                      Adverse mark-to-market move breached maintenance margin.
                    </span>
                  )}
                </li>

                {/* Bullet 3: Breach Math & Forced Fills */}
                <li className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-outline">
                  <span className="font-sans text-label-sm text-on-surface-variant">
                    Breach Math &amp; Forced Fills
                  </span>
                  <div className="flex flex-col gap-gutter-xs">
                    {report.liquidations.map((liq, idx) => (
                      <p
                        key={`${liq.ticker}-${idx}`}
                        className="font-body text-body-sm text-on-surface tabular-nums"
                      >
                        Broker forcibly{' '}
                        {liq.side === 'short' ? 'bought in' : 'sold'}{' '}
                        <span className="font-mono text-mono-sm text-on-surface">
                          {formatShares(liq.sharesClosed)} shares
                        </span>{' '}
                        of{' '}
                        <span className="font-mono text-mono-sm text-on-surface">
                          {liq.ticker}
                        </span>{' '}
                        at{' '}
                        <span className="font-mono text-mono-sm text-danger">
                          {formatMoney(liq.fillPricePence, sym, {
                            decimals: 2,
                          })}{' '}
                          ({pack.mechanics.liquidationSlippagePct}% slippage)
                        </span>{' '}
                        · Slippage cost{' '}
                        <span className="font-mono text-mono-sm text-danger">
                          {formatMoney(-liq.slippageCostPence, sym, {
                            decimals: 2,
                          })}
                        </span>
                        .
                      </p>
                    ))}
                  </div>
                </li>
              </ul>

              {/* Post-Liquidation Cushion Bar */}
              <div
                className={`flex items-center justify-between px-gutter-md py-gutter-sm rounded-md border ${
                  report.statusAfter === 'insolvent' ||
                  report.statusAfter === 'shutdown'
                    ? 'bg-danger-container border-danger/40 text-on-danger-container'
                    : postCushion.tone === 'long'
                      ? 'bg-long-container border-long/40 text-on-long-container'
                      : 'bg-caution-container border-caution/40 text-on-caution-container'
                }`}
              >
                <span className="font-sans text-label-sm font-semibold tabular-nums">
                  Post-Liquidation Cushion: {postCushion.valueLabel} ·{' '}
                  {report.statusAfter === 'active'
                    ? 'Fund Alive'
                    : report.statusAfter === 'insolvent'
                      ? 'Insolvent'
                      : 'Shutdown'}
                </span>
                <span
                  className={`w-2 h-2 rounded-full ${
                    report.statusAfter === 'active'
                      ? postCushion.tone === 'long'
                        ? 'bg-long'
                        : 'bg-caution'
                      : 'bg-danger'
                  }`}
                  aria-hidden="true"
                />
              </div>
            </section>
          )}

          {/* 3. Quarterly Investor Review Section */}
          {hasRedemption && report.redemptionEvent && (
            <section
              aria-label="Quarterly Investor Review Result"
              className={`rounded-md border p-gutter-md flex flex-col gap-gutter-xs ${
                report.redemptionEvent.outcome === 'inflow'
                  ? 'bg-long-container border-long/40'
                  : 'bg-caution-container border-caution/40'
              }`}
            >
              <div className="flex items-center justify-between gap-gutter-sm">
                <span
                  className={`font-sans text-label-sm font-semibold uppercase tracking-wider ${
                    report.redemptionEvent.outcome === 'inflow'
                      ? 'text-on-long-container'
                      : 'text-on-caution-container'
                  }`}
                >
                  Q{report.redemptionEvent.quarterNumber} Investor Review ·{' '}
                  {report.redemptionEvent.outcome === 'inflow'
                    ? 'Hurdle Beaten'
                    : 'Hurdle Missed'}
                </span>
                <span
                  className={`font-mono text-mono-sm font-semibold tabular-nums ${
                    report.redemptionEvent.outcome === 'inflow'
                      ? 'text-on-long-container'
                      : 'text-on-caution-container'
                  }`}
                >
                  {formatMoney(report.redemptionEvent.cashFlowPence, sym, {
                    decimals: 0,
                    signed: true,
                  })}{' '}
                  AUM
                </span>
              </div>
              <p
                className={`font-body text-body-sm tabular-nums ${
                  report.redemptionEvent.outcome === 'inflow'
                    ? 'text-on-long-container'
                    : 'text-on-caution-container'
                }`}
              >
                Trailing quarterly NAV return was{' '}
                <strong>
                  {formatPercent(report.redemptionEvent.quarterlyReturnPct, {
                    signed: true,
                  })}
                </strong>{' '}
                vs{' '}
                <strong>
                  {formatPercent(report.redemptionEvent.hurdlePct, {
                    signed: true,
                  })}
                </strong>{' '}
                hurdle.
                {report.redemptionEvent.triggeredLiquidation
                  ? ' Cash redemption breached maintenance margin and triggered forced liquidation.'
                  : ''}
              </p>
            </section>
          )}

          {/* 4. Week Recap Details */}
          <section
            aria-label="Week Recap Details"
            className="bg-surface-muted border border-outline rounded-md p-gutter-md flex flex-col gap-gutter-md"
          >
            <h2 className="font-sans text-label-sm font-semibold text-on-surface-variant uppercase tracking-wider">
              Week {report.week} Ledger &amp; Tape
            </h2>

            <dl className="grid grid-cols-2 gap-y-gutter-xs gap-x-gutter-sm">
              <dt className="font-body text-body-sm text-on-surface-variant">
                Pre-Flow Equity
              </dt>
              <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums">
                {formatMoney(report.preFlowEquityPence, sym, { decimals: 0 })}
              </dd>

              <dt className="font-body text-body-sm text-on-surface-variant">
                Post-Flow Equity
              </dt>
              <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums font-semibold">
                {formatMoney(report.postFlowEquityPence, sym, { decimals: 0 })}
              </dd>

              <dt className="font-body text-body-sm text-on-surface-variant">
                Borrow + Margin Carry
              </dt>
              <dd
                className={`font-mono text-mono-sm text-right tabular-nums ${
                  totalWeeklyCarryCostPence > 0
                    ? 'text-danger'
                    : 'text-on-surface-variant'
                }`}
              >
                {totalWeeklyCarryCostPence > 0
                  ? formatMoney(-totalWeeklyCarryCostPence, sym, {
                      decimals: 2,
                    })
                  : formatMoney(0, sym, { decimals: 2 })}
              </dd>

              {(report.carry.dividendsReceivedPence > 0 ||
                report.carry.dividendsPaidPence > 0) && (
                <>
                  <dt className="font-body text-body-sm text-on-surface-variant">
                    Dividends Settled
                  </dt>
                  <dd className="font-mono text-mono-sm text-right tabular-nums text-on-surface">
                    {report.carry.dividendsReceivedPence > 0
                      ? `+${formatMoney(report.carry.dividendsReceivedPence, sym, { decimals: 2 })}`
                      : ''}
                    {report.carry.dividendsReceivedPence > 0 &&
                    report.carry.dividendsPaidPence > 0
                      ? ' / '
                      : ''}
                    {report.carry.dividendsPaidPence > 0
                      ? formatMoney(-report.carry.dividendsPaidPence, sym, {
                          decimals: 2,
                        })
                      : ''}
                  </dd>
                </>
              )}
            </dl>

            {/* Firing Catalysts */}
            {report.catalystsResolved.length > 0 && (
              <div className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-outline">
                <span className="font-sans text-label-sm font-semibold text-on-surface-variant">
                  Catalysts Fired
                </span>
                {report.catalystsResolved.map((cat) => (
                  <div
                    key={cat.instanceId}
                    className="flex flex-col gap-0.5 text-body-sm"
                  >
                    <div className="flex items-center justify-between gap-gutter-xs">
                      <span className="font-mono text-mono-sm text-on-surface font-semibold">
                        {cat.ticker} · {cat.headline}
                      </span>
                      <span
                        className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                          (() => {
                            const dir = getPercentChangeDirection(cat.shockPct);
                            return dir === 'positive'
                              ? 'text-profit'
                              : dir === 'negative'
                                ? 'text-danger'
                                : 'text-on-surface-muted';
                          })()
                        }`}
                      >
                        {formatPercent(cat.shockPct, { signed: true })}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      {cat.whyItMoved}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Newly Telegraphed Alerts */}
            {report.newlyTelegraphedCatalysts.length > 0 && (
              <div className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-outline">
                <span className="font-sans text-label-sm font-semibold text-caution">
                  New Desk Research Alerts
                </span>
                {report.newlyTelegraphedCatalysts.map((cat) => (
                  <p
                    key={cat.instanceId}
                    className="font-body text-body-sm text-on-surface-variant"
                  >
                    <span className="font-mono text-mono-sm text-caution">
                      {cat.ticker}
                    </span>{' '}
                    (Wk {cat.fireWeek}): {cat.previewReport}
                  </p>
                ))}
              </div>
            )}

            {/* Top Movers */}
            {report.topMovers.length > 0 && (
              <div className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-outline">
                <span className="font-sans text-label-sm font-semibold text-on-surface-variant">
                  Top Movers
                </span>
                <div className="grid grid-cols-3 gap-gutter-xs">
                  {report.topMovers.slice(0, 3).map((m) => (
                    <div
                      key={m.ticker}
                      className="rounded-sm bg-surface border border-outline px-gutter-sm py-gutter-xs flex flex-col items-center"
                    >
                      <span className="font-mono text-mono-sm text-on-surface font-semibold">
                        {m.ticker}
                      </span>
                      <span
                        className={`font-mono text-mono-sm tabular-nums ${
                          (() => {
                            const dir = getPercentChangeDirection(m.returnPct);
                            return dir === 'positive'
                              ? 'text-profit'
                              : dir === 'negative'
                                ? 'text-danger'
                                : 'text-on-surface-muted';
                          })()
                        }`}
                      >
                        {formatPercent(m.returnPct, { signed: true })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Modal Footer Actions */}
        <footer className="px-gutter-xl py-gutter-md border-t border-outline bg-surface rounded-b-lg">
          {isTerminal ? (
            <div className="grid grid-cols-2 gap-gutter-sm">
              <button
                type="button"
                disabled={isSaving}
                onClick={onBackToDesks}
                className="min-h-[48px] rounded-full bg-surface-elevated border border-outline text-on-surface font-sans text-label-md font-semibold hover:border-outline-variant"
              >
                Back to Desks
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={onReplay}
                className="min-h-[48px] rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold hover:opacity-90 disabled:opacity-40"
              >
                Replay (New Seed)
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onContinue}
              className="w-full min-h-[48px] rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold hover:opacity-90 active:scale-[0.99] transition-opacity duration-100 ease-out"
            >
              Continue to Week {run.week}
            </button>
          )}
        </footer>
      </section>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
