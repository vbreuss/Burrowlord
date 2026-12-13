import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { towerCounters } from '../src/sim/counters';
import { BUILDINGS, CONFIG, RELICS, STATUSES, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus, hasStatus } from '../src/sim/status';
import type { Building, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run, runUntil } from './helpers';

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

const hero = (g: Game, x: number, y = 8, kind: UnitKind = 'knight'): Unit => g.spawnUnit(kind, g.grid.idx(x, y));
const acid = (u: Unit, n: number) => {
  for (let k = 0; k < n; k++) applyStatus(u, 'acid', Infinity, 1);
};

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

function branch(g: Game, kind: 'bonetower' | 'mortar', which: number, x = 8, y = 6): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.level = 3;
  b.branch = which;
  return b;
}

const unmanned = (kind: 'bonetower' | 'mortar', which: number) => BUILDINGS[kind].branches![which].attack.damage! * CONFIG.unmannedDamageMul;

describe('acid', () => {
  it('eats 1 armour per application for good, at most 5 in total and never below 0', () => {
    const g = game();
    const knight = hero(g, 20);
    const squire = hero(g, 24, 8, 'squire');
    acid(knight, 3);
    expect(g.armorOf(knight)).toBe(UNIT_STATS.knight.armor - 3);
    acid(knight, 4);
    expect(g.armorOf(knight), 'seven applications only take the capped 5').toBe(UNIT_STATS.knight.armor - 5);
    expect(g.armorLost(knight)).toBe(5);
    acid(squire, 3);
    expect(g.armorOf(squire), 'armour never drops below 0').toBe(0);
    expect(g.armorLost(squire), 'the marker shows only the armour the hero actually had').toBe(UNIT_STATS.squire.armor);
    run(g, 30);
    expect(g.armorOf(knight), 'acid never wears off').toBe(UNIT_STATS.knight.armor - 5);
    expect(STATUSES.acid).toEqual({ stacking: 'permanent', cap: 5 });
  });

  it('lowers the armour every later tower, crew and trap hit meets', () => {
    const g = game();
    const bone = g.addBuilding('bonetower', 28, 12, true);
    const crewed = g.addBuilding('bonetower', 12, 10, true);
    expect(g.towerLinks(bone), 'too far apart to reinforce each other').toHaveLength(0);
    for (const k of [0, 1, 2]) g.enterTower(g.spawnUnit('gnasher', g.grid.idx(4, 4 + k)), crewed);
    const knight = hero(g, 20);
    const crewShare = (armor: number) => 3 * (Math.max(1, UNIT_STATS.gnasher.damage - armor) / UNIT_STATS.gnasher.cooldown) * BUILDINGS.bonetower.attack!.cooldown * CONFIG.garrisonDamageShare;
    const tower = (armor: number) => Math.max(1, BUILDINGS.bonetower.attack!.damage * CONFIG.unmannedDamageMul - armor);
    const crew = (armor: number) => Math.max(1, BUILDINGS.bonetower.attack!.damage - armor) + crewShare(armor);
    expect(g.towerDamage(bone, true, knight)).toBeCloseTo(tower(7));
    expect(g.towerDamage(crewed, true, knight)).toBeCloseTo(crew(7));
    acid(knight, 4);
    expect(g.towerDamage(bone, true, knight), 'the tower’s own shot meets 4 less armour').toBeCloseTo(tower(3));
    expect(g.towerDamage(crewed, true, knight), 'each crew hit meets 4 less armour as well').toBeCloseTo(crew(3));

    const spikes = g.addBuilding('spikes', 12, 2, true);
    const trapped = hero(g, 12, 2);
    acid(trapped, 4);
    g.step(0.05);
    expect(spikes.revealed).toBe(true);
    expect(trapped.maxHp - trapped.hp, 'the spikes meet 4 less armour').toBeCloseTo(BUILDINGS.spikes.trap!.damage - (UNIT_STATS.knight.armor - 4));
  });

  it('works alongside the Piercer Fang, which ignores up to 5 of the armour acid left', () => {
    const g = game();
    const bone = g.addBuilding('bonetower', 12, 6, true);
    bone.relic = 'piercer';
    const knight = hero(g, 20);
    const raw = BUILDINGS.bonetower.attack!.damage * CONFIG.unmannedDamageMul;
    expect(g.towerDamage(bone, true, knight), 'the fang alone leaves 2 of 7').toBeCloseTo(raw - (UNIT_STATS.knight.armor - RELICS.piercer.armor));
    acid(knight, 2);
    expect(g.towerDamage(bone, true, knight), 'acid takes the last 2 the fang could not').toBeCloseTo(raw);
  });
});

