import { describe, expect, it, vi } from 'vitest';
import { compareHLC, HLCClock, parseHLC, serializeHLC, type HLC } from '../src/hlc.js';

describe('HLC', () => {
  it('advances monotonically on now() even when wall clock freezes or goes backward', () => {
    let time = 1_000;
    const hlc = new HLCClock('node-A', () => time);

    const t1 = hlc.now();
    expect(t1).toEqual({ wallTime: 1_000, counter: 0, nodeId: 'node-A' });

    const t2 = hlc.now();
    expect(t2).toEqual({ wallTime: 1_000, counter: 1, nodeId: 'node-A' });

    // Wall clock moves backward
    time = 900;
    const t3 = hlc.now();
    expect(t3).toEqual({ wallTime: 1_000, counter: 2, nodeId: 'node-A' });

    // Wall clock jumps forward
    time = 1_050;
    const t4 = hlc.now();
    expect(t4).toEqual({ wallTime: 1_050, counter: 0, nodeId: 'node-A' });

    expect(compareHLC(t1, t2)).toBeLessThan(0);
    expect(compareHLC(t2, t3)).toBeLessThan(0);
    expect(compareHLC(t3, t4)).toBeLessThan(0);
  });

  it('handles all 4 standard HLC receive(remote) cases', () => {
    // Case 1: l' === l && l' === rl (local and remote share max wallTime, ahead of pt)
    {
      const time = 1_000;
      const clock = new HLCClock('A', () => time, { wallTime: 2_000, counter: 3, nodeId: 'A' });
      const res = clock.receive({ wallTime: 2_000, counter: 7, nodeId: 'B' });
      expect(res).toEqual({ wallTime: 2_000, counter: 8, nodeId: 'A' });
    }

    // Case 2: l' === l (local ahead of remote and pt)
    {
      const time = 1_000;
      const clock = new HLCClock('A', () => time, { wallTime: 2_000, counter: 4, nodeId: 'A' });
      const res = clock.receive({ wallTime: 1_500, counter: 9, nodeId: 'B' });
      expect(res).toEqual({ wallTime: 2_000, counter: 5, nodeId: 'A' });
    }

    // Case 3: l' === rl (remote ahead of local and pt)
    {
      const time = 1_000;
      const clock = new HLCClock('A', () => time, { wallTime: 1_500, counter: 4, nodeId: 'A' });
      const res = clock.receive({ wallTime: 2_500, counter: 6, nodeId: 'B' });
      expect(res).toEqual({ wallTime: 2_500, counter: 7, nodeId: 'A' });
    }

    // Case 4: l' === pt (physical time strictly ahead of both local and remote)
    {
      const time = 3_000;
      const clock = new HLCClock('A', () => time, { wallTime: 1_500, counter: 4, nodeId: 'A' });
      const res = clock.receive({ wallTime: 2_500, counter: 6, nodeId: 'B' });
      expect(res).toEqual({ wallTime: 3_000, counter: 0, nodeId: 'A' });
    }
  });

  it('orders HLCs totally by wallTime, then counter, then nodeId', () => {
    const a: HLC = { wallTime: 100, counter: 1, nodeId: 'node-A' };
    const b: HLC = { wallTime: 100, counter: 1, nodeId: 'node-B' };
    const c: HLC = { wallTime: 100, counter: 2, nodeId: 'node-A' };
    const d: HLC = { wallTime: 101, counter: 0, nodeId: 'node-A' };

    expect(compareHLC(a, a)).toBe(0);
    expect(compareHLC(a, b)).toBeLessThan(0);
    expect(compareHLC(b, a)).toBeGreaterThan(0);
    expect(compareHLC(b, c)).toBeLessThan(0);
    expect(compareHLC(c, d)).toBeLessThan(0);
  });

  it('serializes and parses HLCs preserving lexicographical sort order', () => {
    const samples: HLC[] = [
      { wallTime: 0, counter: 0, nodeId: 'a' },
      { wallTime: 999, counter: 12, nodeId: 'tech-1' },
      { wallTime: 1_765_000_000_000, counter: 0, nodeId: 'depot-1' },
      { wallTime: 1_765_000_000_000, counter: 0, nodeId: 'tech-2' },
      { wallTime: 1_765_000_000_000, counter: 10, nodeId: 'depot-1' },
    ];

    const serialized = samples.map(serializeHLC);
    expect(serialized[0]).toBe('000000000000000-00000-a');

    for (let i = 0; i < samples.length; i++) {
      expect(parseHLC(serialized[i]!)).toEqual(samples[i]);
      for (let j = 0; j < samples.length; j++) {
        const cmpObj = Math.sign(compareHLC(samples[i]!, samples[j]!));
        const cmpStr = Math.sign(serialized[i]!.localeCompare(serialized[j]!));
        expect(cmpStr).toBe(cmpObj);
      }
    }
  });

  it('invokes onDriftWarning when remote wallTime exceeds physical time by > 60s without throwing', () => {
    const onDriftWarning = vi.fn();
    const clock = new HLCClock('A', () => 10_000, undefined, { onDriftWarning });

    // Within 60s threshold -> no warning
    clock.receive({ wallTime: 70_000, counter: 0, nodeId: 'B' });
    expect(onDriftWarning).not.toHaveBeenCalled();

    // > 60s ahead -> warning logged, still accepted
    const res = clock.receive({ wallTime: 70_001, counter: 2, nodeId: 'B' });
    expect(onDriftWarning).toHaveBeenCalledTimes(1);
    expect(res.wallTime).toBe(70_001);
    expect(res.counter).toBe(3);
  });
});
