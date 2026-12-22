import type {
  RunGrade,
  RunState,
  RunStatus,
  RunSummary,
} from '../domain/engine/types';
import type { ScenarioPack } from '../domain/schema/scenarioPack';
import { db, type MarkToMarketDB } from './db';
import type {
  DbResult,
  PlayerProfile,
  PlayerSettings,
  StoredCustomPack,
  StoredRun,
} from './types';

export const DEFAULT_PROFILE_ID = 'default' as const;

const GRADE_RANK: Readonly<Record<RunGrade, number>> = {
  S: 6,
  A: 5,
  B: 4,
  C: 3,
  D: 2,
  F: 1,
};

export function createDefaultProfile(): PlayerProfile {
  return {
    id: DEFAULT_PROFILE_ID,
    completedPackIds: [],
    masteredPackIds: [],
    bestGradeByPack: {},
    bestNavReturnByPack: {},
    dismissedNudges: [],
    settings: {
      riskNudgesEnabled: true,
      confirmTurnWithWarnings: true,
      inlineTermHintsEnabled: true,
    },
  };
}

function normalizeProfile(profile: PlayerProfile): PlayerProfile {
  const defaults = createDefaultProfile().settings;
  if (
    typeof profile.settings?.inlineTermHintsEnabled === 'boolean' &&
    typeof profile.settings?.riskNudgesEnabled === 'boolean' &&
    typeof profile.settings?.confirmTurnWithWarnings === 'boolean'
  ) {
    return profile;
  }
  return {
    ...profile,
    settings: {
      ...defaults,
      ...profile.settings,
    },
  };
}

export async function safeDbOp<T>(
  operation: () => Promise<T>,
  fallbackMessage: string,
): Promise<DbResult<T>> {
  try {
    const data = await operation();
    return { ok: true, data };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: detail ? `${fallbackMessage}: ${detail}` : fallbackMessage,
    };
  }
}

function addUnique(items: readonly string[], value: string): readonly string[] {
  return items.includes(value) ? items : [...items, value];
}

function buildStoredRunRecord(
  state: RunState,
  pack: ScenarioPack,
  existing: StoredRun | undefined,
  now: number,
): StoredRun {
  return {
    runId: state.runId,
    packId: state.packId,
    packVersion: state.packVersion,
    status: state.status,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    state,
    packSnapshot: existing?.packSnapshot ?? pack,
  };
}

function computeProfileForCompletion(
  current: PlayerProfile,
  packId: string,
  status: RunStatus,
  summary: RunSummary,
): PlayerProfile {
  const survivedToEnd =
    status === 'won' || status === 'completed_missed_hurdle';
  const completedPackIds = survivedToEnd
    ? addUnique(current.completedPackIds, packId)
    : current.completedPackIds;
  const masteredPackIds =
    status === 'won'
      ? addUnique(current.masteredPackIds, packId)
      : current.masteredPackIds;

  const prevGrade = current.bestGradeByPack[packId];
  const bestGrade =
    prevGrade === undefined || GRADE_RANK[summary.grade] > GRADE_RANK[prevGrade]
      ? summary.grade
      : prevGrade;

  const prevReturn = current.bestNavReturnByPack[packId];
  const bestNavReturn =
    prevReturn === undefined || summary.totalReturnPct > prevReturn
      ? summary.totalReturnPct
      : prevReturn;

  return {
    ...current,
    completedPackIds,
    masteredPackIds,
    bestGradeByPack: {
      ...current.bestGradeByPack,
      [packId]: bestGrade,
    },
    bestNavReturnByPack: {
      ...current.bestNavReturnByPack,
      [packId]: bestNavReturn,
    },
  };
}

// ---------------------------------------------------------------------------
// Runs repository
// ---------------------------------------------------------------------------

export async function saveRun(
  state: RunState,
  pack: ScenarioPack,
  database: MarkToMarketDB = db,
): Promise<StoredRun> {
  const now = Date.now();
  return database.transaction('rw', database.runs, async () => {
    const existing = await database.runs.get(state.runId);
    const record = buildStoredRunRecord(state, pack, existing, now);
    await database.runs.put(record);
    return record;
  });
}

export interface AtomicRunCompletionResult {
  readonly run: StoredRun;
  readonly profile: PlayerProfile;
}

/**
 * Atomically saves a terminal run state and updates the player's profile
 * (unlocks, mastery, monotonic best grade, and best NAV return) inside a
 * single Dexie read-write transaction so both commit or roll back together.
 */
