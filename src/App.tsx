import { useEffect, useMemo, useState } from 'react';
import type { WeekReport } from './domain/engine/types';
import {
  selectActiveRunCards,
  selectCompletedRunCards,
  selectCurrentSummary,
  selectDeskPerformance,
  selectMarketRows,
  selectPackListItems,
  selectPortfolioMetrics,
  selectPositionCards,
  selectTurnWarnings,
  useGameStore,
  type GameStoreState,
} from './store';
import { BottomTabBar, type ActiveTab } from './ui/components/BottomTabBar';
import { ErrorBanner } from './ui/components/ErrorBanner';
import { TopHud } from './ui/components/TopHud';
import type { GlossaryTermId } from './ui/glossary';
import { DeskGuideSheet } from './ui/modals/DeskGuideSheet';
import { TermDefinitionSheet } from './ui/modals/TermDefinitionSheet';
import { TradeDrawer } from './ui/modals/TradeDrawer';
import {
  PreTurnWarningModal,
  TurnResolutionModal,
} from './ui/modals/TurnResolutionModal';
import { BookScreen } from './ui/screens/BookScreen';
import { DeskScreen } from './ui/screens/DeskScreen';
import { HomeScreen } from './ui/screens/HomeScreen';
import { MarketScreen } from './ui/screens/MarketScreen';

type StoreHook = {
  (): GameStoreState;
  <T>(selector: (state: GameStoreState) => T): T;
};

interface AppProps {
  /** Optional store hook override for deterministic isolated UI tests. */
  readonly storeHook?: StoreHook;
  /** Skip automatic Dexie hydration on mount (used when tests pre-populate store state). */
  readonly skipAutoHydrate?: boolean;
}

