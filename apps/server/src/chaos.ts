export interface ChaosConfig {
  latencyMs: number;
  dropRate: number;
}

const EXEMPT_TYPES = new Set(['hello', 'chaos.set']);

export class ChaosGate {
  private config: ChaosConfig = { latencyMs: 0, dropRate: 0 };
  private readonly rng: () => number;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  set(next: ChaosConfig): void {
    this.config = {
      latencyMs: Math.max(0, Math.min(3000, next.latencyMs)),
      dropRate: Math.max(0, Math.min(0.5, next.dropRate)),
    };
  }

  get(): ChaosConfig {
    return { ...this.config };
  }

  dispatch(messageType: string, deliver: () => void): void {
    if (EXEMPT_TYPES.has(messageType)) {
      deliver();
      return;
    }

    if (this.config.dropRate > 0 && this.rng() < this.config.dropRate) {
      return;
    }

    if (this.config.latencyMs <= 0) {
      deliver();
      return;
    }

    const timer = setTimeout(() => {
      this.timers.delete(timer);
      deliver();
    }, this.config.latencyMs);
    this.timers.add(timer);
  }

  dispose(): void {
    for (const t of this.timers) {
      clearTimeout(t);
    }
    this.timers.clear();
  }
}
