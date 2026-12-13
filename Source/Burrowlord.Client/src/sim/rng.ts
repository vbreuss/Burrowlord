/** Draws the next number; `state` is the generator's whole state, so a saved game can carry on the same sequence. */
export interface Rng {
  (): number;
  state: number;
}

/** Mulberry32: tiny seeded PRNG so maps and spawns are reproducible in tests. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Rng;
  Object.defineProperty(next, 'state', { get: () => a, set: (v: number) => (a = v >>> 0) });
  return next;
}
