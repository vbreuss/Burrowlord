import { describe, expect, it } from 'vitest';
import { moveAlongPath } from '../src/sim/ai';
import { CONFIG } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { Tile } from '../src/sim/types';
import { makeGame, RICH, run, runUntil } from './helpers';

/** A rock wall at x=7 splits the dungeon from the hero camp; the only open gap is at the bottom. */
const MAP = [
  '####################',
  '#Hcccccr...........#',
  '#ccccccr...........#',
  '#ccccccr.....G.....#',
  '#ccccccr...........#',
  '#cccccc............#',
  '####################',
];

/** A hero sealed off below the dungeon: close enough to scare Diglings, unable to reach them. */
const SCARE = [
  '##############',
  '#Hcccccccccrr#',
  '#ccccccccccrr#',
  '#cccccccccccc#',
  '##############',
  '#............#',
  '##############',
];

/** A corridor too narrow to slip past a hero standing in it. */
const CORRIDOR = [
  '##############################',
  '#Hccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '##############################',
];

const game = () => makeGame(MAP, { resources: RICH, heroAI: false });

function wall(g: Game, x: number, y: number): number {
  g.markWallRect(x, y, x, y);
  return g.grid.idx(x, y);
}

describe('walling up and fortifying', () => {
  it('refills open ground for stone once nobody stands there, but never under buildings', () => {
    const g = game();
    const i = wall(g, 10, 6);
    expect(g.grid.walled[i]).toBe(1);
    expect(g.isWallable(g.grid.idx(2, 2))).toBe(false);

    const blocker = g.spawnUnit('gnasher', i);
    expect(g.wallJob(i)).toBeNull();
    blocker.dead = true;
    expect(g.wallJob(i)).toBe('fill');

    g.spawnUnit('digling', g.grid.idx(10, 8));
    expect(runUntil(g, () => g.grid.tiles[i] === Tile.Rock, 20)).not.toBeNull();
    expect(g.grid.walled[i]).toBe(0);
    expect(g.resources.stone).toBe(RICH.stone - CONFIG.fillCost.stone!);
    expect(CONFIG.fillCost.stone, 'filling and digging out again must never earn stone').toBeGreaterThanOrEqual(CONFIG.digYield.rock);
  });

  it('refills a dead-end tunnel from its far end outwards, never sealing itself out of the rest', () => {
    const g = makeGame(['##############', '#Hcccc.......#', '#cccc#########', '#cccc#########', '##############'], { resources: RICH, heroAI: false });
    const tunnel = g.grid.tilesInRect(12, 2, 25, 3);
    g.markWallRect(12, 2, 25, 3);
    g.spawnUnit('digling', g.grid.idx(9, 8));
    g.spawnUnit('digling', g.grid.idx(8, 8));
    let outOfOrder = false;
    const filled = () => {
      const open = tunnel.filter((i) => g.grid.tiles[i] !== Tile.Rock).map((i) => g.grid.x(i));
      const rock = tunnel.filter((i) => g.grid.tiles[i] === Tile.Rock).map((i) => g.grid.x(i));
      if (rock.length && open.length && Math.min(...rock) < Math.max(...open) - 1) outOfOrder = true;
      return open.length === 0;
    };
    expect(runUntil(g, filled, 200), 'filling the mouth first would leave the tiles behind it out of reach').not.toBeNull();
    expect(outOfOrder, 'no tile may be refilled while a tile deeper in the tunnel is still open').toBe(false);
  });

  it('cancels the order when the same tile is dragged again', () => {
    const g = game();
    const i = wall(g, 10, 6);
    wall(g, 10, 6);
    expect(g.grid.walled[i]).toBe(0);
  });

  it('fortifies earth anywhere, even far from your territory, for stone', () => {
    const g = game();
    const i = g.grid.idx(34, 4);
    g.grid.setTile(i, Tile.Rock);
    wall(g, 34, 4);
    expect(g.grid.neighbors4(i).some((n) => g.isBuildable(n)), 'the earth must lie outside the domain').toBe(false);
    expect(g.wallJob(i)).toBe('fortify');

    g.spawnUnit('digling', g.grid.idx(10, 4));
    expect(runUntil(g, () => g.grid.tiles[i] === Tile.Fortified, 40)).not.toBeNull();
    expect(g.resources.stone).toBe(RICH.stone - CONFIG.fortifyCost.stone!);
  });

  it('takes heroes four times longer to tunnel through fortified earth', () => {
    const g = game();
    g.grid.setTile(g.grid.idx(15, 6), Tile.Fortified);
    const tunnel = (y: number) => {
      const hero = g.spawnUnit('squire', g.grid.idx(16, y));
      hero.path = [g.grid.idx(15, y)];
      let steps = 0;
      while (!g.grid.isOpen(g.grid.idx(15, y)) && steps < 100000) {
        moveAlongPath(g, hero, 0.05);
        steps++;
      }
      return steps;
    };
    const rock = tunnel(4);
    const fortified = tunnel(6);
    expect(fortified / rock).toBeCloseTo(CONFIG.fortifiedDigMul, 0);
  });

  it('can still be dug out by your own Diglings, just slowly', () => {
    const g = game();
    const i = g.grid.idx(14, 2);
    g.grid.setTile(i, Tile.Fortified);
    g.markDigRect(14, 2, 14, 2);
    g.spawnUnit('digling', g.grid.idx(12, 2));
    const took = runUntil(g, () => g.grid.isOpen(i), 40);
    expect(took).not.toBeNull();
    expect(took!).toBeGreaterThanOrEqual(CONFIG.digWork.fortified);
  });
});

