import type { RunStatus } from '../../domain/engine/types';
import type { ScenarioPack } from '../../domain/schema/scenarioPack';
import type { PortfolioMetricsViewModel } from '../../store/selectors';
import {
  formatMoney,
  formatWeekCounter,
  getCushionDisplay,
} from '../format';
import type { GlossaryTermId } from '../glossary';
import { HelpCircleIcon, ChevronLeftIcon } from './Icons';
import { TermButton } from './TermButton';

interface TopHudProps {
  readonly metrics: PortfolioMetricsViewModel;
  readonly week: number;
  readonly status: RunStatus;
  readonly pack: ScenarioPack;
  readonly isSaving: boolean;
  readonly onBackToDesks: () => void;
  readonly onNextWeek: () => void;
  readonly onOpenGuide?: () => void;
  readonly onInspectTerm?: (termId: GlossaryTermId) => void;
}

export function TopHud({
  metrics,
  week,
  status,
  pack,
  isSaving,
  onBackToDesks,
  onNextWeek,
  onOpenGuide,
  onInspectTerm,
}: TopHudProps) {
  const cushion = getCushionDisplay(metrics.marginCushionPct);
  const canAdvance = status === 'active' && !isSaving;

  const cushionTextColor =
    cushion.tone === 'long'
      ? 'text-long'
      : cushion.tone === 'caution'
        ? 'text-caution'
        : cushion.tone === 'danger'
          ? 'text-danger'
          : 'text-on-surface-variant';

  const cushionBarColor =
    cushion.tone === 'long'
      ? 'bg-long'
      : cushion.tone === 'caution'
        ? 'bg-caution'
        : cushion.tone === 'danger'
          ? 'bg-danger'
          : 'bg-outline-variant';

  return (
    <header className="sticky top-0 z-30 w-full bg-background/95 backdrop-blur-sm border-b border-outline pt-safe-top pb-gutter-md">
      <div className="w-full max-w-[440px] mx-auto px-page-margin flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <button
            type="button"
            onClick={onBackToDesks}
            aria-label="Back to Desks"
            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -ml-2 rounded-md text-on-surface-variant hover:text-on-surface hover:bg-surface-elevated transition-colors duration-100 ease-out shrink-0"
          >
            <ChevronLeftIcon size={20} />
          </button>
          <div className="flex flex-col min-w-0">
            <span className="font-sans text-display-lg-mobile font-bold text-on-background tabular-nums truncate">
              {formatMoney(metrics.equityPence, pack.rules.currencySymbol, {
                decimals: 0,
              })}
            </span>
            <span className="font-sans text-label-sm text-on-surface-variant tabular-nums">
              {formatWeekCounter(week, pack.rules.totalWeeks)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-xs shrink-0">
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              aria-label="Desk Guide"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-full bg-surface border border-outline text-on-surface-variant hover:text-on-surface hover:border-outline-variant transition-colors duration-100 ease-out shrink-0"
            >
              <HelpCircleIcon size={19} />
            </button>
          )}
          <button
            type="button"
            onClick={onNextWeek}
            disabled={!canAdvance}
            className="inline-flex items-center justify-center gap-gutter-xs min-h-[44px] px-gutter-lg py-gutter-sm rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold hover:opacity-90 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed transition-opacity duration-100 ease-out shrink-0"
          >
            <span>{isSaving ? 'Saving…' : 'Next Week →'}</span>
          </button>
        </div>
      </div>

      {pack.uiUnlocks.showMarginCushion && (
        <div
          className="flex flex-col gap-gutter-xs"
          aria-label="Margin Cushion"
        >
          <div className="flex items-center justify-between gap-gutter-sm">
            <TermButton
              termId="margin-cushion"
              onInspectTerm={onInspectTerm}
              showIcon
              className={`font-sans text-label-sm font-semibold tabular-nums ${cushionTextColor}`}
            >
              {metrics.marginCushionPct === null
                ? 'Margin Cushion: No Exposure'
                : `Margin Cushion: ${cushion.valueLabel} · Max Adverse Move`}
            </TermButton>
            <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums shrink-0">
              {cushion.bandLabel}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-surface-elevated overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-100 ease-out ${cushionBarColor}`}
              style={{ width: `${cushion.barWidthPct}%` }}
            />
          </div>
        </div>
      )}
      </div>
    </header>
  );
}
