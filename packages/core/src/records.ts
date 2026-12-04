import { canonical } from './canonical.js';
import { mergeLWW, type LWWRegister } from './crdt/lww.js';
import { isConflicted, mergeMVRegister, type MVRegister } from './crdt/mvregister.js';
import { mergePNCounter, type PNCounter } from './crdt/pncounter.js';
import { sha256 } from './sha256.js';

export type WorkOrderStatus = 'open' | 'inProgress' | 'done' | 'cancelled';

export interface WorkOrder {
  id: `wo:${string}`;
  type: 'workOrder';
  title: LWWRegister<string>;
  location: LWWRegister<string>;
  status: LWWRegister<WorkOrderStatus>;
  assignee: LWWRegister<string>;
  notes: MVRegister;
}

export interface InventoryItem {
  id: `inv:${string}`;
  type: 'inventory';
  name: LWWRegister<string>;
  unit: LWWRegister<string>;
  qty: PNCounter;
}

export type SyncRecord = WorkOrder | InventoryItem;

export function mergeRecord(a: SyncRecord, b: SyncRecord): SyncRecord {
  if (a.id !== b.id || a.type !== b.type) {
    throw new Error(`Cannot merge mismatched records: ${a.id} (${a.type}) vs ${b.id} (${b.type})`);
  }

  if (a.type === 'workOrder' && b.type === 'workOrder') {
    return {
      id: a.id,
      type: 'workOrder',
      title: mergeLWW(a.title, b.title),
      location: mergeLWW(a.location, b.location),
      status: mergeLWW(a.status, b.status),
      assignee: mergeLWW(a.assignee, b.assignee),
      notes: mergeMVRegister(a.notes, b.notes),
    };
  }

  if (a.type === 'inventory' && b.type === 'inventory') {
    return {
      id: a.id,
      type: 'inventory',
      name: mergeLWW(a.name, b.name),
      unit: mergeLWW(a.unit, b.unit),
      qty: mergePNCounter(a.qty, b.qty),
    };
  }

  throw new Error(`Unsupported record pair: ${a.id}`);
}

export function getConflicts(record: SyncRecord): Array<'notes'> {
  if (record.type === 'workOrder' && isConflicted(record.notes)) {
    return ['notes'];
  }
  return [];
}

export function recordHash(record: SyncRecord): string {
  return sha256(canonical(record));
}
