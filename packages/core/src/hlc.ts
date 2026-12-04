export type NodeId = string;

export interface HLC {
  wallTime: number;
  counter: number;
  nodeId: NodeId;
}

export interface HLCClockOptions {
  maxDriftMs?: number;
  onDriftWarning?: (driftMs: number, remote: HLC) => void;
}

const DEFAULT_MAX_DRIFT_MS = 60_000;
const HLC_PATTERN = /^(\d{15})-(\d{5})-(.+)$/;

/** Total lexicographical order over HLC timestamps: wallTime -> counter -> nodeId. */
export function compareHLC(a: HLC, b: HLC): number {
  if (a.wallTime !== b.wallTime) return a.wallTime - b.wallTime;
  if (a.counter !== b.counter) return a.counter - b.counter;
  if (a.nodeId === b.nodeId) return 0;
  return a.nodeId < b.nodeId ? -1 : 1;
}

/** Fixed-width string serialization preserving compareHLC order. */
export function serializeHLC(hlc: HLC): string {
  const wall = String(Math.max(0, Math.trunc(hlc.wallTime))).padStart(15, '0');
  const cnt = String(Math.max(0, Math.trunc(hlc.counter))).padStart(5, '0');
  return `${wall}-${cnt}-${hlc.nodeId}`;
}

export function parseHLC(encoded: string): HLC {
  const match = HLC_PATTERN.exec(encoded);
  if (!match) {
    throw new Error(`Invalid HLC string: ${encoded}`);
  }
  return {
    wallTime: Number(match[1]),
    counter: Number(match[2]),
    nodeId: match[3]!,
  };
}

/**
 * Deterministic Hybrid Logical Clock with injected physical clock.
 * Never reads Date.now() directly so core stays pure and testable.
 */
export class HLCClock {
  readonly nodeId: NodeId;
  private wallTime: number;
  private counter: number;
  private readonly clock: () => number;
  private readonly maxDriftMs: number;
  private readonly onDriftWarning?: (driftMs: number, remote: HLC) => void;

  constructor(
    nodeId: NodeId,
    clock: () => number,
    initial?: HLC,
    options?: HLCClockOptions,
  ) {
    this.nodeId = nodeId;
    this.clock = clock;
    this.wallTime = initial?.wallTime ?? 0;
    this.counter = initial?.counter ?? 0;
    this.maxDriftMs = options?.maxDriftMs ?? DEFAULT_MAX_DRIFT_MS;
    this.onDriftWarning = options?.onDriftWarning;
  }

  state(): HLC {
    return {
      wallTime: this.wallTime,
      counter: this.counter,
      nodeId: this.nodeId,
    };
  }

  now(): HLC {
    const pt = this.clock();
    const prevWall = this.wallTime;
    const nextWall = Math.max(prevWall, pt);
    this.counter = nextWall === prevWall ? this.counter + 1 : 0;
    this.wallTime = nextWall;
    return this.state();
  }

  receive(remote: HLC): HLC {
    const pt = this.clock();
    const drift = remote.wallTime - pt;
    if (drift > this.maxDriftMs) {
      this.onDriftWarning?.(drift, remote);
    }

    const prevWall = this.wallTime;
    const nextWall = Math.max(prevWall, remote.wallTime, pt);

    if (nextWall === prevWall && nextWall === remote.wallTime) {
      this.counter = Math.max(this.counter, remote.counter) + 1;
    } else if (nextWall === prevWall) {
      this.counter = this.counter + 1;
    } else if (nextWall === remote.wallTime) {
      this.counter = remote.counter + 1;
    } else {
      this.counter = 0;
    }

    this.wallTime = nextWall;
    return this.state();
  }
}
