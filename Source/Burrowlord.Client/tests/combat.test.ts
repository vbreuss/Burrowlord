import { describe, expect, it } from 'vitest';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import type { Unit } from '../src/sim/types';
import { makeGame, run, runUntil } from './helpers';

const HALL = [
  '####################',
  '#Hcccccccccccccccccc#',
  '#ccccccccccccccccccc#',
  '#ccccccccccccccccccc#',
  '#ccccccccccccccccccc#',
  '####################',
];

const dist = (game: Game, u: Unit, tile: number) => Math.hypot(u.x - game.grid.x(tile), u.y - game.grid.y(tile));

describe('orders', () => {
  it('a move order sends fighters to a tile where they stand guard', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(10, 4));
    const post = game.grid.idx(30, 6);
    expect(game.orderMove([c.id], post)).toBe(1);
    run(game, 10);
    expect(dist(game, c, post)).toBeLessThan(0.1);
    expect(c.stance).toBe('guard');
  });

  it('diglings, heroes and blocked tiles cannot be ordered', () => {
    const game = makeGame(HALL);
    const d = game.spawnUnit('digling', game.grid.idx(14, 2));
    const h = game.spawnUnit('squire', game.grid.idx(36, 2));
    expect(game.orderMove([d.id, h.id], game.grid.idx(20, 4))).toBe(0);
    const c = game.spawnUnit('gnasher', game.grid.idx(14, 4));
    expect(game.orderMove([c.id], game.grid.idx(4, 4))).toBe(0);
  });

  it('attack orders chase the chosen hero, but the portal cannot be attacked', () => {
    const game = makeGame(['####################', '#Hcccccccccccc.G...#', '#cccccccccccccc....#', '#cccccccccccccc....#', '####################']);
    const c = game.spawnUnit('gnasher', game.grid.idx(12, 4));
    const hero = game.spawnUnit('squire', game.grid.idx(24, 6));
    hero.hp = 30;
    expect(game.orderAttack([c.id], game.portal!.id)).toBe(0);
    expect(game.canHit(c, game.portal!)).toBe(false);
    expect(game.orderAttack([c.id], hero.id)).toBe(1);
    expect(runUntil(game, () => hero.dead, 20)).not.toBeNull();
  });

  it('cannot target own units', () => {
    const game = makeGame(HALL);
    const a = game.spawnUnit('gnasher', game.grid.idx(16, 4));
    const b = game.spawnUnit('gnasher', game.grid.idx(18, 4));
    expect(game.orderAttack([a.id], b.id)).toBe(0);
  });
});

describe('stances', () => {
  it('guards only fight enemies near their post', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(12, 4));
    game.setStance([c.id], 'guard');
    const h = game.spawnUnit('squire', game.grid.idx(28, 4));
    h.anchor = game.tileOf(h);
    run(game, 0.5);
    expect(c.activity).not.toBe('fight');
    h.x = 18;
    h.anchor = game.tileOf(h);
    run(game, 0.3);
    expect(c.activity).toBe('fight');
  });

  it('aggressive fighters engage anything within aggro range', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(12, 4));
    game.spawnUnit('squire', game.grid.idx(22, 4));
    run(game, 0.2);
    expect(c.activity).toBe('fight');
  });
});

