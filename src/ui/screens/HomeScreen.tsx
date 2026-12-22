import { useRef, useState } from 'react';
import type { PlayerProfile, PlayerSettings } from '../../db/types';
import type {
  ActiveRunCardViewModel,
  CompletedRunCardViewModel,
} from '../../store/selectors';
import type {
  CustomPackImportResult,
  PackStatusEntry,
} from '../../services/packRegistry';
import {
  derivePackMechanicTags,
  formatMoney,
  formatPercent,
  formatWeekCounter,
  formatWeekShort,
  getCushionDisplay,
  getPercentChangeDirection,
} from '../format';
import {
  BrandMarkIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  CloseIcon,
  HelpCircleIcon,
  LockIcon,
  SettingsIcon,
  TrashIcon,
  UploadIcon,
} from '../components/Icons';

interface HomeScreenProps {
  readonly activeRunCards: readonly ActiveRunCardViewModel[];
  readonly completedRunCards: readonly CompletedRunCardViewModel[];
  readonly packItems: readonly PackStatusEntry[];
  readonly profile: PlayerProfile;
  readonly isSaving: boolean;
  readonly onResumeRun: (runId: string) => void;
  readonly onStartNewRun: (packId: string) => void;
  readonly onAbandonRun: (runId: string) => void;
  readonly onImportCustomPack: (
    rawJsonText: string,
  ) => Promise<CustomPackImportResult>;
  readonly onRemoveCustomPack: (packId: string) => void;
  readonly onUpdateSettings: (partial: Partial<PlayerSettings>) => void;
  readonly onOpenGlossary?: () => void;
}

