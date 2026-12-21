import { create } from 'zustand';
import {
  createDefaultProfile,
  db as defaultDb,
  deleteCustomPack as dbDeleteCustomPack,
  deleteRun as dbDeleteRun,
  dismissNudge as dbDismissNudge,
  getProfile as dbGetProfile,
  listActiveRuns as dbListActiveRuns,
  listCompletedRuns as dbListCompletedRuns,
  listCustomPacks as dbListCustomPacks,
  loadRun as dbLoadRun,
  recordRunCompletion as dbRecordRunCompletion,
  saveCustomPack as dbSaveCustomPack,
  saveRun as dbSaveRun,
  updateProfileSettings as dbUpdateProfileSettings,
  type MarkToMarketDB,
  type PlayerProfile,
  type PlayerSettings,
  type StoredRun,
} from '../db';
import { executeTrade, type TradeResult } from '../domain/accounting';
import {
  advanceTurn,
  computeRunSummary,
  createRun,
  type AdvanceTurnResult,
  type RunState,
} from '../domain/engine';
import type { ScenarioPack } from '../domain/schema/scenarioPack';
import { BUNDLED_PACKS } from '../packs';
import {
  validateAndPrepareCustomPackImport,
  type CustomPackImportResult,
} from '../services/packRegistry';

export type StartRunResult =
  | { readonly ok: true; readonly run: RunState }
  | { readonly ok: false; readonly error: string };

export type ResumeRunResult =
  | { readonly ok: true; readonly run: RunState }
  | { readonly ok: false; readonly error: string };

export interface GameStoreState {
  readonly hydrated: boolean;
  readonly hydrating: boolean;
  readonly error: string | null;
  readonly bundledPacks: readonly ScenarioPack[];
  readonly customPacks: readonly ScenarioPack[];
  readonly profile: PlayerProfile;
  readonly activeRuns: readonly StoredRun[];
  readonly completedRuns: readonly StoredRun[];
  readonly currentRunId: string | null;
  readonly currentRun: RunState | null;
  readonly currentPack: ScenarioPack | null;
  readonly isSaving: boolean;

  hydrate: () => Promise<void>;
  startNewRun: (
    packId: string,
    seed?: string | number,
  ) => Promise<StartRunResult>;
  resumeRun: (runId: string) => Promise<ResumeRunResult>;
  closeActiveView: () => void;
  abandonRun: (runId: string) => Promise<void>;
  submitTrade: (ticker: string, deltaShares: number) => Promise<TradeResult>;
  nextWeek: () => Promise<AdvanceTurnResult | null>;
  importCustomPack: (rawJsonText: string) => Promise<CustomPackImportResult>;
  removeCustomPack: (packId: string) => Promise<void>;
  dismissNudge: (nudgeId: string) => Promise<void>;
  updateSettings: (partial: Partial<PlayerSettings>) => Promise<void>;
}

function generateRunId(packId: string): string {
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  return `${packId}-${Date.now()}-${randomSuffix}`;
}

