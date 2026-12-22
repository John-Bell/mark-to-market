import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { ScenarioPack } from '../../domain/schema/scenarioPack';
import type { PortfolioMetricsViewModel } from '../../store/selectors';
import {
  buildTermLiveContext,
  CATEGORY_LABELS,
  getGlossaryEntry,
  type GlossaryTermId,
} from '../glossary';
import { CloseIcon, InfoIcon } from '../components/Icons';

interface TermDefinitionSheetProps {
  readonly termId: GlossaryTermId;
  readonly pack?: ScenarioPack | null;
  readonly metrics?: PortfolioMetricsViewModel | null;
  readonly onClose: () => void;
  readonly onOpenGuide?: () => void;
}

export function TermDefinitionSheet({
  termId,
  pack = null,
  metrics = null,
  onClose,
  onOpenGuide,
}: TermDefinitionSheetProps) {
  const sym = pack?.rules.currencySymbol ?? '$';
  const entry = getGlossaryEntry(termId, sym);
  const liveContext = buildTermLiveContext(termId, pack, metrics);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const content = (
    <div
      className="fixed inset-0 z-[60] isolate flex items-end sm:items-center justify-center"
      data-testid="term-definition-sheet"
    >
      <div
        className="absolute inset-0 bg-background/80 animate-scrim-enter"
        aria-hidden="true"
        onClick={onClose}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="term-definition-title"
        className="relative z-10 w-full max-w-[440px] mx-auto max-h-[82dvh] bg-surface border-t sm:border border-outline-variant rounded-t-xl sm:rounded-lg flex flex-col animate-sheet-enter"
      >
        <div className="overflow-y-auto px-page-margin pt-gutter-md pb-gutter-lg flex flex-col gap-gutter-md">
          <div className="flex justify-center sm:hidden">
            <span
              className="w-10 h-1 rounded-full bg-outline-variant"
              aria-hidden="true"
            />
          </div>

          <header className="flex items-start justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs min-w-0">
              <div className="flex items-center gap-gutter-xs">
                <InfoIcon size={14} className="text-on-surface-variant shrink-0" />
                <span className="font-sans text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
                  {CATEGORY_LABELS[entry.category]}
                </span>
              </div>
              <h2
                id="term-definition-title"
                className="font-sans text-headline-md font-semibold text-on-surface"
              >
                {entry.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close definition"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mt-2 -mr-2 rounded-full text-on-surface-variant hover:text-on-surface shrink-0"
            >
              <CloseIcon size={20} />
            </button>
          </header>

          <p className="font-body text-body-md text-on-surface leading-relaxed">
            {entry.summary}
          </p>

          <div className="rounded-md bg-surface-muted border border-outline p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-sans text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
              On the Desk
            </span>
            <p className="font-body text-body-sm text-on-surface-variant leading-relaxed">
              {entry.inGameTip}
            </p>
          </div>

          {liveContext && (
            <div className="rounded-md bg-surface-elevated border border-outline p-gutter-md flex flex-col gap-gutter-sm">
              <span className="font-sans text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
                {liveContext.heading}
              </span>
              <dl className="grid grid-cols-2 gap-y-gutter-xs gap-x-gutter-sm">
                {liveContext.rows.map((row) => (
                  <div key={row.label} className="contents">
                    <dt className="font-body text-body-sm text-on-surface-variant">
                      {row.label}
                    </dt>
                    <dd className="font-mono text-mono-sm text-on-surface text-right tabular-nums">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
              {liveContext.note && (
                <p className="font-body text-body-sm text-on-surface-muted pt-gutter-xs border-t border-outline">
                  {liveContext.note}
                </p>
              )}
            </div>
          )}
        </div>

        <footer className="px-page-margin pt-gutter-sm pb-safe-bottom border-t border-outline bg-surface flex items-center gap-gutter-sm">
          {onOpenGuide && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenGuide();
              }}
              className="flex-1 min-h-[44px] rounded-full bg-surface-elevated border border-outline text-on-surface font-sans text-label-md font-semibold hover:border-outline-variant"
            >
              Desk Guide
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold hover:opacity-90"
          >
            Got It
          </button>
        </footer>
      </section>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(content, document.body)
    : content;
}
