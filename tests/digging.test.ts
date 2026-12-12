import { describe, expect, it } from 'vitest';
import { isClaimable } from '../src/sim/ai';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { HOME, makeGame, run, runUntil } from './helpers';

const EMPTY = { gold: 0, stone: 0, iron: 0, fungus: 0, souls: 0 };

describe('digging', () => {
  it('digging rock yields stone that is hauled to the heart', () => {
    const game = makeGame(HOME, { diglings: 1, resources: EMPTY });
    game.markDigRect(9, 1, 9, 1);
    expect(runUntil(game, () => game.grid.tiles[game.grid.idx(9, 1)] !== Tile.Rock, 15)).not.toBeNull();
    expect(runUntil(game, () => game.resources.stone > 0, 20)).not.toBeNull();
    expect(game.resources.stone).toBe(CONFIG.digYield.rock);
  });

  it('gold and iron seams yield gold and iron', () => {
    const game = makeGame(HOME, { diglings: 2, resources: EMPTY });
    game.markDigRect(9, 3, 10, 3);
    expect(runUntil(game, () => game.resources.gold > 0 && game.resources.iron > 0, 40)).not.toBeNull();
    expect(game.resources.gold).toBe(CONFIG.digYield.gold);
    expect(game.resources.iron).toBe(CONFIG.digYield.iron);
  });

  it('diglings keep digging until their pack is full before hauling', () => {
    const game = makeGame(HOME, { diglings: 1, resources: EMPTY });
    game.markDigRect(9, 1, 9, 2);
    expect(runUntil(game, () => game.resources.stone > 0, 40)).not.toBeNull();
    expect(game.resources.stone).toBe(2 * CONFIG.digYield.rock);
  });

  it('dug floor is claimed, and only floor touching claimed ground is claimable', () => {
    const game = makeGame(HOME, { diglings: 1 });
    expect(isClaimable(game, game.grid.idx(9, 4))).toBe(true);
    expect(isClaimable(game, game.grid.idx(10, 4))).toBe(false);
    run(game, 20);
    expect(game.grid.tiles[game.grid.idx(9, 4)]).toBe(Tile.Claimed);
    expect(game.grid.tiles[game.grid.idx(10, 4)]).toBe(Tile.Claimed);
  });

  it('two diglings never take the same dig job', () => {
    const game = makeGame(HOME, { diglings: 2 });
    game.grid.setTile(game.grid.idx(9, 4), Tile.Rock);
    game.grid.setTile(game.grid.idx(10, 4), Tile.Rock);
    game.markDigRect(9, 1, 9, 2);
    game.step(0.05);
    const [a, b] = game.units;
    expect(a.activity).toBe('dig');
    expect(b.activity).toBe('dig');
    expect(a.target).not.toBe(b.target);
  });

  it('does not dig marked tiles that cannot be reached', () => {
    const game = makeGame(['#########', '#Hcccr#r#', '#ccccr#r#', '#ccccr#r#', '#########'], { diglings: 1 });
    game.grid.setMarked(game.grid.idx(7, 1), true);
    run(game, 10);
    expect(game.grid.tiles[game.grid.idx(7, 1)]).toBe(Tile.Rock);
  });

  it('a digling abandons its job when the tile is unmarked', () => {
    const game = makeGame(HOME, { diglings: 1 });
    game.grid.setTile(game.grid.idx(9, 4), Tile.Rock);
    game.grid.setTile(game.grid.idx(10, 4), Tile.Rock);
    game.markDigRect(9, 2, 9, 2);
    run(game, 0.5);
    expect(game.units[0].activity).toBe('dig');
    game.markDigRect(9, 2, 9, 2);
    run(game, 10);
    expect(game.grid.tiles[game.grid.idx(9, 2)]).toBe(Tile.Rock);
  });
});

describe('markDigRect', () => {
  it('marks only diggable explored tiles and toggles off when starting on a marked tile', () => {
    const game = makeGame(HOME);
    game.markDigRect(7, 1, 10, 3);
    const marked = Array.from(game.grid.marked).reduce((s, v) => s + v, 0);
    expect(marked).toBe(6);
    expect(game.grid.marked[game.grid.idx(8, 1)]).toBe(0);
    game.markDigRect(9, 1, 10, 3);
    expect(Array.from(game.grid.marked).every((v) => v === 0)).toBe(true);
  });
});
