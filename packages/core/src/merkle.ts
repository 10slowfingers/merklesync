import { sha256 } from './sha256.js';

export const EMPTY_HASH = sha256('');

export const HEX_DIGITS = [
  '0', '1', '2', '3', '4', '5', '6', '7',
  '8', '9', 'a', 'b', 'c', 'd', 'e', 'f',
] as const;

export interface LeafEntry {
  id: string;
  hash: string;
}

export interface MerkleSummary {
  root: string;
  level1: Array<string | null>;
  buckets: Record<string, Array<string | null>>;
}

export function bucketForId(id: string): string {
  return sha256(id).slice(0, 2);
}

function hashChildren(children: Array<string | null>): string {
  return sha256(children.map((h) => h ?? EMPTY_HASH).join(''));
}

const EMPTY_ROOT = hashChildren(Array<string | null>(16).fill(null));

/**
 * 2-level radix-16 Merkle tree (16 level-1 nodes, 256 buckets).
 * Updating a single record recomputes at most 3 hashes (bucket, level-1, root).
 */
export class MerkleTree {
  private readonly bucketRecords = new Map<string, Map<string, string>>();
  private readonly bucketHashes = new Map<string, string>();
  private level1Hashes: Array<string | null> = Array<string | null>(16).fill(null);
  private rootHash: string = EMPTY_ROOT;

  set(id: string, recordHash: string): void {
    const bucket = bucketForId(id);
    let entries = this.bucketRecords.get(bucket);
    if (!entries) {
      entries = new Map();
      this.bucketRecords.set(bucket, entries);
    }
    if (entries.get(id) === recordHash) return;

    entries.set(id, recordHash);

    const sortedPairs = Array.from(entries.entries())
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([k, v]) => `${k}:${v}`)
      .join('\n');
    this.bucketHashes.set(bucket, sha256(sortedPairs));

    const l1Digit = bucket[0]!;
    const l1Idx = Number.parseInt(l1Digit, 16);
    const l2Children = this.children(l1Digit);
    const hasAnyBucket = l2Children.some((h) => h !== null);
    this.level1Hashes[l1Idx] = hasAnyBucket ? hashChildren(l2Children) : null;

    this.rootHash = hashChildren(this.level1Hashes);
  }

  clear(): void {
    this.bucketRecords.clear();
    this.bucketHashes.clear();
    this.level1Hashes = Array<string | null>(16).fill(null);
    this.rootHash = EMPTY_ROOT;
  }

  root(): string {
    return this.rootHash;
  }

  children(path: string): Array<string | null> {
    if (path === '') {
      return [...this.level1Hashes];
    }
    if (path.length === 1 && /^[0-9a-f]$/.test(path)) {
      return HEX_DIGITS.map((d) => this.bucketHashes.get(`${path}${d}`) ?? null);
    }
    throw new Error(`Invalid merkle path: "${path}"`);
  }

  leaves(bucket: string): LeafEntry[] {
    const entries = this.bucketRecords.get(bucket);
    if (!entries) return [];
    return Array.from(entries.entries())
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([id, hash]) => ({ id, hash }));
  }

  summary(): MerkleSummary {
    const buckets: Record<string, Array<string | null>> = {};
    for (let i = 0; i < 16; i++) {
      if (this.level1Hashes[i] !== null) {
        const digit = HEX_DIGITS[i]!;
        buckets[digit] = this.children(digit);
      }
    }
    return {
      root: this.rootHash,
      level1: this.children(''),
      buckets,
    };
  }
}

export function diffTrees(a: MerkleTree, b: MerkleTree): string[] {
  if (a.root() === b.root()) return [];

  const diffIds: string[] = [];
  const l1A = a.children('');
  const l1B = b.children('');

  for (let i = 0; i < 16; i++) {
    if (l1A[i] === l1B[i]) continue;
    const digit = HEX_DIGITS[i]!;
    const bA = a.children(digit);
    const bB = b.children(digit);

    for (let j = 0; j < 16; j++) {
      if (bA[j] === bB[j]) continue;
      const bucket = `${digit}${HEX_DIGITS[j]!}`;
      const leavesA = new Map(a.leaves(bucket).map((l) => [l.id, l.hash]));
      const leavesB = new Map(b.leaves(bucket).map((l) => [l.id, l.hash]));

      for (const [id, hash] of leavesA) {
        if (leavesB.get(id) !== hash) diffIds.push(id);
      }
      for (const id of leavesB.keys()) {
        if (!leavesA.has(id)) diffIds.push(id);
      }
    }
  }

  return diffIds;
}
