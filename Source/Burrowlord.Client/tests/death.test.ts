import { describe, expect, it } from 'vitest';
import { revealed, updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { applyStatus } from '../src/sim/status';
import type { Building, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '########################################',
  '#Hccccccccccccccccc#ccccccccccccccccccc#',
  '#cccccccccccccccccc#ccccccccccccccccccc#',
  '#cccccccccccccccccc#ccccccccccccccccccc#',
  '#cccccccccccccccccc#ccccccccccccccccccc#',
  '#cccccccccccccccccc#ccccccccccccccccccc#',
  '#cccccccccccccccccc#ccccccccccccccccccc#',
  '########################################',
];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4'] as const) g.techs.add(t);
  return g;
}

function eye(g: Game, branch: number, x = 12, y = 4): Building {
  const b = g.addBuilding('eye', x, y, true);
  b.level = branch >= 0 ? 3 : 1;
  b.branch = branch;
  return b;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

function hero(g: Game, kind: UnitKind, x: number, y: number): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.rootTimer = 999;
  return u;
}

const DOOM_GAZE = 0;

describe('Reaping', () => {
  it('adds 1% damage for every 1% of HP the target is missing, up to ×2', () => {
    const g = game();
    const u = hero(g, 'knight', 30, 8);
    const at = (share: number) => ((u.hp = u.maxHp * share), g.reapMul(u));
    expect(at(1), 'an unhurt hero takes plain damage').toBe(1);
    expect(at(0.6)).toBeCloseTo(1.4);
    expect(at(0.25)).toBeCloseTo(1.75);
    expect(at(0.001)).toBeLessThanOrEqual(CONFIG.reapMaxMul);
    expect(CONFIG.reapMaxMul).toBe(2);
  });

  it('makes the Doom Gaze hit a half-dead hero 1.5× as hard', () => {
    const lost = (share: number) => {
      const g = game();
      const u = hero(g, 'knight', 30, 8);
      u.maxHp = 1e5;
      u.hp = u.maxHp * share;
      fire(g, eye(g, DOOM_GAZE));
      return u.maxHp * share - u.hp;
    };
    expect(lost(1)).toBeGreaterThan(0);
    expect(lost(0.5)).toBeCloseTo(lost(1) * 1.5);
  });

  it('does not touch the damage of towers that do not reap', () => {
    const lost = (share: number) => {
      const g = game();
      const u = hero(g, 'knight', 30, 8);
      u.maxHp = 1e5;
      u.hp = u.maxHp * share;
      fire(g, eye(g, 1));
      return u.maxHp * share - u.hp;
    };
    expect(lost(0.5)).toBeCloseTo(lost(1));
  });

  describe('souls', () => {
    /** Souls the keeper earns when a tower kills a knight left at `share` of its HP. */
    function soulsFor(share: number, branch: number): number {
      const g = game();
      const u = hero(g, 'knight', 30, 8);
      u.hp = u.maxHp * share;
      const before = g.resources.souls;
      fire(g, eye(g, branch));
      expect(u.dead, 'the shot kills').toBe(true);
      return g.resources.souls - before;
    }

    it('yields +50% souls for a reaping kill on a hero below 15% HP', () => {
      expect(soulsFor(0.1, DOOM_GAZE)).toBe(UNIT_STATS.knight.souls * CONFIG.reapSoulMul);
      expect(CONFIG.reapSoulMul).toBe(1.5);
      expect(CONFIG.reapSoulBelow).toBe(0.15);
    });

    it('yields plain souls for a reaping kill on a hero at 15% HP or more', () => {
      expect(soulsFor(0.2, DOOM_GAZE)).toBe(UNIT_STATS.knight.souls);
    });

    it('yields plain souls for a kill below 15% HP by a tower that does not reap', () => {
      expect(soulsFor(0.05, -1)).toBe(UNIT_STATS.knight.souls);
    });
  });
});

