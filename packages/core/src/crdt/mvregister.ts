import type { HLC, NodeId } from '../hlc.js';

export type Dot = [NodeId, number];

export type MergedBy = 'ai' | 'rule' | 'manual';

export interface NoteVersion {
  text: string;
  dot: Dot;
  hlc: HLC;
  mergedFrom?: NoteVersion[];
  mergedBy?: MergedBy;
}

export interface MVRegister {
  values: NoteVersion[];
  vv: Record<NodeId, number>;
}

export function createMVRegister(): MVRegister {
  return { values: [], vv: {} };
}

function dotKey(dot: Dot): string {
  return `${dot[0]}\0${dot[1]}`;
}

function compareDots(a: Dot, b: Dot): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  return a[1] - b[1];
}

export interface WriteNoteOptions {
  mergedFrom?: NoteVersion[];
  mergedBy?: MergedBy;
}

export function writeMVRegister(
  reg: MVRegister,
  nodeId: NodeId,
  text: string,
  hlc: HLC,
  options?: WriteNoteOptions,
): MVRegister {
  const nextCount = (reg.vv[nodeId] ?? 0) + 1;
  const version: NoteVersion = {
    text,
    dot: [nodeId, nextCount],
    hlc,
    ...(options?.mergedFrom ? { mergedFrom: options.mergedFrom } : {}),
    ...(options?.mergedBy ? { mergedBy: options.mergedBy } : {}),
  };

  return {
    values: [version],
    vv: { ...reg.vv, [nodeId]: nextCount },
  };
}

export function mergeMVRegister(a: MVRegister, b: MVRegister): MVRegister {
  const aKeys = new Set(a.values.map((v) => dotKey(v.dot)));
  const bKeys = new Set(b.values.map((v) => dotKey(v.dot)));
  const kept = new Map<string, NoteVersion>();

  for (const v of a.values) {
    const key = dotKey(v.dot);
    const seenByB = b.vv[v.dot[0]] ?? 0;
    if (bKeys.has(key) || v.dot[1] > seenByB) {
      kept.set(key, v);
    }
  }

  for (const v of b.values) {
    const key = dotKey(v.dot);
    const seenByA = a.vv[v.dot[0]] ?? 0;
    if (aKeys.has(key) || v.dot[1] > seenByA) {
      kept.set(key, v);
    }
  }

  const values = Array.from(kept.values()).sort((x, y) => compareDots(x.dot, y.dot));

  const vv: Record<NodeId, number> = { ...a.vv };
  for (const [nodeId, cnt] of Object.entries(b.vv)) {
    const cur = vv[nodeId];
    if (cur === undefined || cnt > cur) {
      vv[nodeId] = cnt;
    }
  }

  return { values, vv };
}

export function isConflicted(reg: MVRegister): boolean {
  return reg.values.length > 1;
}

/** Deterministic order-independent key for a conflict dot set (AI dedup cache). */
export function conflictCacheKey(versions: NoteVersion[]): string {
  return versions
    .map((v) => `${v.dot[0]}:${v.dot[1]}`)
    .sort()
    .join('|');
}
