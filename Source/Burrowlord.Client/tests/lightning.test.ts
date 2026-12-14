import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CHAMPIONS, CONFIG, STATUSES, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { accepts, applyStatus, clearStatus, hasStatus, ignite, statusStrength, tickStatuses } from '../src/sim/status';
import type { Building, BuildingKind, Unit } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '##################',
  '#Hcccccccccccccww#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#ccccccccccccccll#',
  '#cccccccccccccckk#',
  '##################',
];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4', 'runecraft'] as const) g.techs.add(t);
  return g;
}

const hero = (g: Game, x: number, y = 10): Unit => g.spawnUnit('squire', g.grid.idx(x, y));

function tower(g: Game, kind: BuildingKind, branch: number, x = 2, y = 10): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.level = 3;
  b.branch = branch;
  return b;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

/** Heroes three tiles apart along a row: a chain reaches each next one, never two ahead. */
const row = (g: Game, count: number): Unit[] => Array.from({ length: count }, (_, k) => hero(g, 6 + 3 * k));
const stunned = (units: Unit[]) => units.map((u) => hasStatus(u, 'stun'));

describe('stun', () => {
  it('stops a hero from moving and attacking', () => {
    const g = game();
    const squire = hero(g, 20, 8);
    squire.stance = 'aggressive';
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(21, 8));
    gnasher.stance = 'guard';
    gnasher.cooldown = 99;
    applyStatus(squire, 'stun', 0.4);
    const x = squire.x;
    run(g, 0.35);
    expect(squire.x, 'stunned in place').toBe(x);
    expect(gnasher.hp, 'stunned heroes do not strike').toBe(gnasher.maxHp);
    run(g, 0.5);
    expect(gnasher.hp < gnasher.maxHp || squire.x !== x, 'acts again once the stun wears off').toBe(true);
  });

  it('stops a priest from healing', () => {
    const g = game();
    const priest = g.spawnUnit('priest', g.grid.idx(20, 8));
    const wounded = hero(g, 22, 8);
    wounded.hp = 50;
    applyStatus(priest, 'stun', 0.4);
    run(g, 0.35);
    expect(wounded.hp, 'no healing while stunned').toBe(50);
  });

  it('stops a champion from casting', () => {
    const g = game();
    const elune = g.spawnUnit('priest', g.grid.idx(10, 12));
    elune.champion = 'elune';
    elune.cooldown = 99;
    elune.abilityTimer = 0.1;
    const near = hero(g, 12, 12);
    near.hp = 10;
    applyStatus(elune, 'stun', 0.4);
    run(g, 0.35);
    expect(near.hp, 'Mending Light waits out the stun').toBe(10);
    run(g, 0.2);
    expect(near.hp).toBeCloseTo(10 + near.maxHp * CHAMPIONS.elune.mendingLight!.heal);
  });

  it('cannot return for 2 s after it wears off', () => {
    expect(STATUSES.stun.immunity).toBe(2);
    const u = hero(game(), 20);
    applyStatus(u, 'stun', 0.4);
    tickStatuses(u, 0.4);
    expect(hasStatus(u, 'stun')).toBe(false);
    applyStatus(u, 'stun', 0.4);
    expect(hasStatus(u, 'stun'), 'immune right after').toBe(false);
    tickStatuses(u, 1.95);
    expect(accepts(u, 'stun'), 'still immune just before the window closes').toBe(false);
    tickStatuses(u, 0.1);
    applyStatus(u, 'stun', 0.4);
    expect(hasStatus(u, 'stun'), 'the window has closed').toBe(true);
  });

  it('a lightning tower cannot stun the same hero again within the immunity window', () => {
    const g = game();
    const siphon = tower(g, 'hextower', 1);
    const [u] = row(g, 1);
    fire(g, siphon);
    tickStatuses(u, 0.4);
    fire(g, siphon);
    expect(hasStatus(u, 'stun')).toBe(false);
    tickStatuses(u, 2);
    fire(g, siphon);
    expect(hasStatus(u, 'stun')).toBe(true);
  });
});

describe('lightning towers', () => {
  it('Storm Siphon hits a little harder than the Soul Siphon and stuns every hero it hits for 0.4 s', () => {
    const g = game();
    const siphon = tower(g, 'hextower', 1);
    expect(BUILDINGS.hextower.branches![1].attack).toMatchObject({ damage: 26, chain: 3, stun: 0.4 });
    const heroes = row(g, 5);
    fire(g, siphon);
    expect(stunned(heroes), 'the target and three jumps').toEqual([true, true, true, true, false]);
    expect(heroes[0].statuses.stun!.time).toBe(0.4);
    expect(heroes[3].statuses.stun!.time).toBe(0.4);
  });

  it('Storm Eye stuns every hero along its five jumps', () => {
    const g = game();
    const eye = tower(g, 'eye', 1);
    const heroes = row(g, 7);
    fire(g, eye);
    expect(stunned(heroes)).toEqual([true, true, true, true, true, true, false]);
  });

  it('Refractor stays a plain chain', () => {
    const g = game();
    const prism = tower(g, 'prism', 0);
    const heroes = row(g, 9);
    heroes.forEach((u) => applyStatus(u, 'wet', 4));
    fire(g, prism);
    const hit = heroes.filter((u) => u.hp < u.maxHp);
    expect(hit, 'Wet adds no jumps to light').toHaveLength(1 + BUILDINGS.prism.branches![0].attack.chain!);
    expect(stunned(hit).some(Boolean)).toBe(false);
  });
});

