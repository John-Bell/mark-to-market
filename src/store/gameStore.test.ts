import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProfile, loadRun, MarkToMarketDB } from '../db';
import { createFixturePackInput } from '../domain/__tests__/fixtures';
import { getPackById } from '../packs';
import {
  createGameStore,
  selectCurrentSummary,
  selectMarketRows,
  selectPackListItems,
  selectPortfolioMetrics,
  selectPositionCards,
  selectTickerBorrowRateDeltaAprPct,
  selectTradePreview,
  selectTurnWarnings,
} from './index';

let dbCounter = 0;
const createdDbs: MarkToMarketDB[] = [];

function createTestDb(): MarkToMarketDB {
  dbCounter += 1;
  const instance = new MarkToMarketDB(`MarkToMarketStoreDB_${Date.now()}_${dbCounter}`);
  createdDbs.push(instance);
  return instance;
}

afterEach(async () => {
  while (createdDbs.length > 0) {
    const instance = createdDbs.pop()!;
    await instance.delete();
  }
});

describe('Zustand GameStore & View-Model Selectors', () => {
  it('persists full run lifecycle across store reset and re-hydration', async () => {
    const testDb = createTestDb();
    const store1 = createGameStore(testDb);

    await store1.getState().hydrate();
    expect(store1.getState().hydrated).toBe(true);
    expect(store1.getState().bundledPacks).toHaveLength(5);

    const started = await store1
      .getState()
      .startNewRun('desk01-going-short', 'lifecycle-seed-1');
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const runId = started.run.runId;

    // Execute a long and a short trade
    const longRes = await store1.getState().submitTrade('SEVN', 500);
    expect(longRes.ok).toBe(true);
    const shortRes = await store1.getState().submitTrade('SHOR', -300);
    expect(shortRes.ok).toBe(true);

    // Advance 3 weeks
    for (let i = 0; i < 3; i += 1) {
      const step = await store1.getState().nextWeek();
      expect(step?.advanced).toBe(true);
    }

    const beforeReload = store1.getState().currentRun!;
    expect(beforeReload.weeksCompleted).toBe(3);
    expect(beforeReload.navHistory).toHaveLength(4);
    expect(beforeReload.lastWeekReport).not.toBeNull();

    // Simulate full app reload: brand-new store instance reading from same IndexedDB
    const store2 = createGameStore(testDb);
    await store2.getState().hydrate();
    expect(store2.getState().activeRuns).toHaveLength(1);
    expect(store2.getState().activeRuns[0]?.runId).toBe(runId);

    const resumed = await store2.getState().resumeRun(runId);
    expect(resumed.ok).toBe(true);

    const afterReload = store2.getState().currentRun!;
    expect(afterReload).toEqual(beforeReload);
    expect(afterReload.navHistory).toEqual(beforeReload.navHistory);
    expect(afterReload.pendingCatalysts).toEqual(beforeReload.pendingCatalysts);
    expect(afterReload.lastWeekReport).toEqual(beforeReload.lastWeekReport);
  });

  it('leaves store state and IndexedDB untouched when a trade is rejected', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    const started = await store
      .getState()
      .startNewRun('desk01-going-short', 'reject-seed');
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const beforeState = store.getState().currentRun!;
    const beforeStored = await loadRun(started.run.runId, testDb);

    // Desk 1 is 1.0x leverage (£100k start); trying to buy £150k of SHOR must fail
    const rejected = await store.getState().submitTrade('SHOR', 2000);
    expect(rejected.ok).toBe(false);

    expect(store.getState().currentRun).toEqual(beforeState);
    const afterStored = await loadRun(started.run.runId, testDb);
    expect(afterStored?.state).toEqual(beforeStored?.state);
  });

  it('completes a run, updates profile, unlocks Desk 2, moves to completedRuns, and blocks further nextWeek ticks', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    const started = await store
      .getState()
      .startNewRun('desk01-going-short', 'complete-seed');
    expect(started.ok).toBe(true);

    // Play all 10 weeks of Desk 1
    for (let i = 0; i < 10; i += 1) {
      const step = await store.getState().nextWeek();
      expect(step?.advanced).toBe(true);
    }

    const finalRun = store.getState().currentRun!;
    expect(['won', 'completed_missed_hurdle']).toContain(finalRun.status);
    expect(store.getState().activeRuns).toHaveLength(0);
    expect(store.getState().completedRuns).toHaveLength(1);
    expect(store.getState().profile.completedPackIds).toContain(
      'desk01-going-short',
    );

    // Verify Desk 2 is now unlocked via selectPackListItems
    const packItems = selectPackListItems(
      store.getState().bundledPacks,
      store.getState().customPacks,
      store.getState().profile,
      store.getState().activeRuns,
    );
    const desk2 = packItems.find((p) => p.pack.packId === 'desk02-cost-of-carry')!;
    expect(desk2.status).toBe('unlocked');

    // Subsequent nextWeek() call must not advance
    const blocked = await store.getState().nextWeek();
    expect(blocked?.advanced).toBe(false);
    expect(store.getState().currentRun).toEqual(finalRun);
  });

  it('persists dismissed nudges and profile settings across reload', async () => {
    const testDb = createTestDb();
    const store1 = createGameStore(testDb);
    await store1.getState().hydrate();

    await store1.getState().dismissNudge('first-short');
    await store1.getState().dismissNudge('first-htb');
    await store1.getState().updateSettings({
      riskNudgesEnabled: false,
      confirmTurnWithWarnings: false,
      inlineTermHintsEnabled: false,
    });

    const store2 = createGameStore(testDb);
    await store2.getState().hydrate();
    expect(store2.getState().profile.dismissedNudges).toEqual([
      'first-short',
      'first-htb',
    ]);
    expect(store2.getState().profile.settings).toEqual({
      riskNudgesEnabled: false,
      confirmTurnWithWarnings: false,
      inlineTermHintsEnabled: false,
    });
  });

  it('keeps an active custom-pack run resumable via packSnapshot after removing the custom pack', async () => {
    const testDb = createTestDb();
    const store1 = createGameStore(testDb);
    await store1.getState().hydrate();

    const customRaw = JSON.stringify(
      createFixturePackInput({
        packId: 'custom-temp-desk',
        title: 'Temporary Custom Desk',
      }),
    );

    const imported = await store1.getState().importCustomPack(customRaw);
    expect(imported.ok).toBe(true);
    expect(store1.getState().customPacks).toHaveLength(1);

    const started = await store1
      .getState()
      .startNewRun('custom-temp-desk', 'custom-run-seed');
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    await store1.getState().submitTrade('HYPE', -200);
    await store1.getState().nextWeek();

    // Remove the custom pack while the run is active
    await store1.getState().removeCustomPack('custom-temp-desk');
    expect(store1.getState().customPacks).toHaveLength(0);

    // Reload fresh store and resume the active run via packSnapshot
    const store2 = createGameStore(testDb);
    await store2.getState().hydrate();
    expect(store2.getState().customPacks).toHaveLength(0);

    const resumed = await store2.getState().resumeRun(started.run.runId);
    expect(resumed.ok).toBe(true);
    expect(store2.getState().currentPack?.packId).toBe('custom-temp-desk');
    const step = await store2.getState().nextWeek();
    expect(step?.advanced).toBe(true);
  });

  it('surfaces accurate view models and TurnWarnings (low cushion, imminent catalyst, ex-div short)', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    const desk04 = getPackById('desk04-full-desk')!;
    const started = await store
      .getState()
      .startNewRun(desk04.packId, 'warnings-seed');
    expect(started.ok).toBe(true);

    // Open a short in SEVN (dividend payer) and a heavily levered short in BISH
    await store.getState().submitTrade('SEVN', -1000); // £50,000 SMV
    await store.getState().submitTrade('BISH', -4000); // £176,000 SMV (~2.26x gross)

    const currentRun = store.getState().currentRun!;
    const metrics = selectPortfolioMetrics(currentRun, desk04);
    expect(metrics.smvPence).toBeGreaterThan(20_000_000);
    expect(metrics.navIndex).toBe(100);

    const cards = selectPositionCards(currentRun, desk04);
    expect(cards).toHaveLength(2);
    expect(cards[0]?.side).toBe('short');

    const rows = selectMarketRows(currentRun, desk04);
    expect(rows).toHaveLength(desk04.companies.length);

    const preview = selectTradePreview(currentRun, desk04, 'SEVN', 500);
    expect(preview.ok).toBe(true);

    const summary = selectCurrentSummary(currentRun, desk04);
    expect(summary.totalWeeks).toBe(13);

    // Craft an exact warning scenario on currentRun:
    // 1. Low margin cushion (< 10%): push BISH price up so cushion is ~6%
    // 2. Imminent squeeze catalyst firing on currentRun.week on BISH
    // 3. SEVN exDivNextWeek = true while holding -1000 short shares
    const warningState = {
      ...currentRun,
      portfolio: {
        ...currentRun.portfolio,
        pricesPence: {
          ...currentRun.portfolio.pricesPence,
          BISH: 4_850, // pushes equity down, cushion < 10%
        },
      },
      dividendSchedule: {
        ...currentRun.dividendSchedule,
        SEVN: {
          exDivNextWeek: true,
          upcomingDividendPence: 100,
          nextExDivWeek: currentRun.week,
          cadenceWeeks: 4,
        },
      },
      pendingCatalysts: [
        {
          instanceId: 'warn-sqz-1',
          catalystId: 'desk04-crowded-squeeze',
          companyId: 'bishopsgate-fintech',
          ticker: 'BISH',
          headline: 'Squeeze Warning',
          previewReport: 'Prime broker utilisation hit 97% for next week.',
          whyItMoved: 'Short squeeze.',
          telegraphedWeek: currentRun.week,
          fireWeek: currentRun.week,
          isSqueeze: true,
          priceShockRangePct: [28, 55] as const,
          guaranteed: false,
        },
      ],
    };

    const warnings = selectTurnWarnings(warningState, desk04);
    const codes = warnings.map((w) => w.code);
    expect(codes).toContain('LOW_MARGIN_CUSHION');
    expect(codes).toContain('IMMINENT_CATALYST');
    expect(codes).toContain('EX_DIV_SHORT_OBLIGATION');

    const catalystWarn = warnings.find((w) => w.code === 'IMMINENT_CATALYST')!;
    expect(catalystWarn.severity).toBe('danger');
    expect(catalystWarn.ticker).toBe('BISH');

    const exDivWarn = warnings.find(
      (w) => w.code === 'EX_DIV_SHORT_OBLIGATION',
    )!;
    expect(exDivWarn.ticker).toBe('SEVN');
    expect(exDivWarn.message).toContain('£1000.00');
  });

  it('prevents submitTrade + abandonRun races from resurrecting a deleted run', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    // Case 1: submitTrade is actively awaiting DB write when abandonRun fires
    const started1 = await store
      .getState()
      .startNewRun('desk01-going-short', 'abandon-race-1');
    expect(started1.ok).toBe(true);
    if (!started1.ok) return;
    const runId1 = started1.run.runId;

    let releaseTradeTx!: () => void;
    let tradeTxEntered!: () => void;
    const tradeTxEnteredPromise = new Promise<void>((resolve) => {
      tradeTxEntered = resolve;
    });
    const tradeTxReleasePromise = new Promise<void>((resolve) => {
      releaseTradeTx = resolve;
    });
    const origTransaction = testDb.transaction.bind(testDb);
    const txSpy = vi.spyOn(testDb, 'transaction').mockImplementationOnce(((
      ...args: unknown[]
    ) =>
      new Dexie.Promise<unknown>((resolve, reject) => {
        tradeTxEntered();
        void tradeTxReleasePromise.then(() => {
          (origTransaction as (...a: unknown[]) => Promise<unknown>)(
            ...args,
          ).then(resolve, reject);
        });
      })) as typeof testDb.transaction);

    const tradePromise = store.getState().submitTrade('SEVN', 200);
    await tradeTxEnteredPromise;

    // Abandon while submitTrade's persistence is still in flight
    const abandonPromise = store.getState().abandonRun(runId1);
    // Active view clears synchronously
    expect(store.getState().currentRunId).toBeNull();
    expect(store.getState().currentRun).toBeNull();
    expect(store.getState().currentPack).toBeNull();

    releaseTradeTx();
    await Promise.all([tradePromise, abandonPromise]);
    txSpy.mockRestore();

    expect(await loadRun(runId1, testDb)).toBeNull();
    expect(store.getState().activeRuns).toHaveLength(0);
    expect(store.getState().currentRunId).toBeNull();

    // Case 2: abandonRun followed immediately by submitTrade and nextWeek
    const started2 = await store
      .getState()
      .startNewRun('desk01-going-short', 'abandon-race-2');
    expect(started2.ok).toBe(true);
    if (!started2.ok) return;
    const runId2 = started2.run.runId;

    const abandon2 = store.getState().abandonRun(runId2);
    const lateTrade = store.getState().submitTrade('SEVN', 100);
    const lateNext = store.getState().nextWeek();

    const [, lateTradeRes, lateNextRes] = await Promise.all([
      abandon2,
      lateTrade,
      lateNext,
    ]);

    expect(lateTradeRes.ok).toBe(false);
    expect(lateNextRes).toBeNull();
    expect(await loadRun(runId2, testDb)).toBeNull();
    expect(store.getState().activeRuns).toHaveLength(0);
    expect(store.getState().currentRun).toBeNull();
  });

  it('serializes submitTrade -> closeActiveView -> resumeRun so resumeRun returns post-trade state', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    const started = await store
      .getState()
      .startNewRun('desk01-going-short', 'close-resume-seed');
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const runId = started.run.runId;

    // Queue submitTrade without awaiting, immediately close view, then resume same run
    const tradePromise = store.getState().submitTrade('SEVN', 500);
    store.getState().closeActiveView();
    expect(store.getState().currentRunId).toBeNull();

    const resumed = await store.getState().resumeRun(runId);
    const tradeResult = await tradePromise;

    expect(tradeResult.ok).toBe(true);
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;

    expect(resumed.run.portfolio.positions['SEVN']?.shares).toBe(500);
    expect(store.getState().currentRunId).toBe(runId);
    expect(
      store.getState().currentRun?.portfolio.positions['SEVN']?.shares,
    ).toBe(500);
  });

  it('does not hijack the Home view when closeActiveView is called while startNewRun is awaiting persistence', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    let releaseStartTx!: () => void;
    let startTxEntered!: () => void;
    const startTxEnteredPromise = new Promise<void>((resolve) => {
      startTxEntered = resolve;
    });
    const startTxReleasePromise = new Promise<void>((resolve) => {
      releaseStartTx = resolve;
    });
    const origTransaction = testDb.transaction.bind(testDb);
    const txSpy = vi.spyOn(testDb, 'transaction').mockImplementationOnce(((
      ...args: unknown[]
    ) =>
      new Dexie.Promise<unknown>((resolve, reject) => {
        startTxEntered();
        void startTxReleasePromise.then(() => {
          (origTransaction as (...a: unknown[]) => Promise<unknown>)(
            ...args,
          ).then(resolve, reject);
        });
      })) as typeof testDb.transaction);

    const startPromise = store
      .getState()
      .startNewRun('desk01-going-short', 'home-hijack-seed');
    await startTxEnteredPromise;

    // User navigates back to Home while IndexedDB persistence is still pending
    store.getState().closeActiveView();

    releaseStartTx();
    const started = await startPromise;
    txSpy.mockRestore();

    expect(started.ok).toBe(true);
    // Home view must remain clear (not hijacked by the completed startNewRun)
    expect(store.getState().currentRunId).toBeNull();
    expect(store.getState().currentRun).toBeNull();
    expect(store.getState().currentPack).toBeNull();
    // Run was still safely saved and listed under activeRuns
    expect(store.getState().activeRuns).toHaveLength(1);
  });

  it('handles Dexie rejections on submitTrade and nextWeek without corrupting state or stalling the queue', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    const started = await store
      .getState()
      .startNewRun('desk01-going-short', 'dexie-fail-seed');
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const runId = started.run.runId;

    const initialRun = store.getState().currentRun!;

    // 1. Simulated Dexie failure on submitTrade
    const tradeFailSpy = vi
      .spyOn(testDb.runs, 'put')
      .mockRejectedValueOnce(new Error('Simulated trade QuotaExceededError'));

    const failedTrade = await store.getState().submitTrade('SEVN', 200);
    tradeFailSpy.mockRestore();

    expect(failedTrade.ok).toBe(false);
    expect(store.getState().error).toContain('Simulated trade QuotaExceededError');
    expect(store.getState().isSaving).toBe(false);
    expect(store.getState().currentRun).toEqual(initialRun);
    expect((await loadRun(runId, testDb))?.state).toEqual(initialRun);

    // Queue must recover cleanly: next submitTrade succeeds
    const recoveredTrade = await store.getState().submitTrade('SEVN', 200);
    expect(recoveredTrade.ok).toBe(true);
    expect(store.getState().error).toBeNull();
    expect(
      store.getState().currentRun?.portfolio.positions['SEVN']?.shares,
    ).toBe(200);

    const preNextWeekRun = store.getState().currentRun!;

    // 2. Simulated Dexie failure on nextWeek
    const nextFailSpy = vi
      .spyOn(testDb.runs, 'put')
      .mockRejectedValueOnce(new Error('Simulated nextWeek write failure'));

    const failedStep = await store.getState().nextWeek();
    nextFailSpy.mockRestore();

    expect(failedStep).toBeNull();
    expect(store.getState().error).toContain('Simulated nextWeek write failure');
    expect(store.getState().isSaving).toBe(false);
    expect(store.getState().currentRun).toEqual(preNextWeekRun);
    expect((await loadRun(runId, testDb))?.state).toEqual(preNextWeekRun);

    // Queue must recover cleanly: next nextWeek succeeds
    const recoveredStep = await store.getState().nextWeek();
    expect(recoveredStep?.advanced).toBe(true);
    expect(store.getState().error).toBeNull();
    expect(store.getState().currentRun?.week).toBe(2);
    expect((await loadRun(runId, testDb))?.state.week).toBe(2);
  });

  it('rolls back both run and profile cleanly when atomic final-week completion fails in nextWeek', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    const started = await store
      .getState()
      .startNewRun('desk01-going-short', 'atomic-store-seed');
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const runId = started.run.runId;

    // Advance 9 weeks (Desk 1 has 10 weeks total)
    for (let i = 0; i < 9; i += 1) {
      const step = await store.getState().nextWeek();
      expect(step?.advanced).toBe(true);
    }

    const week10PreState = store.getState().currentRun!;
    expect(week10PreState.status).toBe('active');
    expect(week10PreState.weeksCompleted).toBe(9);

    // Fail profile.put on the terminal week inside the atomic rw transaction
    const profileSpy = vi
      .spyOn(testDb.profile, 'put')
      .mockRejectedValueOnce(new Error('Simulated atomic profile failure'));

    const failedFinal = await store.getState().nextWeek();
    profileSpy.mockRestore();

    expect(failedFinal).toBeNull();
    expect(store.getState().error).toContain('Simulated atomic profile failure');
    expect(store.getState().currentRun).toEqual(week10PreState);
    expect(store.getState().profile.completedPackIds).toEqual([]);

    // IndexedDB must also be untouched across both tables
    const persistedRun = await loadRun(runId, testDb);
    expect(persistedRun?.state.status).toBe('active');
    expect(persistedRun?.state.weeksCompleted).toBe(9);
    const persistedProfile = await getProfile(testDb);
    expect(persistedProfile.completedPackIds).toEqual([]);

    // Retrying final week now succeeds atomically
    const finalStep = await store.getState().nextWeek();
    expect(finalStep?.advanced).toBe(true);
    expect(store.getState().error).toBeNull();
    expect(store.getState().currentRun?.status).not.toBe('active');
    expect(store.getState().profile.completedPackIds).toContain(
      'desk01-going-short',
    );
  });

  it('surfaces ex-div cash flow separately from weeklyCarryPence and guards terminal runs in selectTradePreview', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    const desk04 = getPackById('desk04-full-desk')!;
    const started = await store
      .getState()
      .startNewRun(desk04.packId, 'preview-exdiv-seed');
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const baseRun = store.getState().currentRun!;
    const exDivRun = {
      ...baseRun,
      dividendSchedule: {
        ...baseRun.dividendSchedule,
        SEVN: {
          exDivNextWeek: true,
          upcomingDividendPence: 100,
          nextExDivWeek: baseRun.week,
          cadenceWeeks: 4,
        },
      },
    };
    const nonExDivRun = {
      ...baseRun,
      dividendSchedule: {
        ...baseRun.dividendSchedule,
        SEVN: {
          exDivNextWeek: false,
          upcomingDividendPence: 0,
          nextExDivWeek: baseRun.week + 2,
          cadenceWeeks: 4,
        },
      },
    };

    // Shorting 500 SEVN on an ex-div week exposes -50,000p dividend cash flow,
    // without polluting weeklyCarryPence (margin interest + borrow fees only).
    const exDivShort = selectTradePreview(exDivRun, desk04, 'SEVN', -500);
    const nonExDivShort = selectTradePreview(nonExDivRun, desk04, 'SEVN', -500);
    expect(exDivShort.ok).toBe(true);
    expect(nonExDivShort.ok).toBe(true);
    if (!exDivShort.ok || !nonExDivShort.ok) return;

    expect(exDivShort.exDivThisTurn).toBe(true);
    expect(exDivShort.upcomingDividendCashFlowPence).toBe(-50_000);
    expect(exDivShort.upcomingDividendCashFlowDeltaPence).toBe(-50_000);
    expect(exDivShort.after.weeklyCarryPence).toBe(
      nonExDivShort.after.weeklyCarryPence,
    );
    expect(nonExDivShort.exDivThisTurn).toBe(false);
    expect(nonExDivShort.upcomingDividendCashFlowPence).toBe(0);

    // Terminal run must be rejected by selectTradePreview
    const endedRun = {
      ...exDivRun,
      status: 'won' as const,
    };
    const blockedPreview = selectTradePreview(endedRun, desk04, 'SEVN', 100);
    expect(blockedPreview.ok).toBe(false);
    if (!blockedPreview.ok) {
      expect(blockedPreview.code).toBe('RUN_NOT_ACTIVE');
      expect(blockedPreview.exDivThisTurn).toBe(false);
      expect(blockedPreview.upcomingDividendCashFlowPence).toBe(0);
    }
  });

  it('sorts Market rows alphabetically by ticker and computes 1-week borrow-rate deltas accurately', async () => {
    const testDb = createTestDb();
    const store = createGameStore(testDb);
    await store.getState().hydrate();

    const desk04 = getPackById('desk04-full-desk')!;
    const started = await store
      .getState()
      .startNewRun(desk04.packId, 'borrow-delta-seed');
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const week1Run = store.getState().currentRun!;
    const rows = selectMarketRows(week1Run, desk04);
    const tickers = rows.map((r) => r.ticker);
    const expectedAlphabetical = [...desk04.companies]
      .map((c) => c.ticker)
      .sort((a, b) => a.localeCompare(b));
    expect(tickers).toEqual(expectedAlphabetical);
    // Must not leave HTB/crowded names clustered consecutively at indices 0..4
    expect(tickers.slice(0, 2)).toEqual(['ALBR', 'APXM']);

    // Week 1 delta reflects any telegraph bump above baseBorrowRatePct
    const week1TelegraphedRun = {
      ...week1Run,
      portfolio: {
        ...week1Run.portfolio,
        borrowRatesAprPct: {
          ...week1Run.portfolio.borrowRatesAprPct,
          BISH: 44, // +12 above 32 base
          APXM: 3.5, // unchanged from base
        },
      },
    };
    expect(
      selectTickerBorrowRateDeltaAprPct(week1TelegraphedRun, desk04, 'BISH'),
    ).toBe(12);
    expect(
      selectTickerBorrowRateDeltaAprPct(week1TelegraphedRun, desk04, 'APXM'),
    ).toBe(0);

    // After advancing a turn, delta compares live borrow rate against lastWeekReport.topMovers previousBorrowRateAprPct
    const adv = await store.getState().nextWeek();
    expect(adv?.advanced).toBe(true);
    const week2Run = store.getState().currentRun!;
    const bishMove = week2Run.lastWeekReport!.topMovers.find(
      (m) => m.ticker === 'BISH',
    )!;
    const expectedDelta =
      Math.round(
        ((week2Run.portfolio.borrowRatesAprPct.BISH ?? 0) -
          bishMove.previousBorrowRateAprPct) *
          10,
      ) / 10;
    expect(
      selectTickerBorrowRateDeltaAprPct(week2Run, desk04, 'BISH'),
    ).toBe(expectedDelta);

    // When borrow fees are disabled (Desk 1), delta is always 0
    const desk01 = getPackById('desk01-going-short')!;
    expect(
      selectTickerBorrowRateDeltaAprPct(week1TelegraphedRun, desk01, 'SHOR'),
    ).toBe(0);
  });
});
