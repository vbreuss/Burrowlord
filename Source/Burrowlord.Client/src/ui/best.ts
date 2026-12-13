import type { Difficulty } from '../sim/types';

export const BEST_KEY = 'burrowlord.best';
const CAP = 50;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** Seed, with the difficulty unless medium → [best score, when last played]; seeds are integer keys, so object order cannot tell which is oldest. */
type Bests = Record<string, [number, number]>;

function load(storage: Store): Bests {
  try {
    const data = JSON.parse(storage.getItem(BEST_KEY) ?? '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

/** Each difficulty keeps its own best per map; medium keeps the bare seed, so bests from before there were difficulties stay medium's. */
function keyOf(seed: number, difficulty: Difficulty): string {
  return difficulty === 'medium' ? String(seed) : `${seed}:${difficulty}`;
}

export function bestScore(storage: Store, seed: number, difficulty: Difficulty = 'medium'): number | null {
  return load(storage)[keyOf(seed, difficulty)]?.[0] ?? null;
}

/** Keeps the higher of `score` and the stored best for `seed` at `difficulty`, forgetting the least recently played beyond the cap. */
export function recordBest(storage: Store, seed: number, score: number, difficulty: Difficulty = 'medium'): { best: number; previous: number | null } {
  const bests = load(storage);
  const key = keyOf(seed, difficulty);
  const previous = bests[key]?.[0] ?? null;
  const best = Math.max(score, previous ?? score);
  const played = Math.max(0, ...Object.values(bests).map((b) => b[1])) + 1;
  bests[key] = [best, played];
  const oldest = Object.keys(bests).sort((a, b) => bests[a][1] - bests[b][1]);
  for (const key of oldest.slice(0, Math.max(0, oldest.length - CAP))) delete bests[key];
  storage.setItem(BEST_KEY, JSON.stringify(bests));
  return { best, previous };
}
