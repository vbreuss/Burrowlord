import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { RESOURCES, type Cost } from '../src/sim/types';
import { RANGE_COLORS, rangeMarks, tryMove } from '../src/ui/tools';
import { makeGame, RICH, run, runUntil } from './helpers';

const MAP = [
  '################',
  '#Hccccccccccccr#',
  '#cccccccccccccr#',
  '#cccccccccccccr#',
  '#cccccccccccccr#',
  '#cccccccccccccr#',
  '################',
];

const game = () => makeGame(MAP, { resources: RICH, heroAI: false });
const none = { placing: null, moving: null, tile: -1, hovered: null, selected: null };
/** Bone Towers draw 2 power each, so five of them double what the Heart supplies. */
const overload = (g: Game) => {
  for (let k = 0; k < 5; k++) g.addBuilding('bonetower', 5 + k, 5, true);
};

describe('magma power', () => {
  it('is supplied by the Heart and Magma Wells and drawn by finished buildings only', () => {
    const g = game();
    expect(g.powerSupply()).toBe(BUILDINGS.heart.power);
    expect(g.powerDraw()).toBe(0);
    g.addBuilding('farm', 5, 1, true);
    g.addBuilding('warpit', 7, 1, false);
    expect(g.powerDraw()).toBe(BUILDINGS.farm.draw);
    g.addBuilding('well', 11, 1, true);
    expect(g.powerSupply()).toBe(BUILDINGS.heart.power! + BUILDINGS.well.power!);
  });

  it('slows every power-hungry building in proportion to the shortage, but not the Heart', () => {
    const g = game();
    const pit = g.addBuilding('warpit', 5, 1, true);
    overload(g);
    expect(g.powerFactor()).toBeCloseTo(BUILDINGS.heart.power! / (BUILDINGS.warpit.draw! + 5 * BUILDINGS.bonetower.draw!));
    const factor = g.powerFactor();
    g.queueUnit(pit.id, 'gnasher');
    g.queueUnit(g.heart.id, 'digling');
    const digling = runUntil(g, () => g.units.some((u) => u.kind === 'digling'), 30)!;
    const gnasher = digling + runUntil(g, () => g.units.some((u) => u.kind === 'gnasher'), 60)!;
    expect(digling).toBeCloseTo(UNIT_STATS.digling.trainTime, 0);
    expect(gnasher).toBeCloseTo(UNIT_STATS.gnasher.trainTime / factor, 0);
  });

  it('runs at full speed again once a Magma Well is built', () => {
    const g = game();
    overload(g);
    expect(g.powerFactor()).toBeLessThan(1);
    g.addBuilding('well', 11, 1, true);
    expect(g.powerFactor()).toBe(1);
  });
});

describe('moving buildings', () => {
  it('is free and turns the building into a site that Diglings rebuild at the new spot, keeping its upgrade', () => {
    const g = game();
    const burrow = g.addBuilding('burrow', 5, 1, true);
    burrow.level = 2;
    const before = { ...g.resources };
    const cap = g.popCap();
    expect(tryMove(g, burrow, g.grid.idx(9, 3))).toBe(true);
    expect(RESOURCES.every((r) => g.resources[r] === before[r])).toBe(true);
    expect([burrow.x, burrow.y, burrow.built, burrow.level]).toEqual([9, 3, false, 2]);
    expect(g.buildingAt(g.grid.idx(5, 1))).toBeUndefined();
    expect(g.buildingAt(g.grid.idx(10, 4))).toBe(burrow);
    expect(g.popCap()).toBe(cap - BUILDINGS.burrow.pop! - BUILDINGS.burrow.upgrade!.pop!);

    g.spawnUnit('digling', g.grid.idx(5, 4));
    expect(runUntil(g, () => burrow.built, 60)).not.toBeNull();
    expect(g.popCap()).toBe(cap);
  });

  it('may overlap its own spot, but needs free claimed ground and never moves the Heart', () => {
    const g = game();
    const burrow = g.addBuilding('burrow', 5, 1, true);
    expect(g.moveBuilding(burrow.id, 6, 1)).toBe(true);
    expect(g.moveBuilding(burrow.id, 13, 1)).toBe(false);
    expect(g.moveBuilding(g.heart.id, 8, 3)).toBe(false);
    g.addBuilding('farm', 9, 1, true);
    expect(g.moveBuilding(burrow.id, 8, 1)).toBe(false);
  });

  it('lets the garrison out and pauses the queue until rebuilt', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 5, 1, true);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(6, 1));
    g.enterTower(gnasher, tower);
    g.techs.add('era2');
    expect(g.queueUpgrade(tower.id)).toBe(true);
    g.moveBuilding(tower.id, 9, 3);
    expect(tower.garrison).toEqual([]);
    expect(g.units).toContain(gnasher);
    run(g, BUILDINGS.bonetower.upgrade!.time + 1);
    expect(tower.level).toBe(1);
    expect(tower.queue).toHaveLength(1);
  });
});

describe('Burrow upgrade', () => {
  it('adds housing, HP, healing reach and healing speed', () => {
    const g = game();
    const burrow = g.addBuilding('burrow', 5, 1, true);
    const up = BUILDINGS.burrow.upgrade!;
    const cap = g.popCap();
    const justOutside = { x: 5, y: 2 + CONFIG.regenRadius + 0.5 };
    expect(g.healPower(justOutside)).toBe(0);
    expect(g.queueUpgrade(burrow.id)).toBe(true);
    run(g, up.time + 0.5);
    expect(burrow.level).toBe(2);
    expect(g.popCap()).toBe(cap + up.pop!);
    expect(burrow.maxHp).toBe(BUILDINGS.burrow.hp * CONFIG.upgradeHpMul);
    expect(g.healRadius(burrow)).toBe(CONFIG.regenRadius + up.healRadius!);
    expect(g.healPower(justOutside)).toBeCloseTo(up.healMul!);
  });

  it('houses creatures a bit more cheaply as extra Burrows than as an upgrade', () => {
    const total = (c: Cost) => Object.values(c).reduce((s, v) => s + (v ?? 0), 0);
    const def = BUILDINGS.burrow;
    const perPopBuilding = total(def.cost) / def.pop!;
    const perPopUpgraded = (total(def.cost) + total(def.upgrade!.cost)) / (def.pop! + def.upgrade!.pop!);
    expect(perPopUpgraded).toBeGreaterThan(perPopBuilding);
    expect(perPopUpgraded).toBeLessThan(perPopBuilding * 1.6);
  });
});

describe('range display', () => {
  it('shows how far a Burrow heals while placing it, and with its upgrade once selected', () => {
    const g = game();
    expect(rangeMarks(g, { ...none, placing: 'burrow', tile: g.grid.idx(5, 1) })).toEqual([{ x: 5.5, y: 1.5, r: CONFIG.regenRadius + 0.5, color: RANGE_COLORS.heal }]);
    const burrow = g.addBuilding('burrow', 5, 1, true);
    burrow.level = 2;
    expect(rangeMarks(g, { ...none, selected: burrow })).toEqual([{ x: 5.5, y: 1.5, r: g.healRadius(burrow) + 0.5, color: RANGE_COLORS.heal }]);
  });

  it('shows a building being moved at the pointer, with its current bonuses, instead of where it stands', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 5, 1, true);
    tower.level = 2;
    const marks = rangeMarks(g, { ...none, placing: 'bonetower', moving: tower, tile: g.grid.idx(9, 3), selected: tower });
    expect(marks).toEqual([{ x: 9, y: 3, r: g.towerRange(tower), color: RANGE_COLORS.keeper }]);
  });
});
