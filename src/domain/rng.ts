/**
 * Pure functional deterministic PRNG based on Mulberry32.
 * State is a plain JSON-serializable object containing a single 32-bit unsigned integer.
 */

export interface RngState {
  readonly state: number;
}

export interface RngDraw<T> {
  readonly value: T;
  readonly next: RngState;
}

function hashStringSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function createRng(seed: number | string): RngState {
  const normalized =
    typeof seed === 'string'
      ? hashStringSeed(seed)
      : Number.isFinite(seed)
        ? Math.trunc(seed) >>> 0
        : 0;
  return { state: normalized };
}

export function nextUint32(rng: RngState): RngDraw<number> {
  const nextState = (rng.state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = (t ^ (t >>> 14)) >>> 0;
  return {
    value,
    next: { state: nextState },
  };
}

/** Returns a deterministic float in [0, 1). */
export function nextFloat(rng: RngState): RngDraw<number> {
  const { value, next } = nextUint32(rng);
  return {
    value: value / 4294967296,
    next,
  };
}

/** Returns a deterministic float in [min, max). */
export function nextRange(
  rng: RngState,
  min: number,
  max: number,
): RngDraw<number> {
  if (min > max) {
    throw new RangeError(`nextRange: min (${min}) must be <= max (${max})`);
  }
  if (min === max) {
    const { next } = nextUint32(rng);
    return { value: min, next };
  }
  const { value, next } = nextFloat(rng);
  return {
    value: min + value * (max - min),
    next,
  };
}

/** Returns a deterministic integer in [minInclusive, maxInclusive]. */
export function nextInt(
  rng: RngState,
  minInclusive: number,
  maxInclusive: number,
): RngDraw<number> {
  const lo = Math.trunc(minInclusive);
  const hi = Math.trunc(maxInclusive);
  if (lo > hi) {
    throw new RangeError(`nextInt: min (${lo}) must be <= max (${hi})`);
  }
  const span = hi - lo + 1;
  const { value, next } = nextFloat(rng);
  return {
    value: lo + Math.floor(value * span),
    next,
  };
}

export function pickOne<T>(
  rng: RngState,
  items: readonly T[],
): RngDraw<T> {
  if (items.length === 0) {
    throw new RangeError('pickOne: cannot pick from an empty array');
  }
  const { value: idx, next } = nextInt(rng, 0, items.length - 1);
  const item = items[idx];
  if (item === undefined) {
    throw new RangeError(`pickOne: index ${idx} out of bounds`);
  }
  return { value: item, next };
}

export function serializeRng(rng: RngState): string {
  return JSON.stringify({ state: rng.state >>> 0 });
}

export function deserializeRng(raw: string): RngState {
  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('state' in parsed) ||
    typeof (parsed as { state: unknown }).state !== 'number' ||
    !Number.isFinite((parsed as { state: number }).state)
  ) {
    throw new Error('Invalid serialized RngState');
  }
  return { state: Math.trunc((parsed as { state: number }).state) >>> 0 };
}
