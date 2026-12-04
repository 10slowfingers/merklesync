import { describe, expect, it } from 'vitest';
import { canonical } from '../src/canonical.js';
import { createLWW, mergeLWW, type LWWRegister } from '../src/crdt/lww.js';
import {
  conflictCacheKey,
  createMVRegister,
  isConflicted,
  mergeMVRegister,
  writeMVRegister,
  type MVRegister,
} from '../src/crdt/mvregister.js';
import {
  createPNCounter,
  mergePNCounter,
  pnAdjust,
  pnDecrement,
  pnIncrement,
  pnValue,
  type PNCounter,
} from '../src/crdt/pncounter.js';
import { HLCClock } from '../src/hlc.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('LWWRegister', () => {
  it('picks higher HLC and breaks ties deterministically by nodeId', () => {
    const a = createLWW('open', { wallTime: 100, counter: 0, nodeId: 'A' });
    const b = createLWW('done', { wallTime: 100, counter: 0, nodeId: 'B' });
    const c = createLWW('inProgress', { wallTime: 101, counter: 0, nodeId: 'A' });

    expect(mergeLWW(a, b)).toEqual(b);
    expect(mergeLWW(b, a)).toEqual(b);
    expect(mergeLWW(b, c)).toEqual(c);
    expect(mergeLWW(c, b)).toEqual(c);
  });
});

describe('PNCounter', () => {
  it('accumulates concurrent -2 and +5 into +3 on both sides', () => {
    let a = createPNCounter();
    let b = createPNCounter();

    a = pnDecrement(a, 'tech-1', 2);
    b = pnIncrement(b, 'depot-1', 5);

    const ab = mergePNCounter(a, b);
    const ba = mergePNCounter(b, a);

    expect(pnValue(ab)).toBe(3);
    expect(pnValue(ba)).toBe(3);
    expect(canonical(ab)).toBe(canonical(ba));
    expect(canonical(mergePNCounter(ab, a))).toBe(canonical(ab));
  });

  it('allows negative values and handles zero adjustments cleanly', () => {
    let c = createPNCounter();
    c = pnAdjust(c, 'tech-1', 0);
    c = pnAdjust(c, 'tech-1', -4);
    expect(pnValue(c)).toBe(-4);
    c = pnAdjust(c, 'depot-1', 1);
    expect(pnValue(c)).toBe(-3);
  });
});

describe('MVRegister', () => {
  it('preserves concurrent writes as a conflict and resolves when observed and overwritten', () => {
    const base = writeMVRegister(
      createMVRegister(),
      'depot',
      'Haftalık kontrol yapıldı.',
      { wallTime: 100, counter: 0, nodeId: 'depot' },
    );

    // Both offline replicas observe base, then write concurrently
    const techBranch = writeMVRegister(
      base,
      'tech',
      'Ana vanada sızıntı var, basınç düşüyor.',
      { wallTime: 200, counter: 0, nodeId: 'tech' },
    );
    const depotBranch = writeMVRegister(
      base,
      'depot',
      'Conta tedarikçisi değişti, yarın sabah kontrol edilmeli.',
      { wallTime: 250, counter: 0, nodeId: 'depot' },
    );

    const mergedAB = mergeMVRegister(techBranch, depotBranch);
    const mergedBA = mergeMVRegister(depotBranch, techBranch);

    expect(isConflicted(mergedAB)).toBe(true);
    expect(mergedAB.values).toHaveLength(2);
    expect(canonical(mergedAB)).toBe(canonical(mergedBA));
    expect(conflictCacheKey(mergedAB.values)).toBe(conflictCacheKey([...mergedAB.values].reverse()));

    // Sequential write by a node that observed both overwrites both without conflict
    const resolved = writeMVRegister(
      mergedAB,
      'server',
      'Ana vanada sızıntı var; tedarikçi değiştiği için yarın sabah kontrol edilmeli.',
      { wallTime: 300, counter: 0, nodeId: 'server' },
      { mergedFrom: mergedAB.values, mergedBy: 'ai' },
    );

    expect(isConflicted(resolved)).toBe(false);
    expect(resolved.values).toHaveLength(1);
    expect(resolved.values[0]!.mergedBy).toBe('ai');
    expect(resolved.values[0]!.mergedFrom).toHaveLength(2);

    // Merging AI resolution back into either branch dominates the branch's value
    expect(canonical(mergeMVRegister(techBranch, resolved))).toBe(canonical(resolved));
    expect(canonical(mergeMVRegister(depotBranch, resolved))).toBe(canonical(resolved));
  });

  it('does not flag conflict when one write causally follows the other', () => {
    const a1 = writeMVRegister(createMVRegister(), 'A', 'İlk not', {
      wallTime: 100,
      counter: 0,
      nodeId: 'A',
    });
    const bAfterA = writeMVRegister(a1, 'B', 'Güncel not', {
      wallTime: 120,
      counter: 0,
      nodeId: 'B',
    });

    const merged = mergeMVRegister(a1, bAfterA);
    expect(isConflicted(merged)).toBe(false);
    expect(merged.values.map((v) => v.text)).toEqual(['Güncel not']);
  });
});