describe('Doom Gaze', () => {
  const doomGaze = BUILDINGS.eye.branches![DOOM_GAZE].attack;

  it('fires one 240 magic shot every 7.5 s and reaps', () => {
    expect(doomGaze).toMatchObject({ damage: 240, cooldown: 7.5, global: true, reap: true });
    const g = game();
    const b = eye(g, DOOM_GAZE);
    expect(g.towerAttack(b)!.magic).toBe(true);
    hero(g, 'knight', 30, 8);
    fire(g, b);
    expect(b.cooldown).toBe(7.5);
  });

  it('shoots the hero with the most HP left anywhere on the map, beyond its range and behind walls', () => {
    const g = game();
    const b = eye(g, DOOM_GAZE, 4, 4);
    const near = hero(g, 'squire', 10, 6);
    const far = hero(g, 'paladin', 74, 10);
    expect(g.distanceTo(far, b)).toBeGreaterThan(g.towerRange(b));
    expect(g.canSee(g.center(b), far)).toBe(false);
    fire(g, b);
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(near.hp, 'only one hero is hit').toBe(near.maxHp);
  });

  it('picks by HP left, not by max HP, whatever target mode the tower is set to', () => {
    const g = game();
    const b = eye(g, DOOM_GAZE, 4, 4);
    b.target = 'nearest';
    const hurt = hero(g, 'paladin', 10, 6);
    hurt.hp = 50;
    const healthy = hero(g, 'squire', 70, 6);
    fire(g, b);
    expect(healthy.hp).toBeLessThan(healthy.maxHp);
    expect(hurt.hp).toBe(50);
  });

  it('leaves the other specialisation and the plain Eye bound to their range', () => {
    for (const branch of [-1, 1]) {
      const g = game();
      const b = eye(g, branch, 4, 4);
      const far = hero(g, 'paladin', 74, 10);
      fire(g, b);
      expect(far.hp).toBe(far.maxHp);
    }
  });
});

describe('Abyssal Eye reveal', () => {
  it('reveals heroes within its range at every level once Hardened, and none beyond', () => {
    for (const branch of [-1, DOOM_GAZE, 1]) {
      const g = game();
      const b = eye(g, branch, 4, 4);
      const near = hero(g, 'scout', 20, 6);
      const far = hero(g, 'scout', 74, 6);
      expect(g.distanceTo(near, b)).toBeLessThanOrEqual(g.towerRange(b));
      expect(revealed(g, near), 'not before Hardened').toBe(false);
      b.xp = CONFIG.towerRankXp[CONFIG.traitRank - 1];
      expect(revealed(g, near)).toBe(true);
      expect(revealed(g, far)).toBe(false);
    }
  });

  it('reveals nothing while unbuilt', () => {
    const g = game();
    const b = g.addBuilding('eye', 4, 4, false);
    b.xp = CONFIG.towerRankXp[CONFIG.traitRank - 1];
    expect(revealed(g, hero(g, 'scout', 10, 6))).toBe(false);
  });
});

describe('Raise Dead', () => {
  function slay(g: Game, u: Unit, marked = true): Unit | undefined {
    if (marked) applyStatus(u, 'mark', 4);
    const before = new Set(g.units.map((o) => o.id));
    g.damage(u, 1e6);
    return g.units.find((o) => !before.has(o.id) && o.kind === 'skeleton');
  }

  it('raises a Marked hero that dies as a keeper skeleton where it fell', () => {
    const g = game();
    const u = hero(g, 'knight', 30, 8);
    const s = slay(g, u);
    expect(s).toBeDefined();
    expect(s!.faction).toBe('keeper');
    expect(g.tileOf(s!)).toBe(g.tileOf(u));
  });

  it('gives it half the hero’s max HP and damage', () => {
    const g = game();
    const u = hero(g, 'knight', 30, 8);
    u.maxHp = 1280;
    const damage = g.damageOf(u);
    const s = slay(g, u)!;
    expect(s.maxHp).toBe(640);
    expect(s.hp).toBe(640);
    expect(g.damageOf(s)).toBe(damage / 2);
  });

  it('takes no population and no upkeep', () => {
    const g = game();
    const pop = g.popUsed();
    const upkeep = g.upkeep();
    slay(g, hero(g, 'knight', 30, 8));
    expect(g.popUsed()).toBe(pop);
    expect(g.upkeep()).toBe(upkeep);
  });

  it('crumbles after 15 s', () => {
    const g = game();
    const s = slay(g, hero(g, 'knight', 70, 8))!;
    s.rootTimer = 999;
    run(g, CONFIG.raiseDeadTime - 0.1);
    expect(s.dead).toBe(false);
    run(g, 0.2);
    expect(s.dead).toBe(true);
    expect(g.units).not.toContain(s);
    expect(CONFIG.raiseDeadTime).toBe(15);
  });

  it('does not raise a hero that was not Marked', () => {
    const g = game();
    expect(slay(g, hero(g, 'knight', 30, 8), false)).toBeUndefined();
  });

  it('does not raise a hero that dies within 7 tiles of a living Priest', () => {
    const g = game();
    hero(g, 'priest', 30, 11);
    expect(slay(g, hero(g, 'knight', 30, 4))).toBeUndefined();
    expect(CONFIG.raiseDeadPriestRange).toBe(7);
  });

  it('raises it when the Priest is further than 7 tiles away', () => {
    const g = game();
    hero(g, 'priest', 30, 12);
    expect(slay(g, hero(g, 'knight', 30, 4))).toBeDefined();
  });

  it('raises it when the Priest close by is dead', () => {
    const g = game();
    const priest = hero(g, 'priest', 32, 8);
    g.damage(priest, 1e6);
    expect(slay(g, hero(g, 'knight', 30, 8))).toBeDefined();
  });
});
