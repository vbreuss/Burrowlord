import { describe, expect, it } from 'vitest';
import { makeGame, RICH } from './helpers';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus } from '../src/sim/status';
import { Tile, type Building, type BuildingKind, type Unit, type UnitKind } from '../src/sim/types';

/** The Core in the top-left corner, open floor all around: the Spear's line runs east along y = 8.5. */
const MAP = [
  '########################################',
  '#Hccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '########################################',
];

const LINE = 8.5;

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const tech of ['era2', 'era3', 'era4'] as const) g.techs.add(tech);
  return g;
}

/** A tower whose centre is (4.5, 8.5), at the given level, specialisation and rank. */
function tower(g: Game, kind: BuildingKind = 'spear', level = 1, branch = -1, rank = 0): Building {
  const b = g.addBuilding(kind, 4, 8, true);
  b.level = level;
  b.branch = branch;
  b.xp = rank === 0 ? 0 : CONFIG.towerRankXp[rank - 1];
  return b;
}

/** A hero held in place at exactly x/y, with HP to spare. */
function hero(g: Game, x: number, y = LINE, kind: UnitKind = 'squire'): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(Math.round(x), Math.round(y)));
  u.x = x;
  u.y = y;
  u.hp = u.maxHp = 1e5;
  applyStatus(u, 'root', 1000);
  return u;
}

const lost = (u: Unit) => u.maxHp - u.hp;

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

/** Fills the columns x0..x1 across the line with the given tile. */
function wall(g: Game, x0: number, x1: number, tile = Tile.Rock): void {
  for (const i of g.grid.tilesInRect(x0, 4, x1, 13)) g.grid.setTile(i, tile);
}