export function App({
  storeHook = useGameStore,
  skipAutoHydrate = false,
}: AppProps = {}) {
  const hydrated = storeHook((s) => s.hydrated);
  const hydrating = storeHook((s) => s.hydrating);
  const error = storeHook((s) => s.error);
  const bundledPacks = storeHook((s) => s.bundledPacks);
  const customPacks = storeHook((s) => s.customPacks);
  const profile = storeHook((s) => s.profile);
  const activeRuns = storeHook((s) => s.activeRuns);
  const completedRuns = storeHook((s) => s.completedRuns);
  const currentRun = storeHook((s) => s.currentRun);
  const currentPack = storeHook((s) => s.currentPack);
  const isSaving = storeHook((s) => s.isSaving);

  const hydrate = storeHook((s) => s.hydrate);
  const startNewRun = storeHook((s) => s.startNewRun);
  const resumeRun = storeHook((s) => s.resumeRun);
  const closeActiveView = storeHook((s) => s.closeActiveView);
  const abandonRun = storeHook((s) => s.abandonRun);
  const submitTrade = storeHook((s) => s.submitTrade);
  const nextWeek = storeHook((s) => s.nextWeek);
  const importCustomPack = storeHook((s) => s.importCustomPack);
  const removeCustomPack = storeHook((s) => s.removeCustomPack);
  const dismissNudge = storeHook((s) => s.dismissNudge);
  const updateSettings = storeHook((s) => s.updateSettings);
  const clearError = storeHook((s) => s.clearError);

  const [activeTab, setActiveTab] = useState<ActiveTab>('book');
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const [warningSheetOpen, setWarningSheetOpen] = useState(false);
  const [activeReport, setActiveReport] = useState<WeekReport | null>(null);
  const [activeTermId, setActiveTermId] = useState<GlossaryTermId | null>(null);
  const [guideState, setGuideState] = useState<{
    readonly open: boolean;
    readonly isIntro: boolean;
  }>({ open: false, isIntro: false });

  useEffect(() => {
    if (!skipAutoHydrate && !hydrated && !hydrating) {
      void hydrate();
    }
  }, [skipAutoHydrate, hydrated, hydrating, hydrate]);

  const packItems = useMemo(
    () => selectPackListItems(bundledPacks, customPacks, profile, activeRuns),
    [bundledPacks, customPacks, profile, activeRuns],
  );

  const activeRunCards = useMemo(
    () => selectActiveRunCards(activeRuns),
    [activeRuns],
  );

  const completedRunCards = useMemo(
    () => selectCompletedRunCards(completedRuns),
    [completedRuns],
  );

  const metrics = useMemo(
    () =>
      currentRun && currentPack
        ? selectPortfolioMetrics(currentRun, currentPack)
        : null,
    [currentRun, currentPack],
  );

  const positions = useMemo(
    () =>
      currentRun && currentPack
        ? selectPositionCards(currentRun, currentPack)
        : [],
    [currentRun, currentPack],
  );

  const marketRows = useMemo(
    () =>
      currentRun && currentPack
        ? selectMarketRows(currentRun, currentPack)
        : [],
    [currentRun, currentPack],
  );

  const deskPerformance = useMemo(
    () =>
      currentRun && currentPack
        ? selectDeskPerformance(currentRun, currentPack)
        : null,
    [currentRun, currentPack],
  );

  const turnWarnings = useMemo(
    () =>
      currentRun && currentPack
        ? selectTurnWarnings(currentRun, currentPack)
        : [],
    [currentRun, currentPack],
  );

  const currentSummary = useMemo(
    () =>
      currentRun && currentPack && currentRun.status !== 'active'
        ? selectCurrentSummary(currentRun, currentPack)
        : null,
    [currentRun, currentPack],
  );

  const handleStartNewRun = async (packId: string) => {
    setSelectedTicker(null);
    setWarningSheetOpen(false);
    setActiveReport(null);
    setActiveTermId(null);
    const res = await startNewRun(packId);
    if (res.ok) {
      setActiveTab('market');
      const briefingId = `briefing-${packId}`;
      if (
        profile.settings.riskNudgesEnabled &&
        !profile.dismissedNudges.includes(briefingId)
      ) {
        setGuideState({ open: true, isIntro: true });
      } else {
        setGuideState({ open: false, isIntro: false });
      }
    }
  };

  const handleResumeRun = async (runId: string) => {
    setSelectedTicker(null);
    setWarningSheetOpen(false);
    setActiveReport(null);
    setActiveTermId(null);
    setGuideState({ open: false, isIntro: false });
    const res = await resumeRun(runId);
    if (res.ok) {
      setActiveTab('book');
    }
  };

  const handleBackToDesks = () => {
    setSelectedTicker(null);
    setWarningSheetOpen(false);
    setActiveReport(null);
    setActiveTermId(null);
    setGuideState({ open: false, isIntro: false });
    closeActiveView();
  };

  const handleCloseGuide = () => {
    const wasIntro = guideState.isIntro;
    setGuideState({ open: false, isIntro: false });
    if (wasIntro && currentPack) {
      void dismissNudge(`briefing-${currentPack.packId}`);
    }
  };

  const executeAdvanceWeek = async () => {
    setWarningSheetOpen(false);
    const step = await nextWeek();
    if (step?.advanced && step.report) {
      setSelectedTicker(null);
      setActiveReport(step.report);
    }
  };

  const handleNextWeekClick = () => {
    if (!currentRun || !currentPack || currentRun.status !== 'active' || isSaving) {
      return;
    }
    if (profile.settings.confirmTurnWithWarnings && turnWarnings.length > 0) {
      setWarningSheetOpen(true);
      return;
    }
    void executeAdvanceWeek();
  };

  const handleReplay = async () => {
    if (!currentPack) return;
    await handleStartNewRun(currentPack.packId);
  };

  // Loading state while hydrating IndexedDB on cold start
  if (!hydrated && !currentRun) {
    return (
      <div className="w-full min-h-dvh bg-background text-on-background flex flex-col">
        <ErrorBanner message={error} onDismiss={clearError} />
        <main className="flex-1 max-w-[440px] w-full mx-auto px-page-margin flex items-center justify-center">
          <div className="bg-surface border border-outline rounded-md p-gutter-xl text-center flex flex-col gap-gutter-sm">
            <p className="font-mono text-mono-sm uppercase tracking-wider text-on-surface-muted">
              Mark to Market
            </p>
            <p className="font-body text-body-md text-on-surface-variant">
              {error ? 'Unable to load saved desk data.' : 'Loading prime brokerage ledger…'}
            </p>
          </div>
        </main>
      </div>
    );
  }

  // Home — Desks screen when no run is currently open
  if (!currentRun || !currentPack || !metrics || !deskPerformance) {
    return (
      <div className="w-full min-h-dvh bg-background text-on-background flex flex-col">
        <ErrorBanner message={error} onDismiss={clearError} />
        <HomeScreen
          activeRunCards={activeRunCards}
          completedRunCards={completedRunCards}
          packItems={packItems}
          profile={profile}
          isSaving={isSaving}
          onResumeRun={(runId) => void handleResumeRun(runId)}
          onStartNewRun={(packId) => void handleStartNewRun(packId)}
          onAbandonRun={(runId) => void abandonRun(runId)}
          onImportCustomPack={importCustomPack}
          onRemoveCustomPack={(packId) => void removeCustomPack(packId)}
          onUpdateSettings={(partial) => void updateSettings(partial)}
          onOpenGlossary={() => setGuideState({ open: true, isIntro: false })}
        />
        {guideState.open && (
          <DeskGuideSheet
            pack={null}
            isIntro={false}
            inlineTermHintsEnabled={profile.settings.inlineTermHintsEnabled}
            onClose={() => setGuideState({ open: false, isIntro: false })}
          />
        )}
      </div>
    );
  }

  // Active Desk Shell (Book / Market / Desk + Trade Drawer + Turn Resolution Modals)
  const reportToShow =
    activeReport ??
    (currentRun.status !== 'active' ? currentRun.lastWeekReport : null);

  const showShortLedgerNudge =
    profile.settings.riskNudgesEnabled &&
    metrics.smvPence > 0 &&
    !profile.dismissedNudges.includes('first-short-ledger');

  const showEventNudge =
    profile.settings.riskNudgesEnabled &&
    marketRows.some((row) => row.pendingCatalysts.length > 0) &&
    !profile.dismissedNudges.includes('first-event-pending');

  const inspectTermHandler = profile.settings.inlineTermHintsEnabled
    ? setActiveTermId
    : undefined;

  return (
    <div className="w-full min-h-dvh bg-background text-on-background flex flex-col">
      <ErrorBanner message={error} onDismiss={clearError} />
      <TopHud
        metrics={metrics}
        week={currentRun.week}
        status={currentRun.status}
        pack={currentPack}
        isSaving={isSaving}
        onBackToDesks={handleBackToDesks}
        onNextWeek={handleNextWeekClick}
        onOpenGuide={() => setGuideState({ open: true, isIntro: false })}
        onInspectTerm={inspectTermHandler}
      />

      <div className="flex-1 w-full max-w-[440px] mx-auto bg-background flex flex-col">
        {activeTab === 'book' && (
          <BookScreen
            metrics={metrics}
            positions={positions}
            pack={currentPack}
            onSelectTicker={setSelectedTicker}
            onGoToMarket={() => setActiveTab('market')}
            onInspectTerm={inspectTermHandler}
            showShortLedgerNudge={showShortLedgerNudge}
            onDismissShortLedgerNudge={() => void dismissNudge('first-short-ledger')}
          />
        )}

        {activeTab === 'market' && (
          <MarketScreen
            rows={marketRows}
            currentRegime={currentRun.currentRegime}
            pack={currentPack}
            onSelectTicker={setSelectedTicker}
            onInspectTerm={inspectTermHandler}
            showEventNudge={showEventNudge}
            onDismissEventNudge={() => void dismissNudge('first-event-pending')}
          />
        )}

        {activeTab === 'desk' && (
          <DeskScreen
            run={currentRun}
            pack={currentPack}
            metrics={metrics}
            performance={deskPerformance}
            onInspectTerm={inspectTermHandler}
          />
        )}
      </div>

      <BottomTabBar activeTab={activeTab} onSelectTab={setActiveTab} />

      {selectedTicker && (
        <TradeDrawer
          ticker={selectedTicker}
          run={currentRun}
          pack={currentPack}
          profile={profile}
          isSaving={isSaving}
          onClose={() => setSelectedTicker(null)}
          onSubmitTrade={submitTrade}
          onDismissNudge={(id) => void dismissNudge(id)}
          onInspectTerm={inspectTermHandler}
        />
      )}

      {warningSheetOpen && turnWarnings.length > 0 && (
        <PreTurnWarningModal
          warnings={turnWarnings}
          week={currentRun.week}
          totalWeeks={currentPack.rules.totalWeeks}
          isSaving={isSaving}
          onCancel={() => setWarningSheetOpen(false)}
          onConfirmAdvance={() => void executeAdvanceWeek()}
        />
      )}

      {reportToShow && (
        <TurnResolutionModal
          report={reportToShow}
          run={currentRun}
          pack={currentPack}
          summary={currentSummary}
          isSaving={isSaving}
          onContinue={() => setActiveReport(null)}
          onReplay={() => void handleReplay()}
          onBackToDesks={handleBackToDesks}
        />
      )}

      {guideState.open && (
        <DeskGuideSheet
          pack={currentPack}
          isIntro={guideState.isIntro}
          inlineTermHintsEnabled={profile.settings.inlineTermHintsEnabled}
          onClose={handleCloseGuide}
          onInspectTerm={setActiveTermId}
        />
      )}

      {activeTermId && (
        <TermDefinitionSheet
          termId={activeTermId}
          pack={currentPack}
          metrics={metrics}
          onClose={() => setActiveTermId(null)}
          onOpenGuide={
            !guideState.open
              ? () => setGuideState({ open: true, isIntro: false })
              : undefined
          }
        />
      )}
    </div>
  );
}
