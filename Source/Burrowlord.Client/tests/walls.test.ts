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

const game = () => makeGame(MAP, { resources: RICH, heroAI: false });

function wall(g: Game, x: number, y: number): number {
  g.markWallRect(x, y, x, y);
  return g.grid.idx(x, y);
}

describe('walling up and fortifying', () => {
  it('refills open ground for stone once nobody stands there, but never under buildings', () => {
    const g = game();
    const i = wall(g, 5, 3);
    expect(g.grid.walled[i]).toBe(1);
    expect(g.isWallable(g.grid.idx(1, 1))).toBe(false);

    const blocker = g.spawnUnit('gnasher', i);
    expect(g.wallJob(i)).toBeNull();
    blocker.dead = true;
    expect(g.wallJob(i)).toBe('fill');

    g.spawnUnit('digling', g.grid.idx(5, 4));
    expect(runUntil(g, () => g.grid.tiles[i] === Tile.Rock, 20)).not.toBeNull();
    expect(g.grid.walled[i]).toBe(0);
    expect(g.resources.stone).toBe(RICH.stone - CONFIG.fillCost.stone!);
    expect(CONFIG.fillCost.stone, 'filling and digging out again must never earn stone').toBeGreaterThanOrEqual(CONFIG.digYield.rock);
  });

  it('cancels the order when the same tile is dragged again', () => {
    const g = game();
    const i = wall(g, 5, 3);
    wall(g, 5, 3);
    expect(g.grid.walled[i]).toBe(0);
  });

  it('fortifies earth that borders your territory, for stone', () => {
    const g = game();
    const i = wall(g, 7, 1);
    expect(g.wallJob(i)).toBe('fortify');
    g.grid.setTile(g.grid.idx(6, 1), Tile.Rock);
    g.grid.setTile(g.grid.idx(8, 1), Tile.Rock);
    expect(g.wallJob(i)).toBeNull();
    g.grid.setTile(g.grid.idx(6, 1), Tile.Floor);
    g.grid.setTile(g.grid.idx(8, 1), Tile.Floor);

    g.spawnUnit('digling', g.grid.idx(5, 2));
    expect(runUntil(g, () => g.grid.tiles[i] === Tile.Fortified, 20)).not.toBeNull();
    expect(g.resources.stone).toBe(RICH.stone - CONFIG.fortifyCost.stone!);
  });

  it('takes heroes four times longer to tunnel through fortified earth', () => {
    const g = game();
    g.grid.setTile(g.grid.idx(7, 3), Tile.Fortified);
    const tunnel = (y: number) => {
      const hero = g.spawnUnit('squire', g.grid.idx(8, y));
      hero.path = [g.grid.idx(7, y)];
      let steps = 0;
      while (!g.grid.isOpen(g.grid.idx(7, y)) && steps < 100000) {
        moveAlongPath(g, hero, 0.05);
        steps++;
      }
      return steps;
    };
    const rock = tunnel(2);
    const fortified = tunnel(3);
    expect(fortified / rock).toBeCloseTo(CONFIG.fortifiedDigMul, 0);
  });

  it('can still be dug out by your own Diglings, just slowly', () => {
    const g = game();
    const i = g.grid.idx(7, 1);
    g.grid.setTile(i, Tile.Fortified);
    g.markDigRect(7, 1, 7, 1);
    g.spawnUnit('digling', g.grid.idx(6, 1));
    const took = runUntil(g, () => g.grid.isOpen(i), 40);
    expect(took).not.toBeNull();
    expect(took!).toBeGreaterThanOrEqual(CONFIG.digWork.fortified);
  });
});

describe('fleeing Diglings', () => {
  it('drop their work and run to the Heart while a hero is near, then go back to it', () => {
    const g = makeGame(SCARE, { resources: RICH, heroAI: false });
    const rock = g.grid.idx(11, 1);
    g.markDigRect(11, 1, 11, 1);
    const d = g.spawnUnit('digling', g.grid.idx(10, 2));
    run(g, 1);
    expect(d.activity).toBe('dig');

    const hero = g.spawnUnit('squire', g.grid.idx(11, 5));
    g.step(0.05);
    expect(d.activity).toBe('flee');
    const nextToHeart = () => g.grid.neighbors4(g.tileOf(d)).some((n) => g.grid.occupant[n] === g.heart.id);
    expect(runUntil(g, () => nextToHeart() && d.path.length === 0, 20)).not.toBeNull();
    run(g, 2);
    expect(d.activity).toBe('flee');

    hero.dead = true;
    expect(runUntil(g, () => g.grid.isOpen(rock), 30)).not.toBeNull();
  });
});

describe('predicted raid route', () => {
  it('runs from the portal to the Heart from the start', () => {
    const g = game();
    const route = g.raidRoute();
    expect(route[0]).toBe(g.grid.idx(g.portal!.x + 1, g.portal!.y + 1));
    const end = route[route.length - 1];
    expect(g.distanceTo({ x: g.grid.x(end), y: g.grid.y(end) }, g.heart)).toBeLessThanOrEqual(1.5);
    expect(route).toContain(g.grid.idx(7, 5));
  });

  it('reroutes when the gap is walled up and when the tunnel is fortified', () => {
    const g = game();
    const gap = wall(g, 7, 5);
    expect(g.buildWall(gap)).toBe(true);
    const walled = g.raidRoute();
    expect(walled).not.toContain(gap);
    const tunnel = walled.find((i) => !g.grid.isOpen(i))!;
    expect(tunnel).toBeDefined();

    expect(g.buildWall(wall(g, g.grid.x(tunnel), g.grid.y(tunnel)))).toBe(true);
    expect(g.raidRoute()).not.toContain(tunnel);
  });
});

describe('sealing the heroes off', () => {
  const sealed = () => {
    const g = makeGame(MAP, { resources: RICH });
    for (let y = 1; y <= 5; y++) g.grid.setTile(g.grid.idx(7, y), Tile.Fortified);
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
    for (let y = 1; y <= 4; y++) g.grid.setTile(g.grid.idx(4, y), Tile.Bedrock);
    for (let x = 1; x <= 3; x++) g.grid.setTile(g.grid.idx(x, 4), Tile.Bedrock);
    const gate = g.grid.idx(4, 2);
    g.grid.setTile(gate, Tile.Floor);
    const blocker = g.addBuilding('bonetower', 4, 2, true);
    expect(g.raidRoute(), 'a building in the way is costly but never a dead end').toContain(gate);

    const hero = g.spawnUnit('squire', g.grid.idx(5, 2));
    hero.stance = 'aggressive';
    hero.activity = 'raid';
    const before = blocker.hp;
    run(g, 3);
    expect(blocker.hp).toBeLessThan(before);
  });
});
