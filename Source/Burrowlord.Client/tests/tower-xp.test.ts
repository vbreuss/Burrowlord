import { describe, expect, it } from 'vitest';
import { updateTower, updateTrap } from '../src/sim/ai';
import { BUILDINGS, CONFIG, TECH_EFFECTS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus } from '../src/sim/status';
import type { Building, BuildingKind, TechId, Unit, UnitKind } from '../src/sim/types';
import { t } from '../src/i18n';
import { makeGame, RICH, run, runUntil } from './helpers';

const MAP = [
  '###################',
  '#Hcccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '###################',
];

const ERAS: TechId[] = ['era2', 'era3', 'era4'];

function game(eras = 3): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const tech of ERAS.slice(0, eras)) g.techs.add(tech);
  return g;
}

function tower(g: Game, kind: BuildingKind = 'bonetower', x = 12, y = 6): Building {
  return g.addBuilding(kind, x, y, true);
}

/** A hero held in place with HP to spare, so nothing it takes kills it by accident. */
function hero(g: Game, x = 16, y = 6, kind: UnitKind = 'knight', hp = 1e4): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.hp = u.maxHp = hp;
  applyStatus(u, 'root', 1000);
  return u;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

/** XP that reaches exactly `rank` with the thresholds in CONFIG. */
const xpFor = (rank: number) => (rank === 0 ? 0 : CONFIG.towerRankXp[rank - 1]);

describe('tower XP from damage', () => {
  it('is the damage dealt after armour, divided by the hero’s max HP', () => {
    const g = game();
    const b = tower(g);
    const u = hero(g);
    g.hit(b, u);
    const dealt = u.maxHp - u.hp;
    expect(dealt).toBeGreaterThan(0);
    expect(dealt, 'armour took its share first').toBeLessThan(g.towerDamage(b));
    expect(b.xp).toBeCloseTo(dealt / u.maxHp, 10);
  });

  it('does not count damage beyond the HP the hero had left', () => {
    const g = game();
    const b = tower(g);
    const u = hero(g, 16, 6, 'squire', 150);
    u.hp = 2;
    g.hit(b, u);
    expect(u.dead).toBe(true);
    expect(b.xp).toBeCloseTo(2 / 150, 10);
  });

  it('counts the splash, and the fire the tower sets, for that tower', () => {
    const g = game();
    const magma = tower(g, 'magma', 10, 4);
    const heroes = [hero(g, 16, 6), hero(g, 17, 6)];
    fire(g, magma);
    run(g, CONFIG.burnTime + 1);
    expect(heroes.every((u) => u.hp < u.maxHp - g.towerDamage(magma, false, u)), 'both heroes burnt after the hit').toBe(true);
    const lost = heroes.reduce((s, u) => s + (u.maxHp - u.hp) / u.maxHp, 0);
    expect(magma.xp).toBeCloseTo(lost, 6);
  });

  it('counts the poison the tower laid, tick by tick', () => {
    const g = game();
    g.techs.add('venomBolts');
    const b = tower(g);
    const u = hero(g);
    fire(g, b);
    run(g, 3);
    const lost = u.maxHp - u.hp;
    expect(lost, 'the poison kept biting after the hit').toBeGreaterThan(u.maxHp - 1e4 + g.towerDamage(b, true, u) + 1);
    expect(b.xp).toBeCloseTo(lost / u.maxHp, 6);
  });

  it('is half as much again with Battle Lore', () => {
    const g = game();
    g.techs.add('battleLore');
    const b = tower(g);
    const u = hero(g);
    g.hit(b, u);
    expect(b.xp).toBeCloseTo(((u.maxHp - u.hp) / u.maxHp) * TECH_EFFECTS.battleLore.xpMul, 10);
  });

  it('gives every tower that damaged a champion a bonus when it falls', () => {
    const g = game();
    const [first, last, idle] = [tower(g, 'bonetower', 12, 2), tower(g, 'bonetower', 12, 8), tower(g, 'bonetower', 6, 8)];
    const champion = hero(g, 16, 6, 'knight', 1000);
    champion.champion = 'aldric';
    g.hit(first, champion);
    const firstShare = (1000 - champion.hp) / 1000;
    champion.hp = 1;
    g.hit(last, champion);
    expect(champion.dead).toBe(true);
    expect(first.xp).toBeCloseTo(firstShare + CONFIG.championTowerXp, 10);
    expect(last.xp).toBeCloseTo(1 / 1000 + CONFIG.championTowerXp, 10);
    expect(idle.xp ?? 0).toBe(0);
  });
});

describe('tower XP from statuses', () => {
  it('gives a Gloom Totem its rate for every second its fear holds a hero', () => {
    const g = game();
    const totem = tower(g, 'totem');
    hero(g, 16, 6);
    fire(g, totem);
    run(g, 4);
    expect(totem.xp).toBeCloseTo(BUILDINGS.totem.attack!.fear! * CONFIG.towerStatusXp, 2);
  });

  it('counts a hero once a second for a tower, however many of its statuses hold it', () => {
    const g = game();
    const hush = tower(g, 'totem');
    hush.level = 3;
    hush.branch = 1;
    hero(g, 16, 6);
    fire(g, hush);
    run(g, 4);
    expect(hush.xp, 'silenced in range for 4 s; the fear at the same time adds nothing').toBeCloseTo(4 * CONFIG.towerStatusXp, 2);
  });
});