describe('Ember Spear', () => {
  it('is an era-3 physical tower in the build menu that pierces and cannot hit flyers', () => {
    const def = BUILDINGS.spear;
    expect(KEEPER_BUILDINGS).toContain('spear');
    expect(def).toMatchObject({ era: 3, size: 2, hp: 500, cost: { stone: 120, gold: 80, crystal: 40 }, buildTime: 25, garrison: true, masteredBy: 'boneMastery' });
    expect(def.attack).toMatchObject({ damage: 40, range: 14, cooldown: 4, pierce: 0.6 });
    expect(def.attack!.magic).toBeFalsy();
    expect(def.attack!.air).toBeFalsy();
  });

  it('hits every hero on the line up to its range, its target first, with the crew only on the target', () => {
    const g = game();
    const b = tower(g);
    const near = hero(g, 8);
    const mid = hero(g, 12, LINE + 0.25);
    const far = hero(g, 17);
    const beyond = hero(g, 5 + 14 + 1.5);
    fire(g, b);
    for (const u of [near, mid, far]) expect(lost(u)).toBeCloseTo(40 * CONFIG.unmannedDamageMul - 1);
    expect(lost(beyond), 'out of range').toBe(0);
    expect(g.shots.at(-1)!.toX, 'the shot runs on past its target').toBeGreaterThan(far.x);
  });

  it('ignores heroes off the line and flyers on it', () => {
    const g = game();
    const b = tower(g);
    const target = hero(g, 8);
    const beside = hero(g, 12, LINE + 0.5);
    const flyer = hero(g, 12, LINE, 'gryphon');
    fire(g, b);
    expect(lost(target)).toBeGreaterThan(0);
    expect(lost(beside), 'half a tile off the line').toBe(0);
    expect(lost(flyer)).toBe(0);
  });

  it('stops at the first rock', () => {
    const g = game();
    const b = tower(g);
    const front = hero(g, 8);
    const behind = hero(g, 14);
    wall(g, 11, 11);
    fire(g, b);
    expect(lost(front)).toBeGreaterThan(0);
    expect(lost(behind)).toBe(0);
    expect(g.shots.at(-1)!.toX, 'the shot ends at the rock').toBeLessThan(11);
  });

  it('is not reduced by a Shieldbearer guard, while a Bone Tower is', () => {
    const withGuard = (kind: BuildingKind, guarded: boolean) => {
      const g = game();
      const b = tower(g, kind);
      const target = hero(g, 10);
      if (guarded) hero(g, 10, LINE + 2, 'shieldbearer');
      fire(g, b);
      return lost(target);
    };
    expect(withGuard('spear', true)).toBeGreaterThan(0);
    expect(withGuard('spear', true)).toBe(withGuard('spear', false));
    expect(withGuard('bonetower', true)).toBeCloseTo(withGuard('bonetower', false) * 0.5);
  });

  describe('Railspear', () => {
    /** One Railspear shot at a fresh hero after `idle` seconds without a target. */
    function shot(idle: number, level = 3): { b: Building; damage: number } {
      const g = game();
      const b = tower(g, 'spear', level, 0);
      for (let k = 0; k < idle * 10; k++) updateTower(g, b, 0.1);
      const u = hero(g, 10);
      fire(g, b);
      return { b, damage: lost(u) };
    }

    it('charges while it has no target, up to 3× after 6 s, and spends the charge on its next shot', () => {
      const plain = shot(0).damage;
      expect(plain).toBeGreaterThan(0);
      expect(shot(3).damage, 'half charged').toBeCloseTo(plain * 2);
      expect(shot(6).damage).toBeCloseTo(plain * 3);
      const full = shot(10);
      expect(full.damage, 'never more than 3×').toBeCloseTo(plain * 3);
      expect(full.b.charge).toBe(0);
    });

    it('does not charge while it has a target', () => {
      const g = game();
      const b = tower(g, 'spear', 3, 0);
      hero(g, 10);
      for (let k = 0; k < 100; k++) updateTower(g, b, 0.1);
      expect(b.charge ?? 0).toBe(0);
    });

    it('charges to 4× once mastered', () => {
      expect(shot(6, 4).damage).toBeCloseTo(shot(0, 4).damage * 4);
    });
  });

  describe('Searing Beam', () => {
    it('is magic, ramps from 1× to 3× over 5 s on the same target, hits the whole line with the current tick, and resets once that target is gone', () => {
      const g = game();
      const b = tower(g, 'spear', 3, 1);
      expect(g.towerAttack(b)).toMatchObject({ magic: true, cooldown: 0.5, damage: 8 });
      const target = hero(g, 10);
      const behind = hero(g, 14);
      const tick = () => {
        const before = [lost(target), lost(behind)];
        fire(g, b);
        return [lost(target) - before[0], lost(behind) - before[1]];
      };
      const [first, firstBehind] = tick();
      expect(first).toBeCloseTo(8 * CONFIG.unmannedDamageMul);
      expect(firstBehind, 'every hero on the line takes the tick').toBeCloseTo(first);
      g.time += 2.5;
      expect(tick()[0]).toBeCloseTo(first * 2);
      g.time += 2.5;
      const [ramped, rampedBehind] = tick();
      expect(ramped).toBeCloseTo(first * 3);
      expect(rampedBehind).toBeCloseTo(first * 3);
      g.time += 5;
      expect(tick()[0], 'never more than 3×').toBeCloseTo(first * 3);
      const nearer = hero(g, 8);
      expect(tick()[0], 'a nearer hero does not pull the beam off its target').toBeCloseTo(first * 3);
      target.dead = true;
      const before = lost(nearer);
      fire(g, b);
      expect(lost(nearer) - before, 'a new main target starts again at 1×').toBeCloseTo(first);
    });

    it('stays on its hero under Strongest even once that hero is no longer the strongest', () => {
      const g = game();
      const b = tower(g, 'spear', 3, 1);
      b.target = 'strongest';
      const burning = hero(g, 10);
      const other = hero(g, 14);
      other.hp = burning.hp - 1;
      fire(g, b);
      const first = lost(burning);
      expect(first).toBeGreaterThan(0);
      burning.hp = other.hp - 1;
      g.time += 5;
      const before = burning.hp;
      fire(g, b);
      expect(before - burning.hp, 'still ramped on the same hero').toBeCloseTo(first * 3);
    });

    it('ramps to 4× once mastered', () => {
      const g = game();
      const b = tower(g, 'spear', 4, 1);
      const u = hero(g, 10);
      fire(g, b);
      const first = lost(u);
      g.time += 5;
      fire(g, b);
      expect(lost(u) - first).toBeCloseTo(first * 4);
    });

    it('draws a steady beam, the Railspear a streak', () => {
      const g = game();
      hero(g, 10);
      fire(g, tower(g, 'spear', 3, 1));
      expect(g.shots.at(-1)!.beam).toBe(true);
      const h = game();
      hero(h, 10);
      fire(h, tower(h, 'spear', 3, 0));
      expect(h.shots.at(-1)!.beam).toBeUndefined();
    });
  });

  describe('Hardened and Ancient', () => {
    it('reaches 1 tile further at Hardened', () => {
      const g = game();
      const b = tower(g, 'spear', 1, -1, CONFIG.traitRank);
      expect(g.towerAttack(b)!.range).toBe(BUILDINGS.spear.attack!.range + 1);
    });

    /** Whether a hero behind `rock` columns of the tile is hit by a tower of this rank, with or without a hero in front to aim at. */
    function hitsBehind(rank: number, x1: number, tile = Tile.Rock, front = true): boolean {
      const g = game();
      const b = tower(g, 'spear', 1, -1, rank);
      if (front) hero(g, 8);
      const behind = hero(g, 14);
      wall(g, 11, x1, tile);
      fire(g, b);
      return lost(behind) > 0;
    }

    it('at Ancient, its line passes through one tile of rock, but not two, nor bedrock', () => {
      expect(hitsBehind(4, 11), 'not before Ancient').toBe(false);
      expect(hitsBehind(5, 11)).toBe(true);
      expect(hitsBehind(5, 11, Tile.Iron), 'any diggable tile').toBe(true);
      expect(hitsBehind(5, 12), 'two tiles').toBe(false);
      expect(hitsBehind(5, 11, Tile.Bedrock)).toBe(false);
    });

    it('at Ancient, aims at heroes behind one tile of rock', () => {
      expect(hitsBehind(5, 11, Tile.Rock, false)).toBe(true);
      expect(hitsBehind(4, 11, Tile.Rock, false)).toBe(false);
    });
  });
});
