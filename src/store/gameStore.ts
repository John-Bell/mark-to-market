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
  saveCustomPack as dbSaveCustomPack,
  saveRun as dbSaveRun,
  saveRunAndRecordCompletion as dbSaveRunAndRecordCompletion,
  updateProfileSettings as dbUpdateProfileSettings,
  type MarkToMarketDB,
  type PlayerProfile,
  type PlayerSettings,
  type StoredRun,
} from '../db';
import {
  executeTrade,
  type TradeRejectionCode,
  type TradeResult,
} from '../domain/accounting';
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

export type StoreTradeRejectionCode =
  | TradeRejectionCode
  | 'RUN_NOT_ACTIVE'
  | 'PERSISTENCE_ERROR';

export type SubmitTradeResult =
  | Extract<TradeResult, { readonly ok: true }>
  | {
      readonly ok: false;
      readonly code: StoreTradeRejectionCode;
      readonly reason: string;
    };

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
  submitTrade: (
    ticker: string,
    deltaShares: number,
  ) => Promise<SubmitTradeResult>;
  nextWeek: () => Promise<AdvanceTurnResult | null>;
  importCustomPack: (rawJsonText: string) => Promise<CustomPackImportResult>;
  removeCustomPack: (packId: string) => Promise<void>;
  dismissNudge: (nudgeId: string) => Promise<void>;
  updateSettings: (partial: Partial<PlayerSettings>) => Promise<void>;
  clearError: () => void;
}

function generateRunId(packId: string): string {
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  return `${packId}-${Date.now()}-${randomSuffix}`;
}

