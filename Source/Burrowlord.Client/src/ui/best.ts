export const BEST_KEY = 'burrowlord.best';
const CAP = 50;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** Seed → [best score, when last played]; seeds are integer keys, so object order cannot tell which is oldest. */
type Bests = Record<string, [number, number]>;

function load(storage: Store): Bests {
  try {
    const data = JSON.parse(storage.getItem(BEST_KEY) ?? '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export function bestScore(storage: Store, seed: number): number | null {
  return load(storage)[seed]?.[0] ?? null;
}

/** Keeps the higher of `score` and the stored best for `seed`, forgetting the least recently played seeds beyond the cap. */
export function recordBest(storage: Store, seed: number, score: number): { best: number; previous: number | null } {
  const bests = load(storage);
  const previous = bests[seed]?.[0] ?? null;
  const best = Math.max(score, previous ?? score);
  const played = Math.max(0, ...Object.values(bests).map((b) => b[1])) + 1;
  bests[seed] = [best, played];
  const oldest = Object.keys(bests).sort((a, b) => bests[a][1] - bests[b][1]);
  for (const key of oldest.slice(0, Math.max(0, oldest.length - CAP))) delete bests[key];
  storage.setItem(BEST_KEY, JSON.stringify(bests));
  return { best, previous };
}
