import type { PlayerProfile, StoredRun } from '../db/types';
import type { RunGrade } from '../domain/engine/types';
import {
  parseScenarioPack,
  type ScenarioPack,
} from '../domain/schema/scenarioPack';
import { BUNDLED_PACKS } from '../packs';

export type PackUnlockStatus = 'locked' | 'unlocked' | 'cleared' | 'mastered';

export interface PackStatusEntry {
  readonly pack: ScenarioPack;
  readonly source: 'bundled' | 'custom';
  readonly status: PackUnlockStatus;
  readonly activeRunId: string | null;
  readonly bestGrade: RunGrade | null;
  readonly bestNavReturnPct: number | null;
}

export type CustomPackImportResult =
  | {
      readonly ok: true;
      readonly pack: ScenarioPack;
      readonly normalizedJson: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly details?: readonly string[];
    };

const DEFAULT_BUNDLED_PACK_IDS: ReadonlySet<string> = new Set(
  BUNDLED_PACKS.map((p) => p.packId),
);

/**
 * Merges bundled packs (sorted by tierNumber ascending) followed by custom packs (sorted by title).
 */
export function mergePackLists(
  bundledPacks: readonly ScenarioPack[],
  customPacks: readonly ScenarioPack[],
): readonly ScenarioPack[] {
  const sortedBundled = [...bundledPacks].sort((a, b) => {
    if (a.tierNumber !== b.tierNumber) {
      return a.tierNumber - b.tierNumber;
    }
    return a.title.localeCompare(b.title);
  });

  const sortedCustom = [...customPacks].sort((a, b) =>
    a.title.localeCompare(b.title),
  );

  return [...sortedBundled, ...sortedCustom];
}

/**
 * Parses and validates a custom ScenarioPack JSON string, rejecting malformed JSON,
 * schema violations, and packId collisions with bundled scenario packs.
 */
export function validateAndPrepareCustomPackImport(
  rawJsonText: string,
  bundledPackIds: ReadonlySet<string> | readonly string[] = DEFAULT_BUNDLED_PACK_IDS,
): CustomPackImportResult {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJsonText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: 'Malformed JSON: unable to parse scenario pack.',
      details: [detail],
    };
  }

  const validated = parseScenarioPack(parsedJson);
  if (!validated.ok) {
    return {
      ok: false,
      error: 'Scenario pack failed schema validation.',
      details: validated.errors.map((e) => `${e.path}: ${e.message}`),
    };
  }

  const bundledSet =
    bundledPackIds instanceof Set
      ? bundledPackIds
      : new Set<string>(bundledPackIds);

  if (bundledSet.has(validated.data.packId)) {
    return {
      ok: false,
      error: `Pack ID "${validated.data.packId}" conflicts with a bundled scenario pack. Please choose a unique packId.`,
    };
  }

  return {
    ok: true,
    pack: validated.data,
    normalizedJson: JSON.stringify(validated.data, null, 2),
  };
}

/**
 * Computes progressive unlock status, active run pointer, and personal bests for each pack.
 *
 * - Bundled Tier 1 is always unlocked.
 * - Bundled Tier N > 1 unlocks once the preceding bundled tier is in `profile.completedPackIds`.
 * - Custom imported packs are always unlocked.
 */
export function computePackStatuses(
  packs: readonly ScenarioPack[],
  profile: PlayerProfile,
  activeRuns: readonly StoredRun[],
  bundledPackIds: ReadonlySet<string> = DEFAULT_BUNDLED_PACK_IDS,
): readonly PackStatusEntry[] {
  const completedSet = new Set(profile.completedPackIds);
  const masteredSet = new Set(profile.masteredPackIds);

  // Map packId -> most recently updated active runId
  const activeRunByPackId = new Map<string, string>();
  const sortedActive = [...activeRuns].sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
  for (const run of sortedActive) {
    if (run.status === 'active' && !activeRunByPackId.has(run.packId)) {
      activeRunByPackId.set(run.packId, run.runId);
    }
  }

  // Order bundled packs by tierNumber to evaluate sequential unlock chain
  const bundledOrdered = packs
    .filter((p) => bundledPackIds.has(p.packId))
    .sort((a, b) => a.tierNumber - b.tierNumber);

  const prevBundledPackIdByPackId = new Map<string, string | null>();
  bundledOrdered.forEach((pack, idx) => {
    prevBundledPackIdByPackId.set(
      pack.packId,
      idx === 0 ? null : bundledOrdered[idx - 1]!.packId,
    );
  });

  return packs.map((pack): PackStatusEntry => {
    const isBundled = bundledPackIds.has(pack.packId);
    const source = isBundled ? 'bundled' : 'custom';

    let status: PackUnlockStatus;
    if (masteredSet.has(pack.packId)) {
      status = 'mastered';
    } else if (completedSet.has(pack.packId)) {
      status = 'cleared';
    } else if (!isBundled) {
      status = 'unlocked';
    } else {
      const prevPackId = prevBundledPackIdByPackId.get(pack.packId) ?? null;
      const unlocked =
        pack.tierNumber <= 1 ||
        prevPackId === null ||
        completedSet.has(prevPackId);
      status = unlocked ? 'unlocked' : 'locked';
    }

    return {
      pack,
      source,
      status,
      activeRunId: activeRunByPackId.get(pack.packId) ?? null,
      bestGrade: profile.bestGradeByPack[pack.packId] ?? null,
      bestNavReturnPct: profile.bestNavReturnByPack[pack.packId] ?? null,
    };
  });
}