function generateDefaultSeed(): string {
  return `seed-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function toErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * Factory creating a thin reactive Zustand store backed by a MarkToMarketDB instance.
 * All accounting and turn-simulation logic is delegated strictly to pure domain functions,
 * and all DB reads/writes are serialized through one self-recovering operation queue.
 */
export function createGameStore(database: MarkToMarketDB = defaultDb) {
  let opQueue: Promise<unknown> = Promise.resolve();
  let pendingWrites = 0;
  let viewToken = 0;
  const deletedRunIds = new Set<string>();

  return create<GameStoreState>((set, get) => {
    const enqueueOp = <T>(
      work: () => Promise<T>,
      tracksSaving: boolean = true,
    ): Promise<T> => {
      if (tracksSaving) {
        pendingWrites += 1;
        set({ isSaving: true });
      }

      const run = opQueue
        .catch(() => undefined)
        .then(async () => {
          try {
            return await work();
          } finally {
            if (tracksSaving) {
              pendingWrites = Math.max(0, pendingWrites - 1);
              if (pendingWrites === 0) {
                set({ isSaving: false });
              }
            }
          }
        });

      // Keep the shared queue tail permanently settled so a single rejection never stalls later ops.
      opQueue = run.catch(() => undefined);
      return run;
    };

    const refreshRunLists = async () => {
      const [activeRuns, completedRuns] = await Promise.all([
        dbListActiveRuns(database),
        dbListCompletedRuns(undefined, database),
      ]);
      set({ activeRuns, completedRuns });
    };

    const resolveLatestRunForOp = async (
      expectedRunId: string,
    ): Promise<{ readonly run: RunState; readonly pack: ScenarioPack } | null> => {
      if (deletedRunIds.has(expectedRunId)) {
        return null;
      }

      const stateNow = get();
      if (
        stateNow.currentRunId === expectedRunId &&
        stateNow.currentRun &&
        stateNow.currentPack
      ) {
        return {
          run: stateNow.currentRun,
          pack: stateNow.currentPack,
        };
      }

      const stored = await dbLoadRun(expectedRunId, database);
      if (!stored || deletedRunIds.has(expectedRunId)) {
        return null;
      }
      return {
        run: stored.state,
        pack: stored.packSnapshot,
      };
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
          await enqueueOp(async () => {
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
          }, false);
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to load offline data.');
          set({
            hydrated: false,
            hydrating: false,
            error: message,
          });
        }
      },

      startNewRun: async (packId, seed) => {
        const expectedViewToken = ++viewToken;

        try {
          return await enqueueOp<StartRunResult>(async () => {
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

            await dbSaveRun(runState, pack, database);

            if (
              viewToken === expectedViewToken &&
              !deletedRunIds.has(runState.runId)
            ) {
              set({
                currentRunId: runState.runId,
                currentRun: runState,
                currentPack: pack,
                error: null,
              });
            } else {
              set({ error: null });
            }

            await refreshRunLists();
            return { ok: true, run: runState };
          });
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to create run.');
          set({ error: message });
          return { ok: false, error: message };
        }
      },

      resumeRun: async (runId) => {
        const expectedViewToken = ++viewToken;

        try {
          return await enqueueOp<ResumeRunResult>(async () => {
            if (deletedRunIds.has(runId)) {
              return {
                ok: false,
                error: `Saved run "${runId}" was not found.`,
              };
            }

            const stored = await dbLoadRun(runId, database);
            if (!stored || deletedRunIds.has(runId)) {
              return {
                ok: false,
                error: `Saved run "${runId}" was not found.`,
              };
            }

            if (viewToken === expectedViewToken) {
              set({
                currentRunId: stored.runId,
                currentRun: stored.state,
                currentPack: stored.packSnapshot,
                error: null,
              });
            }

            return { ok: true, run: stored.state };
          }, false);
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to load saved run.');
          set({ error: message });
          return { ok: false, error: message };
        }
      },

      closeActiveView: () => {
        viewToken += 1;
        set({
          currentRunId: null,
          currentRun: null,
          currentPack: null,
        });
      },

      abandonRun: async (runId) => {
        deletedRunIds.add(runId);
        viewToken += 1;

        if (get().currentRunId === runId) {
          set({
            currentRunId: null,
            currentRun: null,
            currentPack: null,
          });
        }

        try {
          await enqueueOp(async () => {
            await dbDeleteRun(runId, database);
            await refreshRunLists();
            set({ error: null });
          });
        } catch (err) {
          deletedRunIds.delete(runId);
          const message = toErrorMessage(err, 'Failed to abandon run.');
          set({ error: message });
        }
      },

      submitTrade: async (ticker, deltaShares) => {
        const expectedRunId = get().currentRunId;
        if (!expectedRunId) {
          return {
            ok: false,
            code: 'RUN_NOT_ACTIVE',
            reason: 'No active run selected.',
          };
        }

        if (deletedRunIds.has(expectedRunId)) {
          return {
            ok: false,
            code: 'RUN_NOT_ACTIVE',
            reason: 'Run has been abandoned.',
          };
        }

        const expectedViewToken = viewToken;

        try {
          return await enqueueOp<SubmitTradeResult>(async () => {
            const latest = await resolveLatestRunForOp(expectedRunId);
            if (!latest) {
              return {
                ok: false,
                code: 'RUN_NOT_ACTIVE',
                reason: 'No active run selected.',
              };
            }

            const { run, pack } = latest;
            if (run.status !== 'active') {
              return {
                ok: false,
                code: 'RUN_NOT_ACTIVE',
                reason: `Cannot trade while run status is "${run.status}".`,
              };
            }

            const tradeResult = executeTrade(run.portfolio, pack, {
              ticker,
              deltaShares,
            });

            if (!tradeResult.ok) {
              return tradeResult;
            }

            const updatedRun: RunState = {
              ...run,
              portfolio: tradeResult.state,
            };

            // Write-first: persist to IndexedDB before committing store state.
            await dbSaveRun(updatedRun, pack, database);

            if (
              viewToken === expectedViewToken &&
              get().currentRunId === expectedRunId &&
              !deletedRunIds.has(expectedRunId)
            ) {
              set({ currentRun: updatedRun, error: null });
            } else {
              set({ error: null });
            }

            await refreshRunLists();
            return tradeResult;
          });
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to save trade.');
          set({ error: message });
          return {
            ok: false,
            code: 'PERSISTENCE_ERROR',
            reason: message,
          };
        }
      },

      nextWeek: async () => {
        const expectedRunId = get().currentRunId;
        if (!expectedRunId || deletedRunIds.has(expectedRunId)) {
          return null;
        }

        const expectedViewToken = viewToken;

        try {
          return await enqueueOp<AdvanceTurnResult | null>(async () => {
            const latest = await resolveLatestRunForOp(expectedRunId);
            if (!latest) {
              return null;
            }

            const { run, pack } = latest;
            const step = advanceTurn(run, pack);
            if (!step.advanced) {
              return step;
            }

            const transitionedOffActive =
              run.status === 'active' && step.state.status !== 'active';

            let updatedProfile: PlayerProfile | null = null;

            // Write-first: persist atomically before committing in-memory store state.
            if (transitionedOffActive) {
              const summary = computeRunSummary(step.state, pack);
              const completion = await dbSaveRunAndRecordCompletion(
                step.state,
                pack,
                summary,
                database,
              );
              updatedProfile = completion.profile;
            } else {
              await dbSaveRun(step.state, pack, database);
            }

            const canUpdateActiveView =
              viewToken === expectedViewToken &&
              get().currentRunId === expectedRunId &&
              !deletedRunIds.has(expectedRunId);

            set((prev) => ({
              error: null,
              profile: updatedProfile ?? prev.profile,
              currentRun: canUpdateActiveView ? step.state : prev.currentRun,
            }));

            await refreshRunLists();
            return step;
          });
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to advance week.');
          set({ error: message });
          return null;
        }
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
          return await enqueueOp<CustomPackImportResult>(async () => {
            await dbSaveCustomPack(
              validation.pack,
              validation.normalizedJson,
              database,
            );
            const allCustom = await dbListCustomPacks(database);
            set({ customPacks: allCustom.map((c) => c.pack), error: null });
            return validation;
          });
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to save custom pack.');
          set({ error: message });
          return { ok: false, error: message };
        }
      },

      removeCustomPack: async (packId) => {
        try {
          await enqueueOp(async () => {
            await dbDeleteCustomPack(packId, database);
            const allCustom = await dbListCustomPacks(database);
            set({ customPacks: allCustom.map((c) => c.pack), error: null });
          });
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to remove custom pack.');
          set({ error: message });
        }
      },

      dismissNudge: async (nudgeId) => {
        try {
          await enqueueOp(async () => {
            const updatedProfile = await dbDismissNudge(nudgeId, database);
            set({ profile: updatedProfile, error: null });
          }, false);
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to dismiss nudge.');
          set({ error: message });
        }
      },

      updateSettings: async (partial) => {
        try {
          await enqueueOp(async () => {
            const updatedProfile = await dbUpdateProfileSettings(
              partial,
              database,
            );
            set({ profile: updatedProfile, error: null });
          });
        } catch (err) {
          const message = toErrorMessage(err, 'Failed to update settings.');
          set({ error: message });
        }
      },

      clearError: () => {
        set({ error: null });
      },
    };
  });
}

export const useGameStore = createGameStore(defaultDb);