describe('tower rank', () => {
  it('rises at 5, 15, 35, 70 and 120 XP to Ancient', () => {
    const g = game();
    const b = tower(g);
    const ranks = [0, 4.99, 5, 14.99, 15, 35, 70, 119.99, 120, 1e6].map((xp) => {
      b.xp = xp;
      return g.towerRank(b);
    });
    expect(ranks).toEqual([0, 0, 1, 1, 2, 3, 4, 4, 5, 5]);
    expect(t().towerRanks).toEqual(['Raw', 'Blooded', 'Scarred', 'Hardened', 'Dread', 'Ancient']);
  });

  it('adds 8 % damage a rank', () => {
    const g = game();
    const b = tower(g);
    const base = g.towerAttack(b)!.damage;
    for (const rank of [1, 3, 5]) {
      b.xp = xpFor(rank);
      expect(g.towerAttack(b)!.damage).toBeCloseTo(base * (1 + CONFIG.towerRankDamage * rank));
    }
  });

  it('adds 10 % max HP at ranks 2 and 4, keeping the share of HP left, and announces each rise', () => {
    const g = game();
    const b = tower(g);
    const hp = BUILDINGS.bonetower.hp;
    g.damage(b, hp / 2);
    const maxAt = (rank: number) => {
      g.gainTowerXp(b, xpFor(rank) - (b.xp ?? 0));
      expect(g.towerRank(b)).toBe(rank);
      expect(b.hp / b.maxHp, 'rising never heals or wounds the tower').toBeCloseTo(0.5);
      return b.maxHp / hp;
    };
    expect([1, 2, 3, 4, 5].map(maxAt).map((m) => +m.toFixed(6))).toEqual([1, 1.1, 1.1, 1.2, 1.2]);
    expect(g.messages.at(-1)!.text).toBe(t().log.towerRankUp(t().buildings.bonetower.name, 'Ancient'));
  });

  it('stays at most one above the Core’s era, gathering XP past it, and jumps once the era advances', () => {
    const g = game(1);
    expect(g.era()).toBe(2);
    const b = tower(g);
    g.gainTowerXp(b, xpFor(4) + 5);
    expect(g.towerRank(b), 'era 2 caps the rank at 3').toBe(3);
    expect(b.xp, 'XP keeps adding up past the cap').toBe(xpFor(4) + 5);
    expect(b.maxHp).toBeCloseTo(BUILDINGS.bonetower.hp * 1.1);
    expect(g.queueTech(g.heart.id, 'era3')).toBe(true);
    expect(runUntil(g, () => g.era() === 3, 120)).not.toBeNull();
    expect(g.towerRank(b)).toBe(4);
    expect(b.maxHp, 'the rank it jumped to brings its HP').toBeCloseTo(BUILDINGS.bonetower.hp * 1.2);
    expect(g.messages.some((m) => m.text === t().log.towerRankUp(t().buildings.bonetower.name, 'Dread'))).toBe(true);
  });

  it('caps a tower at rank 2 in the first era', () => {
    const g = game(0);
    const b = tower(g);
    b.xp = 1e6;
    expect(g.towerRank(b)).toBe(2);
  });
});

describe('tower XP and the tower’s fate', () => {
  it('stays with a ruined tower', () => {
    const g = game();
    const b = tower(g);
    b.xp = 40;
    g.damage(b, b.maxHp);
    expect(b.ruined).toBe(true);
    expect(b.xp).toBe(40);
  });

  it('halves when the tower is moved, and the rank it loses takes its HP along', () => {
    const g = game();
    const b = tower(g);
    g.gainTowerXp(b, 80);
    expect(g.towerRank(b)).toBe(4);
    const spot = [...Array(30).keys()].flatMap((y) => [...Array(30).keys()].map((x) => ({ x, y }))).find((p) => (p.x !== b.x || p.y !== b.y) && !g.placementProblem(b.kind, p.x, p.y, b))!;
    expect(g.moveBuilding(b.id, spot.x, spot.y)).toBe(true);
    expect(b.xp).toBe(40);
    expect(g.towerRank(b)).toBe(3);
    expect(b.hpTarget, 'rebuilt to its HP at the lower rank').toBeCloseTo(BUILDINGS.bonetower.hp * 1.1);
  });

  it('is lost with a demolished tower', () => {
    const g = game();
    const b = tower(g);
    b.xp = 40;
    expect(g.demolish(b.id)).toBe(true);
    expect(g.building(b.id)).toBeUndefined();
    expect(tower(g).xp, 'a new tower on the same spot starts raw').toBeUndefined();
  });

  it('is never earned by traps, Ember Shrines or Watch Posts', () => {
    const g = game();
    const spikes = tower(g, 'spikes', 16, 6);
    const u = hero(g, 16, 6);
    updateTrap(g, spikes, 0);
    expect(u.hp).toBeLessThan(u.maxHp);
    expect(spikes.xp).toBeUndefined();
    for (const kind of ['shrine', 'watch'] as const) {
      const b = tower(g, kind, 4, 8);
      g.gainTowerXp(b, 10);
      expect(b.xp).toBeUndefined();
      g.demolish(b.id);
    }
  });
});
