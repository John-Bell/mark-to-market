import type { RunState } from '../../domain/engine/types';
import type { ScenarioPack } from '../../domain/schema/scenarioPack';
import type {
  DeskPerformanceViewModel,
  PortfolioMetricsViewModel,
} from '../../store/selectors';
import {
  formatMoney,
  formatPercent,
  getPercentChangeDirection,
} from '../format';
import { NavPerformanceChart } from '../components/NavPerformanceChart';
import { TermButton } from '../components/TermButton';
import type { GlossaryTermId } from '../glossary';

interface DeskScreenProps {
  readonly run: RunState;
  readonly pack: ScenarioPack;
  readonly metrics: PortfolioMetricsViewModel;
  readonly performance: DeskPerformanceViewModel;
  readonly onInspectTerm?: (termId: GlossaryTermId) => void;
}

export function DeskScreen({
  run,
  pack,
  metrics,
  performance,
  onInspectTerm,
}: DeskScreenProps) {
  const sym = pack.rules.currencySymbol;
  const { quarterlyReview, regimeOdds, navSeries } = performance;

  const isBeatingQtrHurdle =
    quarterlyReview.trailingQuarterlyNavReturnPct >= quarterlyReview.hurdlePct;
  const navDir = getPercentChangeDirection(metrics.navReturnPct);
  const navToneClass =
    navDir === 'positive'
      ? 'text-profit'
      : navDir === 'negative'
        ? 'text-danger'
        : 'text-on-surface-muted';
  const qtrDir = getPercentChangeDirection(
    quarterlyReview.trailingQuarterlyNavReturnPct,
  );
  const qtrToneClass =
    qtrDir === 'positive'
      ? 'text-profit'
      : qtrDir === 'negative'
        ? 'text-danger'
        : 'text-on-surface-muted';

  return (
    <main className="flex-1 px-page-margin pt-gutter-lg pb-tabbar-safe flex flex-col gap-gutter-lg">
      {/* Performance Chart Card: Unit NAV vs Hurdle, separated from AUM */}
      <article className="bg-surface border border-outline rounded-md p-gutter-lg flex flex-col gap-gutter-md">
        <header className="flex items-start justify-between gap-gutter-sm">
          <div className="flex flex-col gap-gutter-xs items-start">
            <h1 className="font-sans text-title-md font-semibold text-on-surface">
              <TermButton termId="unit-nav" onInspectTerm={onInspectTerm} showIcon>
                Unit NAV vs.{' '}
                {formatPercent(pack.rules.quarterlyHurdlePct, { signed: true })}{' '}
                Quarterly Hurdle
              </TermButton>
            </h1>
            <span className="font-body text-body-sm text-on-surface-variant">
              Time-weighted fund performance (unaffected by LP flows)
            </span>
          </div>
          <span
            className={`font-mono text-mono-md font-semibold tabular-nums shrink-0 ${navToneClass}`}
          >
            {formatPercent(metrics.navReturnPct, { signed: true })} NAV
          </span>
        </header>

        {/* Separated NAV Return vs AUM vs Max Drawdown */}
        <div className="grid grid-cols-3 gap-gutter-sm py-gutter-sm border-y border-outline">
          <div className="flex flex-col items-start gap-gutter-xs">
            <TermButton
              termId="unit-nav"
              onInspectTerm={onInspectTerm}
              className="font-sans text-label-sm text-on-surface-variant"
            >
              Fund Return (NAV)
            </TermButton>
            <span
              className={`font-mono text-mono-md tabular-nums ${navToneClass}`}
            >
              {formatPercent(metrics.navReturnPct, { signed: true })}
            </span>
          </div>
          <div className="flex flex-col items-start gap-gutter-xs border-x border-outline px-gutter-sm min-w-0">
            <TermButton
              termId="net-equity"
              onInspectTerm={onInspectTerm}
              className="font-sans text-label-sm text-on-surface-variant"
            >
              AUM (Equity)
            </TermButton>
            <span className="font-mono text-mono-md text-on-surface tabular-nums truncate w-full">
              {formatMoney(metrics.equityPence, sym, { decimals: 0 })}
            </span>
          </div>
          <div className="flex flex-col items-end gap-gutter-xs text-right">
            <TermButton
              termId="max-drawdown"
              onInspectTerm={onInspectTerm}
              className="font-sans text-label-sm text-on-surface-variant"
            >
              Max Drawdown
            </TermButton>
            <span className="font-mono text-mono-md text-danger tabular-nums">
              -{formatPercent(run.maxDrawdownPct)}
            </span>
          </div>
        </div>

        <div className="w-full">
          <NavPerformanceChart
            series={navSeries}
            label={`Unit NAV Index vs ${pack.rules.quarterlyHurdlePct}% quarterly hurdle`}
          />
          <div className="flex items-center justify-between gap-gutter-xs pt-gutter-xs font-mono text-[11px] leading-tight text-on-surface-variant tabular-nums whitespace-nowrap">
            <span>Start 100.0</span>
            <span>
              {run.weeksCompleted > 0
                ? `--- Hurdle ${formatPercent(pack.rules.quarterlyHurdlePct, { signed: true })}/Qtr`
                : `Hurdle ${formatPercent(pack.rules.quarterlyHurdlePct, { signed: true })} (Wk 1+)`}
            </span>
            <span className="text-on-surface">
              Wk {run.weeksCompleted} ({metrics.navIndex.toFixed(1)})
            </span>
          </div>
        </div>
      </article>

      {/* Quarterly Investor Review Card */}
      {quarterlyReview.enabled && (
        <article className="bg-surface-elevated border border-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md">
          <header className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-sans text-title-md font-semibold text-on-surface">
              <TermButton
                termId="quarterly-redemptions"
                onInspectTerm={onInspectTerm}
                showIcon
              >
                Quarterly Investor Review
              </TermButton>
            </h2>
            {quarterlyReview.nextReviewWeek !== null && (
              <span className="px-gutter-sm py-gutter-xs rounded-sm bg-caution-container text-on-caution-container font-mono text-mono-sm tabular-nums shrink-0">
                {quarterlyReview.weeksLeft}{' '}
                {quarterlyReview.weeksLeft === 1 ? 'Week' : 'Weeks'} Left (Wk{' '}
                {quarterlyReview.nextReviewWeek})
              </span>
            )}
          </header>

          <div className="flex flex-col gap-gutter-sm">
            <div className="w-full h-2 rounded-full bg-surface overflow-hidden border border-outline">
              <div
                className={`h-full rounded-full transition-all duration-100 ease-out ${
                  isBeatingQtrHurdle ? 'bg-long' : 'bg-caution'
                }`}
                style={{ width: `${quarterlyReview.progressPct}%` }}
              />
            </div>

            <p className="font-body text-body-sm text-on-surface-variant tabular-nums">
              Q{quarterlyReview.quarterNumber} Trailing NAV:{' '}
              <span className={`font-bold ${qtrToneClass}`}>
                {formatPercent(quarterlyReview.trailingQuarterlyNavReturnPct, {
                  signed: true,
                })}
              </span>{' '}
              vs{' '}
              <span className="text-on-surface font-bold">
                {formatPercent(quarterlyReview.hurdlePct, { signed: true })}
              </span>{' '}
              hurdle ·{' '}
              {isBeatingQtrHurdle ? (
                <span className="text-profit font-bold">
                  On track for LP inflow
                </span>
              ) : (
                <>
                  Need{' '}
                  <span className="text-caution font-bold">
                    +{quarterlyReview.gapToHurdlePct.toFixed(1)}%
                  </span>{' '}
                  to avoid {quarterlyReview.redemptionPctOnMiss}% redemption
                </>
              )}
            </p>
          </div>
        </article>
      )}

      {/* Weekly Carry & Cash-Flow Breakdown Card */}
      {pack.uiUnlocks.showCarryBreakdown && (
        <article className="bg-surface border border-outline rounded-md p-gutter-lg flex flex-col gap-gutter-md">
          <header className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-sans text-title-md font-semibold text-on-surface">
              <TermButton termId="weekly-carry" onInspectTerm={onInspectTerm} showIcon>
                Weekly Carry &amp; Cash-Flow Breakdown
              </TermButton>
            </h2>
            <span
              className={`font-mono text-mono-sm tabular-nums shrink-0 ${
                metrics.weeklyCarry.totalCarryCostPence > 0
                  ? 'text-danger'
                  : 'text-on-surface-variant'
              }`}
            >
              {metrics.weeklyCarry.totalCarryCostPence > 0
                ? formatMoney(-metrics.weeklyCarry.totalCarryCostPence, sym, {
                    decimals: 0,
                  })
                : formatMoney(0, sym, { decimals: 0 })}{' '}
              / wk
            </span>
          </header>

          <div className="flex flex-col gap-gutter-sm border-t border-outline pt-gutter-sm">
            <span className="font-sans text-label-sm text-on-surface-variant uppercase tracking-wider">
              Projected Weekly Carry
            </span>
            <dl className="grid grid-cols-2 gap-y-gutter-xs">
              <dt className="font-body text-body-md text-on-surface-variant">
                <TermButton termId="borrow-fees" onInspectTerm={onInspectTerm}>
                  Borrow Fees
                </TermButton>
              </dt>
              <dd
                className={`font-mono text-mono-md text-right tabular-nums ${
                  metrics.weeklyCarry.borrowFeesPence > 0
                    ? 'text-danger'
                    : 'text-on-surface-variant'
                }`}
              >
                {metrics.weeklyCarry.borrowFeesPence > 0
                  ? formatMoney(-metrics.weeklyCarry.borrowFeesPence, sym, {
                      decimals: 0,
                    })
                  : formatMoney(0, sym, { decimals: 0 })}
              </dd>

              <dt className="font-body text-body-md text-on-surface-variant">
                <TermButton termId="cash-debit" onInspectTerm={onInspectTerm}>
                  Margin Interest
                </TermButton>
              </dt>
              <dd
                className={`font-mono text-mono-md text-right tabular-nums ${
                  metrics.weeklyCarry.marginInterestPence > 0
                    ? 'text-danger'
                    : 'text-on-surface-variant'
                }`}
              >
                {metrics.weeklyCarry.marginInterestPence > 0
                  ? formatMoney(-metrics.weeklyCarry.marginInterestPence, sym, {
                      decimals: 0,
                    })
                  : formatMoney(0, sym, { decimals: 0 })}
              </dd>
            </dl>
          </div>

          <div className="flex flex-col gap-gutter-sm border-t border-outline pt-gutter-sm">
            <span className="font-sans text-label-sm text-on-surface-variant uppercase tracking-wider">
              Cumulative Trading Cash Flows
            </span>
            <dl className="grid grid-cols-2 gap-y-gutter-xs">
              <dt className="font-body text-body-md text-on-surface-variant">
                Cumulative Carry Paid
              </dt>
              <dd
                className={`font-mono text-mono-md text-right tabular-nums ${
                  run.cumulativeCarryPence > 0
                    ? 'text-danger'
                    : 'text-on-surface-variant'
                }`}
              >
                {run.cumulativeCarryPence > 0
                  ? formatMoney(-run.cumulativeCarryPence, sym, { decimals: 0 })
                  : formatMoney(0, sym, { decimals: 0 })}
              </dd>

              <dt className="font-body text-body-md text-on-surface-variant">
                Long Dividends Received
              </dt>
              <dd
                className={`font-mono text-mono-md text-right tabular-nums ${
                  run.cumulativeDividendsReceivedPence > 0
                    ? 'text-profit'
                    : 'text-on-surface-variant'
                }`}
              >
                {formatMoney(run.cumulativeDividendsReceivedPence, sym, {
                  decimals: 0,
                  signed: true,
                })}
              </dd>

              <dt className="font-body text-body-md text-on-surface-variant">
                Short Dividends Paid
              </dt>
              <dd
                className={`font-mono text-mono-md text-right tabular-nums ${
                  run.cumulativeDividendsPaidPence > 0
                    ? 'text-danger'
                    : 'text-on-surface-variant'
                }`}
              >
                {run.cumulativeDividendsPaidPence > 0
                  ? formatMoney(-run.cumulativeDividendsPaidPence, sym, {
                      decimals: 0,
                    })
                  : formatMoney(0, sym, { decimals: 0 })}
              </dd>
            </dl>
          </div>

          {pack.mechanics.enableRedemptions && (
            <div className="flex flex-col gap-gutter-sm border-t border-outline pt-gutter-sm">
              <span className="font-sans text-label-sm text-on-surface-variant uppercase tracking-wider">
                LP AUM Flows (Excluded from NAV Return)
              </span>
              <dl className="grid grid-cols-2 gap-y-gutter-xs">
                <dt className="font-body text-body-md text-on-surface-variant">
                  LP Inflows
                </dt>
                <dd
                  className={`font-mono text-mono-md text-right tabular-nums ${
                    run.totalInflowsPence > 0
                      ? 'text-profit'
                      : 'text-on-surface-variant'
                  }`}
                >
                  {formatMoney(run.totalInflowsPence, sym, {
                    decimals: 0,
                    signed: true,
                  })}
                </dd>

                <dt className="font-body text-body-md text-on-surface-variant">
                  LP Redemptions
                </dt>
                <dd
                  className={`font-mono text-mono-md text-right tabular-nums ${
                    run.totalRedemptionsPence > 0
                      ? 'text-caution'
                      : 'text-on-surface-variant'
                  }`}
                >
                  {run.totalRedemptionsPence > 0
                    ? formatMoney(-run.totalRedemptionsPence, sym, {
                        decimals: 0,
                      })
                    : formatMoney(0, sym, { decimals: 0 })}
                </dd>
              </dl>
            </div>
          )}
        </article>
      )}

      {/* Macro & Regime Odds Card */}
      <article className="bg-surface border border-outline rounded-md p-gutter-lg flex flex-col gap-gutter-md">
        <header className="flex items-center justify-between gap-gutter-sm">
          <h2 className="font-sans text-title-md font-semibold text-on-surface">
            <TermButton termId="market-regime" onInspectTerm={onInspectTerm} showIcon>
              Macro &amp; Regime Odds
            </TermButton>
          </h2>
          <span className="font-mono text-mono-sm text-on-surface-variant">
            Scenario Weights
          </span>
        </header>

        <div className="flex flex-col gap-gutter-sm">
          {regimeOdds.map((item) => {
            const barClass =
              item.regime === 'grindUp'
                ? 'bg-long'
                : item.regime === 'riskOff'
                  ? 'bg-danger'
                  : item.regime === 'squeezeMania'
                    ? 'bg-caution'
                    : 'bg-on-surface-variant';

            return (
              <div key={item.regime} className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <span
                    className={`font-sans text-label-sm ${
                      item.isCurrent
                        ? 'text-on-surface font-semibold'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    {item.label}
                    {item.isCurrent ? ' · Active' : ''}
                  </span>
                  <span
                    className={`font-mono text-mono-sm tabular-nums ${
                      item.isCurrent
                        ? 'text-on-surface font-semibold'
                        : 'text-on-surface-variant'
                    }`}
                  >
                    {item.pct}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-surface-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full ${barClass}`}
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </article>
    </main>
  );
}
