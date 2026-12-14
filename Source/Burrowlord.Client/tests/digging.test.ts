import { describe, expect, it } from 'vitest';
import { raidCost } from '../src/sim/ai';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { HOME, makeGame, run, runUntil } from './helpers';

const EMPTY = { gold: 0, stone: 0, iron: 0, fungus: 0, souls: 0 };

describe('digging', () => {
  it('digging rock yields stone that is hauled to the heart', () => {
    const game = makeGame(HOME, { diglings: 1, resources: EMPTY });
    game.markDigRect(18, 2, 18, 2);
    expect(runUntil(game, () => game.grid.tiles[game.grid.idx(18, 2)] !== Tile.Rock, 15)).not.toBeNull();
    expect(runUntil(game, () => game.resources.stone > 0, 20)).not.toBeNull();
    expect(game.resources.stone).toBe(CONFIG.digYield.rock);
  });

  it('gold and iron seams yield gold and iron', () => {
    const game = makeGame(HOME, { diglings: 2, resources: EMPTY });
    game.markDigRect(19, 7, 20, 7);
    expect(runUntil(game, () => game.resources.gold > 0 && game.resources.iron > 0, 40)).not.toBeNull();
    expect(game.resources.gold).toBe(CONFIG.digYield.gold);
    expect(game.resources.iron).toBe(CONFIG.digYield.iron);
  });

  it('diglings keep digging until their pack is full before hauling', () => {
    const game = makeGame(HOME, { diglings: 1, resources: EMPTY });
    game.markDigRect(18, 2, 18, 3);
    expect(runUntil(game, () => game.resources.stone > 0, 40)).not.toBeNull();
    expect(game.resources.stone).toBe(2 * CONFIG.digYield.rock);
  });

  it('makes floor your buildable ground wherever the power grid reaches, without claiming it', () => {
    const game = makeGame(['########################', '#H.....................#', '#......................#', '#......................#', '########################']);
    expect(game.isBuildable(game.grid.idx(12, 4))).toBe(true);
    expect(game.isBuildable(game.grid.idx(40, 4))).toBe(false);
    expect(game.isBuildable(game.grid.idx(0, 2))).toBe(false);
  });

  it('two diglings never take the same dig job', () => {
    const game = makeGame(HOME, { diglings: 2 });
    for (const i of game.grid.tilesInRect(18, 8, 21, 9)) game.grid.setTile(i, Tile.Rock);
    game.markDigRect(18, 2, 18, 3);
    game.step(0.05);
    const [a, b] = game.units;
    expect(a.activity).toBe('dig');
    expect(b.activity).toBe('dig');
    expect(a.target).not.toBe(b.target);
  });

  it('does not dig marked tiles that cannot be reached', () => {
    const game = makeGame(['#########', '#Hcccr#r#', '#ccccr#r#', '#ccccr#r#', '#########'], { diglings: 1 });
    game.grid.setMarked(game.grid.idx(14, 2), true);
    run(game, 10);
    expect(game.grid.tiles[game.grid.idx(14, 2)]).toBe(Tile.Rock);
  });

  it('a digling abandons its job when the tile is unmarked', () => {
    const game = makeGame(HOME, { diglings: 1 });
    for (const i of game.grid.tilesInRect(18, 8, 21, 9)) game.grid.setTile(i, Tile.Rock);
    game.markDigRect(18, 4, 18, 4);
    run(game, 0.5);
    expect(game.units[0].activity).toBe('dig');
    game.markDigRect(18, 4, 18, 4);
    run(game, 10);
    expect(game.grid.tiles[game.grid.idx(18, 4)]).toBe(Tile.Rock);
  });
});

describe('lodes', () => {
  it('a digling mines a lode again and again without using it up, and its haul is iron', () => {
    const game = makeGame(HOME, { diglings: 1, resources: EMPTY });
    const lode = game.grid.idx(20, 7);
    game.grid.setTile(lode, Tile.IronLode);
    game.markDigRect(20, 7, 20, 7);
    expect(runUntil(game, () => game.resources.iron > 0, 240)).not.toBeNull();
    expect(game.resources.iron).toBe(game.carryCap('iron'));
    expect(game.grid.tiles[lode]).toBe(Tile.IronLode);
    expect(game.grid.marked[lode]).toBe(1);
    expect(game.tilesDug).toBe(0);
  });

  it('diglings sharing a lode wait for their turn rather than haul a nearly empty pack home', () => {
    const game = makeGame(HOME, { diglings: 2, resources: EMPTY });
    game.grid.setTile(game.grid.idx(20, 7), Tile.IronLode);
    game.markDigRect(20, 7, 20, 7);
    const hauls: number[] = [];
    for (let k = 0; k < 6000; k++) {
      const before = game.resources.iron;
      game.step(0.1);
      if (game.resources.iron > before) hauls.push(game.resources.iron - before);
    }
    expect(hauls.length).toBeGreaterThan(1);
    for (const haul of hauls) expect(haul, 'at least half a pack').toBeGreaterThanOrEqual(game.carryCap('iron') / 2);
  });

  it('is as solid as bedrock to heroes', () => {
    const game = makeGame(HOME);
    const lode = game.grid.idx(20, 7);
    game.grid.setTile(lode, Tile.CrystalLode);
    expect(raidCost(game)(lode)).toBe(Infinity);
  });
});

describe('markDigRect', () => {
  it('marks only diggable explored tiles and toggles off when starting on a marked tile', () => {
    const game = makeGame(HOME);
    game.markDigRect(14, 2, 21, 7);
    const marked = Array.from(game.grid.marked).reduce((s, v) => s + v, 0);
    expect(marked).toBe(24);
    expect(game.grid.marked[game.grid.idx(16, 2)]).toBe(0);
    game.markDigRect(18, 2, 21, 7);
    expect(Array.from(game.grid.marked).every((v) => v === 0)).toBe(true);
  });
});
