import { createLWW } from './crdt/lww.js';
import {
  createMVRegister,
  writeMVRegister,
  type MergedBy,
  type NoteVersion,
} from './crdt/mvregister.js';
import { createPNCounter, pnAdjust } from './crdt/pncounter.js';
import { HLCClock, type HLC, type NodeId } from './hlc.js';
import { MerkleTree } from './merkle.js';
import {
  mergeRecord,
  recordHash,
  type InventoryItem,
  type SyncRecord,
  type WorkOrder,
  type WorkOrderStatus,
} from './records.js';

export type Mutation =
  | {
      type: 'inventory.create';
      sku: string;
      name: string;
      unit: string;
      initialQty?: number;
    }
  | { type: 'inventory.adjust'; sku: string; delta: number }
  | {
      type: 'workOrder.create';
      id: string;
      title: string;
      location: string;
      assignee: string;
      status?: WorkOrderStatus;
      initialNote?: string;
    }
  | { type: 'workOrder.setStatus'; id: string; status: WorkOrderStatus }
  | {
      type: 'workOrder.setField';
      id: string;
      field: 'title' | 'location' | 'assignee';
      value: string;
    }
  | {
      type: 'workOrder.writeNote';
      id: string;
      text: string;
      mergedFrom?: NoteVersion[];
      mergedBy?: MergedBy;
    };

export interface ReplicaSnapshot {
  records?: SyncRecord[];
  hlc?: HLC;
}

function normalizeWorkOrderId(id: string): `wo:${string}` {
  return id.startsWith('wo:') ? (id as `wo:${string}`) : `wo:${id}`;
}

function normalizeInventoryId(sku: string): `inv:${string}` {
  return sku.startsWith('inv:') ? (sku as `inv:${string}`) : `inv:${sku}`;
}

function collectHLCs(record: SyncRecord): HLC[] {
  if (record.type === 'inventory') {
    return [record.name.hlc, record.unit.hlc];
  }
  return [
    record.title.hlc,
    record.location.hlc,
    record.status.hlc,
    record.assignee.hlc,
    ...record.notes.values.map((v) => v.hlc),
  ];
}

/**
 * Storage-agnostic CRDT + Merkle replica shared by server and browser clients.
 */
export class Replica {
  readonly nodeId: NodeId;
  readonly tree = new MerkleTree();
  readonly hlc: HLCClock;

  private readonly records = new Map<string, SyncRecord>();
  private readonly hashes = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  constructor(nodeId: NodeId, clock: () => number, initial?: ReplicaSnapshot) {
    this.nodeId = nodeId;
    this.hlc = new HLCClock(nodeId, clock, initial?.hlc);
    if (initial?.records) {
      for (const rec of initial.records) {
        this.putRecord(rec);
      }
    }
  }

  get(id: string): SyncRecord | undefined {
    return this.records.get(id);
  }

  all(): SyncRecord[] {
    return Array.from(this.records.values()).sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
  }

  apply(mutation: Mutation): SyncRecord {
    const next = this.applyMutation(mutation);
    this.putRecord(next);
    this.notify();
    return next;
  }

  mergeRemote(incoming: SyncRecord[]): SyncRecord[] {
    const changed: SyncRecord[] = [];
    for (const remote of incoming) {
      for (const hlc of collectHLCs(remote)) {
        this.hlc.receive(hlc);
      }

      const existing = this.records.get(remote.id);
      const merged = existing ? mergeRecord(existing, remote) : remote;
      const nextHash = recordHash(merged);

      if (this.hashes.get(merged.id) !== nextHash) {
        this.records.set(merged.id, merged);
        this.hashes.set(merged.id, nextHash);
        this.tree.set(merged.id, nextHash);
        changed.push(merged);
      }
    }

    if (changed.length > 0) {
      this.notify();
    }
    return changed;
  }

  clear(): void {
    this.records.clear();
    this.hashes.clear();
    this.tree.clear();
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private putRecord(record: SyncRecord): void {
    const hash = recordHash(record);
    this.records.set(record.id, record);
    this.hashes.set(record.id, hash);
    this.tree.set(record.id, hash);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private applyMutation(mutation: Mutation): SyncRecord {
    switch (mutation.type) {
      case 'inventory.create': {
        const ts = this.hlc.now();
        const id = normalizeInventoryId(mutation.sku);
        const qty =
          mutation.initialQty !== undefined && mutation.initialQty !== 0
            ? pnAdjust(createPNCounter(), this.nodeId, mutation.initialQty)
            : createPNCounter();
        const item: InventoryItem = {
          id,
          type: 'inventory',
          name: createLWW(mutation.name, ts),
          unit: createLWW(mutation.unit, ts),
          qty,
        };
        return item;
      }

      case 'inventory.adjust': {
        const id = normalizeInventoryId(mutation.sku);
        const existing = this.records.get(id);
        if (!existing || existing.type !== 'inventory') {
          throw new Error(`Inventory item not found: ${id}`);
        }
        return {
          ...existing,
          qty: pnAdjust(existing.qty, this.nodeId, mutation.delta),
        };
      }

      case 'workOrder.create': {
        const ts = this.hlc.now();
        const id = normalizeWorkOrderId(mutation.id);
        const baseNotes = createMVRegister();
        const notes = mutation.initialNote
          ? writeMVRegister(baseNotes, this.nodeId, mutation.initialNote, ts)
          : baseNotes;
        const wo: WorkOrder = {
          id,
          type: 'workOrder',
          title: createLWW(mutation.title, ts),
          location: createLWW(mutation.location, ts),
          status: createLWW(mutation.status ?? 'open', ts),
          assignee: createLWW(mutation.assignee, ts),
          notes,
        };
        return wo;
      }

      case 'workOrder.setStatus': {
        const wo = this.requireWorkOrder(mutation.id);
        return {
          ...wo,
          status: createLWW(mutation.status, this.hlc.now()),
        };
      }

      case 'workOrder.setField': {
        const wo = this.requireWorkOrder(mutation.id);
        return {
          ...wo,
          [mutation.field]: createLWW(mutation.value, this.hlc.now()),
        };
      }

      case 'workOrder.writeNote': {
        const wo = this.requireWorkOrder(mutation.id);
        return {
          ...wo,
          notes: writeMVRegister(wo.notes, this.nodeId, mutation.text, this.hlc.now(), {
            mergedFrom: mutation.mergedFrom,
            mergedBy: mutation.mergedBy,
          }),
        };
      }
    }
  }

  private requireWorkOrder(rawId: string): WorkOrder {
    const id = normalizeWorkOrderId(rawId);
    const existing = this.records.get(id);
    if (!existing || existing.type !== 'workOrder') {
      throw new Error(`Work order not found: ${id}`);
    }
    return existing;
  }
}
