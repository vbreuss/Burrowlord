import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG } from '../src/sim/config';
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

/** A long hall: the Heart in the west, room for a chain of relays to the east. */
const HALL = ['################################', ...Array.from({ length: 5 }, (_, k) => (k === 0 ? '#H' : '#c') + 'c'.repeat(29) + '#'), '################################'];
const hall = () => makeGame(HALL, { resources: RICH, heroAI: false });

/**
 * Relays A and B both link to the Heart and to each other; relay C is too far from the Heart and links to both A and B,
 * so it stays powered when either of its lines is cut. The farm only gets power through C.
 */
function grid(g: Game) {
  const a = g.addBuilding('relay', 10, 1, true);
  const b = g.addBuilding('relay', 10, 5, true);
  const c = g.addBuilding('relay', 17, 3, true);
  const farm = g.addBuilding('farm', 19, 2, true);
  const line = (x: { id: number }, y: { id: number }) => g.links.find((l) => (l.a === x.id && l.b === y.id) || (l.a === y.id && l.b === x.id));
  return { a, b, c, farm, line };
}

describe('power grid', () => {
  it('lets you build only where the Heart or a connected relay reaches; relays may go wherever they can link', () => {
    const g = hall();
    expect(g.placementProblem('burrow', 9, 2)).toBeNull();
    expect(g.placementProblem('burrow', 14, 2)).toMatch(/power/);
    expect(g.placementProblem('relay', 12, 3)).toBeNull();
    expect(g.placementProblem('relay', 14, 3)).toMatch(/power/);
    g.addBuilding('relay', 12, 3, true);
    expect(g.placementProblem('burrow', 14, 2)).toBeNull();
  });

  it('reaches further from the Heart with every era', () => {
    const g = hall();
    expect(g.heartPowerRadius()).toBe(CONFIG.heartPowerRadius);
    expect(g.placementProblem('burrow', 11, 2)).toMatch(/power/);
    g.techs.add('era2');
    expect(g.heartPowerRadius()).toBe(CONFIG.heartPowerRadius + CONFIG.heartPowerPerEra);
    expect(g.placementProblem('burrow', 11, 2)).toBeNull();
  });

  it('links every relay to all relays and the Heart in reach, so a single cut line does not black out a redundant area', () => {
    const g = hall();
    const { a, b, c, farm, line } = grid(g);
    expect(g.links).toHaveLength(5);
    expect(line(c, g.heart)).toBeUndefined();
    expect(g.isPowered(farm)).toBe(true);
    g.damageLink(line(c, a)!, 1e6);
    expect(g.isPowered(farm)).toBe(true);
    g.damageLink(line(c, b)!, 1e6);
    expect(g.isPowered(c)).toBe(false);
    expect(g.isPowered(farm)).toBe(false);
    expect(g.messages.some((m) => m.text.includes('lost power'))).toBe(true);
  });

  it('switches unpowered buildings off: no work, no housing, locked actions, slowly crumbling', () => {
    const g = hall();
    const { a, b, c, line } = grid(g);
    const pit = g.addBuilding('warpit', 18, 4, true);
    const burrow = g.addBuilding('burrow', 15, 4, true);
    const cap = g.popCap();
    g.damageLink(line(c, a)!, 1e6);
    g.damageLink(line(c, b)!, 1e6);
    expect(g.popCap()).toBe(cap - BUILDINGS.burrow.pop!);
    expect(g.queueUnit(pit.id, 'gnasher')).toBe(false);
    run(g, 10);
    expect(pit.hp).toBeCloseTo(pit.maxHp * (1 - CONFIG.unpoweredDecay * 10), 0);
    expect(burrow.hp).toBeLessThan(burrow.maxHp);
    run(g, 1 / CONFIG.unpoweredDecay);
    expect(g.buildings).not.toContain(pit);
  });

  it('works again once power is back', () => {
    const g = hall();
    const { a, b, c, farm, line } = grid(g);
    g.damageLink(line(c, a)!, 1e6);
    g.damageLink(line(c, b)!, 1e6);
    g.repairLink(line(c, b)!, 1);
    expect(g.isPowered(farm)).toBe(true);
  });

  it('has heroes hack at power lines they pass, and Diglings repair them', () => {
    const g = hall();
    const relay = g.addBuilding('relay', 12, 3, true);
    const l = g.links[0];
    const aggro = CONFIG.heroAggroRange;
    CONFIG.heroAggroRange = 1;
    try {
      const hero = g.spawnUnit('squire', g.grid.idx(7, 3));
      hero.stance = 'aggressive';
      run(g, 3);
      expect(l.hp).toBeLessThan(l.maxHp);
      hero.dead = true;
    } finally {
      CONFIG.heroAggroRange = aggro;
    }
    g.damageLink(l, 1e6);
    g.spawnUnit('digling', g.tilesAround(relay)[0]);
    expect(runUntil(g, () => l.hp >= l.maxHp, CONFIG.linkRepairTime + 5)).not.toBeNull();
  });

  it('does not let towers without power reinforce their neighbours', () => {
    const g = hall();
    const near = g.addBuilding('bonetower', 9, 3, true);
    const far = g.addBuilding('bonetower', 12, 3, true);
    run(g, 0.1);
    expect(g.isPowered(near)).toBe(true);
    expect(g.isPowered(far)).toBe(false);
    expect(g.towerLinks(near)).toHaveLength(0);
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
    expect(g.popCap()).toBe(cap - BUILDINGS.burrow.pop! - BUILDINGS.burrow.upgrades![0].pop!);

    g.spawnUnit('digling', g.grid.idx(5, 4));
    expect(runUntil(g, () => burrow.built, 60)).not.toBeNull();
    expect(g.popCap()).toBe(cap);
  });

  it('is rebuilt only to the health it had, so moving never repairs it', () => {
    const g = game();
    const burrow = g.addBuilding('burrow', 5, 1, true);
    burrow.hp = burrow.maxHp / 2;
    expect(tryMove(g, burrow, g.grid.idx(9, 3))).toBe(true);
    g.spawnUnit('digling', g.grid.idx(5, 4));
    expect(runUntil(g, () => burrow.built, 60)).not.toBeNull();
    expect(burrow.hp).toBeCloseTo(burrow.maxHp / 2, 0);
  });

  it('may overlap its own spot, but needs free open floor and never moves the Heart', () => {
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
    run(g, BUILDINGS.bonetower.upgrades![0].time + 1);
    expect(tower.level).toBe(1);
    expect(tower.queue).toHaveLength(1);
  });
});

