import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CHAMPIONS, CONFIG, STATUSES, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus, hasStatus } from '../src/sim/status';
import type { Building, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '##################',
  '#Hccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '##################',
];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4', 'sporecraft'] as const) g.techs.add(t);
  return g;
}

const hero = (g: Game, x: number, y = 8, kind: UnitKind = 'squire'): Unit => g.spawnUnit(kind, g.grid.idx(x, y));
const stacks = (u: Unit) => (hasStatus(u, 'poison') ? u.statuses.poison!.stacks : 0);
const poisonOf = (u: Unit, n: number) => {
  for (let k = 0; k < n; k++) applyStatus(u, 'poison', CONFIG.poisonDuration);
};

function plagueMortar(g: Game): Building {
  const mortar = g.addBuilding('mortar', 8, 6, true);
  mortar.level = 3;
  mortar.branch = 0;
  return mortar;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

describe('poison', () => {
  it('stacks up with every application, renewing the timer, and stops at 5 stacks from all sources together', () => {
    const g = game();
    const mortar = plagueMortar(g);
    mortar.cooldown = 99;
    g.addBuilding('spore', 20, 8, true).hp = 1e6;
    const u = hero(g, 20, 8, 'paladin');
    g.step(0.05);
    expect(stacks(u), 'the Spore Pod adds its stacks').toBe(BUILDINGS.spore.trap!.poison);
    run(g, 2);
    fire(g, mortar);
    expect(stacks(u), 'the mortar adds to the pod’s stacks').toBe(5);
    expect(u.statuses.poison!.time, 'the new stack renews the timer').toBe(CONFIG.poisonDuration);
    fire(g, mortar);
    expect(stacks(u), 'no source pushes past the shared cap').toBe(5);
    expect(STATUSES.poison).toEqual({ stacking: 'stack', maxStacks: 5 });
  });

  it('deals 4 damage a second per stack past armor and ward, then wears off after 6 s without a new stack', () => {
    const g = game();
    const knight = hero(g, 14, 8, 'knight');
    const paladin = hero(g, 14, 12, 'paladin');
    paladin.modifiers = ['warded'];
    for (const u of [knight, paladin]) poisonOf(u, 3);
    const exactStep = 1 / 16;
    run(g, 1, exactStep);
    expect(knight.maxHp - knight.hp, 'armor 7 soaks none of it').toBeCloseTo(3 * CONFIG.poisonDps);
    expect(paladin.maxHp - paladin.hp, 'ward soaks none of it').toBeCloseTo(3 * CONFIG.poisonDps);
    run(g, CONFIG.poisonDuration, exactStep);
    expect(hasStatus(knight, 'poison')).toBe(false);
    expect(knight.maxHp - knight.hp, 'six seconds of three stacks, then nothing').toBeCloseTo(3 * CONFIG.poisonDps * CONFIG.poisonDuration);
  });
});

describe('healing while poisoned', () => {
  const tick = (n: number, seconds: number) => n * CONFIG.poisonDps * seconds;

  it('halves a Priest’s heal', () => {
    const healed = (poisoned: boolean) => {
      const g = game();
      hero(g, 12, 8, 'priest');
      const patient = hero(g, 14, 8);
      patient.hp = 50;
      if (poisoned) poisonOf(patient, 1);
      g.step(0.05);
      return patient.hp - 50;
    };
    const heal = UNIT_STATS.priest.heal!;
    expect(healed(false)).toBe(heal);
    expect(healed(true), 'half the heal, less one tick of poison').toBeCloseTo(heal * CONFIG.poisonHealMul - tick(1, 0.05));
  });

  it('halves Mother Elune’s Mending Light', () => {
    const g = game();
    const elune = hero(g, 14, 8, 'priest');
    elune.champion = 'elune';
    elune.rootTimer = elune.cooldown = 99;
    elune.abilityTimer = 0.01;
    const clean = hero(g, 16, 8);
    const sick = hero(g, 16, 10);
    clean.hp = sick.hp = 10;
    poisonOf(sick, 1);
    g.step(0.05);
    const light = clean.maxHp * CHAMPIONS.elune.mendingLight!.heal;
    expect(clean.hp).toBeCloseTo(10 + light);
    expect(sick.hp).toBeCloseTo(10 + light * CONFIG.poisonHealMul - tick(1, 0.05));
  });

  it('halves Mother Elune’s once-only rally', () => {
    const g = game();
    const elune = hero(g, 14, 8, 'priest');
    elune.champion = 'elune';
    const clean = hero(g, 16, 8);
    const sick = hero(g, 16, 10);
    clean.hp = sick.hp = 10;
    poisonOf(sick, 1);
    g.damage(elune, elune.maxHp * 0.6);
    expect(elune.championSpent).toBe(true);
    expect(clean.hp, 'a clean hero is healed in full').toBe(clean.maxHp);
    expect(sick.hp, 'a poisoned hero gets half of what it was missing').toBe(10 + (sick.maxHp - 10) * CONFIG.poisonHealMul);
  });

  it('halves the healing of a Regenerating wave', () => {
    const g = game();
    const clean = hero(g, 14, 8);
    const sick = hero(g, 14, 10);
    for (const u of [clean, sick]) {
      u.modifiers = ['regenerating'];
      u.hp = u.maxHp / 2;
    }
    poisonOf(sick, 1);
    run(g, 1);
    const regen = clean.maxHp * CONFIG.regeneratingRate;
    expect(clean.hp).toBeCloseTo(clean.maxHp / 2 + regen);
    expect(sick.hp).toBeCloseTo(sick.maxHp / 2 + regen * CONFIG.poisonHealMul - tick(1, 1));
  });

  it('heals in full again once the poison wears off', () => {
    const g = game();
    const u = hero(g, 14, 8);
    poisonOf(u, 1);
    u.hp = 50;
    run(g, CONFIG.poisonDuration + 0.1);
    const hp = u.hp;
    g.heal(u, 20);
    expect(u.hp - hp).toBeCloseTo(20);
  });
});

describe('Plague Mortar', () => {
  it('no longer slows but adds 2 poison stacks to everyone within its splash of 4', () => {
    const g = game();
    const mortar = plagueMortar(g);
    const attack = g.towerAttack(mortar)!;
    expect(attack).toMatchObject({ splash: 4, poison: 2 });
    expect(attack.slow, 'the Curse Spire already slows; the Plague Mortar poisons instead').toBeUndefined();
    const target = hero(g, 20, 8);
    const near = hero(g, 23, 8);
    const far = hero(g, 25, 8);
    fire(g, mortar);
    for (const u of [target, near]) {
      expect(stacks(u), `squire at ${u.x}`).toBe(2);
      expect(hasStatus(u, 'slow'), `squire at ${u.x}`).toBe(false);
      expect(u.hp, 'its shells still hurt').toBeLessThan(u.maxHp);
    }
    expect(stacks(far), 'out of the splash').toBe(0);
  });

  it('keeps its other stats', () => {
    const g = game();
    const mortar = plagueMortar(g);
    const base = BUILDINGS.mortar.attack!;
    expect(g.towerAttack(mortar)).toMatchObject({ damage: base.damage * CONFIG.upgradeDamageMul, range: base.range + CONFIG.upgradeRange, cooldown: base.cooldown, minRange: base.minRange });
  });
});

describe('Spore Pod', () => {
  it('is a trap of the second era costing stone, fungus and iron', () => {
    expect(BUILDINGS.spore).toMatchObject({ era: 2, cost: { stone: 40, fungus: 40, iron: 20 }, trap: { radius: 2.5, rearm: 12, poison: 3 } });
    expect(makeGame(MAP, { resources: RICH, heroAI: false }).placementProblem('spore', 16, 8)).toMatch(/Blaze/);
    expect(game().placementProblem('spore', 16, 8)).toBeNull();
  });

  it('poisons every hero on foot within 2.5 tiles once one steps on it, and gives itself away', () => {
    const g = game();
    const pod = g.addBuilding('spore', 16, 8, true);
    const onIt = hero(g, 16, 8);
    const near = hero(g, 18, 9);
    const far = hero(g, 20, 8);
    const gryphon = hero(g, 17, 9, 'gryphon');
    g.step(0.05);
    expect(stacks(onIt)).toBe(3);
    expect(stacks(near), 'inside the cloud').toBe(3);
    expect(stacks(far), 'outside the cloud').toBe(0);
    expect(stacks(gryphon), 'flyers are above the cloud').toBe(0);
    expect(g.effects.some((e) => e.type === 'hit' && e.target === onIt.id), 'the cloud itself deals no hit').toBe(false);
    expect(pod.revealed).toBe(true);
    expect(g.hostiles('hero').includes(pod)).toBe(true);
  });

  it('is not set off by a flyer alone', () => {
    const g = game();
    const pod = g.addBuilding('spore', 16, 8, true);
    hero(g, 16, 8, 'gryphon');
    g.step(0.05);
    expect(pod.revealed).toBeFalsy();
  });

  it('re-arms after 12 s', () => {
    const g = game();
    const pod = g.addBuilding('spore', 16, 8, true);
    pod.hp = 1e6;
    const u = hero(g, 16, 8, 'paladin');
    g.step(0.05);
    run(g, CONFIG.poisonDuration + 0.5);
    expect(stacks(u), 'the first cloud has worn off').toBe(0);
    run(g, BUILDINGS.spore.trap!.rearm - CONFIG.poisonDuration - 1);
    expect(stacks(u), 'still re-arming').toBe(0);
    run(g, 1);
    expect(stacks(u), 'armed again and set off by the hero still standing on it').toBe(3);
  });
});