export async function saveRunAndRecordCompletion(
  state: RunState,
  pack: ScenarioPack,
  summary: RunSummary,
  database: MarkToMarketDB = db,
): Promise<AtomicRunCompletionResult> {
  const now = Date.now();
  return database.transaction(
    'rw',
    [database.runs, database.profile],
    async () => {
      const existingRun = await database.runs.get(state.runId);
      const run = buildStoredRunRecord(state, pack, existingRun, now);
      await database.runs.put(run);

      const existingProfile = await database.profile.get(DEFAULT_PROFILE_ID);
      const currentProfile = existingProfile
        ? normalizeProfile(existingProfile)
        : createDefaultProfile();
      const profile = computeProfileForCompletion(
        currentProfile,
        state.packId,
        state.status,
        summary,
      );
      await database.profile.put(profile);

      return { run, profile };
    },
  );
}

export async function loadRun(
  runId: string,
  database: MarkToMarketDB = db,
): Promise<StoredRun | null> {
  const found = await database.runs.get(runId);
  return found ?? null;
}

export async function listActiveRuns(
  database: MarkToMarketDB = db,
): Promise<StoredRun[]> {
  const runs = await database.runs.where('status').equals('active').toArray();
  return runs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function listCompletedRuns(
  limit?: number,
  database: MarkToMarketDB = db,
): Promise<StoredRun[]> {
  const all = await database.runs.where('status').notEqual('active').toArray();
  const sorted = all.sort((a, b) => b.updatedAt - a.updatedAt);
  return limit !== undefined && limit >= 0 ? sorted.slice(0, limit) : sorted;
}

export async function deleteRun(
  runId: string,
  database: MarkToMarketDB = db,
): Promise<void> {
  await database.runs.delete(runId);
}

// ---------------------------------------------------------------------------
// Custom Packs repository
// ---------------------------------------------------------------------------

export async function saveCustomPack(
  pack: ScenarioPack,
  rawJson: string,
  database: MarkToMarketDB = db,
): Promise<StoredCustomPack> {
  const now = Date.now();
  return database.transaction('rw', database.customPacks, async () => {
    const existing = await database.customPacks.get(pack.packId);
    const record: StoredCustomPack = {
      packId: pack.packId,
      tierNumber: pack.tierNumber,
      rawJson,
      pack,
      importedAt: existing?.importedAt ?? now,
      updatedAt: now,
    };
    await database.customPacks.put(record);
    return record;
  });
}

export async function listCustomPacks(
  database: MarkToMarketDB = db,
): Promise<StoredCustomPack[]> {
  const packs = await database.customPacks.toArray();
  return packs.sort((a, b) => a.pack.title.localeCompare(b.pack.title));
}

export async function getCustomPack(
  packId: string,
  database: MarkToMarketDB = db,
): Promise<StoredCustomPack | null> {
  const found = await database.customPacks.get(packId);
  return found ?? null;
}

export async function deleteCustomPack(
  packId: string,
  database: MarkToMarketDB = db,
): Promise<void> {
  await database.customPacks.delete(packId);
}

// ---------------------------------------------------------------------------
// Profile repository
// ---------------------------------------------------------------------------

export async function getProfile(
  database: MarkToMarketDB = db,
): Promise<PlayerProfile> {
  const existing = await database.profile.get(DEFAULT_PROFILE_ID);
  if (existing) {
    return normalizeProfile(existing);
  }
  const initial = createDefaultProfile();
  await database.profile.put(initial);
  return initial;
}

export async function updateProfileSettings(
  partial: Partial<PlayerSettings>,
  database: MarkToMarketDB = db,
): Promise<PlayerProfile> {
  return database.transaction('rw', database.profile, async () => {
    const existing = await database.profile.get(DEFAULT_PROFILE_ID);
    const current = existing
      ? normalizeProfile(existing)
      : createDefaultProfile();
    const updated: PlayerProfile = {
      ...current,
      settings: {
        ...current.settings,
        ...partial,
      },
    };
    await database.profile.put(updated);
    return updated;
  });
}

export async function dismissNudge(
  nudgeId: string,
  database: MarkToMarketDB = db,
): Promise<PlayerProfile> {
  return database.transaction('rw', database.profile, async () => {
    const existing = await database.profile.get(DEFAULT_PROFILE_ID);
    const current = existing
      ? normalizeProfile(existing)
      : createDefaultProfile();
    const updated: PlayerProfile = {
      ...current,
      dismissedNudges: addUnique(current.dismissedNudges, nudgeId),
    };
    await database.profile.put(updated);
    return updated;
  });
}

export async function recordRunCompletion(
  packId: string,
  status: RunStatus,
  summary: RunSummary,
  database: MarkToMarketDB = db,
): Promise<PlayerProfile> {
  return database.transaction('rw', database.profile, async () => {
    const existing = await database.profile.get(DEFAULT_PROFILE_ID);
    const current = existing
      ? normalizeProfile(existing)
      : createDefaultProfile();
    const updated = computeProfileForCompletion(
      current,
      packId,
      status,
      summary,
    );
    await database.profile.put(updated);
    return updated;
  });
}
