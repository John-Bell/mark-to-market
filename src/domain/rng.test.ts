import { describe, expect, it } from 'vitest';
import {
  createRng,
  deserializeRng,
  nextFloat,
  nextInt,
  nextRange,
  nextUint32,
  pickOne,
  serializeRng,
} from './rng';

describe('Deterministic seeded PRNG (Mulberry32)', () => {
  it('produces identical sequences for the same numeric or string seed', () => {
    let a = createRng(42);
    let b = createRng(42);

    for (let i = 0; i < 50; i += 1) {
      const drawA = nextUint32(a);
      const drawB = nextUint32(b);
      expect(drawA.value).toBe(drawB.value);
      a = drawA.next;
      b = drawB.next;
    }

    let s1 = createRng('desk-1-seed');
    let s2 = createRng('desk-1-seed');
    for (let i = 0; i < 20; i += 1) {
      const draw1 = nextFloat(s1);
      const draw2 = nextFloat(s2);
      expect(draw1.value).toBe(draw2.value);
      s1 = draw1.next;
      s2 = draw2.next;
    }
  });

  it('produces distinct sequences for different seeds', () => {
    const a = nextUint32(createRng(1)).value;
    const b = nextUint32(createRng(2)).value;
    expect(a).not.toBe(b);
  });

  it('round-trips serialized state and continues the exact sequence', () => {
    let rng = createRng('save-file-seed');
    for (let i = 0; i < 15; i += 1) {
      rng = nextFloat(rng).next;
    }

    const serialized = serializeRng(rng);
    let restored = deserializeRng(serialized);

    for (let i = 0; i < 25; i += 1) {
      const d1 = nextUint32(rng);
      const d2 = nextUint32(restored);
      expect(d1.value).toBe(d2.value);
      rng = d1.next;
      restored = d2.next;
    }
  });

  it('respects bounds on nextFloat, nextRange, nextInt, and pickOne', () => {
    let rng = createRng(1337);
    const items = ['alpha', 'beta', 'gamma'] as const;

    for (let i = 0; i < 100; i += 1) {
      const f = nextFloat(rng);
      expect(f.value).toBeGreaterThanOrEqual(0);
      expect(f.value).toBeLessThan(1);
      rng = f.next;

      const r = nextRange(rng, -15, 25);
      expect(r.value).toBeGreaterThanOrEqual(-15);
      expect(r.value).toBeLessThan(25);
      rng = r.next;

      const n = nextInt(rng, 3, 7);
      expect(Number.isInteger(n.value)).toBe(true);
      expect(n.value).toBeGreaterThanOrEqual(3);
      expect(n.value).toBeLessThanOrEqual(7);
      rng = n.next;

      const picked = pickOne(rng, items);
      expect(items).toContain(picked.value);
      rng = picked.next;
    }
  });

  it('throws on invalid bounds or malformed serialized state', () => {
    const rng = createRng(1);
    expect(() => nextInt(rng, 5, 2)).toThrow(RangeError);
    expect(() => nextRange(rng, 10, 5)).toThrow(RangeError);
    expect(() => pickOne(rng, [])).toThrow(RangeError);
    expect(() => deserializeRng('{"bad":true}')).toThrow();
  });
});