describe('fleeing Diglings', () => {
  it('drop their work and run to the Heart while a hero is near, then go back to it', () => {
    const g = makeGame(SCARE, { resources: RICH, heroAI: false });
    const rock = g.grid.idx(22, 2);
    g.markDigRect(22, 2, 22, 2);
    const d = g.spawnUnit('digling', g.grid.idx(20, 4));
    run(g, 1);
    expect(d.activity).toBe('dig');

    const hero = g.spawnUnit('squire', g.grid.idx(22, 10));
    g.step(0.05);
    expect(d.activity).toBe('flee');
    const nextToHeart = () => g.grid.neighbors4(g.tileOf(d)).some((n) => g.grid.occupant[n] === g.heart.id);
    expect(runUntil(g, () => nextToHeart() && d.path.length === 0, 20)).not.toBeNull();
    expect(runUntil(g, () => d.activity === 'dig', 2), 'the rock lies within the hero\'s reach, so it waits at the Heart instead of walking back into danger').toBeNull();

    hero.dead = true;
    expect(runUntil(g, () => g.grid.isOpen(rock), 30)).not.toBeNull();
  });

  it('run away from a hero that bars the way to the Heart instead of passing it', () => {
    const g = makeGame(CORRIDOR, { resources: RICH, heroAI: false });
    const hero = g.spawnUnit('squire', g.grid.idx(22, 4));
    const d = g.spawnUnit('digling', g.grid.idx(30, 4));
    const gap = () => Math.hypot(d.x - hero.x, d.y - hero.y);
    let closest = gap();
    for (let k = 0; k < 100; k++) {
      g.step(0.05);
      closest = Math.min(closest, gap());
    }
    expect(closest, 'a fleeing Digling never comes closer to a hero').toBeGreaterThanOrEqual(7.5);
    expect(gap(), 'it ends out of the hero\'s flee range').toBeGreaterThan(CONFIG.diglingFleeRange);
    expect(d.x, 'the hero stands between it and the Heart, so it runs the other way').toBeGreaterThan(30);
  });

  it('are never chased by heroes, only struck when already in reach', () => {
    const g = makeGame(CORRIDOR, { resources: RICH, heroAI: false });
    const hero = g.spawnUnit('squire', g.grid.idx(22, 4));
    hero.stance = 'aggressive';
    g.spawnUnit('digling', g.grid.idx(25, 4));
    g.step(0.05);
    expect(hero.activity, 'a Digling in sight but out of reach is no reason to leave the route').not.toBe('fight');
  });
});

describe('predicted raid route', () => {
  it('runs from the portal to the Heart from the start', () => {
    const g = game();
    const route = g.raidRoute();
    expect(route[0]).toBe(g.grid.idx(g.portal!.x + 3, g.portal!.y + 3));
    const end = route[route.length - 1];
    expect(g.distanceTo({ x: g.grid.x(end), y: g.grid.y(end) }, g.heart)).toBeLessThanOrEqual(3);
    expect(g.grid.tilesInRect(14, 10, 15, 11).some((i) => route.includes(i))).toBe(true);
  });

  it('reroutes when the gap is walled up and when the tunnel is fortified', () => {
    const g = game();
    const gap = g.grid.tilesInRect(14, 10, 15, 11);
    g.markWallRect(14, 10, 15, 11);
    for (const i of gap) expect(g.buildWall(i)).toBe(true);
    const walled = g.raidRoute();
    expect(gap.some((i) => walled.includes(i))).toBe(false);
    const tunnel = walled.find((i) => !g.grid.isOpen(i))!;
    expect(tunnel).toBeDefined();

    expect(g.buildWall(wall(g, g.grid.x(tunnel), g.grid.y(tunnel)))).toBe(true);
    expect(g.raidRoute()).not.toContain(tunnel);
  });
});

describe('sealing the heroes off', () => {
  const sealed = () => {
    const g = makeGame(MAP, { resources: RICH });
    for (const i of g.grid.tilesInRect(14, 2, 15, 11)) g.grid.setTile(i, Tile.Fortified);
    return g;
  };

  it('still leaves a route, tunnelling through the fortified wall', () => {
    const g = sealed();
    const route = g.raidRoute();
    expect(route.length).toBeGreaterThan(0);
    expect(route.some((i) => g.grid.tiles[i] === Tile.Fortified)).toBe(true);
  });

  it('has heroes smash through a building that is the only way to the Core', () => {
    const g = sealed();
    for (const i of g.grid.tilesInRect(8, 2, 9, 9)) g.grid.setTile(i, Tile.Bedrock);
    for (const i of g.grid.tilesInRect(2, 8, 7, 9)) g.grid.setTile(i, Tile.Bedrock);
    const gate = g.grid.tilesInRect(8, 4, 9, 5);
    for (const i of gate) g.grid.setTile(i, Tile.Floor);
    const blocker = g.addBuilding('bonetower', 8, 4, true);
    expect(gate.some((i) => g.raidRoute().includes(i)), 'a building in the way is costly but never a dead end').toBe(true);

    const hero = g.spawnUnit('squire', g.grid.idx(10, 4));
    hero.stance = 'aggressive';
    hero.activity = 'raid';
    const before = blocker.hp;
    run(g, 3);
    expect(blocker.hp).toBeLessThan(before);
  });
});