export function HomeScreen({
  activeRunCards,
  completedRunCards,
  packItems,
  profile,
  isSaving,
  onResumeRun,
  onStartNewRun,
  onAbandonRun,
  onImportCustomPack,
  onRemoveCustomPack,
  onUpdateSettings,
  onOpenGlossary,
}: HomeScreenProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importDetails, setImportDetails] = useState<readonly string[]>([]);
  const [confirmAbandonRunId, setConfirmAbandonRunId] = useState<string | null>(
    null,
  );
  const [confirmDeletePackId, setConfirmDeletePackId] = useState<string | null>(
    null,
  );
  const [activePackPrompt, setActivePackPrompt] =
    useState<PackStatusEntry | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const unlockedCount = packItems.filter((p) => p.status !== 'locked').length;

  const handlePackClick = (entry: PackStatusEntry) => {
    if (entry.status === 'locked' || isSaving) {
      return;
    }
    if (entry.activeRunId) {
      setActivePackPrompt(entry);
      return;
    }
    onStartNewRun(entry.pack.packId);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      setImportError(null);
      setImportDetails([]);
    } catch {
      setImportError('Unable to read the selected file.');
    }
    e.target.value = '';
  };

  const handleImportSubmit = async () => {
    if (!importText.trim()) {
      setImportError('Paste scenario pack JSON or choose a .json file first.');
      setImportDetails([]);
      return;
    }
    const result = await onImportCustomPack(importText);
    if (!result.ok) {
      setImportError(result.error);
      setImportDetails(result.details ?? []);
      return;
    }
    setImportText('');
    setImportError(null);
    setImportDetails([]);
    setImportOpen(false);
  };

  return (
    <div className="min-h-dvh w-full max-w-[440px] mx-auto bg-background flex flex-col justify-between pt-safe-top pb-safe-bottom px-page-margin">
      <main className="flex flex-col gap-section pb-gutter-xl">
        {/* Brand Header */}
        <header className="flex items-start justify-between pt-gutter-sm gap-gutter-sm">
          <div className="flex flex-col gap-gutter-xs">
            <div className="flex items-center gap-gutter-sm">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-surface-elevated border border-outline shrink-0">
                <BrandMarkIcon size={20} />
              </span>
              <h1 className="font-sans text-display-lg-mobile font-bold text-on-background tracking-tight">
                Mark to Market
              </h1>
            </div>
            <p className="font-body text-body-md text-on-surface-variant">
              Leveraged Trading &amp; Survival
            </p>
          </div>

          <div className="flex items-center gap-gutter-xs shrink-0">
            {onOpenGlossary && (
              <button
                type="button"
                onClick={onOpenGlossary}
                aria-label="Desk Primer & Glossary"
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-md bg-surface border border-outline text-on-surface-variant hover:text-on-surface hover:border-outline-variant transition-colors duration-100 ease-out shrink-0"
              >
                <HelpCircleIcon size={20} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Desk Settings"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-md bg-surface border border-outline text-on-surface-variant hover:text-on-surface hover:border-outline-variant transition-colors duration-100 ease-out shrink-0"
            >
              <SettingsIcon size={20} />
            </button>
          </div>
        </header>

        {/* Active Run Cards (strictly from packSnapshot) */}
        {activeRunCards.length > 0 && (
          <section aria-label="Active Runs" className="flex flex-col gap-gutter-md">
            {activeRunCards.map((runCard) => {
              const cushion = getCushionDisplay(runCard.marginCushionPct);
              const cushionChipClass =
                cushion.tone === 'long'
                  ? 'bg-long-container text-on-long-container'
                  : cushion.tone === 'caution'
                    ? 'bg-caution-container text-on-caution-container'
                    : cushion.tone === 'danger'
                      ? 'bg-danger-container text-on-danger-container'
                      : 'bg-surface border border-outline text-on-surface-variant';
              const isConfirmingAbandon = confirmAbandonRunId === runCard.runId;

              return (
                <article
                  key={runCard.runId}
                  className="bg-surface-elevated border border-outline-variant rounded-md p-gutter-lg flex flex-col gap-gutter-md"
                >
                  <header className="flex items-start justify-between gap-gutter-sm">
                    <div className="flex flex-col gap-gutter-xs min-w-0">
                      <span className="font-sans text-label-sm font-semibold text-on-short-container uppercase tracking-wider">
                        Active Desk
                      </span>
                      <h2 className="font-sans text-headline-md font-semibold text-on-surface truncate">
                        Resume Active Run
                      </h2>
                    </div>

                    {runCard.showMarginCushion && (
                      <span
                        className={`inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm font-sans text-label-sm font-semibold tabular-nums shrink-0 ${cushionChipClass}`}
                      >
                        {runCard.marginCushionPct === null
                          ? 'No Exposure'
                          : `${cushion.valueLabel} Cushion`}
                      </span>
                    )}
                  </header>

                  <div className="grid grid-cols-3 gap-gutter-sm py-gutter-sm border-y border-outline">
                    <div className="flex flex-col gap-gutter-xs min-w-0">
                      <span className="font-sans text-label-sm text-on-surface-variant">
                        Scenario
                      </span>
                      <span className="font-mono text-mono-sm text-on-surface truncate">
                        {runCard.packTitle}
                      </span>
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-sans text-label-sm text-on-surface-variant">
                        Turn
                      </span>
                      <span className="font-mono text-mono-md text-on-surface tabular-nums">
                        {formatWeekShort(runCard.week, runCard.totalWeeks)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-gutter-xs text-right">
                      <span className="font-sans text-label-sm text-on-surface-variant">
                        Net Equity
                      </span>
                      <span
                        className={`font-mono text-mono-md tabular-nums ${
                          (() => {
                            const dir = getPercentChangeDirection(
                              runCard.navReturnPct,
                            );
                            return dir === 'positive'
                              ? 'text-profit'
                              : dir === 'negative'
                                ? 'text-danger'
                                : 'text-on-surface';
                          })()
                        }`}
                      >
                        {formatMoney(
                          runCard.equityPence,
                          runCard.currencySymbol,
                          { decimals: 0 },
                        )}
                      </span>
                    </div>
                  </div>

                  <footer className="flex flex-col gap-gutter-sm">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className="font-body text-body-sm text-on-surface-variant">
                        {formatWeekCounter(runCard.week, runCard.totalWeeks)} ·{' '}
                        {runCard.currentRegimeLabel}
                      </span>
                      <div className="flex items-center gap-gutter-sm shrink-0">
                        {!isConfirmingAbandon && (
                          <button
                            type="button"
                            onClick={() => setConfirmAbandonRunId(runCard.runId)}
                            disabled={isSaving}
                            className="inline-flex items-center justify-center min-h-[44px] px-gutter-md rounded-full bg-surface border border-outline text-on-surface-variant font-sans text-label-sm font-semibold hover:text-danger hover:border-danger/40 transition-colors duration-100 ease-out"
                          >
                            Abandon
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onResumeRun(runCard.runId)}
                          disabled={isSaving}
                          className="inline-flex items-center justify-center min-h-[44px] px-gutter-lg rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold hover:opacity-90 active:scale-[0.98] disabled:opacity-40 transition-opacity duration-100 ease-out"
                        >
                          Resume Desk →
                        </button>
                      </div>
                    </div>

                    {isConfirmingAbandon && (
                      <div className="flex items-center justify-between gap-gutter-sm rounded-md bg-danger-container border border-danger/40 px-gutter-md py-gutter-sm">
                        <span className="font-body text-body-sm text-on-danger-container">
                          Delete this saved run permanently?
                        </span>
                        <div className="flex items-center gap-gutter-xs shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmAbandonRunId(null)}
                            className="min-h-[36px] px-gutter-sm rounded-sm bg-surface border border-outline text-on-surface font-sans text-label-sm"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmAbandonRunId(null);
                              onAbandonRun(runCard.runId);
                            }}
                            className="min-h-[36px] px-gutter-sm rounded-sm bg-danger text-on-danger font-sans text-label-sm font-semibold"
                          >
                            Confirm Abandon
                          </button>
                        </div>
                      </div>
                    )}
                  </footer>
                </article>
              );
            })}
          </section>
        )}

        {/* Scenario Packs Stack */}
        <section aria-label="Scenario Packs" className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-sans text-title-md font-semibold text-on-background">
              Scenario Packs
            </h2>
            <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
              {unlockedCount} / {packItems.length} Unlocked
            </span>
          </div>

          <div className="flex flex-col gap-gutter-sm">
            {packItems.map((entry) => {
              const { pack, status, source, activeRunId, bestGrade, bestNavReturnPct } =
                entry;
              const isLocked = status === 'locked';
              const tags = derivePackMechanicTags(pack);
              const isConfirmingDelete = confirmDeletePackId === pack.packId;

              const statusBadge =
                status === 'mastered' ? (
                  <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm bg-long-container text-on-long-container font-sans text-label-sm font-semibold shrink-0">
                    <CheckCircleIcon size={14} />
                    Mastered
                  </span>
                ) : status === 'cleared' ? (
                  <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm bg-profit-container text-on-profit-container font-sans text-label-sm font-semibold shrink-0">
                    <CheckCircleIcon size={14} />
                    Cleared
                  </span>
                ) : activeRunId ? (
                  <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-short-container text-on-short-container font-sans text-label-sm font-semibold shrink-0">
                    Active
                  </span>
                ) : isLocked ? (
                  <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm bg-surface border border-outline text-on-surface-variant font-sans text-label-sm font-semibold shrink-0">
                    <LockIcon size={13} />
                    Locked
                  </span>
                ) : (
                  <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm bg-surface-elevated border border-outline text-on-surface font-sans text-label-sm font-semibold shrink-0">
                    Unlocked
                  </span>
                );

              return (
                <div
                  key={pack.packId}
                  className={`rounded-md border p-gutter-lg flex flex-col gap-gutter-sm transition-colors duration-100 ease-out ${
                    isLocked
                      ? 'bg-surface-muted border-outline opacity-75'
                      : activeRunId
                        ? 'bg-surface border-outline-variant'
                        : 'bg-surface border-outline hover:border-outline-variant'
                  }`}
                >
                  <button
                    type="button"
                    disabled={isLocked || isSaving}
                    onClick={() => handlePackClick(entry)}
                    className="w-full text-left flex flex-col gap-gutter-sm disabled:cursor-not-allowed"
                  >
                    <div className="flex items-start justify-between gap-gutter-sm">
                      <div className="flex flex-col gap-gutter-xs min-w-0">
                        <div className="flex items-center gap-gutter-xs flex-wrap">
                          <h3 className="font-sans text-title-md font-semibold text-on-surface">
                            {pack.title}
                          </h3>
                          {source === 'custom' && (
                            <span className="px-1.5 py-0.5 rounded-sm bg-short-container text-on-short-container font-mono text-[11px]">
                              Custom
                            </span>
                          )}
                        </div>
                        <p className="font-body text-body-sm text-on-surface-variant">
                          {pack.subtitle}
                        </p>
                      </div>
                      {statusBadge}
                    </div>

                    {!isLocked && pack.description && (
                      <p className="font-body text-body-sm text-on-surface-muted leading-snug">
                        {pack.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-gutter-xs">
                      {tags.map((tag) => (
                        <span
                          key={tag}
                          className="font-mono text-mono-sm text-on-surface-variant bg-surface-muted border border-outline px-gutter-sm py-gutter-xs rounded-sm tabular-nums"
                        >
                          {tag}
                        </span>
                      ))}
                      {pack.rules.quarterlyHurdlePct > 0 && (
                        <span className="font-mono text-mono-sm text-profit bg-profit-container px-gutter-sm py-gutter-xs rounded-sm tabular-nums">
                          Hurdle {formatPercent(pack.rules.quarterlyHurdlePct, { signed: true })}
                        </span>
                      )}
                    </div>

                    {(bestGrade !== null || bestNavReturnPct !== null) && (
                      <div className="flex items-center gap-gutter-md pt-gutter-xs border-t border-outline/60 font-mono text-mono-sm tabular-nums">
                        {bestGrade !== null && (
                          <span className="text-on-surface-variant">
                            Best Grade:{' '}
                            <strong className="text-on-surface">{bestGrade}</strong>
                          </span>
                        )}
                        {bestNavReturnPct !== null && (
                          <span className="text-on-surface-variant">
                            Best NAV:{' '}
                            <strong
                              className={
                                (() => {
                                  const dir =
                                    getPercentChangeDirection(bestNavReturnPct);
                                  return dir === 'positive'
                                    ? 'text-profit'
                                    : dir === 'negative'
                                      ? 'text-danger'
                                      : 'text-on-surface-muted';
                                })()
                              }
                            >
                              {formatPercent(bestNavReturnPct, { signed: true })}
                            </strong>
                          </span>
                        )}
                      </div>
                    )}
                  </button>

                  {source === 'custom' && (
                    <div className="pt-gutter-xs border-t border-outline flex flex-col gap-gutter-xs">
                      {!isConfirmingDelete ? (
                        <div className="flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePackId(pack.packId)}
                            className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-sm rounded-sm text-on-surface-variant hover:text-danger font-sans text-label-sm"
                          >
                            <TrashIcon size={14} />
                            Remove Custom Pack
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-gutter-xs rounded-sm bg-danger-container border border-danger/40 p-gutter-sm">
                          <p className="font-body text-body-sm text-on-danger-container">
                            Remove this pack from the library? Active and completed runs keep their saved snapshot.
                          </p>
                          <div className="flex items-center justify-end gap-gutter-xs">
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePackId(null)}
                              className="min-h-[36px] px-gutter-sm rounded-sm bg-surface border border-outline text-on-surface font-sans text-label-sm"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeletePackId(null);
                                onRemoveCustomPack(pack.packId);
                              }}
                              className="min-h-[36px] px-gutter-sm rounded-sm bg-danger text-on-danger font-sans text-label-sm font-semibold"
                            >
                              Delete Pack
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Completed Runs Glance List */}
        {completedRunCards.length > 0 && (
          <section aria-label="Completed Runs">
            <details className="bg-surface border border-outline rounded-md group">
              <summary className="flex items-center justify-between min-h-[44px] px-gutter-lg py-gutter-md cursor-pointer list-none">
                <span className="font-sans text-label-md font-semibold text-on-surface">
                  Completed Runs ({completedRunCards.length})
                </span>
                <ChevronDownIcon
                  size={18}
                  className="text-on-surface-variant group-open:rotate-180 transition-transform duration-100 ease-out"
                />
              </summary>
              <ul className="px-gutter-lg pb-gutter-md pt-gutter-sm border-t border-outline flex flex-col gap-gutter-sm">
                {completedRunCards.slice(0, 8).map((item) => (
                  <li
                    key={item.runId}
                    className="flex items-center justify-between gap-gutter-sm py-gutter-xs border-b border-outline/60 last:border-b-0"
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="font-sans text-label-md text-on-surface truncate">
                        {item.packTitle}
                      </span>
                      <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                        {formatWeekShort(item.weeksCompleted, item.totalWeeks)} ·{' '}
                        {formatMoney(item.finalAumPence, item.currencySymbol, {
                          decimals: 0,
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-gutter-sm shrink-0">
                      <span
                        className={`font-mono text-mono-sm tabular-nums ${
                          (() => {
                            const dir = getPercentChangeDirection(
                              item.totalReturnPct,
                            );
                            return dir === 'positive'
                              ? 'text-profit'
                              : dir === 'negative'
                                ? 'text-danger'
                                : 'text-on-surface-muted';
                          })()
                        }`}
                      >
                        {formatPercent(item.totalReturnPct, { signed: true })}
                      </span>
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-sm font-mono text-mono-sm font-semibold ${
                          item.grade === 'F'
                            ? 'bg-danger-container text-on-danger-container'
                            : item.grade === 'S' || item.grade === 'A'
                              ? 'bg-long-container text-on-long-container'
                              : 'bg-surface-elevated border border-outline text-on-surface'
                        }`}
                      >
                        {item.grade}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          </section>
        )}
      </main>

      {/* Secondary Import Action */}
      <footer className="pt-gutter-md pb-gutter-sm flex justify-center">
        <button
          type="button"
          onClick={() => {
            setImportError(null);
            setImportDetails([]);
            setImportOpen(true);
          }}
          className="inline-flex items-center justify-center gap-gutter-sm min-h-[44px] px-gutter-lg py-gutter-sm rounded-md bg-surface border border-outline text-on-surface-variant font-sans text-label-md font-semibold hover:text-on-surface hover:border-outline-variant transition-colors duration-100 ease-out"
        >
          <UploadIcon size={18} />
          <span>Import Pack (.json)</span>
        </button>
      </footer>

      {/* Active Pack Prompt Sheet (Resume vs Start Fresh) */}
      {activePackPrompt && (
        <div className="fixed inset-0 z-50 isolate flex items-end sm:items-center justify-center">
          <div
            className="absolute inset-0 bg-background/80 animate-scrim-enter"
            aria-hidden="true"
            onClick={() => setActivePackPrompt(null)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="active-pack-dialog-title"
            className="relative z-10 w-full max-w-[440px] mx-auto bg-surface border border-outline-variant rounded-t-xl sm:rounded-lg p-gutter-xl pb-safe-bottom flex flex-col gap-gutter-md animate-sheet-enter"
          >
            <header className="flex items-start justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <h2
                  id="active-pack-dialog-title"
                  className="font-sans text-headline-md font-semibold text-on-surface"
                >
                  {activePackPrompt.pack.title}
                </h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  You already have an active run for this scenario pack.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setActivePackPrompt(null)}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mt-2 -mr-2 rounded-full text-on-surface-variant hover:text-on-surface"
              >
                <CloseIcon size={18} />
              </button>
            </header>

            <div className="flex flex-col gap-gutter-sm">
              <button
                type="button"
                onClick={() => {
                  const id = activePackPrompt.activeRunId;
                  setActivePackPrompt(null);
                  if (id) onResumeRun(id);
                }}
                className="w-full min-h-[48px] rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold"
              >
                Resume Active Run
              </button>
              <button
                type="button"
                onClick={() => {
                  const packId = activePackPrompt.pack.packId;
                  setActivePackPrompt(null);
                  onStartNewRun(packId);
                }}
                className="w-full min-h-[48px] rounded-full bg-surface-elevated border border-outline text-on-surface font-sans text-label-md font-semibold hover:border-outline-variant"
              >
                Start Fresh Run (New Seed)
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Settings Sheet */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 isolate flex items-end sm:items-center justify-center">
          <div
            className="absolute inset-0 bg-background/80 animate-scrim-enter"
            aria-hidden="true"
            onClick={() => setSettingsOpen(false)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            className="relative z-10 w-full max-w-[440px] mx-auto bg-surface border border-outline-variant rounded-t-xl sm:rounded-lg p-gutter-xl pb-safe-bottom flex flex-col gap-gutter-lg animate-sheet-enter"
          >
            <header className="flex items-center justify-between gap-gutter-sm">
              <h2
                id="settings-title"
                className="font-sans text-headline-md font-semibold text-on-surface"
              >
                Desk Settings
              </h2>
              <button
                type="button"
                aria-label="Close settings"
                onClick={() => setSettingsOpen(false)}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mr-2 rounded-full text-on-surface-variant hover:text-on-surface"
              >
                <CloseIcon size={20} />
              </button>
            </header>

            <div className="flex flex-col gap-gutter-md">
              <label className="flex items-center justify-between gap-gutter-md bg-surface-muted border border-outline rounded-md p-gutter-md cursor-pointer">
                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-sans text-label-md font-semibold text-on-surface">
                    Risk Officer Nudges
                  </span>
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Show contextual warnings on shorting, HTB borrow, and low margin cushion.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={profile.settings.riskNudgesEnabled}
                  onChange={(e) =>
                    onUpdateSettings({ riskNudgesEnabled: e.target.checked })
                  }
                  className="w-5 h-5 accent-long shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-gutter-md bg-surface-muted border border-outline rounded-md p-gutter-md cursor-pointer">
                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-sans text-label-md font-semibold text-on-surface">
                    Inline Term Hints
                  </span>
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Show dotted tap-to-define labels and info badges on trading metrics. The ? Desk Guide stays available.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={profile.settings.inlineTermHintsEnabled}
                  onChange={(e) =>
                    onUpdateSettings({
                      inlineTermHintsEnabled: e.target.checked,
                    })
                  }
                  className="w-5 h-5 accent-long shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-gutter-md bg-surface-muted border border-outline rounded-md p-gutter-md cursor-pointer">
                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-sans text-label-md font-semibold text-on-surface">
                    Confirm Turn With Warnings
                  </span>
                  <span className="font-body text-body-sm text-on-surface-variant">
                    Prompt before Next Week when cushion is below 10%, catalysts fire, or shorts owe ex-div.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={profile.settings.confirmTurnWithWarnings}
                  onChange={(e) =>
                    onUpdateSettings({
                      confirmTurnWithWarnings: e.target.checked,
                    })
                  }
                  className="w-5 h-5 accent-long shrink-0"
                />
              </label>
            </div>
          </section>
        </div>
      )}

      {/* Import Custom Pack Sheet */}
      {importOpen && (
        <div className="fixed inset-0 z-50 isolate flex items-end sm:items-center justify-center">
          <div
            className="absolute inset-0 bg-background/80 animate-scrim-enter"
            aria-hidden="true"
            onClick={() => setImportOpen(false)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-pack-title"
            className="relative z-10 w-full max-w-[440px] mx-auto max-h-[88dvh] overflow-y-auto bg-surface border border-outline-variant rounded-t-xl sm:rounded-lg p-gutter-xl pb-safe-bottom flex flex-col gap-gutter-md animate-sheet-enter"
          >
            <header className="flex items-center justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <h2
                  id="import-pack-title"
                  className="font-sans text-headline-md font-semibold text-on-surface"
                >
                  Import Scenario Pack
                </h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Upload a validated .json scenario pack or paste raw JSON below.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close import sheet"
                onClick={() => setImportOpen(false)}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mr-2 rounded-full text-on-surface-variant hover:text-on-surface shrink-0"
              >
                <CloseIcon size={20} />
              </button>
            </header>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-gutter-sm rounded-md bg-surface-elevated border border-outline text-on-surface font-sans text-label-md font-semibold hover:border-outline-variant"
            >
              <UploadIcon size={16} />
              Choose .json File
            </button>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-sans text-label-sm font-semibold text-on-surface-variant">
                Scenario Pack JSON
              </span>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={7}
                placeholder='{"schemaVersion": 1, "packId": "my-custom-desk", ...}'
                className="w-full rounded-md bg-surface-muted border border-outline p-gutter-md font-mono text-mono-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-outline-variant"
              />
            </label>

            {importError && (
              <div
                role="alert"
                className="rounded-md bg-danger-container border border-danger/50 p-gutter-md flex flex-col gap-gutter-xs"
              >
                <p className="font-sans text-label-sm font-semibold text-on-danger-container">
                  {importError}
                </p>
                {importDetails.length > 0 && (
                  <ul className="list-disc pl-4 font-mono text-[11px] text-on-danger-container/90 flex flex-col gap-0.5">
                    {importDetails.slice(0, 6).map((detail, idx) => (
                      <li key={idx}>{detail}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleImportSubmit}
              disabled={isSaving}
              className="w-full min-h-[48px] rounded-full bg-primary text-on-primary font-sans text-label-md font-semibold disabled:opacity-40"
            >
              Validate &amp; Import Pack
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
