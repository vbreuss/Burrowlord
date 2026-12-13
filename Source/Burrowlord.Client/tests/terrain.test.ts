import { describe, expect, it } from 'vitest';
import { moveAlongPath } from '../src/sim/ai';
import { CONFIG } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { TERRAIN_SPEED } from '../src/sim/grid';
import { Tile } from '../src/sim/types';
import { makeGame, RICH, runUntil } from './helpers';

const MAP = [
  '##################',
  '#Hccccc..........#',
  '#ccccccwwwwwwwww.#',
  '#ccccccmmmmmmmmm.#',
  '#ccccccvvvvvvvvv.#',
  '#ccccccllllllll..#',
  '#cccccckx........#',
  '##################',
];

const game = () => makeGame(MAP, { resources: RICH, heroAI: false });

/** Seconds a unit takes to walk the given row from x0 to x1. */
function crossTime(g: Game, y: number, x0: number, x1: number): number {
  const u = g.spawnUnit('gnasher', g.grid.idx(x0, y));
  u.path = Array.from({ length: x1 - x0 }, (_, k) => g.grid.idx(x0 + 1 + k, y));
  let t = 0;
  while (u.path.length > 0 && t < 100) {
    moveAlongPath(g, u, 0.05);
    t += 0.05;
  }
  u.dead = true;
  return t;
}

describe('terrain', () => {
  it('slows walkers in water and mud', () => {
    const g = game();
    const floor = crossTime(g, 2, 14, 30);
    expect(crossTime(g, 4, 14, 30) / floor).toBeCloseTo(1 / TERRAIN_SPEED.water, 0);
    expect(crossTime(g, 6, 14, 30) / floor).toBeCloseTo(1 / TERRAIN_SPEED.mud, 0);
  });

  it('blocks walking on lava and chasms, but towers see across chasms and not through granite', () => {
    const g = game();
    expect(g.grid.isWalkable(g.grid.idx(16, 10))).toBe(false);
    expect(g.grid.isWalkable(g.grid.idx(16, 8))).toBe(false);
    expect(g.grid.isWalkable(g.grid.idx(16, 4))).toBe(true);
    expect(g.hasLineOfSight({ x: 16, y: 6 }, { x: 16, y: 10 })).toBe(true);
    expect(g.hasLineOfSight({ x: 12, y: 12 }, { x: 16, y: 12 })).toBe(false);
  });

  it('burns anyone standing next to lava', () => {
    const g = game();
    const u = g.spawnUnit('gnasher', g.grid.idx(30, 10));
    g.step(1);
    expect(u.hp).toBeCloseTo(u.maxHp - CONFIG.lavaDps, 0);
  });

  it('cannot be built on, claimed or walled up when it is water or mud', () => {
    const g = game();
    expect(g.isWallable(g.grid.idx(16, 4))).toBe(false);
    expect(g.isWallable(g.grid.idx(16, 6))).toBe(false);
    expect(g.placementProblem('spikes', 16, 4)).not.toBeNull();
  });

  it('takes heroes three times longer to tunnel through granite', () => {
    const g = makeGame(['########', '#H....x#', '#cc...r#', '#cc....#', '########'], { heroAI: false });
    const tunnel = (y: number) => {
      const hero = g.spawnUnit('squire', g.grid.idx(11, y));
      hero.path = [g.grid.idx(12, y)];
      let steps = 0;
      while (!g.grid.isOpen(g.grid.idx(12, y)) && steps < 100000) {
        moveAlongPath(g, hero, 0.05);
        steps++;
      }
      return steps;
    };
    const rock = tunnel(4);
    expect(tunnel(2) / rock).toBeCloseTo(CONFIG.graniteDigMul, 0);
  });

  it('yields crystal from crystal veins', () => {
    const g = game();
    g.markDigRect(14, 12, 14, 12);
    g.spawnUnit('digling', g.grid.idx(12, 10));
    expect(runUntil(g, () => g.resources.crystal >= CONFIG.digYield.crystal, 60)).not.toBeNull();
  });

  it('appears on generated maps without cutting the heroes off from the Heart', () => {
    for (const seed of [1, 2, 3, 42, 1234]) {
      const g = Game.create(seed);
      const kinds = new Set(g.grid.tiles);
      for (const t of [Tile.Granite, Tile.Crystal, Tile.Lava, Tile.Water, Tile.Mud, Tile.Chasm]) expect(kinds.has(t)).toBe(true);
      expect(g.raidRoute().length).toBeGreaterThan(0);
    }
  });
});