describe('damage', () => {
  it('armor reduces damage, but every hit does at least 1', () => {
    const game = makeGame(HALL);
    const g = game.spawnUnit('gnasher', game.grid.idx(12, 4));
    const s = game.spawnUnit('squire', game.grid.idx(14, 4));
    game.hit(s, g);
    expect(g.hp).toBe(g.maxHp - (UNIT_STATS.squire.damage - UNIT_STATS.gnasher.armor));
    const p = game.spawnUnit('paladin', game.grid.idx(16, 4));
    const d = game.spawnUnit('digling', game.grid.idx(18, 4));
    d.faction = 'hero';
    game.hit(d, p);
    expect(p.hp).toBe(p.maxHp);
  });

  it('warlocks shoot from range, but not through rock', () => {
    const game = makeGame(HALL);
    const w = game.spawnUnit('warlock', game.grid.idx(12, 4));
    const h = game.spawnUnit('squire', game.grid.idx(20, 4));
    h.stance = 'guard';
    run(game, 0.1);
    expect(h.hp).toBeLessThan(h.maxHp);
    expect(Math.hypot(w.x - h.x, w.y - h.y)).toBeGreaterThan(6);
    expect(game.shots.some((s) => s.kind === 'bolt')).toBe(true);

    const walled = makeGame(['############', '#Hcccrcccc.#', '#ccccrccccc#', '#ccccrccccc#', '############']);
    const w2 = walled.spawnUnit('warlock', walled.grid.idx(8, 4));
    const h2 = walled.spawnUnit('squire', walled.grid.idx(14, 4));
    w2.stance = 'guard';
    w2.anchor = walled.tileOf(w2);
    h2.stance = 'guard';
    h2.anchor = walled.tileOf(h2);
    run(walled, 2);
    expect(h2.hp).toBe(h2.maxHp);
  });

  it('slain heroes yield souls', () => {
    const game = makeGame(HALL);
    const h = game.spawnUnit('paladin', game.grid.idx(20, 4));
    game.damage(h, 1e6);
    expect(game.resources.souls).toBe(UNIT_STATS.paladin.souls);
  });
});

describe('hero support', () => {
  it('priests heal wounded allies', () => {
    const game = makeGame(HALL);
    const p = game.spawnUnit('priest', game.grid.idx(30, 4));
    const s = game.spawnUnit('squire', game.grid.idx(34, 4));
    s.hp = 50;
    run(game, 2);
    expect(s.hp).toBeGreaterThan(50);
    expect(p.hp).toBe(p.maxHp);
    expect(game.shots.some((sh) => sh.kind === 'heal') || s.hp > 50).toBe(true);
  });

});

describe('retreat and healing', () => {
  it('fighters near the heart or a burrow slowly heal', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(8, 4));
    c.hp = 100;
    run(game, 5);
    expect(c.hp).toBeGreaterThan(100);
    const far = game.spawnUnit('gnasher', game.grid.idx(36, 8));
    far.hp = 100;
    run(game, 5);
    expect(far.hp).toBe(100);
  });

  it('diglings near the heart slowly heal', () => {
    const game = makeGame(['####################', '#Hcccccccc#cccccccc#', '#cccccccccc#ccccccc#', '#cccccccccc#ccccccc#', '#cccccccccc#ccccccc#', '####################']);
    const near = game.spawnUnit('digling', game.grid.idx(8, 4));
    const far = game.spawnUnit('digling', game.grid.idx(36, 8));
    near.hp = far.hp = near.maxHp / 2;
    run(game, 5);
    expect(near.hp, 'within the heart\'s heal radius').toBeGreaterThan(near.maxHp / 2);
    expect(far.hp, 'out of reach of any healer').toBe(far.maxHp / 2);
  });

  it('badly hurt fighters with retreat on fall back to heal instead of fighting', () => {
    const game = makeGame(HALL);
    const c = game.spawnUnit('gnasher', game.grid.idx(28, 4));
    const h = game.spawnUnit('squire', game.grid.idx(36, 4));
    h.stance = 'guard';
    h.anchor = game.tileOf(h);
    game.setRetreat([c.id], true);
    c.hp = c.maxHp * (CONFIG.retreatThreshold - 0.1);
    run(game, 0.1);
    expect(c.activity).toBe('retreat');
    expect(runUntil(game, () => c.activity === 'recover', 20)).not.toBeNull();
    expect(game.isNearHealer(c)).toBe(true);
    expect(runUntil(game, () => c.hp >= c.maxHp, 120)).not.toBeNull();
  });

  it('stops recovering and fights on when the healer it sheltered by is gone', () => {
    const game = makeGame(HALL);
    const burrow = game.addBuilding('burrow', 17, 6, true);
    const c = game.spawnUnit('gnasher', game.grid.idx(25, 4));
    game.setRetreat([c.id], true);
    c.hp = c.maxHp * (CONFIG.retreatThreshold - 0.1);
    expect(runUntil(game, () => c.activity === 'recover', 5)).not.toBeNull();
    game.demolish(burrow.id);
    run(game, 1);
    expect(c.activity).not.toBe('recover');
  });
});