describe('CRDT property tests (200 randomized 3-replica runs)', () => {
  it('satisfies commutativity, associativity, and idempotency for LWW, PNCounter, and MVRegister', () => {
    const rng = mulberry32(42);
    const nodes = ['A', 'B', 'C'] as const;

    for (let trial = 0; trial < 200; trial++) {
      let time = 1_000 + trial * 100;
      const clocks = {
        A: new HLCClock('A', () => time),
        B: new HLCClock('B', () => time),
        C: new HLCClock('C', () => time),
      };

      const lwws: Record<string, LWWRegister<string>> = {
        A: createLWW('init', { wallTime: 100, counter: 0, nodeId: 'init' }),
        B: createLWW('init', { wallTime: 100, counter: 0, nodeId: 'init' }),
        C: createLWW('init', { wallTime: 100, counter: 0, nodeId: 'init' }),
      };
      const pns: Record<string, PNCounter> = {
        A: createPNCounter(),
        B: createPNCounter(),
        C: createPNCounter(),
      };
      const mvs: Record<string, MVRegister> = {
        A: createMVRegister(),
        B: createMVRegister(),
        C: createMVRegister(),
      };

      const steps = 6 + Math.floor(rng() * 8);
      for (let s = 0; s < steps; s++) {
        time += Math.floor(rng() * 5);
        const actor = nodes[Math.floor(rng() * 3)]!;

        if (rng() < 0.7) {
          // Local mutation
          const hlc = clocks[actor].now();
          lwws[actor] = mergeLWW(lwws[actor]!, createLWW(`v-${trial}-${s}`, hlc));
          const delta = Math.floor(rng() * 11) - 5;
          pns[actor] = pnAdjust(pns[actor]!, actor, delta);
          mvs[actor] = writeMVRegister(mvs[actor]!, actor, `note-${trial}-${s}`, hlc);
        } else {
          // Partial gossip between two replicas
          const peer = nodes[Math.floor(rng() * 3)]!;
          lwws[actor] = mergeLWW(lwws[actor]!, lwws[peer]!);
          pns[actor] = mergePNCounter(pns[actor]!, pns[peer]!);
          mvs[actor] = mergeMVRegister(mvs[actor]!, mvs[peer]!);
        }
      }

      const aL = lwws.A!;
      const bL = lwws.B!;
      const cL = lwws.C!;
      expect(canonical(mergeLWW(aL, bL))).toBe(canonical(mergeLWW(bL, aL)));
      expect(canonical(mergeLWW(mergeLWW(aL, bL), cL))).toBe(canonical(mergeLWW(aL, mergeLWW(bL, cL))));
      expect(canonical(mergeLWW(aL, aL))).toBe(canonical(aL));

      const aP = pns.A!;
      const bP = pns.B!;
      const cP = pns.C!;
      expect(canonical(mergePNCounter(aP, bP))).toBe(canonical(mergePNCounter(bP, aP)));
      expect(canonical(mergePNCounter(mergePNCounter(aP, bP), cP))).toBe(
        canonical(mergePNCounter(aP, mergePNCounter(bP, cP))),
      );
      expect(canonical(mergePNCounter(aP, aP))).toBe(canonical(aP));

      const aM = mvs.A!;
      const bM = mvs.B!;
      const cM = mvs.C!;
      expect(canonical(mergeMVRegister(aM, bM))).toBe(canonical(mergeMVRegister(bM, aM)));
      expect(canonical(mergeMVRegister(mergeMVRegister(aM, bM), cM))).toBe(
        canonical(mergeMVRegister(aM, mergeMVRegister(bM, cM))),
      );
      expect(canonical(mergeMVRegister(aM, aM))).toBe(canonical(aM));
    }
  });
});
