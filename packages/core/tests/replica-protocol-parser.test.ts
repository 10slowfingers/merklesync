import { describe, expect, it, vi } from 'vitest';
import { pnValue } from '../src/crdt/pncounter.js';
import { parseFieldNote, validateActions, type CatalogEntry } from '../src/parser.js';
import { parseClientMessage, parseServerMessage } from '../src/protocol.js';
import { getConflicts, type InventoryItem, type WorkOrder } from '../src/records.js';
import { Replica } from '../src/replica.js';

describe('Replica', () => {
  it('applies mutations, converges across offline replicas, and is idempotent on repeat merges', () => {
    let time = 1_000;
    const seed = new Replica('seed', () => time);
    seed.apply({
      type: 'inventory.create',
      sku: 'conta',
      name: 'Conta DN50',
      unit: 'adet',
      initialQty: 10,
    });
    seed.apply({
      type: 'workOrder.create',
      id: 'wo:1042',
      title: 'Kazan dairesi vana arızası',
      location: 'Kazan Dairesi B2',
      assignee: 'Mehmet K.',
      status: 'inProgress',
      initialNote: 'Haftalık kontrol yapıldı.',
    });

    const a = new Replica('tech', () => (time += 10));
    const b = new Replica('depot', () => (time += 10));
    a.mergeRemote(seed.all());
    b.mergeRemote(seed.all());

    const subA = vi.fn();
    a.subscribe(subA);

    // Offline divergent edits
    a.apply({ type: 'inventory.adjust', sku: 'conta', delta: -2 });
    a.apply({ type: 'workOrder.writeNote', id: 'wo:1042', text: 'Ana vanada sızıntı var.' });
    a.apply({ type: 'workOrder.setStatus', id: 'wo:1042', status: 'done' });

    b.apply({ type: 'inventory.adjust', sku: 'conta', delta: 5 });
    b.apply({ type: 'workOrder.writeNote', id: 'wo:1042', text: 'Conta tedarikçisi değişti.' });
    b.apply({ type: 'workOrder.setField', id: 'wo:1042', field: 'assignee', value: 'Ayşe T.' });

    const changedInA = a.mergeRemote(b.all());
    const changedInB = b.mergeRemote(a.all());

    expect(changedInA.length).toBeGreaterThan(0);
    expect(changedInB.length).toBeGreaterThan(0);
    expect(a.tree.root()).toBe(b.tree.root());

    const invA = a.get('inv:conta') as InventoryItem;
    const woA = a.get('wo:1042') as WorkOrder;
    expect(pnValue(invA.qty)).toBe(13);
    expect(woA.status.value).toBe('done');
    expect(woA.assignee.value).toBe('Ayşe T.');
    expect(getConflicts(woA)).toEqual(['notes']);

    // Idempotent repeat merge fires no subscriber notifications and returns []
    const callsBefore = subA.mock.calls.length;
    expect(a.mergeRemote(b.all())).toEqual([]);
    expect(subA).toHaveBeenCalledTimes(callsBefore);

    a.clear();
    expect(a.all()).toEqual([]);
  });
});

describe('Sync protocol validators', () => {
  it('accepts valid client and server messages and rejects invalid payloads', () => {
    expect(parseClientMessage({ t: 'hello', nodeId: 'tech-1', label: 'Saha' })).toEqual({
      t: 'hello',
      nodeId: 'tech-1',
      label: 'Saha',
    });
    expect(parseClientMessage({ t: 'chaos.set', latencyMs: 300, dropRate: 0.3 })).toEqual({
      t: 'chaos.set',
      latencyMs: 300,
      dropRate: 0.3,
    });
    expect(parseClientMessage({ t: 'sync.root', rid: 'r1', root: 'abc' })).toEqual({
      t: 'sync.root',
      rid: 'r1',
      root: 'abc',
    });

    // Reject out-of-range chaos params and malformed messages
    expect(parseClientMessage({ t: 'chaos.set', latencyMs: -1, dropRate: 0 })).toBeNull();
    expect(parseClientMessage({ t: 'chaos.set', latencyMs: 3001, dropRate: 0 })).toBeNull();
    expect(parseClientMessage({ t: 'chaos.set', latencyMs: 100, dropRate: 0.6 })).toBeNull();
    expect(parseClientMessage({ t: 'unknown' })).toBeNull();
    expect(parseClientMessage(null)).toBeNull();

    expect(
      parseServerMessage({ t: 'sync.root.res', rid: 'r1', root: 'abc', match: true }),
    ).toEqual({
      t: 'sync.root.res',
      rid: 'r1',
      root: 'abc',
      match: true,
    });
    expect(parseServerMessage({ t: 'demo.reset', scenario: 'saha' })).toEqual({
      t: 'demo.reset',
      scenario: 'saha',
    });
    expect(parseServerMessage({ t: 'demo.reset', scenario: 'invalid' })).toBeNull();
    expect(parseServerMessage({ t: 'peers', peers: { a: 'A' } })).toEqual({
      t: 'peers',
      peers: { a: 'A' },
    });
  });
});

