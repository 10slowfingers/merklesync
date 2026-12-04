import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Replica, pnValue, type InventoryItem } from '@merklesync/core';
import { describe, expect, it, vi } from 'vitest';
import { ChaosGate } from '../src/chaos.js';
import { generateScenarioRecords, getCatalogFromReplica } from '../src/demo.js';
import { loadSnapshot, saveSnapshot } from '../src/persistence.js';

describe('demo scenario seeder', () => {
  it('deterministically generates 1,000 records with fixed demo items for all 3 scenarios', () => {
    for (const scenario of ['saha', 'depo', 'enerji'] as const) {
      const a = generateScenarioRecords(scenario);
      const b = generateScenarioRecords(scenario);
      expect(a).toHaveLength(1_000);
      expect(a).toEqual(b);

      const conta = a.find((r) => r.id === 'inv:conta') as InventoryItem | undefined;
      expect(conta).toBeDefined();
      expect(pnValue(conta!.qty)).toBe(10);
      expect(a.some((r) => r.id === 'wo:1042')).toBe(true);

      const woCount = a.filter((r) => r.type === 'workOrder').length;
      const invCount = a.filter((r) => r.type === 'inventory').length;
      expect(woCount).toBe(150);
      expect(invCount).toBe(850);
    }
  });

  it('extracts inventory catalog with Turkish aliases from a replica', () => {
    const replica = new Replica('server', () => 1_765_000_000_000, {
      records: generateScenarioRecords('saha'),
    });
    const catalog = getCatalogFromReplica(replica);
    const conta = catalog.find((c) => c.sku === 'conta');
    expect(conta).toBeDefined();
    expect(conta!.aliases).toContain('conta');
  });
});

describe('snapshot persistence', () => {
  it('saves and loads replica snapshot and handles missing or corrupt files safely', () => {
    const dir = mkdtempSync(join(tmpdir(), 'merklesync-test-'));
    try {
      const file = join(dir, 'nested', 'state.json');
      expect(loadSnapshot(file)).toBeNull();

      const replica = new Replica('server', () => 1_765_000_000_000, {
        records: generateScenarioRecords('saha').slice(0, 10),
      });
      saveSnapshot(file, replica);

      const loaded = loadSnapshot(file);
      expect(loaded).not.toBeNull();
      expect(loaded!.records).toHaveLength(10);
      expect(loaded!.hlc).toEqual(replica.hlc.state());

      writeFileSync(file, '{broken json', 'utf8');
      expect(loadSnapshot(file)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('ChaosGate', () => {
  it('drops non-exempt messages according to dropRate and delivers exempt messages', () => {
    const gate = new ChaosGate(() => 0.1);
    gate.set({ latencyMs: 0, dropRate: 0.5 });

    const normal = vi.fn();
    const exempt = vi.fn();
    gate.dispatch('push', normal);
    gate.dispatch('hello', exempt);
    gate.dispatch('chaos.set', exempt);

    expect(normal).not.toHaveBeenCalled();
    expect(exempt).toHaveBeenCalledTimes(2);
  });

  it('delays delivery when latencyMs > 0', async () => {
    const gate = new ChaosGate(() => 0.99);
    gate.set({ latencyMs: 40, dropRate: 0 });

    const start = Date.now();
    await new Promise<void>((resolve) => {
      gate.dispatch('push', () => {
        resolve();
      });
    });
    expect(Date.now() - start).toBeGreaterThanOrEqual(30);
  });
});