function generateDefaultSeed(): string {
  return `seed-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Factory creating a thin reactive Zustand store backed by a MarkToMarketDB instance.
 * All accounting and turn-simulation logic is delegated strictly to pure domain functions.
 */
export function createGameStore(database: MarkToMarketDB = defaultDb) {
  let writeQueue: Promise<unknown> = Promise.resolve();
  let pendingWrites = 0;

  return create<GameStoreState>((set, get) => {
    const enqueueWrite = <T>(work: () => Promise<T>): Promise<T> => {
      pendingWrites += 1;
      set({ isSaving: true });

      const run = writeQueue
        .catch(() => undefined)
        .then(async () => {
          try {
            return await work();
          } finally {
            pendingWrites = Math.max(0, pendingWrites - 1);
            if (pendingWrites === 0) {
              set({ isSaving: false });
            }
          }
        });

      writeQueue = run;
      return run;
    };

    const refreshRunLists = async () => {
      const [activeRuns, completedRuns] = await Promise.all([
        dbListActiveRuns(database),
        dbListCompletedRuns(undefined, database),
      ]);
      set({ activeRuns, completedRuns });
    };

    return {
      hydrated: false,
      hydrating: false,
      error: null,
      bundledPacks: BUNDLED_PACKS,
      customPacks: [],
      profile: createDefaultProfile(),
      activeRuns: [],
      completedRuns: [],
      currentRunId: null,
      currentRun: null,
      currentPack: null,
      isSaving: false,

      hydrate: async () => {
        if (get().hydrating) {
          return;
        }
        set({ hydrating: true, error: null });
        try {
          const [profile, storedCustomPacks, activeRuns, completedRuns] =
            await Promise.all([
              dbGetProfile(database),
              dbListCustomPacks(database),
              dbListActiveRuns(database),
              dbListCompletedRuns(undefined, database),
            ]);

          set({
            hydrated: true,
            hydrating: false,
            error: null,
            profile,
            customPacks: storedCustomPacks.map((c) => c.pack),
            activeRuns,
            completedRuns,
          });
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to load offline data.';
          set({
            hydrated: false,
            hydrating: false,
            error: message,
          });
        }
      },

      startNewRun: async (packId, seed) => {
        const { bundledPacks, customPacks } = get();
        const pack =
          bundledPacks.find((p) => p.packId === packId) ??
          customPacks.find((p) => p.packId === packId);

        if (!pack) {
          return {
            ok: false,
            error: `Scenario pack "${packId}" was not found.`,
          };
        }

        const runId = generateRunId(pack.packId);
        const resolvedSeed = seed ?? generateDefaultSeed();
        const runState = createRun(pack, resolvedSeed, runId);

        try {
          await enqueueWrite(async () => {
            await dbSaveRun(runState, pack, database);
            await refreshRunLists();
          });

          set({
            currentRunId: runState.runId,
            currentRun: runState,
            currentPack: pack,
            error: null,
          });

          return { ok: true, run: runState };
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to create run.';
          set({ error: message });
          return { ok: false, error: message };
        }
      },

      resumeRun: async (runId) => {
        try {
          const stored = await dbLoadRun(runId, database);
          if (!stored) {
            return { ok: false, error: `Saved run "${runId}" was not found.` };
          }
          set({
            currentRunId: stored.runId,
            currentRun: stored.state,
            currentPack: stored.packSnapshot,
            error: null,
          });
          return { ok: true, run: stored.state };
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to load saved run.';
          set({ error: message });
          return { ok: false, error: message };
        }
      },

      closeActiveView: () => {
        set({
          currentRunId: null,
          currentRun: null,
          currentPack: null,
        });
      },

      abandonRun: async (runId) => {
        await enqueueWrite(async () => {
          await dbDeleteRun(runId, database);
          await refreshRunLists();
        });

        if (get().currentRunId === runId) {
          set({
            currentRunId: null,
            currentRun: null,
            currentPack: null,
          });
        }
      },

      submitTrade: async (ticker, deltaShares) => {
        const { currentRun, currentPack } = get();
        if (!currentRun || !currentPack) {
          return {
            ok: false,
            code: 'UNKNOWN_TICKER',
            reason: 'No active run selected.',
          };
        }

        if (currentRun.status !== 'active') {
          return {
            ok: false,
            code: 'INSOLVENT',
            reason: `Cannot trade while run status is "${currentRun.status}".`,
          };
        }

        const tradeResult = executeTrade(currentRun.portfolio, currentPack, {
          ticker,
          deltaShares,
        });

        if (!tradeResult.ok) {
          return tradeResult;
        }

        const updatedRun: RunState = {
          ...currentRun,
          portfolio: tradeResult.state,
        };
        set({ currentRun: updatedRun, error: null });

        await enqueueWrite(async () => {
          await dbSaveRun(updatedRun, currentPack, database);
          await refreshRunLists();
        });

        return tradeResult;
      },

      nextWeek: async () => {
        const { currentRun, currentPack } = get();
        if (!currentRun || !currentPack) {
          return null;
        }

        const step = advanceTurn(currentRun, currentPack);
        if (!step.advanced) {
          return step;
        }

        const transitionedOffActive =
          currentRun.status === 'active' && step.state.status !== 'active';

        set({ currentRun: step.state, error: null });

        await enqueueWrite(async () => {
          await dbSaveRun(step.state, currentPack, database);
          if (transitionedOffActive) {
            const summary = computeRunSummary(step.state, currentPack);
            const updatedProfile = await dbRecordRunCompletion(
              currentPack.packId,
              step.state.status,
              summary,
              database,
            );
            set({ profile: updatedProfile });
          }
          await refreshRunLists();
        });

        return step;
      },

      importCustomPack: async (rawJsonText) => {
        const bundledIds = new Set(get().bundledPacks.map((p) => p.packId));
        const validation = validateAndPrepareCustomPackImport(
          rawJsonText,
          bundledIds,
        );

        if (!validation.ok) {
          return validation;
        }

        try {
          await enqueueWrite(async () => {
            await dbSaveCustomPack(
              validation.pack,
              validation.normalizedJson,
              database,
            );
            const allCustom = await dbListCustomPacks(database);
            set({ customPacks: allCustom.map((c) => c.pack), error: null });
          });

          return validation;
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to save custom pack.';
          set({ error: message });
          return { ok: false, error: message };
        }
      },

      removeCustomPack: async (packId) => {
        await enqueueWrite(async () => {
          await dbDeleteCustomPack(packId, database);
          const allCustom = await dbListCustomPacks(database);
          set({ customPacks: allCustom.map((c) => c.pack), error: null });
        });
      },

      dismissNudge: async (nudgeId) => {
        await enqueueWrite(async () => {
          const updatedProfile = await dbDismissNudge(nudgeId, database);
          set({ profile: updatedProfile });
        });
      },

      updateSettings: async (partial) => {
        await enqueueWrite(async () => {
          const updatedProfile = await dbUpdateProfileSettings(
            partial,
            database,
          );
          set({ profile: updatedProfile });
        });
      },
    };
  });
}

export const useGameStore = createGameStore(defaultDb);
