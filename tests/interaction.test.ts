import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { makeGame, run, runUntil } from './helpers';

const MAP = [
  '#########',
  '#cccc..r#',
  '#cHcc..r#',
  '#########',
];

describe('hand of the lord', () => {
  it('picks up own units and drops them only on claimed ground', () => {
    const game = makeGame(MAP);
    const c = game.spawnUnit('gnasher', game.grid.idx(3, 1));
    expect(game.pickUp(c.id)).toBe(true);
    expect(game.units).not.toContain(c);
    expect(game.hand).toEqual([c]);

    expect(game.drop(game.grid.idx(5, 1))).toBe(false);
    expect(game.drop(game.grid.idx(4, 2))).toBe(true);
    expect(game.hand).toHaveLength(0);
    expect(game.units).toContain(c);
    expect([c.x, c.y]).toEqual([4, 2]);
  });

  it('cannot pick up heroes', () => {
    const game = makeGame(MAP);
    const hero = game.spawnUnit('squire', game.grid.idx(5, 1));
    expect(game.pickUp(hero.id)).toBe(false);
    expect(game.units).toContain(hero);
  });

  it('holds a limited number of units and drops the last one picked first', () => {
    const game = makeGame(MAP);
    const units = Array.from({ length: CONFIG.handCapacity + 1 }, () => game.spawnUnit('digling', game.grid.idx(1, 1)));
    const results = units.map((u) => game.pickUp(u.id));
    expect(results.filter(Boolean)).toHaveLength(CONFIG.handCapacity);
    expect(results.at(-1)).toBe(false);
    game.drop(game.grid.idx(3, 1));
    expect(game.units).toContain(units[CONFIG.handCapacity - 1]);
  });

  it('a picked-up digling drops its job and held units do not change', () => {
    const game = makeGame(MAP, { diglings: 1 });
    const d = game.units[0];
    game.markDigRect(7, 1, 7, 1);
    run(game, 0.5);
    expect(['dig', 'claim']).toContain(d.activity);
    game.pickUp(d.id);
    expect(d.activity).toBe('idle');
    expect(d.target).toBe(-1);

    const c = game.spawnUnit('gnasher', game.grid.idx(3, 1));
    game.pickUp(c.id);
    run(game, 5);
    expect(c.hunger).toBe(0);
    expect(game.grid.tiles[game.grid.idx(7, 1)]).toBe(Tile.Rock);
  });
});

describe('slapping', () => {
  it('hurts a little, upsets creatures and only works on own units', () => {
    const game = makeGame(MAP);
    const c = game.spawnUnit('gnasher', game.grid.idx(3, 1));
    const hero = game.spawnUnit('squire', game.grid.idx(6, 1));
    expect(game.slap(c.id)).toBe(true);
    expect(c.hp).toBeCloseTo(c.maxHp * (1 - CONFIG.slapDamageFrac));
    expect(c.happiness).toBe(CONFIG.startHappiness - CONFIG.slapHappinessLoss);
    expect(c.slapTimer).toBe(CONFIG.slapDuration);
    expect(game.slap(hero.id)).toBe(false);
  });

  it('never kills', () => {
    const game = makeGame(MAP);
    const d = game.spawnUnit('digling', game.grid.idx(3, 1));
    d.hp = 1;
    game.slap(d.id);
    expect(d.hp).toBe(1);
  });

  it('makes diglings work faster for a while', () => {
    const timeToDig = (slapped: boolean) => {
      const game = makeGame(MAP, { diglings: 0 });
      const d = game.spawnUnit('digling', game.grid.idx(6, 1));
      game.markDigRect(7, 1, 7, 1);
      if (slapped) game.slap(d.id);
      return runUntil(game, () => game.grid.tiles[game.grid.idx(7, 1)] !== Tile.Rock, 10)!;
    };
    expect(timeToDig(true)).toBeLessThan(timeToDig(false) * 0.75);
  });
});