describe('Marrow Sniper', () => {
  it('puts 2 acid on every hero it hits, so its next shot meets 2 less armour', () => {
    const g = game();
    const sniper = branch(g, 'bonetower', 0);
    const knight = hero(g, 24);
    fire(g, sniper);
    expect(g.armorLost(knight)).toBe(2);
    expect(knight.maxHp - knight.hp, 'the shot that brings the acid still meets the full armour').toBeCloseTo(unmanned('bonetower', 0) - UNIT_STATS.knight.armor);
    const before = knight.hp;
    fire(g, sniper);
    expect(g.armorLost(knight)).toBe(4);
    expect(before - knight.hp).toBeCloseTo(unmanned('bonetower', 0) - (UNIT_STATS.knight.armor - 2));
  });
});

describe('Boulder Thrower', () => {
  it('puts 1 acid on every hero its boulder hits and stuns siege heroes for 1 s', () => {
    const g = game();
    const boulder = branch(g, 'mortar', 1);
    const ram = hero(g, 22, 8, 'ram');
    const knight = hero(g, 23, 9);
    fire(g, boulder);
    expect(g.armorLost(ram), 'the main target').toBe(1);
    expect(g.armorLost(knight), 'heroes caught in the splash too').toBe(1);
    expect(hasStatus(ram, 'stun')).toBe(true);
    expect(ram.statuses.stun!.time).toBe(BUILDINGS.mortar.branches![1].attack.siegeStun);
    expect(hasStatus(knight, 'stun'), 'only siege heroes are stunned').toBe(false);
  });

  it('leaves the other mortar branch without acid or stun', () => {
    const g = game();
    const plague = branch(g, 'mortar', 0);
    const ram = hero(g, 22, 8, 'ram');
    fire(g, plague);
    expect(g.armorLost(ram)).toBe(0);
    expect(hasStatus(ram, 'stun')).toBe(false);
  });

  it('shows the Sniper as strong against armour and the Boulder Thrower against armour and siege', () => {
    const attack = (kind: 'bonetower' | 'mortar', which: number) => ({ ...BUILDINGS[kind].attack!, ...BUILDINGS[kind].branches![which].attack });
    expect(towerCounters(attack('bonetower', 0)).strong).toEqual(['armored']);
    expect(towerCounters(attack('mortar', 1)).strong).toEqual(['armored', 'groups', 'siege']);
  });
});

describe('Pitfall', () => {
  const pit = BUILDINGS.pitfall.trap!.pit!;

  it('ignores heroes below 300 max HP and stays hidden', () => {
    const g = game();
    const trap = g.addBuilding('pitfall', 12, 8, true);
    const squire = hero(g, 12, 8, 'squire');
    squire.maxHp = squire.hp = pit.minMaxHp - 1;
    g.step(0.05);
    expect(squire.hp).toBe(pit.minMaxHp - 1);
    expect(hasStatus(squire, 'root')).toBe(false);
    expect(trap.revealed).toBeFalsy();
    expect(trap.sprung).toBeFalsy();
  });

  it('swallows a hero of at least 300 max HP: rooted 4 s, 15 % of its max HP gone, and then it is spent', () => {
    const g = game();
    const trap = g.addBuilding('pitfall', 12, 8, true);
    trap.hp = 1e6;
    const squire = hero(g, 12, 8, 'squire');
    squire.maxHp = squire.hp = pit.minMaxHp;
    g.step(0.05);
    expect(squire.rootTimer, 'exactly 300 max HP is enough').toBeCloseTo(pit.root - 0.05);
    expect(squire.hp).toBeCloseTo(pit.minMaxHp * (1 - pit.hpShare));
    expect(trap.sprung).toBe(true);
    expect(trap.revealed).toBe(true);

    const ram = hero(g, 12, 8, 'ram');
    run(g, 5);
    expect(ram.hp, 'a sprung pit does nothing until it is dug out again').toBe(ram.maxHp);
    expect(hasStatus(ram, 'root')).toBe(false);
  });

  it('takes the 15 % past armour', () => {
    const g = game();
    g.addBuilding('pitfall', 12, 8, true);
    const ram = hero(g, 12, 8, 'ram');
    g.step(0.05);
    expect(ram.maxHp - ram.hp, 'armour 6 soaks none of it').toBeCloseTo(ram.maxHp * pit.hpShare);
  });

  it('is dug out again by a Digling once no hero is near, and then swallows the next one', () => {
    const g = game();
    const trap = g.addBuilding('pitfall', 12, 8, true);
    trap.hp = 1e6;
    const first = hero(g, 12, 8, 'ram');
    g.step(0.05);
    expect(trap.sprung).toBe(true);
    const digling = g.spawnUnit('digling', g.grid.idx(26, 14));
    run(g, 2);
    expect(trap.sprung, 'no Digling digs with a hero standing in the pit').toBe(true);

    first.dead = true;
    expect(runUntil(g, () => digling.activity === 'redig', 3)).not.toBeNull();
    expect(runUntil(g, () => !trap.sprung, pit.redig + 10)).not.toBeNull();
    const second = hero(g, 12, 8, 'ram');
    g.step(0.05);
    expect(hasStatus(second, 'root'), 'the re-dug pit is armed again').toBe(true);
    expect(trap.sprung).toBe(true);
  });
});
