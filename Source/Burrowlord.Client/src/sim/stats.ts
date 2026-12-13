import type { UnitKind } from './types';

export interface ShardEscape {
  /** The carrier's wave; 0 for heroes not sent by a wave. */
  wave: number;
  kind: UnitKind;
  amount: number;
}

/** What happened during a run, kept as plain data for the end screen. */
export interface RunStats {
  escapes: ShardEscape[];
  shardsRecovered: number;
  kills: Partial<Record<UnitKind, number>>;
}

export function emptyStats(): RunStats {
  return { escapes: [], shardsRecovered: 0, kills: {} };
}

/** Core HP lost to each of waves 1..`waves`, by index. */
export function coreLostByWave(s: RunStats, waves: number): number[] {
  const lost = new Array<number>(waves).fill(0);
  for (const e of s.escapes) if (e.wave >= 1 && e.wave <= waves) lost[e.wave - 1] += e.amount;
  return lost;
}

/** The hero type that cost the most Core HP, and the wave in which it cost the most. */
export function deadliest(s: RunStats): { kind: UnitKind; amount: number; wave: number } | null {
  const byKind = new Map<UnitKind, Map<number, number>>();
  for (const e of s.escapes) {
    const waves = byKind.get(e.kind) ?? new Map<number, number>();
    waves.set(e.wave, (waves.get(e.wave) ?? 0) + e.amount);
    byKind.set(e.kind, waves);
  }
  let best: { kind: UnitKind; amount: number; wave: number } | null = null;
  for (const [kind, waves] of byKind) {
    const amount = [...waves.values()].reduce((a, b) => a + b, 0);
    if (best && amount <= best.amount) continue;
    const wave = [...waves].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    best = { kind, amount, wave };
  }
  return best;
}

export function topKills(s: RunStats, n: number): [UnitKind, number][] {
  return (Object.entries(s.kills) as [UnitKind, number][]).sort((a, b) => b[1] - a[1]).slice(0, n);
}
