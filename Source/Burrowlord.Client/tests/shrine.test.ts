import { describe, expect, it } from 'vitest';
import { revealed, updateTower, updateWatch } from '../src/sim/ai';
import { BUILDINGS, CONFIG, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import type { Building, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '########################################',
  '#Hccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '########################################',
];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  g.techs.add('era2');
  return g;
}

function hero(g: Game, x: number, y: number, kind: UnitKind = 'knight'): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.rootTimer = 999;
  return u;
}

function shrine(g: Game, x: number, y = 6, branch = -1): Building {
  const b = g.addBuilding('shrine', x, y, true);
  if (branch >= 0) {
    b.level = 3;
    b.branch = branch;
  }
  return b;
}

/** Fires the tower at a knight standing in its range and returns the cooldown it set. */
function cooldownAfterShot(g: Game, tower: Building): number {
  hero(g, tower.x + 4, tower.y + 4);
  tower.cooldown = 0;
  updateTower(g, tower, 0);
  return tower.cooldown;
}

const REACH = 0;
const PLUNDER = 1;
const bone = BUILDINGS.bonetower.attack!;

describe('Ember Shrine', () => {
  it('is an era 2, size 2 building without attack or crew', () => {
    const def = BUILDINGS.shrine;
    expect(def).toMatchObject({ era: 2, size: 2 });
    expect(def.attack, 'it never shoots').toBeUndefined();
    expect(def.garrison, 'it takes no crew').toBeUndefined();
    expect(def.shrine).toMatchObject({ range: 6, haste: 0.15 });
  });

  it('makes towers within 6 tiles fire 15% faster, and leaves those further away alone', () => {
    const g = game();
    const s = shrine(g, 10);
    run(g, 0.05);
    const near = g.addBuilding('bonetower', 14, 6, true);
    const far = g.addBuilding('bonetower', 18, 6, true);
    expect(g.distanceTo(g.center(near), s)).toBeLessThanOrEqual(6);
    expect(cooldownAfterShot(g, near)).toBeCloseTo(bone.cooldown / 1.15);
    expect(cooldownAfterShot(g, far), 'the tower stands 7.5 tiles from the Shrine').toBeCloseTo(bone.cooldown);
  });

  it('does not stack: a tower between two Shrines still fires only 15% faster', () => {
    const g = game();
    shrine(g, 10);
    shrine(g, 18);
    run(g, 0.05);
    const tower = g.addBuilding('bonetower', 14, 6, true);
    expect(g.shrineBonus(tower).haste).toBe(0.15);
    expect(cooldownAfterShot(g, tower)).toBeCloseTo(bone.cooldown / 1.15);
  });

  it('lends nothing without power or while being built', () => {
    const g = game();
    const site = g.addBuilding('shrine', 10, 6, false);
    const unpowered = shrine(g, 60);
    run(g, 0.05);
    expect(g.isPowered(unpowered)).toBe(false);
    expect(g.shrineBonus(g.addBuilding('bonetower', 14, 6, true)).haste, 'next to the site').toBe(0);
    expect(g.shrineBonus(g.addBuilding('bonetower', 64, 6, true)).haste, 'next to the unpowered Shrine').toBe(0);
    expect(site.built).toBe(false);
  });

  it('keeps the Bone Tower link bonus on top of its haste', () => {
    const g = game();
    shrine(g, 10);
    run(g, 0.05);
    const tower = g.addBuilding('bonetower', 14, 6, true);
    const partner = g.addBuilding('bonetower', 14, 10, true);
    run(g, 0.05);
    expect(g.towerLinks(tower)).toEqual([partner]);
    expect(g.towerDamage(tower)).toBeCloseTo(bone.damage * CONFIG.unmannedDamageMul * (1 + CONFIG.towerLinkBonus));
    expect(g.shrineBonus(tower).haste).toBe(0.15);
  });

  it('as the Shrine of Reach gives towers +2 range instead of the speed', () => {
    const g = game();
    shrine(g, 10, 6, REACH);
    run(g, 0.05);
    const tower = g.addBuilding('bonetower', 14, 6, true);
    expect(g.towerRange(tower)).toBe(bone.range + 2);
    expect(cooldownAfterShot(g, tower), 'no haste').toBeCloseTo(bone.cooldown);
  });

  it('lets a tower take the haste of one Shrine and the reach of another', () => {
    const g = game();
    shrine(g, 10);
    shrine(g, 18, 6, REACH);
    run(g, 0.05);
    const tower = g.addBuilding('bonetower', 14, 6, true);
    expect(g.shrineBonus(tower)).toEqual({ haste: 0.15, reach: 2 });
  });

  describe('Shrine of Plunder', () => {
    /** Gold earned for killing a hero of `kind` at the spot, with the given Shrines standing. */
    function goldFor(kind: UnitKind, x: number, shrines: [number, number][]): number {
      const g = game();
      for (const [at, branch] of shrines) shrine(g, at, 6, branch);
      run(g, 0.05);
      const u = hero(g, x, 7, kind);
      const before = g.resources.gold;
      g.damage(u, 1e6);
      expect(u.dead).toBe(true);
      return g.resources.gold - before;
    }

    it('pays 5 gold per soul for every hero killed within its reach', () => {
      expect(goldFor('squire', 13, [[10, PLUNDER]])).toBe(UNIT_STATS.squire.souls * 5);
      expect(goldFor('knight', 13, [[10, PLUNDER]])).toBe(UNIT_STATS.knight.souls * 5);
    });

    it('pays nothing for heroes killed beyond its reach', () => {
      expect(goldFor('knight', 30, [[10, PLUNDER]])).toBe(0);
    });

    it('does not stack with a second Shrine of Plunder', () => {
      expect(goldFor('knight', 14, [[10, PLUNDER], [16, PLUNDER]])).toBe(UNIT_STATS.knight.souls * 5);
    });

    it('leaves kills paying souls only near a plain Shrine or the Shrine of Reach', () => {
      expect(goldFor('knight', 13, [[10, -1], [16, REACH]])).toBe(0);
    });

    it('gives no haste', () => {
      const g = game();
      shrine(g, 10, 6, PLUNDER);
      run(g, 0.05);
      expect(g.shrineBonus(g.addBuilding('bonetower', 14, 6, true))).toEqual({ haste: 0, reach: 0 });
    });
  });
});

