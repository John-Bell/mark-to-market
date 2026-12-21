import Dexie, { type EntityTable } from 'dexie';
import type { PlayerProfile, StoredCustomPack, StoredRun } from './types';

export const DATABASE_NAME = 'MarkToMarketDB';

export class MarkToMarketDB extends Dexie {
  runs!: EntityTable<StoredRun, 'runId'>;
  customPacks!: EntityTable<StoredCustomPack, 'packId'>;
  profile!: EntityTable<PlayerProfile, 'id'>;

  constructor(name: string = DATABASE_NAME) {
    super(name);
    this.version(1).stores({
      runs: 'runId, packId, status, updatedAt',
      customPacks: 'packId, updatedAt, tierNumber',
      profile: 'id',
    });
  }
}

export const db = new MarkToMarketDB();
