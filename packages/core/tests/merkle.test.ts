import { describe, expect, it } from 'vitest';
import {
  bucketForId,
  EMPTY_HASH,
  HEX_DIGITS,
  MerkleTree,
  diffTrees,
} from '../src/merkle.js';
import { sha256 } from '../src/sha256.js';

describe('MerkleTree', () => {
  it('computes empty tree root and null level-1 children', () => {
    const tree = new MerkleTree();
    expect(EMPTY_HASH).toBe(sha256(''));
    expect(tree.root()).toBe(sha256(EMPTY_HASH.repeat(16)));
    expect(tree.children('')).toEqual(Array(16).fill(null));
    expect(tree.children('0')).toEqual(Array(16).fill(null));
  });

  it('uses sha256(id).slice(0, 2) for bucket addressing', () => {
    const id = 'inv:conta';
    expect(bucketForId(id)).toBe(sha256(id).slice(0, 2));
    expect(bucketForId(id)).toHaveLength(2);
  });

  it('produces identical hashes incrementally vs rebuilding from scratch', () => {
    const t1 = new MerkleTree();
    t1.set('inv:conta', sha256('v1'));
    t1.set('wo:1042', sha256('w1'));
    t1.set('inv:vana', sha256('x1'));
    t1.set('inv:conta', sha256('v2'));

    const t2 = new MerkleTree();
    t2.set('wo:1042', sha256('w1'));
    t2.set('inv:conta', sha256('v2'));
    t2.set('inv:vana', sha256('x1'));

    expect(t1.root()).toBe(t2.root());
    expect(t1.children('')).toEqual(t2.children(''));
    for (const d of HEX_DIGITS) {
      expect(t1.children(d)).toEqual(t2.children(d));
    }

    const bucket = bucketForId('inv:conta');
    expect(t1.leaves(bucket)).toEqual(t2.leaves(bucket));
  });

  it('returns [] for identical trees and detects only the 2 modified records out of 1,000', () => {
    const a = new MerkleTree();
    const b = new MerkleTree();

    for (let i = 0; i < 1_000; i++) {
      const id = i < 150 ? `wo:${i}` : `inv:sku-${i}`;
      const hash = sha256(`record-${i}-v1`);
      a.set(id, hash);
      b.set(id, hash);
    }

    expect(diffTrees(a, b)).toEqual([]);

    // Modify 2 records in b
    b.set('wo:42', sha256('record-42-v2'));
    b.set('inv:sku-777', sha256('record-777-v2'));

    const diff = diffTrees(a, b).sort();
    expect(diff).toEqual(['inv:sku-777', 'wo:42']);
    expect(diffTrees(b, a).sort()).toEqual(['inv:sku-777', 'wo:42']);
  });

  it('detects records present only in one tree', () => {
    const a = new MerkleTree();
    const b = new MerkleTree();

    a.set('wo:1', sha256('1'));
    a.set('wo:2', sha256('2'));
    b.set('wo:1', sha256('1'));
    b.set('inv:extra', sha256('extra'));

    expect(diffTrees(a, b).sort()).toEqual(['inv:extra', 'wo:2']);
  });
});
