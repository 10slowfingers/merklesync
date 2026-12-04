import type { HLC, SyncRecord } from '@merklesync/core';
import { openDB, type IDBPDatabase } from 'idb';

export interface LoadedIdbState {
  records: SyncRecord[];
  hlc?: HLC;
  pendingIds: string[];
}

export class IdbAdapter {
  private readonly dbName: string;
  private dbPromise: Promise<IDBPDatabase> | null = null;

  constructor(nodeId: string) {
    this.dbName = `merklesync-${nodeId}`;
  }

  private getDb(): Promise<IDBPDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDB(this.dbName, 1, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('records')) {
            db.createObjectStore('records', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta');
          }
        },
      });
    }
    return this.dbPromise;
  }

  async load(): Promise<LoadedIdbState> {
    const db = await this.getDb();
    const tx = db.transaction(['records', 'meta'], 'readonly');
    const [records, hlc, pendingIds] = await Promise.all([
      tx.objectStore('records').getAll() as Promise<SyncRecord[]>,
      tx.objectStore('meta').get('hlc') as Promise<HLC | undefined>,
      tx.objectStore('meta').get('pendingIds') as Promise<string[] | undefined>,
    ]);
    await tx.done;
    return {
      records,
      hlc,
      pendingIds: Array.isArray(pendingIds) ? pendingIds : [],
    };
  }

  async saveBatch(records: SyncRecord[], hlc: HLC, pendingIds: string[]): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(['records', 'meta'], 'readwrite');
    const recordStore = tx.objectStore('records');
    for (const rec of records) {
      await recordStore.put(rec);
    }
    const metaStore = tx.objectStore('meta');
    await metaStore.put(hlc, 'hlc');
    await metaStore.put(pendingIds, 'pendingIds');
    await tx.done;
  }

  async savePending(pendingIds: string[]): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction('meta', 'readwrite');
    await tx.objectStore('meta').put(pendingIds, 'pendingIds');
    await tx.done;
  }

  async clear(): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(['records', 'meta'], 'readwrite');
    await Promise.all([
      tx.objectStore('records').clear(),
      tx.objectStore('meta').clear(),
    ]);
    await tx.done;
  }
}
