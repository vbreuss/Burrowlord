import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { HOME, makeGame, run } from './helpers';

describe('hand of the lord', () => {
  it('picks up own units and drops them only on free floor in your territory', () => {
    const game = makeGame(HOME);
    const c = game.spawnUnit('gnasher', game.grid.idx(10, 2));
    expect(game.pickUp(c.id)).toBe(true);
    expect(game.units).not.toContain(c);
    expect(game.drop(game.grid.idx(18, 2))).toBe(false);
    expect(game.drop(game.grid.idx(4, 4))).toBe(false);
    expect(game.drop(game.grid.idx(12, 6))).toBe(true);
    expect([c.x, c.y]).toEqual([12, 6]);
  });

  it('cannot pick up heroes and holds a limited number of units', () => {
    const game = makeGame(HOME);
    const hero = game.spawnUnit('squire', game.grid.idx(10, 2));
    expect(game.pickUp(hero.id)).toBe(false);
    const units = Array.from({ length: CONFIG.handCapacity + 1 }, () => game.spawnUnit('digling', game.grid.idx(10, 4)));
    expect(units.map((u) => game.pickUp(u.id)).filter(Boolean)).toHaveLength(CONFIG.handCapacity);
  });

  it('a picked-up digling drops its job', () => {
    const game = makeGame(HOME, { diglings: 1 });
    const d = game.units[0];
    game.markDigRect(18, 2, 18, 2);
    run(game, 0.5);
    expect(d.activity).not.toBe('idle');
    game.pickUp(d.id);
    expect(d.activity).toBe('idle');
    run(game, 5);
    expect(game.grid.tiles[game.grid.idx(18, 2)]).toBe(Tile.Rock);
  });
});