describe('Watch Post', () => {
  it('is a cheap era 1 building', () => {
    expect(BUILDINGS.watch).toMatchObject({ era: 1, cost: { stone: 30, gold: 20 }, watch: { reveal: 10, rally: 15 } });
  });

  it('reveals heroes within 10 tiles, and none beyond', () => {
    const g = game();
    g.addBuilding('watch', 16, 6, true);
    run(g, 0.05);
    expect(revealed(g, hero(g, 27, 7))).toBe(true);
    expect(revealed(g, hero(g, 28, 7))).toBe(false);
  });

  it('reveals nothing while being built', () => {
    const g = game();
    g.addBuilding('watch', 16, 6, false);
    run(g, 0.05);
    expect(revealed(g, hero(g, 20, 7))).toBe(false);
  });

  /** A post at (16, 6), a Gnasher 13.6 tiles from it and, unless told otherwise, a thief 9 tiles from it but 23 from the Gnasher, far beyond its own aggro range. */
  function alarm(thiefKind: UnitKind = 'thief', thiefX = 26) {
    const g = game();
    const post = g.addBuilding('watch', 16, 6, true);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(3, 11));
    const thief = hero(g, thiefX, 7, thiefKind);
    run(g, 0.05);
    return { g, post, gnasher, thief };
  }

  it('sends idle creatures within 15 tiles after a thief that comes within 10', () => {
    const { g, post, gnasher, thief } = alarm();
    expect(g.distanceTo(gnasher, post)).toBeLessThanOrEqual(15);
    expect(g.distanceTo(gnasher, thief)).toBeGreaterThan(CONFIG.aggroRange);
    expect(gnasher.attackTarget).toBe(thief.id);
    const start = g.distanceTo(gnasher, thief);
    run(g, 2);
    expect(g.distanceTo(gnasher, thief), 'the Gnasher runs at the thief').toBeLessThan(start - 4);
  });

  it('ignores a thief further than 10 tiles away', () => {
    expect(alarm('thief', 28).gnasher.attackTarget).toBe(-1);
  });

  it('raises no alarm for heroes that are not thieves', () => {
    expect(alarm('squire').gnasher.attackTarget).toBe(-1);
  });

  it('leaves creatures further than 15 tiles away and busy ones alone', () => {
    const g = game();
    const post = g.addBuilding('watch', 16, 6, true);
    const far = g.spawnUnit('gnasher', g.grid.idx(36, 12));
    const busy = g.spawnUnit('gnasher', g.grid.idx(10, 10));
    busy.activity = 'retreat';
    const thief = hero(g, 26, 7);
    run(g, 0.05);
    expect(g.distanceTo(far, post)).toBeGreaterThan(15);
    updateWatch(g, post);
    expect(far.attackTarget).toBe(-1);
    expect(busy.attackTarget).toBe(-1);
    expect(thief.dead).toBe(false);
  });
});
