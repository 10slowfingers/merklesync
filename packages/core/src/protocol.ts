import type { LeafEntry, MerkleSummary } from './merkle.js';
import type { SyncRecord } from './records.js';

export type DemoScenario = 'depo' | 'saha' | 'enerji';

export type ClientMessage =
  | { t: 'hello'; nodeId: string; label: string }
  | { t: 'push'; records: SyncRecord[] }
  | { t: 'sync.root'; rid: string; root: string }
  | { t: 'sync.nodes'; rid: string; paths: string[] }
  | { t: 'sync.leaves'; rid: string; buckets: string[] }
  | { t: 'sync.records'; rid: string; records: SyncRecord[]; want: string[] }
  | { t: 'chaos.set'; latencyMs: number; dropRate: number };

export type ServerMessage =
  | { t: 'peers'; peers: Record<string, string> }
  | { t: 'push'; records: SyncRecord[] }
  | { t: 'sync.root.res'; rid: string; root: string; match: boolean }
  | { t: 'sync.nodes.res'; rid: string; nodes: Record<string, Array<string | null>> }
  | { t: 'sync.leaves.res'; rid: string; leaves: Record<string, LeafEntry[]> }
  | { t: 'sync.records.res'; rid: string; records: SyncRecord[] }
  | { t: 'demo.reset'; scenario: DemoScenario }
  | { t: 'inspector.tree'; summary: MerkleSummary; recordCount: number; conflicts: number };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isStr(v: unknown): v is string {
  return typeof v === 'string';
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isHLC(v: unknown): boolean {
  return isObj(v) && isNum(v.wallTime) && isNum(v.counter) && isStr(v.nodeId);
}

function isLWW(v: unknown, checkVal: (val: unknown) => boolean): boolean {
  return isObj(v) && checkVal(v.value) && isHLC(v.hlc);
}

function isNumRecord(v: unknown): boolean {
  if (!isObj(v)) return false;
  return Object.values(v).every((n) => isNum(n));
}

function isSyncRecord(v: unknown): v is SyncRecord {
  if (!isObj(v) || !isStr(v.id)) return false;
  if (v.type === 'inventory') {
    return (
      v.id.startsWith('inv:') &&
      isLWW(v.name, isStr) &&
      isLWW(v.unit, isStr) &&
      isObj(v.qty) &&
      isNumRecord(v.qty.p) &&
      isNumRecord(v.qty.n)
    );
  }
  if (v.type === 'workOrder') {
    return (
      v.id.startsWith('wo:') &&
      isLWW(v.title, isStr) &&
      isLWW(v.location, isStr) &&
      isLWW(v.status, (s) => s === 'open' || s === 'inProgress' || s === 'done' || s === 'cancelled') &&
      isLWW(v.assignee, isStr) &&
      isObj(v.notes) &&
      Array.isArray(v.notes.values) &&
      isNumRecord(v.notes.vv)
    );
  }
  return false;
}

function isSyncRecordArray(v: unknown): v is SyncRecord[] {
  return Array.isArray(v) && v.every(isSyncRecord);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every(isStr);
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isObj(raw) || !isStr(raw.t)) return null;

  switch (raw.t) {
    case 'hello':
      if (isStr(raw.nodeId) && raw.nodeId.length > 0 && isStr(raw.label)) {
        return { t: 'hello', nodeId: raw.nodeId, label: raw.label };
      }
      return null;

    case 'push':
      if (isSyncRecordArray(raw.records)) {
        return { t: 'push', records: raw.records };
      }
      return null;

    case 'sync.root':
      if (isStr(raw.rid) && isStr(raw.root)) {
        return { t: 'sync.root', rid: raw.rid, root: raw.root };
      }
      return null;

    case 'sync.nodes':
      if (isStr(raw.rid) && isStringArray(raw.paths)) {
        return { t: 'sync.nodes', rid: raw.rid, paths: raw.paths };
      }
      return null;

    case 'sync.leaves':
      if (isStr(raw.rid) && isStringArray(raw.buckets)) {
        return { t: 'sync.leaves', rid: raw.rid, buckets: raw.buckets };
      }
      return null;

    case 'sync.records':
      if (isStr(raw.rid) && isSyncRecordArray(raw.records) && isStringArray(raw.want)) {
        return { t: 'sync.records', rid: raw.rid, records: raw.records, want: raw.want };
      }
      return null;

    case 'chaos.set':
      if (
        isNum(raw.latencyMs) &&
        raw.latencyMs >= 0 &&
        raw.latencyMs <= 3000 &&
        isNum(raw.dropRate) &&
        raw.dropRate >= 0 &&
        raw.dropRate <= 0.5
      ) {
        return { t: 'chaos.set', latencyMs: raw.latencyMs, dropRate: raw.dropRate };
      }
      return null;

    default:
      return null;
  }
}

export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isObj(raw) || !isStr(raw.t)) return null;

  switch (raw.t) {
    case 'peers':
      if (isObj(raw.peers) && Object.values(raw.peers).every(isStr)) {
        return { t: 'peers', peers: raw.peers as Record<string, string> };
      }
      return null;

    case 'push':
      if (isSyncRecordArray(raw.records)) {
        return { t: 'push', records: raw.records };
      }
      return null;

    case 'sync.root.res':
      if (isStr(raw.rid) && isStr(raw.root) && typeof raw.match === 'boolean') {
        return { t: 'sync.root.res', rid: raw.rid, root: raw.root, match: raw.match };
      }
      return null;

    case 'sync.nodes.res':
      if (isStr(raw.rid) && isObj(raw.nodes)) {
        return {
          t: 'sync.nodes.res',
          rid: raw.rid,
          nodes: raw.nodes as Record<string, Array<string | null>>,
        };
      }
      return null;

    case 'sync.leaves.res':
      if (isStr(raw.rid) && isObj(raw.leaves)) {
        return {
          t: 'sync.leaves.res',
          rid: raw.rid,
          leaves: raw.leaves as Record<string, LeafEntry[]>,
        };
      }
      return null;

    case 'sync.records.res':
      if (isStr(raw.rid) && isSyncRecordArray(raw.records)) {
        return { t: 'sync.records.res', rid: raw.rid, records: raw.records };
      }
      return null;

    case 'demo.reset':
      if (raw.scenario === 'depo' || raw.scenario === 'saha' || raw.scenario === 'enerji') {
        return { t: 'demo.reset', scenario: raw.scenario };
      }
      return null;

    case 'inspector.tree':
      if (
        isObj(raw.summary) &&
        isStr(raw.summary.root) &&
        Array.isArray(raw.summary.level1) &&
        isObj(raw.summary.buckets) &&
        isNum(raw.recordCount) &&
        isNum(raw.conflicts)
      ) {
        return {
          t: 'inspector.tree',
          summary: raw.summary as unknown as MerkleSummary,
          recordCount: raw.recordCount,
          conflicts: raw.conflicts,
        };
      }
      return null;

    default:
      return null;
  }
}
