import { describe, expect, it } from 'vitest';
import { coreLostByWave, deadliest, topKills } from '../src/sim/stats';
import { BEST_KEY, bestScore, recordBest } from '../src/ui/best';
import { makeGame, RICH, runUntil } from './helpers';

const RAID = [
  '######################',
  '#Hcccccccccccccc.G...#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '######################',
];
const raid = () => makeGame(RAID, { resources: RICH, heroAI: false });

describe('run statistics', () => {
  it('adds an escaped shard to the wave of its carrier', () => {
    const g = raid();
    const ram = g.spawnUnit('ram', g.grid.idx(30, 4));
    ram.wave = 3;
    ram.shard = 12;
    g.escape(ram);
    const squire = g.spawnUnit('squire', g.grid.idx(30, 4));
    squire.wave = 3;
    squire.shard = 5;
    g.escape(squire);
    expect(coreLostByWave(g.stats, 4)).toEqual([0, 0, 17, 0]);
    expect(g.stats.escapes).toHaveLength(2);
    expect(deadliest(g.stats), 'the ram cost the most Core').toEqual({ kind: 'ram', amount: 12, wave: 3 });
  });

  it('counts a dropped shard that drifts home as recovered', () => {
    const g = raid();
    const knight = g.spawnUnit('knight', g.grid.idx(10, 6));
    knight.shard = 10;
    g.damage(knight, 9999);
    expect(g.stats.shardsRecovered).toBe(0);
    expect(runUntil(g, () => g.shards.length === 0, 200)).not.toBeNull();
    expect(g.stats.shardsRecovered).toBe(1);
    expect(g.stats.escapes).toHaveLength(0);
  });

  it('counts slain heroes by type', () => {
    const g = raid();
    for (const kind of ['squire', 'squire', 'archer'] as const) g.damage(g.spawnUnit(kind, g.grid.idx(10, 6)), 9999);
    g.damage(g.spawnUnit('gnasher', g.grid.idx(10, 6)), 9999);
    expect(g.stats.kills, 'only heroes count').toEqual({ squire: 2, archer: 1 });
    expect(topKills(g.stats, 1)).toEqual([['squire', 2]]);
  });
});

function memory(): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe('best score store', () => {
  it('keeps the highest score per seed', () => {
    const s = memory();
    expect(recordBest(s, 7, 500)).toEqual({ best: 500, previous: null });
    expect(recordBest(s, 7, 300)).toEqual({ best: 500, previous: 500 });
    expect(recordBest(s, 7, 900)).toEqual({ best: 900, previous: 500 });
    expect(recordBest(s, 8, 100)).toEqual({ best: 100, previous: null });
    expect(bestScore(s, 7)).toBe(900);
  });

  it('keeps a best of its own for every difficulty, the older bests counting as medium', () => {
    const s = memory();
    s.setItem(BEST_KEY, JSON.stringify({ 7: [400, 1] }));
    expect(bestScore(s, 7, 'medium'), 'a best from before there were difficulties').toBe(400);
    expect(bestScore(s, 7, 'hard')).toBeNull();
    expect(recordBest(s, 7, 300, 'hard')).toEqual({ best: 300, previous: null });
    expect(recordBest(s, 7, 900, 'easy')).toEqual({ best: 900, previous: null });
    expect(bestScore(s, 7, 'medium'), 'other levels leave it alone').toBe(400);
    expect(bestScore(s, 7, 'hard')).toBe(300);
  });

  it('forgets the least recently played seeds beyond its cap', () => {
    const s = memory();
    for (let seed = 1; seed <= 60; seed++) recordBest(s, seed, seed);
    expect(bestScore(s, 10), 'the oldest seeds are dropped').toBeNull();
    recordBest(s, 20, 1);
    for (let seed = 61; seed <= 70; seed++) recordBest(s, seed, seed);
    expect(Object.keys(JSON.parse(s.data.get(BEST_KEY)!))).toHaveLength(50);
    expect(bestScore(s, 20), 'played again recently, so kept').toBe(20);
    expect(bestScore(s, 21)).toBeNull();
    expect(bestScore(s, 70)).toBe(70);
  });

  it('starts over from unreadable data', () => {
    const s = memory();
    s.setItem(BEST_KEY, '{oops');
    expect(recordBest(s, 1, 10)).toEqual({ best: 10, previous: null });
  });
});