describe('Burrow upgrade', () => {
  it('adds housing, HP, healing reach and healing speed', () => {
    const g = game();
    const burrow = g.addBuilding('burrow', 5, 1, true);
    const up = BUILDINGS.burrow.upgrades![0];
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
    const perPopUpgraded = (total(def.cost) + total(def.upgrades![0].cost)) / (def.pop! + def.upgrades![0].pop!);
    expect(perPopUpgraded).toBeGreaterThan(perPopBuilding);
    expect(perPopUpgraded).toBeLessThan(perPopBuilding * 1.6);
  });
});

describe('range display', () => {
  const powered = <T extends { color: number }>(marks: T[]) => marks.filter((m) => m.color === RANGE_COLORS.power);
  const other = <T extends { color: number }>(marks: T[]) => marks.filter((m) => m.color !== RANGE_COLORS.power);

  it('shows every powered area while placing, and the Heart reach when it is selected', () => {
    const g = hall();
    g.addBuilding('relay', 12, 3, true);
    expect(powered(rangeMarks(g, none))).toEqual([]);
    expect(powered(rangeMarks(g, { ...none, placing: 'burrow', tile: g.grid.idx(5, 1) })).map((m) => m.r)).toEqual([CONFIG.heartPowerRadius, BUILDINGS.relay.relay!.supply]);
    expect(powered(rangeMarks(g, { ...none, selected: g.heart }))).toMatchObject([{ x: 2, y: 2, r: CONFIG.heartPowerRadius, color: RANGE_COLORS.power }]);
  });

  it('shows how far a Burrow heals while placing it, and with its upgrade once selected', () => {
    const g = game();
    expect(other(rangeMarks(g, { ...none, placing: 'burrow', tile: g.grid.idx(5, 1) }))).toEqual([{ x: 5.5, y: 1.5, r: CONFIG.regenRadius + 0.5, color: RANGE_COLORS.heal }]);
    const burrow = g.addBuilding('burrow', 5, 1, true);
    burrow.level = 2;
    expect(rangeMarks(g, { ...none, selected: burrow })).toEqual([{ x: 5.5, y: 1.5, r: g.healRadius(burrow) + 0.5, color: RANGE_COLORS.heal }]);
  });

  it('shows a building being moved at the pointer, with its current bonuses, instead of where it stands', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 5, 1, true);
    tower.level = 2;
    const marks = rangeMarks(g, { ...none, placing: 'bonetower', moving: tower, tile: g.grid.idx(9, 3), selected: tower });
    expect(other(marks)).toEqual([{ x: 9, y: 3, r: g.towerRange(tower), color: RANGE_COLORS.keeper }]);
  });
});
