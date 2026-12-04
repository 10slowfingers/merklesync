import {
  Replica,
  canonical,
  pnValue,
  type CatalogEntry,
  type InventoryItem,
  type MerkleSummary,
  type Mutation,
  type SyncRecord,
  type WorkOrder,
} from '@merklesync/core';
import type { IdbAdapter } from './idbAdapter.js';

export type ConnectionState = 'connecting' | 'synced' | 'offline' | 'syncing' | 'unreachable';

export interface SyncMetrics {
  nodeLabel: string;
  timestamp: number;
  fullSyncBytes: number;
  hashBytes: number;
  recordBytes: number;
  deltaBytes: number;
  rounds: number;
  durationMs: number;
  savingsPct: number;
}

export interface SyncLogEntry {
  id: number;
  timestamp: number;
  dir: '→' | '←' | '✓' | '✕' | '⟳';
  msg: string;
  detail: string;
  bytes?: number;
  tone?: 'normal' | 'ok' | 'warn' | 'error';
}

export interface ChaosSettings {
  latencyMs: number;
  dropRate: number;
}

export interface ReplicaViewSnapshot {
  ready: boolean;
  nodeId: string;
  label: string;
  records: SyncRecord[];
  workOrders: WorkOrder[];
  inventory: InventoryItem[];
  rootHash: string;
  merkleSummary: MerkleSummary;
  pendingIds: string[];
  peers: Record<string, string>;
  online: boolean;
  connectionState: ConnectionState;
  syncProgress: string | null;
  lastSyncToast: { deltaBytes: number; durationMs: number; at: number } | null;
  lastSyncStats: SyncMetrics | null;
  syncLogs: SyncLogEntry[];
  activeNodes: string[];
  chaos: ChaosSettings;
  recentDeltas: Record<string, number>;
  error: string | null;
}

const utf8Encoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).length;
}

export function computeBandwidthStats(
  fullSyncBytes: number,
  hashBytes: number,
  recordBytes: number,
  rounds: number,
  durationMs: number,
  nodeLabel = '',
): SyncMetrics {
  const deltaBytes = hashBytes + recordBytes;
  const savingsPct =
    fullSyncBytes > 0 ? Math.max(0, ((fullSyncBytes - deltaBytes) / fullSyncBytes) * 100) : 0;
  return {
    nodeLabel,
    timestamp: Date.now(),
    fullSyncBytes,
    hashBytes,
    recordBytes,
    deltaBytes,
    rounds,
    durationMs,
    savingsPct,
  };
}

export class ReplicaStore {
  readonly nodeId: string;
  readonly label: string;
  private readonly idb: IdbAdapter;
  private replica: Replica;

  private ready = false;
  private pendingSet = new Set<string>();
  private peers: Record<string, string> = {};
  private online = true;
  private connectionState: ConnectionState = 'connecting';
  private syncProgress: string | null = null;
  private lastSyncToast: ReplicaViewSnapshot['lastSyncToast'] = null;
  private lastSyncStats: SyncMetrics | null = null;
  private syncLogs: SyncLogEntry[] = [];
  private logSeq = 0;
  private activeNodes: string[] = [];
  private chaos: ChaosSettings = { latencyMs: 0, dropRate: 0 };
  private recentDeltas: Record<string, number> = {};
  private error: string | null = null;

  private snapshot: ReplicaViewSnapshot;
  private readonly listeners = new Set<() => void>();
  private onPushNeeded?: (records: SyncRecord[]) => void;

  constructor(nodeId: string, label: string, idb: IdbAdapter) {
    this.nodeId = nodeId;
    this.label = label;
    this.idb = idb;
    this.replica = new Replica(nodeId, () => Date.now());
    this.snapshot = this.buildSnapshot();
  }

  setPushHandler(handler: (records: SyncRecord[]) => void): void {
    this.onPushNeeded = handler;
  }

  getReplica(): Replica {
    return this.replica;
  }

