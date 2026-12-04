import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonical } from '../src/canonical.js';
import { sha256 } from '../src/sha256.js';

describe('canonical JSON', () => {
  it('sorts object keys deterministically at every nesting level', () => {
    const a = {
      z: 1,
      a: { y: true, x: 'hello', u: undefined },
      m: [{ b: 2, a: 1 }, 'str', null],
    };
    const b = {
      m: [{ a: 1, b: 2 }, 'str', null],
      a: { x: 'hello', y: true },
      z: 1,
    };

    expect(canonical(a)).toBe('{"a":{"x":"hello","y":true},"m":[{"a":1,"b":2},"str",null],"z":1}');
    expect(canonical(a)).toBe(canonical(b));
  });

  it('preserves array order and handles primitives and undefined in arrays', () => {
    expect(canonical([3, 1, 2])).toBe('[3,1,2]');
    expect(canonical([1, undefined, 'x'])).toBe('[1,null,"x"]');
    expect(canonical(null)).toBe('null');
    expect(canonical(42)).toBe('42');
    expect(canonical(false)).toBe('false');
    expect(canonical('merkle')).toBe('"merkle"');
  });
});

describe('pure-TS sha256', () => {
  it('matches official FIPS 180-4 test vectors', () => {
    expect(sha256('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('matches node:crypto for UTF-8 Turkish text and multi-byte characters', () => {
    const samples = [
      'Kazan dairesi şığüöç ŞİĞÜÖÇ 2 adet conta',
      'Ana vanada sızıntı var, basınç düşüyor — ⚙️ 🔧',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(64),
      'a'.repeat(130),
    ];

    for (const s of samples) {
      const expected = createHash('sha256').update(s, 'utf8').digest('hex');
      expect(sha256(s)).toBe(expected);
    }
  });
});
