import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import type { Unit } from '../src/sim/types';
import { makeGame, run, runUntil } from './helpers';

const HALL = [
  '##################',
  '#cccLLLccccccccccc#',
  '#cHcFFFccccccccccc#',
  '#cccXXXccccccccccc#',
  '##################',
];

const dist = (game: Game, u: Unit, tile: number) => Math.hypot(u.x - game.grid.x(tile), u.y - game.grid.y(tile));

describe('move orders', () => {
  it('a creature walks to the ordered tile and guards it instead of training', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(4, 2));
    const post = game.grid.idx(14, 2);
    expect(game.orderMove([c.id], post)).toBe(1);
    expect(c.stance).toBe('guard');
    run(game, 15);
    expect(dist(game, c, post)).toBeLessThan(0.1);
    run(game, 20);
    expect(dist(game, c, post)).toBeLessThan(0.1);
    expect(c.xp).toBe(0);
  });

  it('rejects unwalkable targets, diglings and heroes', () => {
    const game = makeGame(HALL);
    const d = game.spawnUnit('digling', game.grid.idx(7, 1));
    const h = game.spawnUnit('squire', game.grid.idx(8, 1));
    expect(game.orderMove([d.id, h.id], game.grid.idx(10, 2))).toBe(0);
    const c = game.spawnUnit('gnasher', game.grid.idx(7, 2));
    expect(game.orderMove([c.id], game.grid.idx(0, 0))).toBe(0);
  });
});

describe('guard stance', () => {
  it('only fights enemies near the guarded post', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(8, 2));
    game.setStance([c.id], 'guard');
    const far = game.spawnUnit('squire', game.grid.idx(15, 2));
    run(game, 0.5);
    expect(c.activity).not.toBe('fight');

    far.x = 10;
    run(game, 0.5);
    expect(c.activity).toBe('fight');
  });

  it('aggressive creatures chase enemies anywhere in aggro range', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(8, 2));
    game.spawnUnit('squire', game.grid.idx(14, 2));
    run(game, 0.2);
    expect(c.activity).toBe('fight');
  });
});

describe('attack orders', () => {
  it('chases the ordered target and ignores closer enemies until it is dead', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(8, 2));
    const near = game.spawnUnit('squire', game.grid.idx(10, 2));
    const target = game.spawnUnit('squire', game.grid.idx(15, 2));
    near.hp = target.hp = 1e9;
    expect(game.orderAttack([c.id], target.id)).toBe(1);
    run(game, 0.3);
    expect(c.attackTarget).toBe(target.id);
    target.hp = 1;
    expect(runUntil(game, () => target.dead, 20)).not.toBeNull();
    game.step(0.05);
    expect(c.attackTarget).toBe(-1);
  });

  it('cannot target own units', () => {
    const game = makeGame(HALL);
    const a = game.spawnUnit('gnasher', game.grid.idx(8, 2));
    const b = game.spawnUnit('gnasher', game.grid.idx(9, 2));
    expect(game.orderAttack([a.id], b.id)).toBe(0);
  });
});

describe('retreat and healing', () => {
  it('sleeping heals', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(3, 2));
    c.energy = 5;
    c.hp = c.maxHp / 2;
    expect(runUntil(game, () => c.hp >= c.maxHp, 40)).not.toBeNull();
  });

  it('badly hurt creatures with retreat on run to bed instead of fighting', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(10, 2));
    const hero = game.spawnUnit('squire', game.grid.idx(16, 2));
    hero.damage = 0;
    game.step(0.05);
    game.setRetreat([c.id], true);
    c.hp = c.maxHp * (CONFIG.retreatThreshold - 0.1);
    run(game, 0.1);
    expect(c.activity).toBe('retreat');
    expect(runUntil(game, () => c.activity === 'sleep' && game.tileOf(c) === c.bed, 20)).not.toBeNull();
  });

  it('without retreat they keep fighting', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(10, 2));
    game.spawnUnit('squire', game.grid.idx(14, 2));
    c.hp = c.maxHp * 0.1;
    run(game, 0.2);
    expect(c.activity).toBe('fight');
  });
});

describe('war banner', () => {
  it('costs gold, must stand on explored floor and gathers aggressive creatures', () => {
    const game = makeGame(HALL, { gold: 1000 });
    const c = game.spawnUnit('gnasher', game.grid.idx(4, 2));
    const guard = game.spawnUnit('gnasher', game.grid.idx(4, 3));
    game.setStance([guard.id], 'guard');
    expect(game.placeBanner(game.grid.idx(0, 0))).toBe(false);
    expect(game.placeBanner(game.grid.idx(15, 2))).toBe(true);
    expect(game.gold).toBe(1000 - CONFIG.bannerCost);
    run(game, 15);
    expect(dist(game, c, game.banner)).toBeLessThanOrEqual(CONFIG.bannerGatherRadius);
    expect(c.activity).toBe('rally');
    expect(dist(game, guard, guard.anchor)).toBeLessThan(1.5);

    expect(game.placeBanner(game.grid.idx(10, 1))).toBe(true);
    expect(game.gold).toBeGreaterThan(1000 - 2 * CONFIG.bannerCost);
    game.removeBanner();
    run(game, 2);
    expect(c.activity).not.toBe('rally');
  });

  it('drains upkeep and falls when the gold runs out', () => {
    const game = makeGame(HALL, { gold: CONFIG.bannerCost + 10 });
    game.placeBanner(game.grid.idx(10, 2));
    run(game, 1);
    expect(game.gold).toBeCloseTo(10 - CONFIG.bannerUpkeep, 0);
    run(game, 10);
    expect(game.banner).toBe(-1);
    expect(game.messages.some((m) => m.text.includes('War Banner'))).toBe(true);
  });
});
