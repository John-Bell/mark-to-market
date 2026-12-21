import { describe, expect, it } from 'vitest';
import { createDefaultProfile } from '../db/repositories';
import type { StoredRun } from '../db/types';
import { createFixturePack, createFixturePackInput } from '../domain/__tests__/fixtures';
import { createRun } from '../domain/engine';
import { BUNDLED_PACKS } from '../packs';
import {
  computePackStatuses,
  mergePackLists,
  validateAndPrepareCustomPackImport,
} from './packRegistry';

describe('Pack Registry, Unlocks & Custom JSON Importer', () => {
  it('merges bundled packs sorted by tierNumber followed by custom packs sorted by title', () => {
    const customZ = createFixturePack({ packId: 'custom-z', title: 'Zeta Short Challenge' });
    const customA = createFixturePack({ packId: 'custom-a', title: 'Alpha Squeeze Lab' });

    const reversedBundled = [...BUNDLED_PACKS].reverse();
    const merged = mergePackLists(reversedBundled, [customZ, customA]);

    expect(merged.slice(0, 5).map((p) => p.tierNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(merged.slice(5).map((p) => p.packId)).toEqual(['custom-a', 'custom-z']);
  });

  it('validates custom pack imports and rejects malformed JSON, schema failures, and bundled packId collisions', () => {
    const bundledIds = new Set(BUNDLED_PACKS.map((p) => p.packId));

    // Valid import
    const validRaw = JSON.stringify(
      createFixturePackInput({ packId: 'community-london-short', title: 'Community Short' }),
    );
    const validRes = validateAndPrepareCustomPackImport(validRaw, bundledIds);
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      expect(validRes.pack.packId).toBe('community-london-short');
      expect(JSON.parse(validRes.normalizedJson).packId).toBe(
        'community-london-short',
      );
    }

    // Malformed JSON
    const badJson = validateAndPrepareCustomPackImport('{ not valid json', bundledIds);
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.error).toContain('Malformed JSON');
    }

    // Schema validation failure
    const badSchema = validateAndPrepareCustomPackImport(
      JSON.stringify({ schemaVersion: 1, packId: 'broken-pack' }),
      bundledIds,
    );
    expect(badSchema.ok).toBe(false);
    if (!badSchema.ok) {
      expect(badSchema.error).toContain('schema validation');
      expect(badSchema.details && badSchema.details.length).toBeGreaterThan(0);
    }

    // Bundled packId collision
    const collisionRaw = JSON.stringify(
      createFixturePackInput({ packId: 'career-52' }),
    );
    const collisionRes = validateAndPrepareCustomPackImport(
      collisionRaw,
      bundledIds,
    );
    expect(collisionRes.ok).toBe(false);
    if (!collisionRes.ok) {
      expect(collisionRes.error).toContain('conflicts with a bundled');
    }
  });

  it('computes progressive unlock chain (locked -> unlocked -> cleared -> mastered) and keeps custom packs always unlocked', () => {
    const customPack = createFixturePack({
      packId: 'custom-always-open',
      title: 'Custom Always Open',
      tierNumber: 9,
    });
    const allPacks = mergePackLists(BUNDLED_PACKS, [customPack]);
    const bundledIds = new Set(BUNDLED_PACKS.map((p) => p.packId));

    // Fresh profile: Tier 1 unlocked, Tiers 2-5 locked, custom pack unlocked
    const freshProfile = createDefaultProfile();
    const initialStatuses = computePackStatuses(
      allPacks,
      freshProfile,
      [],
      bundledIds,
    );

    const statusById = (entries: typeof initialStatuses) =>
      Object.fromEntries(entries.map((e) => [e.pack.packId, e.status]));

    expect(statusById(initialStatuses)).toEqual({
      'desk01-going-short': 'unlocked',
      'desk02-cost-of-carry': 'locked',
      'desk03-margin-survival': 'locked',
      'desk04-full-desk': 'locked',
      'career-52': 'locked',
      'custom-always-open': 'unlocked',
    });

    // Completing Desk 1 (even without mastering) marks it 'cleared' and unlocks Desk 2
    const clearedDesk1Profile = {
      ...freshProfile,
      completedPackIds: ['desk01-going-short'],
      bestGradeByPack: { 'desk01-going-short': 'C' as const },
      bestNavReturnByPack: { 'desk01-going-short': 0.8 },
    };
    const desk2RunState = createRun(BUNDLED_PACKS[1]!, 's2', 'run-desk2');
    const activeRun: StoredRun = {
      runId: desk2RunState.runId,
      packId: desk2RunState.packId,
      packVersion: desk2RunState.packVersion,
      status: 'active',
      createdAt: 1000,
      updatedAt: 2000,
      state: desk2RunState,
      packSnapshot: BUNDLED_PACKS[1]!,
    };

    const afterClear = computePackStatuses(
      allPacks,
      clearedDesk1Profile,
      [activeRun],
      bundledIds,
    );
    expect(statusById(afterClear)).toEqual({
      'desk01-going-short': 'cleared',
      'desk02-cost-of-carry': 'unlocked',
      'desk03-margin-survival': 'locked',
      'desk04-full-desk': 'locked',
      'career-52': 'locked',
      'custom-always-open': 'unlocked',
    });
    const desk2Entry = afterClear.find((e) => e.pack.packId === 'desk02-cost-of-carry')!;
    expect(desk2Entry.activeRunId).toBe('run-desk2');

    // Mastering Desk 1 & Desk 2 upgrades status to 'mastered' and unlocks Desk 3
    const masteredProfile = {
      ...clearedDesk1Profile,
      completedPackIds: ['desk01-going-short', 'desk02-cost-of-carry'],
      masteredPackIds: ['desk01-going-short'],
      bestGradeByPack: {
        'desk01-going-short': 'A' as const,
        'desk02-cost-of-carry': 'C' as const,
      },
      bestNavReturnByPack: {
        'desk01-going-short': 14.2,
        'desk02-cost-of-carry': 1.5,
      },
    };
    const afterMaster = computePackStatuses(
      allPacks,
      masteredProfile,
      [],
      bundledIds,
    );
    expect(statusById(afterMaster)).toEqual({
      'desk01-going-short': 'mastered',
      'desk02-cost-of-carry': 'cleared',
      'desk03-margin-survival': 'unlocked',
      'desk04-full-desk': 'locked',
      'career-52': 'locked',
      'custom-always-open': 'unlocked',
    });
  });
});
