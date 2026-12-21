import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { loadRun, MarkToMarketDB } from '../db';
import { createFixturePackInput } from '../domain/__tests__/fixtures';
import { getPackById } from '../packs';
import {
  createGameStore,
  selectCurrentSummary,
  selectMarketRows,
  selectPackListItems,
  selectPortfolioMetrics,
  selectPositionCards,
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
});