  async init(): Promise<void> {
    const loaded = await this.idb.load();
    this.replica = new Replica(this.nodeId, () => Date.now(), {
      records: loaded.records,
      hlc: loaded.hlc,
    });
    this.pendingSet = new Set(loaded.pendingIds);
    this.ready = true;
    this.emit();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ReplicaViewSnapshot => {
    return this.snapshot;
  };

  getCatalog(): CatalogEntry[] {
    const entries: CatalogEntry[] = [];
    for (const rec of this.replica.all()) {
      if (rec.type !== 'inventory') continue;
      const sku = rec.id.slice(4);
      const aliases = [sku];
      if (sku === 'conta') aliases.push('conta', 'contayı', 'contalar');
      if (sku === 'kablo') aliases.push('kablo', 'kabloyu');
      if (sku === 'vana') aliases.push('vana', 'vanayı');
      entries.push({
        sku,
        name: rec.name.value,
        unit: rec.unit.value,
        aliases,
      });
    }
    return entries;
  }

  fullSyncByteSize(): number {
    return utf8ByteLength(canonical(this.replica.all()));
  }

  async applyMutation(mutation: Mutation): Promise<SyncRecord | null> {
    const prevRecords = this.replica.all();
    const prevHlc = this.replica.hlc.state();

    try {
      const updated = this.replica.apply(mutation);
      this.pendingSet.add(updated.id);
      await this.idb.saveBatch([updated], this.replica.hlc.state(), Array.from(this.pendingSet));
      this.error = null;
      this.emit();
      if (this.online) {
        this.onPushNeeded?.([updated]);
      }
      return updated;
    } catch (err) {
      // Roll back in-memory replica if IndexedDB persistence fails
      this.replica = new Replica(this.nodeId, () => Date.now(), {
        records: prevRecords,
        hlc: prevHlc,
      });
      this.error = err instanceof Error ? err.message : 'Yerel kayıt yazma hatası';
      this.emit();
      return null;
    }
  }

  async mergeRemote(records: SyncRecord[]): Promise<SyncRecord[]> {
    const prevQtys = new Map<string, number>();
    for (const r of records) {
      if (r.type === 'inventory') {
        const cur = this.replica.get(r.id);
        if (cur?.type === 'inventory') {
          prevQtys.set(r.id, pnValue(cur.qty));
        }
      }
    }

    const changed = this.replica.mergeRemote(records);
    if (changed.length === 0) return [];

    const newDeltas: Record<string, number> = { ...this.recentDeltas };
    for (const rec of changed) {
      if (rec.type === 'inventory') {
        const prev = prevQtys.get(rec.id);
        if (prev !== undefined) {
          const diff = pnValue(rec.qty) - prev;
          if (diff !== 0) {
            newDeltas[rec.id] = diff;
            setTimeout(() => {
              if (this.recentDeltas[rec.id] === diff) {
                const copy = { ...this.recentDeltas };
                delete copy[rec.id];
                this.recentDeltas = copy;
                this.emit();
              }
            }, 2_200);
          }
        }
      }
    }
    this.recentDeltas = newDeltas;

    await this.idb.saveBatch(changed, this.replica.hlc.state(), Array.from(this.pendingSet));
    this.emit();
    return changed;
  }

  async markSynced(ids?: string[]): Promise<void> {
    if (!ids) {
      this.pendingSet.clear();
    } else {
      for (const id of ids) this.pendingSet.delete(id);
    }
    await this.idb.savePending(Array.from(this.pendingSet));
    this.emit();
  }

  async resetLocal(): Promise<void> {
    this.replica.clear();
    this.pendingSet.clear();
    this.recentDeltas = {};
    this.lastSyncStats = null;
    this.lastSyncToast = null;
    this.error = null;
    await this.idb.clear();
    this.emit();
  }

  setPeers(peers: Record<string, string>): void {
    this.peers = peers;
    this.emit();
  }

  setConnection(online: boolean, state: ConnectionState, progress: string | null = null): void {
    this.online = online;
    this.connectionState = state;
    this.syncProgress = progress;
    this.emit();
  }

  setActiveNodes(nodes: string[]): void {
    this.activeNodes = nodes;
    this.emit();
  }

  setChaos(chaos: ChaosSettings): void {
    this.chaos = chaos;
    this.emit();
  }

  recordSyncSuccess(metrics: SyncMetrics | null, durationMs: number, deltaBytes: number): void {
    if (metrics) {
      this.lastSyncStats = metrics;
    }
    const toastAt = Date.now();
    this.lastSyncToast = { deltaBytes, durationMs, at: toastAt };
    this.emit();
    setTimeout(() => {
      if (this.lastSyncToast?.at === toastAt) {
        this.lastSyncToast = null;
        this.emit();
      }
    }, 3_000);
  }

  addLog(entry: Omit<SyncLogEntry, 'id' | 'timestamp'>): void {
    const item: SyncLogEntry = {
      ...entry,
      id: ++this.logSeq,
      timestamp: Date.now(),
    };
    this.syncLogs = [...this.syncLogs.slice(-79), item];
    this.emit();
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }

  private buildSnapshot(): ReplicaViewSnapshot {
    const records = this.replica.all();
    const workOrders: WorkOrder[] = [];
    const inventory: InventoryItem[] = [];
    for (const r of records) {
      if (r.type === 'workOrder') workOrders.push(r);
      else inventory.push(r);
    }

    return {
      ready: this.ready,
      nodeId: this.nodeId,
      label: this.label,
      records,
      workOrders,
      inventory,
      rootHash: this.replica.tree.root(),
      merkleSummary: this.replica.tree.summary(),
      pendingIds: Array.from(this.pendingSet),
      peers: this.peers,
      online: this.online,
      connectionState: this.connectionState,
      syncProgress: this.syncProgress,
      lastSyncToast: this.lastSyncToast,
      lastSyncStats: this.lastSyncStats,
      syncLogs: this.syncLogs,
      activeNodes: this.activeNodes,
      chaos: this.chaos,
      recentDeltas: this.recentDeltas,
      error: this.error,
    };
  }
}
