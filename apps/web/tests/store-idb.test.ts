import 'fake-indexeddb/auto';
import { pnValue, type InventoryItem } from '@merklesync/core';
import { describe, expect, it, vi } from 'vitest';
import { IdbAdapter } from '../src/replica/idbAdapter.js';
import { ReplicaStore, computeBandwidthStats } from '../src/replica/store.js';

describe('IdbAdapter & ReplicaStore', () => {
  it('persists records, HLC, and pendingIds per nodeId namespace across reloads (F5)', async () => {
    const store1 = new ReplicaStore('tech-1', 'Saha Teknisyeni', new IdbAdapter('tech-1'));
    await store1.init();
    await store1.applyMutation({
      type: 'inventory.create',
      sku: 'conta',
      name: 'Conta DN50',
      unit: 'adet',
      initialQty: 10,
    });
    await store1.applyMutation({ type: 'inventory.adjust', sku: 'conta', delta: -2 });

    expect(store1.getSnapshot().pendingIds).toEqual(['inv:conta']);
    const savedRoot = store1.getSnapshot().rootHash;

    // Simulate F5 reload with fresh store on same nodeId
    const store1Reloaded = new ReplicaStore('tech-1', 'Saha Teknisyeni', new IdbAdapter('tech-1'));
    await store1Reloaded.init();

    const snap = store1Reloaded.getSnapshot();
    expect(snap.rootHash).toBe(savedRoot);
    expect(snap.pendingIds).toEqual(['inv:conta']);
    const conta = snap.records.find((r) => r.id === 'inv:conta') as InventoryItem;
    expect(pnValue(conta.qty)).toBe(8);

    // Separate nodeId namespace stays isolated
    const store2 = new ReplicaStore('depot-1', 'Merkez Depo', new IdbAdapter('depot-1'));
    await store2.init();
    expect(store2.getSnapshot().records).toHaveLength(0);
  });

  it('notifies subscribers with immutable snapshots and clears on resetLocal', async () => {
    const store = new ReplicaStore('tech-reset', 'Teknisyen', new IdbAdapter('tech-reset'));
    await store.init();
    const sub = vi.fn();
    store.subscribe(sub);

    const before = store.getSnapshot();
    await store.applyMutation({
      type: 'workOrder.create',
      id: 'wo:1042',
      title: 'Vana arızası',
      location: 'B2',
      assignee: 'Mehmet',
    });
    const after = store.getSnapshot();
    expect(after).not.toBe(before);
    expect(sub).toHaveBeenCalled();

    await store.resetLocal();
    expect(store.getSnapshot().records).toHaveLength(0);
    expect(store.getSnapshot().pendingIds).toEqual([]);
  });
});

describe('computeBandwidthStats', () => {
  it('computes delta bytes including hash overhead and accurate savings percentage', () => {
    const stats = computeBandwidthStats(420_000, 900, 1_200, 5, 240);
    expect(stats.fullSyncBytes).toBe(420_000);
    expect(stats.deltaBytes).toBe(2_100);
    expect(stats.savingsPct).toBeCloseTo(99.5, 1);

    const empty = computeBandwidthStats(0, 0, 0, 1, 10);
    expect(empty.savingsPct).toBe(0);
  });
});