describe('wet', () => {
  it('lightning stuns a Wet hero twice as long', () => {
    const g = game();
    const siphon = tower(g, 'hextower', 1);
    const [dry, wet] = row(g, 2);
    applyStatus(wet, 'wet', 4);
    fire(g, siphon);
    expect(dry.statuses.stun!.time).toBe(0.4);
    expect(wet.statuses.stun!.time).toBe(0.4 * CONFIG.wetStunMul);
  });

  it('lightning jumps 2 more times from a Wet hero', () => {
    const g = game();
    const siphon = tower(g, 'hextower', 1);
    const heroes = row(g, 8);
    applyStatus(heroes[1], 'wet', 4);
    fire(g, siphon);
    expect(CONFIG.wetExtraJumps).toBe(2);
    expect(stunned(heroes), '3 jumps, plus 2 from the Wet second hero').toEqual([true, true, true, true, true, true, false, false]);
  });

  it('keeps a hero from catching fire until it dries', () => {
    const u = hero(game(), 20);
    applyStatus(u, 'wet', 4);
    ignite(u);
    expect(hasStatus(u, 'fire')).toBe(false);
    tickStatuses(u, 4);
    ignite(u);
    expect(hasStatus(u, 'fire')).toBe(true);
  });

  it('every Wet hero along the chain adds its own jumps', () => {
    const g = game();
    const siphon = tower(g, 'hextower', 1);
    const heroes = row(g, 10);
    applyStatus(heroes[0], 'wet', 4);
    applyStatus(heroes[4], 'wet', 4);
    fire(g, siphon);
    expect(stunned(heroes).filter(Boolean)).toHaveLength(1 + 3 + 2 + 2);
  });
});

describe('geyser', () => {
  it('slows to half speed for 3 s in splash 3 and leaves every hit hero Wet for 4 s', () => {
    const g = game();
    expect(BUILDINGS.geyser.attack).toMatchObject({ slow: 3, slowMul: 0.5, splash: 3, wet: 4 });
    const geyser = g.addBuilding('geyser', 2, 10, true);
    const target = hero(g, 8);
    const splashed = hero(g, 10, 12);
    const outside = hero(g, 12);
    fire(g, geyser);
    for (const u of [target, splashed]) {
      expect(statusStrength(u, 'slow')).toBe(0.5);
      expect(u.statuses.slow!.time).toBe(3);
      expect(u.statuses.wet!.time).toBe(4);
    }
    expect(hasStatus(outside, 'slow') || hasStatus(outside, 'wet'), 'beyond the splash').toBe(false);
  });

  it('reaches 9 tiles at level 1, as far as an archer shoots', () => {
    const g = game();
    const geyser = g.addBuilding('geyser', 2, 10, true);
    expect(g.towerRange(geyser)).toBe(9);
    expect(g.towerRange(geyser)).toBeGreaterThanOrEqual(UNIT_STATS.archer.range);
    const far = hero(g, 3 + 9);
    fire(g, geyser);
    expect(far.hp).toBeLessThan(far.maxHp);
  });
});

describe('whirlpool', () => {
  it('roots everyone in splash 4 for 1.5 s once every 9 s and keeps them slowed in between', () => {
    const g = game();
    const pool = tower(g, 'geyser', 1);
    const attack = g.towerAttack(pool)!;
    expect(attack).toMatchObject({ splash: 4, root: 1.5, rootEvery: 9, slowMul: 0.5 });
    const target = hero(g, 8);
    const near = hero(g, 8, 14);
    const outside = hero(g, 8 + 5);
    const roots: number[] = [];
    for (let time = 0; time < 19; time += 0.05) {
      updateTower(g, pool, 0.05);
      if (hasStatus(target, 'root')) {
        roots.push(Math.round(time * 100) / 100);
        expect(target.statuses.root!.time).toBe(1.5);
        expect(hasStatus(near, 'root'), 'within splash 4').toBe(true);
        expect(hasStatus(outside, 'root'), 'beyond splash 4').toBe(false);
        for (const u of [target, near]) clearStatus(u, 'root');
      }
      expect(statusStrength(target, 'slow'), 'slowed between roots').toBe(0.5);
    }
    expect(roots).toHaveLength(3);
    for (const [k, gap] of roots.slice(1).map((r, k) => r - roots[k]).entries()) {
      expect(gap, `gap ${k}: not before 9 s, and on the first shot after`).toBeGreaterThanOrEqual(9);
      expect(gap).toBeLessThanOrEqual(9 + 2 * 0.05);
    }
  });
});
