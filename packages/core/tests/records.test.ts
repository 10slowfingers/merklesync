import { describe, expect, it } from 'vitest';
import { createLWW } from '../src/crdt/lww.js';
import { createMVRegister, writeMVRegister } from '../src/crdt/mvregister.js';
import { createPNCounter, pnDecrement, pnIncrement, pnValue } from '../src/crdt/pncounter.js';
import {
  getConflicts,
  mergeRecord,
  recordHash,
  type InventoryItem,
  type WorkOrder,
} from '../src/records.js';

describe('WorkOrder and InventoryItem records', () => {
  it('merges WorkOrder fields independently and detects note conflicts', () => {
    const baseNotes = writeMVRegister(createMVRegister(), 'depot', 'Haftalık kontrol', {
      wallTime: 100,
      counter: 0,
      nodeId: 'depot',
    });

    const a: WorkOrder = {
      id: 'wo:1042',
      type: 'workOrder',
      title: createLWW('Kazan dairesi vana arızası', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      location: createLWW('Kazan Dairesi B2', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      status: createLWW('done', { wallTime: 220, counter: 0, nodeId: 'tech' }),
      assignee: createLWW('Mehmet K.', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      notes: writeMVRegister(baseNotes, 'tech', 'Ana vanada sızıntı var.', {
        wallTime: 220,
        counter: 1,
        nodeId: 'tech',
      }),
    };

    const b: WorkOrder = {
      id: 'wo:1042',
      type: 'workOrder',
      title: createLWW('Kazan dairesi vana arızası (acil)', { wallTime: 250, counter: 0, nodeId: 'depot' }),
      location: createLWW('Kazan Dairesi B2', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      status: createLWW('inProgress', { wallTime: 150, counter: 0, nodeId: 'depot' }),
      assignee: createLWW('Mehmet K.', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      notes: writeMVRegister(baseNotes, 'depot', 'Tedarikçi değişti.', {
        wallTime: 230,
        counter: 0,
        nodeId: 'depot',
      }),
    };

    const merged = mergeRecord(a, b) as WorkOrder;
    expect(merged.title.value).toBe('Kazan dairesi vana arızası (acil)');
    expect(merged.status.value).toBe('done');
    expect(getConflicts(merged)).toEqual(['notes']);
    expect(recordHash(mergeRecord(a, b))).toBe(recordHash(mergeRecord(b, a)));
    expect(getConflicts(a)).toEqual([]);
  });

  it('merges InventoryItem PNCounter and fields deterministically', () => {
    const a: InventoryItem = {
      id: 'inv:conta',
      type: 'inventory',
      name: createLWW('Conta DN50', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      unit: createLWW('adet', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      qty: pnDecrement(pnIncrement(createPNCounter(), 'seed', 10), 'tech', 2),
    };

    const b: InventoryItem = {
      id: 'inv:conta',
      type: 'inventory',
      name: createLWW('Conta DN50', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      unit: createLWW('adet', { wallTime: 100, counter: 0, nodeId: 'depot' }),
      qty: pnIncrement(pnIncrement(createPNCounter(), 'seed', 10), 'depot', 5),
    };

    const merged = mergeRecord(a, b) as InventoryItem;
    expect(pnValue(merged.qty)).toBe(13);
    expect(getConflicts(merged)).toEqual([]);
  });

  it('throws when merging records with mismatched ids or types', () => {
    const inv: InventoryItem = {
      id: 'inv:conta',
      type: 'inventory',
      name: createLWW('Conta', { wallTime: 1, counter: 0, nodeId: 'A' }),
      unit: createLWW('adet', { wallTime: 1, counter: 0, nodeId: 'A' }),
      qty: createPNCounter(),
    };
    const wo: WorkOrder = {
      id: 'wo:1',
      type: 'workOrder',
      title: createLWW('Test', { wallTime: 1, counter: 0, nodeId: 'A' }),
      location: createLWW('B1', { wallTime: 1, counter: 0, nodeId: 'A' }),
      status: createLWW('open', { wallTime: 1, counter: 0, nodeId: 'A' }),
      assignee: createLWW('Ali', { wallTime: 1, counter: 0, nodeId: 'A' }),
      notes: createMVRegister(),
    };

    expect(() => mergeRecord(inv, wo)).toThrow();
    expect(() => mergeRecord(wo, { ...wo, id: 'wo:2' })).toThrow();
  });

  it('produces identical recordHash regardless of property insertion order', () => {
    const hlc = { wallTime: 100, counter: 0, nodeId: 'A' };
    const r1: InventoryItem = {
      id: 'inv:conta',
      type: 'inventory',
      name: createLWW('Conta', hlc),
      unit: createLWW('adet', hlc),
      qty: createPNCounter(),
    };
    const r2: InventoryItem = {
      qty: { n: {}, p: {} },
      unit: { hlc: { nodeId: 'A', counter: 0, wallTime: 100 }, value: 'adet' },
      name: { value: 'Conta', hlc: { counter: 0, wallTime: 100, nodeId: 'A' } },
      type: 'inventory',
      id: 'inv:conta',
    };

    expect(recordHash(r1)).toBe(recordHash(r2));
  });
});
