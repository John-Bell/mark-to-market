import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFixturePack } from '../domain/__tests__/fixtures';
import { advanceTurn, computeRunSummary, createRun } from '../domain/engine';
import { getPackById } from '../packs';
import {
  MarkToMarketDB,
  deleteCustomPack,
  deleteRun,
  dismissNudge,
  getCustomPack,
  getProfile,
  listActiveRuns,
  listCompletedRuns,
  listCustomPacks,
  loadRun,
  recordRunCompletion,
  saveCustomPack,
  saveRun,
  saveRunAndRecordCompletion,
  updateProfileSettings,
} from './index';

let dbCounter = 0;
const createdDbs: MarkToMarketDB[] = [];

function createTestDb(): MarkToMarketDB {
  dbCounter += 1;
  const instance = new MarkToMarketDB(`MarkToMarketTestDB_${Date.now()}_${dbCounter}`);
  createdDbs.push(instance);
  return instance;
}

afterEach(async () => {
  while (createdDbs.length > 0) {
    const instance = createdDbs.pop()!;
    await instance.delete();
  }
});

describe('Dexie.js Offline Database & Repositories', () => {
  it('saves, updates (preserving createdAt), lists, and deletes runs', async () => {
    const testDb = createTestDb();
    const desk01 = getPackById('desk01-going-short')!;
    const run1 = createRun(desk01, 'seed-1', 'run-1');

    const saved = await saveRun(run1, desk01, testDb);
    expect(saved.runId).toBe('run-1');
    expect(saved.packSnapshot).toEqual(desk01);

    const loaded = await loadRun('run-1', testDb);
    expect(loaded).not.toBeNull();
    expect(loaded?.state).toEqual(run1);

    // Advance one week and save again -> createdAt must be preserved
    const stepped = advanceTurn(run1, desk01);
    const updated = await saveRun(stepped.state, desk01, testDb);
    expect(updated.createdAt).toBe(saved.createdAt);
    expect(updated.updatedAt).toBeGreaterThanOrEqual(saved.updatedAt);
    expect(updated.state.week).toBe(2);

    const active = await listActiveRuns(testDb);
    expect(active).toHaveLength(1);
    expect(active[0]?.runId).toBe('run-1');

    // Complete run1 and verify listCompletedRuns vs listActiveRuns
    let curr = stepped.state;
    while (curr.status === 'active') {
      curr = advanceTurn(curr, desk01).state;
    }
    await saveRun(curr, desk01, testDb);

    expect(await listActiveRuns(testDb)).toHaveLength(0);
    const completed = await listCompletedRuns(10, testDb);
    expect(completed).toHaveLength(1);
    expect(completed[0]?.runId).toBe('run-1');

    await deleteRun('run-1', testDb);
    expect(await loadRun('run-1', testDb)).toBeNull();
  });

  it('lazily creates default profile, updates settings/nudges, and records completions monotonically', async () => {
    const testDb = createTestDb();
    const profile = await getProfile(testDb);
    expect(profile.id).toBe('default');
    expect(profile.completedPackIds).toEqual([]);
    expect(profile.settings.riskNudgesEnabled).toBe(true);
    expect(profile.settings.confirmTurnWithWarnings).toBe(true);

    const updatedSettings = await updateProfileSettings(
      { confirmTurnWithWarnings: false },
      testDb,
    );
    expect(updatedSettings.settings.confirmTurnWithWarnings).toBe(false);
    expect(updatedSettings.settings.riskNudgesEnabled).toBe(true);

    const nudged1 = await dismissNudge('first-short', testDb);
    const nudged2 = await dismissNudge('first-short', testDb);
    expect(nudged1.dismissedNudges).toEqual(['first-short']);
    expect(nudged2.dismissedNudges).toEqual(['first-short']);

    const desk01 = getPackById('desk01-going-short')!;
    const baseSummary = computeRunSummary(createRun(desk01, 's', 'r'), desk01);

    // First: blowup ('insolvent') should NOT mark pack as completed or mastered
    const afterBlowup = await recordRunCompletion(
      'desk01-going-short',
      'insolvent',
      { ...baseSummary, status: 'insolvent', totalReturnPct: -100, grade: 'F' },
      testDb,
    );
    expect(afterBlowup.completedPackIds).toEqual([]);
    expect(afterBlowup.masteredPackIds).toEqual([]);
    expect(afterBlowup.bestGradeByPack['desk01-going-short']).toBe('F');

    // Second: strong win ('A', +12.5%) marks completed + mastered and upgrades bests
    const afterWin = await recordRunCompletion(
      'desk01-going-short',
      'won',
      { ...baseSummary, status: 'won', totalReturnPct: 12.5, grade: 'A' },
      testDb,
    );
    expect(afterWin.completedPackIds).toContain('desk01-going-short');
    expect(afterWin.masteredPackIds).toContain('desk01-going-short');
    expect(afterWin.bestGradeByPack['desk01-going-short']).toBe('A');
    expect(afterWin.bestNavReturnByPack['desk01-going-short']).toBe(12.5);

    // Third: worse replay ('C', +1.0%) must NOT downgrade grade or NAV return
    const afterWorse = await recordRunCompletion(
      'desk01-going-short',
      'completed_missed_hurdle',
      {
        ...baseSummary,
        status: 'completed_missed_hurdle',
        totalReturnPct: 1.0,
        grade: 'C',
      },
      testDb,
    );
    expect(afterWorse.bestGradeByPack['desk01-going-short']).toBe('A');
    expect(afterWorse.bestNavReturnByPack['desk01-going-short']).toBe(12.5);
    expect(afterWorse.masteredPackIds).toContain('desk01-going-short');
  });

  it('preserves run packSnapshot when its custom pack is deleted', async () => {
    const testDb = createTestDb();
    const customPack = createFixturePack({
      packId: 'custom-alpha-desk',
      title: 'Custom Alpha Desk',
    });

    const storedPack = await saveCustomPack(
      customPack,
      JSON.stringify(customPack),
      testDb,
    );
    expect(storedPack.packId).toBe('custom-alpha-desk');
    expect(await listCustomPacks(testDb)).toHaveLength(1);
    expect((await getCustomPack('custom-alpha-desk', testDb))?.pack).toEqual(
      customPack,
    );

    const run = createRun(customPack, 'custom-seed', 'run-custom-1');
    await saveRun(run, customPack, testDb);

    // Delete the custom pack from customPacks table
    await deleteCustomPack('custom-alpha-desk', testDb);
    expect(await getCustomPack('custom-alpha-desk', testDb)).toBeNull();
    expect(await listCustomPacks(testDb)).toHaveLength(0);

    // Active run remains fully loadable with its own packSnapshot intact
    const reloaded = await loadRun('run-custom-1', testDb);
    expect(reloaded).not.toBeNull();
    expect(reloaded?.packSnapshot).toEqual(customPack);
  });

  it('handles rapid sequential saves in order without losing state', async () => {
    const testDb = createTestDb();
    const desk01 = getPackById('desk01-going-short')!;
    let state = createRun(desk01, 'rapid-seq', 'run-rapid');
    await saveRun(state, desk01, testDb);

    for (let i = 0; i < 5; i += 1) {
      state = advanceTurn(state, desk01).state;
      await saveRun(state, desk01, testDb);
    }

    const loaded = await loadRun('run-rapid', testDb);
    expect(loaded?.state.weeksCompleted).toBe(5);
    expect(loaded?.state.week).toBe(6);
  });

  it('commits terminal run and profile completion atomically via saveRunAndRecordCompletion, and rolls back both on failure', async () => {
    const testDb = createTestDb();
    const desk01 = getPackById('desk01-going-short')!;
    let state = createRun(desk01, 'atomic-seed', 'run-atomic');

    // Play to week 10 (pre-final active state) and persist
    for (let i = 0; i < 9; i += 1) {
      state = advanceTurn(state, desk01).state;
    }
    expect(state.status).toBe('active');
    await saveRun(state, desk01, testDb);
    const initialProfile = await getProfile(testDb);
    expect(initialProfile.completedPackIds).toEqual([]);

    // Compute final terminal state
    const terminalState = advanceTurn(state, desk01).state;
    expect(terminalState.status).not.toBe('active');
    const summary = computeRunSummary(terminalState, desk01);

    // Inject a failure during profile.put AFTER runs.put has executed inside the rw tx
    const profilePutSpy = vi
      .spyOn(testDb.profile, 'put')
      .mockRejectedValueOnce(new Error('Simulated profile commit failure'));

    await expect(
      saveRunAndRecordCompletion(terminalState, desk01, summary, testDb),
    ).rejects.toThrow('Simulated profile commit failure');
    profilePutSpy.mockRestore();

    // Both tables MUST be rolled back to pre-transaction state
    const afterFailedRun = await loadRun('run-atomic', testDb);
    expect(afterFailedRun?.state.status).toBe('active');
    expect(afterFailedRun?.state.weeksCompleted).toBe(9);

    const afterFailedProfile = await getProfile(testDb);
    expect(afterFailedProfile.completedPackIds).toEqual([]);
    expect(afterFailedProfile.bestGradeByPack['desk01-going-short']).toBeUndefined();

    // Retrying without injected error commits both run and profile atomically
    const committed = await saveRunAndRecordCompletion(
      terminalState,
      desk01,
      summary,
      testDb,
    );
    expect(committed.run.status).toBe(terminalState.status);
    expect(committed.profile.completedPackIds).toContain('desk01-going-short');
    expect(committed.profile.bestGradeByPack['desk01-going-short']).toBe(
      summary.grade,
    );

    const persistedRun = await loadRun('run-atomic', testDb);
    expect(persistedRun?.state.status).toBe(terminalState.status);
  });
});
