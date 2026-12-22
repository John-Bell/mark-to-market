import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { ScenarioPack } from '../../domain/schema/scenarioPack';
import { formatPercent } from '../format';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  getActiveDeskConceptIds,
  getGlossaryEntry,
  GLOSSARY_TERMS,
  type GlossaryTermId,
} from '../glossary';
import {
  ChevronDownIcon,
  CloseIcon,
  HelpCircleIcon,
} from '../components/Icons';

interface DeskGuideSheetProps {
  /** Active scenario pack when opened inside a run, or null when opened from Home. */
  readonly pack?: ScenarioPack | null;
  /** True when auto-shown as the first-time briefing upon starting a desk. */
  readonly isIntro?: boolean;
  /** Whether inline tap-to-define dotted underlines are enabled in settings. */
  readonly inlineTermHintsEnabled?: boolean;
  readonly onClose: () => void;
  readonly onInspectTerm?: (termId: GlossaryTermId) => void;
}

export function DeskGuideSheet({
  pack = null,
  isIntro = false,
  inlineTermHintsEnabled = true,
  onClose,
  onInspectTerm,
}: DeskGuideSheetProps) {
  const sym = pack?.rules.currencySymbol ?? '$';
  const activeConceptIds = pack ? getActiveDeskConceptIds(pack) : [];
  const allTermIds = Object.keys(GLOSSARY_TERMS) as GlossaryTermId[];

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
      className="fixed inset-0 z-50 isolate flex items-end sm:items-center justify-center"
      data-testid="desk-guide-sheet"
    >
      <div
        className="absolute inset-0 bg-background/80 animate-scrim-enter"
        aria-hidden="true"
        onClick={onClose}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="desk-guide-title"
        className="relative z-10 w-full max-w-[440px] mx-auto max-h-[88dvh] bg-surface border-t sm:border border-outline-variant rounded-t-xl sm:rounded-lg flex flex-col animate-sheet-enter"
      >
        <div className="overflow-y-auto px-page-margin pt-gutter-md pb-gutter-lg flex flex-col gap-gutter-lg">
          <div className="flex justify-center sm:hidden">
            <span
              className="w-10 h-1 rounded-full bg-outline-variant"
              aria-hidden="true"
            />
          </div>

          <header className="flex items-start justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs min-w-0">
              <div className="flex items-center gap-gutter-xs">
                <HelpCircleIcon
                  size={15}
                  className="text-on-surface-variant shrink-0"
                />
                <span className="font-sans text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
                  {pack
                    ? isIntro
                      ? 'Desk Briefing'
                      : 'Desk Guide'
                    : 'Desk Primer & Glossary'}
                </span>
              </div>
              <h2
                id="desk-guide-title"
                className="font-sans text-headline-lg font-bold text-on-surface"
              >
                {pack ? pack.title : 'How Mark to Market Works'}
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant leading-relaxed">
                {pack
                  ? pack.description
                  : 'Run a weekly long/short hedge fund. Buy stocks you expect to rise, short stocks you expect to fall, manage carry and margin survival, and beat the target hurdle before the final week.'}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close desk guide"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mt-2 -mr-2 rounded-full text-on-surface-variant hover:text-on-surface shrink-0"
            >
              <CloseIcon size={20} />
            </button>
          </header>

          {/* Active Desk Objective Strip */}
          {pack && (
            <section
              aria-label="Desk Rules Summary"
              className="grid grid-cols-2 gap-gutter-sm bg-surface-muted border border-outline rounded-md p-gutter-md"
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-sans text-label-sm text-on-surface-variant">
                  Duration
                </span>
                <span className="font-mono text-mono-md text-on-surface tabular-nums">
                  {pack.rules.totalWeeks} Weeks
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="font-sans text-label-sm text-on-surface-variant">
                  Quarterly Hurdle
                </span>
                <span className="font-mono text-mono-md text-profit tabular-nums">
                  {formatPercent(pack.rules.quarterlyHurdlePct, { signed: true })}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 pt-gutter-xs border-t border-outline">
                <span className="font-sans text-label-sm text-on-surface-variant">
                  Leverage Cap
                </span>
                <span className="font-mono text-mono-md text-on-surface tabular-nums">
                  {pack.mechanics.maxLeverage.toFixed(1)}x Max
                </span>
              </div>
              <div className="flex flex-col gap-0.5 pt-gutter-xs border-t border-outline">
                <span className="font-sans text-label-sm text-on-surface-variant">
                  Shutdown Floor
                </span>
                <span className="font-mono text-mono-md text-caution tabular-nums">
                  {pack.rules.shutdownFloorPct}% of Start
                </span>
              </div>
            </section>
          )}

          {/* Tip about tap-to-define (shown only when inline hints are enabled) */}
          {inlineTermHintsEnabled && (
            <p className="font-body text-body-sm text-on-surface-muted bg-surface-elevated border border-outline rounded-md px-gutter-md py-gutter-sm">
              Tip: Tap any label with a dotted underline (like{' '}
              <span className="border-b border-dotted border-on-surface-muted text-on-surface">
                Beta
              </span>
              ,{' '}
              <span className="border-b border-dotted border-on-surface-muted text-on-surface">
                Weekly Carry
              </span>
              , or{' '}
              <span className="border-b border-dotted border-on-surface-muted text-on-surface">
                Unit NAV
              </span>
              ) anywhere in the app for a quick plain-English breakdown.
            </p>
          )}

          {/* Active Desk Concepts (shown first when inside a run) */}
          {pack && activeConceptIds.length > 0 && (
            <section
              aria-label="Concepts Active on This Desk"
              className="flex flex-col gap-gutter-sm"
            >
              <h3 className="font-sans text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
                Key Concepts on This Desk
              </h3>
              <div className="flex flex-col gap-gutter-sm">
                {activeConceptIds.map((id) => {
                  const entry = getGlossaryEntry(id, sym);
                  return (
                    <div
                      key={id}
                      className="rounded-md bg-surface-muted border border-outline p-gutter-md flex flex-col gap-gutter-xs"
                    >
                      <div className="flex items-center justify-between gap-gutter-sm">
                        <span className="font-sans text-label-md font-semibold text-on-surface">
                          {entry.title}
                        </span>
                        {onInspectTerm && (
                          <button
                            type="button"
                            onClick={() => onInspectTerm(id)}
                            className="font-sans text-label-sm font-semibold text-on-short-container bg-short-container px-gutter-sm py-0.5 rounded-sm shrink-0"
                          >
                            Details
                          </button>
                        )}
                      </div>
                      <p className="font-body text-body-sm text-on-surface-variant leading-relaxed">
                        {entry.summary}
                      </p>
                      <p className="font-body text-body-sm text-on-surface-muted leading-relaxed">
                        {entry.inGameTip}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Full Glossary (collapsible inside a desk, open by category on Home) */}
          {pack ? (
            <details className="bg-surface-muted border border-outline rounded-md group">
              <summary className="flex items-center justify-between min-h-[44px] px-gutter-md py-gutter-sm cursor-pointer list-none">
                <span className="font-sans text-label-md font-semibold text-on-surface">
                  Full Trading Glossary ({allTermIds.length} Terms)
                </span>
                <ChevronDownIcon
                  size={18}
                  className="text-on-surface-variant group-open:rotate-180 transition-transform duration-100 ease-out"
                />
              </summary>
              <div className="px-gutter-md pb-gutter-md pt-gutter-sm border-t border-outline flex flex-col gap-gutter-md">
                {CATEGORY_ORDER.map((cat) => {
                  const items = allTermIds.filter(
                    (id) => GLOSSARY_TERMS[id].category === cat,
                  );
                  return (
                    <div key={cat} className="flex flex-col gap-gutter-xs">
                      <span className="font-sans text-label-sm font-semibold uppercase tracking-wider text-on-surface-muted">
                        {CATEGORY_LABELS[cat]}
                      </span>
                      <div className="flex flex-col gap-gutter-xs">
                        {items.map((id) => {
                          const entry = getGlossaryEntry(id, sym);
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onInspectTerm?.(id)}
                              className="w-full text-left rounded-sm bg-surface border border-outline px-gutter-md py-gutter-sm hover:border-outline-variant transition-colors duration-100 ease-out flex flex-col gap-0.5"
                            >
                              <span className="font-sans text-label-sm font-semibold text-on-surface">
                                {entry.title}
                              </span>
                              <span className="font-body text-body-sm text-on-surface-variant line-clamp-2">
                                {entry.summary}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          ) : (
            <section
              aria-label="Trading Glossary"
              className="flex flex-col gap-gutter-md"
            >
              {CATEGORY_ORDER.map((cat) => {
                const items = allTermIds.filter(
                  (id) => GLOSSARY_TERMS[id].category === cat,
                );
                return (
                  <div key={cat} className="flex flex-col gap-gutter-xs">
                    <h3 className="font-sans text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
                      {CATEGORY_LABELS[cat]}
                    </h3>
                    <div className="flex flex-col gap-gutter-xs">
                      {items.map((id) => {
                        const entry = getGlossaryEntry(id, sym);
                        return (
                          <details
                            key={id}
                            className="rounded-md bg-surface-muted border border-outline group"
                          >
                            <summary className="flex items-center justify-between min-h-[44px] px-gutter-md py-gutter-sm cursor-pointer list-none gap-gutter-sm">
                              <span className="font-sans text-label-md font-semibold text-on-surface">
                                {entry.title}
                              </span>
                              <ChevronDownIcon
                                size={16}
                                className="text-on-surface-variant group-open:rotate-180 transition-transform duration-100 ease-out shrink-0"
                              />
                            </summary>
                            <div className="px-gutter-md pb-gutter-md pt-gutter-xs border-t border-outline flex flex-col gap-gutter-xs">
                              <p className="font-body text-body-sm text-on-surface-variant leading-relaxed">
                                {entry.summary}
                              </p>
                              <p className="font-body text-body-sm text-on-surface-muted leading-relaxed">
                                {entry.inGameTip}
                              </p>
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </div>

        <footer className="px-page-margin pt-gutter-sm pb-safe-bottom border-t border-outline bg-surface">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[48px] rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold hover:opacity-90 active:scale-[0.99] transition-opacity duration-100 ease-out"
          >
            {pack ? (isIntro ? 'Start Trading' : 'Back to Desk') : 'Close Primer'}
          </button>
        </footer>
      </section>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(content, document.body)
    : content;
}
