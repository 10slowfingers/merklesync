import type { NodeId } from '../hlc.js';

export interface PNCounter {
  p: Record<NodeId, number>;
  n: Record<NodeId, number>;
}

export function createPNCounter(): PNCounter {
  return { p: {}, n: {} };
}

export function pnValue(counter: PNCounter): number {
  let total = 0;
  for (const val of Object.values(counter.p)) total += val;
  for (const val of Object.values(counter.n)) total -= val;
  return total;
}

export function pnIncrement(counter: PNCounter, nodeId: NodeId, amount: number): PNCounter {
  if (amount <= 0) return counter;
  return {
    p: { ...counter.p, [nodeId]: (counter.p[nodeId] ?? 0) + amount },
    n: { ...counter.n },
  };
}

export function pnDecrement(counter: PNCounter, nodeId: NodeId, amount: number): PNCounter {
  if (amount <= 0) return counter;
  return {
    p: { ...counter.p },
    n: { ...counter.n, [nodeId]: (counter.n[nodeId] ?? 0) + amount },
  };
}

export function pnAdjust(counter: PNCounter, nodeId: NodeId, delta: number): PNCounter {
  if (delta > 0) return pnIncrement(counter, nodeId, delta);
  if (delta < 0) return pnDecrement(counter, nodeId, -delta);
  return counter;
}

function mergeMaps(a: Record<NodeId, number>, b: Record<NodeId, number>): Record<NodeId, number> {
  const out: Record<NodeId, number> = { ...a };
  for (const [nodeId, val] of Object.entries(b)) {
    const cur = out[nodeId];
    if (cur === undefined || val > cur) {
      out[nodeId] = val;
    }
  }
  return out;
}

export function mergePNCounter(a: PNCounter, b: PNCounter): PNCounter {
  return {
    p: mergeMaps(a.p, b.p),
    n: mergeMaps(a.n, b.n),
  };
}