describe('parseFieldNote and validateActions', () => {
  const catalog: CatalogEntry[] = [
    { sku: 'conta', name: 'Conta DN50', unit: 'adet', aliases: ['conta'] },
    { sku: 'kablo', name: 'NYM Kablo 3x2.5', unit: 'metre', aliases: ['kablo'] },
    { sku: 'vana', name: 'Küresel Vana 1"', unit: 'adet', aliases: ['vana'] },
  ];

  it('extracts inventory decrement, status done, and remaining note from Turkish field note', () => {
    const res = parseFieldNote(
      'Kazan dairesindeki 3 nolu vanayı değiştirdim, 2 adet conta kullandım',
      catalog,
      'wo:1042',
    );

    expect(res.source).toBe('rule');
    expect(res.actions).toContainEqual({ type: 'inventory.adjust', sku: 'conta', delta: -2 });
    expect(res.actions).toContainEqual({
      type: 'workOrder.setStatus',
      id: 'wo:1042',
      status: 'done',
    });
    expect(res.actions.some((a) => a.type === 'workOrder.writeNote')).toBe(true);
  });

  it('handles written Turkish numbers, suffixes, and stock additions', () => {
    const used = parseFieldNote('iki contayı taktım, üç metre kablo kullandım', catalog, 'wo:10');
    expect(used.actions).toContainEqual({ type: 'inventory.adjust', sku: 'conta', delta: -2 });
    expect(used.actions).toContainEqual({ type: 'inventory.adjust', sku: 'kablo', delta: -3 });

    const added = parseFieldNote('Depoya 5 adet conta ekledim', catalog, 'wo:10');
    expect(added.actions).toContainEqual({ type: 'inventory.adjust', sku: 'conta', delta: 5 });
  });

  it('returns note action only when no structured mutation is detected', () => {
    const plain = parseFieldNote('Motor rulmanında hafif ses var', catalog, 'wo:10');
    expect(plain.actions).toEqual([
      { type: 'workOrder.writeNote', id: 'wo:10', text: 'Motor rulmanında hafif ses var' },
    ]);
  });

  it('filters invalid actions at trust boundary via validateActions', () => {
    const valid = validateActions(
      [
        { type: 'inventory.adjust', sku: 'conta', delta: -2 },
        { type: 'inventory.adjust', sku: 'bilinmeyen', delta: -1 },
        { type: 'inventory.adjust', sku: 'conta', delta: 0 },
        { type: 'inventory.adjust', sku: 'conta', delta: 5000 },
        { type: 'workOrder.setStatus', id: 'wo:1', status: 'done' },
        { type: 'workOrder.setStatus', id: 'bad-id', status: 'done' },
        { type: 'workOrder.setStatus', id: 'wo:1', status: 'bogus' },
        { type: 'workOrder.writeNote', id: 'wo:1', text: '   ' },
      ],
      catalog,
    );

    expect(valid).toEqual([
      { type: 'inventory.adjust', sku: 'conta', delta: -2 },
      { type: 'workOrder.setStatus', id: 'wo:1', status: 'done' },
    ]);
  });
});
