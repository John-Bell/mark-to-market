import type { RunGrade, RunState, RunStatus } from '../domain/engine/types';
import type { ScenarioPack } from '../domain/schema/scenarioPack';

export interface StoredRun {
  readonly runId: string;
  readonly packId: string;
  readonly packVersion: string;
  readonly status: RunStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly state: RunState;
  readonly packSnapshot: ScenarioPack;
}

export interface StoredCustomPack {
  readonly packId: string;
  readonly tierNumber: number;
  readonly rawJson: string;
  readonly pack: ScenarioPack;
  readonly importedAt: number;
  readonly updatedAt: number;
}

export interface PlayerSettings {
  readonly riskNudgesEnabled: boolean;
  readonly confirmTurnWithWarnings: boolean;
  readonly inlineTermHintsEnabled: boolean;
}

export interface PlayerProfile {
  readonly id: 'default';
  readonly completedPackIds: readonly string[];
  readonly masteredPackIds: readonly string[];
  readonly bestGradeByPack: Readonly<Record<string, RunGrade>>;
  readonly bestNavReturnByPack: Readonly<Record<string, number>>;
  readonly dismissedNudges: readonly string[];
  readonly settings: PlayerSettings;
}

export type DbResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string };
