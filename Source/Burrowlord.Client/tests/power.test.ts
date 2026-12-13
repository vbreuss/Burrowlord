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
  const a = g.addBuilding('relay', 20, 2, true);
  const b = g.addBuilding('relay', 20, 10, true);
  const c = g.addBuilding('relay', 34, 6, true);
  const farm = g.addBuilding('farm', 38, 4, true);
  const line = (x: { id: number }, y: { id: number }) => g.links.find((l) => (l.a === x.id && l.b === y.id) || (l.a === y.id && l.b === x.id));
  return { a, b, c, farm, line };
}

describe('power grid', () => {
  it('lets you build only where the Heart or a connected relay reaches; relays may go wherever they can link', () => {
    const g = hall();
    expect(g.placementProblem('burrow', 16, 4)).toBeNull();
    expect(g.placementProblem('burrow', 28, 4)).toMatch(/power/);
    expect(g.placementProblem('relay', 24, 6)).toBeNull();
    expect(g.placementProblem('relay', 28, 6)).toMatch(/power/);
    g.addBuilding('relay', 24, 6, true);
    expect(g.placementProblem('burrow', 28, 4)).toBeNull();
  });

  it('reaches further from the Heart with every era', () => {
    const g = hall();
    expect(g.heartPowerRadius()).toBe(CONFIG.heartPowerRadius);
    expect(g.placementProblem('burrow', 20, 4)).toMatch(/power/);
    g.techs.add('era2');
    expect(g.heartPowerRadius()).toBe(CONFIG.heartPowerRadius + CONFIG.heartPowerPerEra);
    expect(g.placementProblem('burrow', 20, 4)).toBeNull();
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
    const store = g.addBuilding('storage', 36, 8, true);
    const burrow = g.addBuilding('burrow', 30, 8, true);
    const cap = g.popCap();
    g.damageLink(line(c, a)!, 1e6);
    g.damageLink(line(c, b)!, 1e6);
    expect(g.popCap()).toBe(cap - BUILDINGS.burrow.pop!);
    expect(g.queueUpgrade(burrow.id)).toBe(false);
    run(g, 10);
    expect(store.hp).toBeCloseTo(store.maxHp * (1 - CONFIG.unpoweredDecay * 10), 0);
    expect(burrow.hp).toBeLessThan(burrow.maxHp);
    run(g, 1 / CONFIG.unpoweredDecay);
    expect(g.buildings).not.toContain(store);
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
    const relay = g.addBuilding('relay', 24, 6, true);
    const l = g.links[0];
    const aggro = CONFIG.heroAggroRange;
    CONFIG.heroAggroRange = 2;
    try {
      const hero = g.spawnUnit('squire', g.grid.idx(14, 6));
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

  it('never has archers hack at power lines behind rock, where neither they nor the towers can see each other', () => {
    const g = makeGame(['################', '#Hccccccccccccc#', ...Array.from({ length: 3 }, () => '#cccccccccccccc#'), '################', '#..............#', '################'], { resources: RICH, heroAI: false });
    g.addBuilding('relay', 24, 2, true);
    const l = g.links[0];
    const archer = g.spawnUnit('archer', g.grid.idx(14, 12));
    archer.stance = 'aggressive';
    run(g, 3);
    expect(l.hp).toBe(l.maxHp);
  });

  it('does not let towers without power reinforce their neighbours', () => {
    const g = hall();
    const near = g.addBuilding('bonetower', 18, 6, true);
    const far = g.addBuilding('bonetower', 24, 6, true);
    run(g, 0.1);
    expect(g.isPowered(near)).toBe(true);
    expect(g.isPowered(far)).toBe(false);
    expect(g.towerLinks(near)).toHaveLength(0);
  });
});

describe('moving buildings', () => {
  it('charges a share of its base cost and turns the building into a site that Diglings rebuild at the new spot, keeping its upgrade', () => {
    const g = game();
    const burrow = g.addBuilding('burrow', 10, 2, true);
    burrow.level = 2;
    const before = { ...g.resources };
    const cap = g.popCap();
    expect(tryMove(g, burrow, g.grid.idx(16, 7))).toBe(true);
    expect(before.stone - g.resources.stone, 'a quarter of the 60 stone base cost; the upgrade adds nothing').toBe(15);
    expect(RESOURCES.filter((r) => r !== 'stone').every((r) => g.resources[r] === before[r])).toBe(true);
    expect([burrow.x, burrow.y, burrow.built, burrow.level]).toEqual([15, 6, false, 2]);
    expect(g.buildingAt(g.grid.idx(10, 2))).toBeUndefined();
    expect(g.buildingAt(g.grid.idx(18, 8))).toBe(burrow);
    expect(g.popCap()).toBe(cap - BUILDINGS.burrow.pop! - BUILDINGS.burrow.upgrades![0].pop!);

    g.spawnUnit('digling', g.grid.idx(10, 8));
    expect(runUntil(g, () => burrow.built, 60)).not.toBeNull();
    expect(g.popCap()).toBe(cap);
  });

  it('is rebuilt only to the health it had, so moving never repairs it', () => {
    const g = game();
    const burrow = g.addBuilding('burrow', 10, 2, true);
    burrow.hp = burrow.maxHp / 2;
    expect(tryMove(g, burrow, g.grid.idx(16, 7))).toBe(true);
    g.spawnUnit('digling', g.grid.idx(10, 8));
    expect(runUntil(g, () => burrow.built, 60)).not.toBeNull();
    expect(burrow.hp).toBeCloseTo(burrow.maxHp / 2, 0);
  });

  it('may overlap its own spot, but needs free open floor and never moves the Heart', () => {
    const g = game();
    const burrow = g.addBuilding('burrow', 10, 2, true);
    expect(g.moveBuilding(burrow.id, 12, 2)).toBe(true);
    expect(g.moveBuilding(burrow.id, 26, 2)).toBe(false);
    expect(g.moveBuilding(g.heart.id, 16, 6)).toBe(false);
    g.addBuilding('farm', 18, 2, true);
    expect(g.moveBuilding(burrow.id, 16, 2)).toBe(false);
  });

  it('lets the garrison out and pauses the upgrade until rebuilt', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 10, 2, true);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(12, 2));
    g.enterTower(gnasher, tower);
    g.techs.add('era2');
    expect(g.queueUpgrade(tower.id)).toBe(true);
    g.moveBuilding(tower.id, 18, 6);
    expect(tower.garrison).toEqual([]);
    expect(g.units).toContain(gnasher);
    run(g, BUILDINGS.bonetower.upgrades![0].time + 1);
    expect(tower.level).toBe(1);
    expect(tower.levelUp).toMatchObject({ type: 'upgrade' });
  });
});

describe('Burrow upgrade', () => {
  it('adds housing, HP, healing reach and healing speed', () => {
    const g = hall();
    g.addBuilding('relay', 24, 6, true);
    const burrow = g.addBuilding('burrow', 28, 2, true);
    const up = BUILDINGS.burrow.upgrades![0];
    const cap = g.popCap();
    const justOutside = { x: 31 + CONFIG.regenRadius + 1, y: 3 };
    expect(g.healPower(justOutside)).toBe(0);
    expect(g.queueUpgrade(burrow.id)).toBe(true);
    run(g, up.time + 0.5);
    expect(burrow.level).toBe(2);
    expect(g.popCap()).toBe(cap + up.pop!);
    expect(burrow.maxHp).toBe(BUILDINGS.burrow.hp * CONFIG.upgradeHpMul);
    expect(g.healRadius(burrow)).toBe(CONFIG.regenRadius + up.healRadius!);
    expect(g.healPower(justOutside)).toBeCloseTo(up.healMul!);
  });

  it('deepens three times to level 4, one step per era, each adding housing, stronger healing and more gold', () => {
    const g = hall();
    g.addBuilding('relay', 24, 6, true);
    const burrow = g.addBuilding('burrow', 28, 2, true);
    const ups = BUILDINGS.burrow.upgrades!;
    const cap = g.popCap();
    expect(ups.map((u) => u.era)).toEqual([1, 2, 3]);
    let gold = g.goldIncome();
    for (const [i, up] of ups.entries()) {
      if (up.era > 1) {
        expect(g.queueUpgrade(burrow.id), `step ${i + 1} waits for era ${up.era}`).toBe(false);
        g.techs.add(`era${up.era}` as 'era2' | 'era3');
      }
      expect(g.queueUpgrade(burrow.id)).toBe(true);
      run(g, up.time + 0.5);
      expect(burrow.level).toBe(i + 2);
      expect(g.healRadius(burrow)).toBe(CONFIG.regenRadius + up.healRadius!);
      expect(g.goldIncome()).toBeGreaterThan(gold);
      gold = g.goldIncome();
    }
    expect(burrow.level).toBe(4);
    expect(g.burrowGold(burrow)).toBeCloseTo(CONFIG.burrowGold * ups.at(-1)!.goldMul!);
    expect(g.popCap()).toBe(cap + ups.reduce((s, u) => s + u.pop!, 0));
    expect(g.nextUpgrade(burrow)).toBeUndefined();
    expect(g.queueUpgrade(burrow.id)).toBe(false);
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
    g.addBuilding('relay', 24, 6, true);
    expect(powered(rangeMarks(g, none))).toEqual([]);
    expect(powered(rangeMarks(g, { ...none, placing: 'burrow', tile: g.grid.idx(10, 2) })).map((m) => m.r)).toEqual([CONFIG.heartPowerRadius, BUILDINGS.relay.relay!.supply]);
    expect(powered(rangeMarks(g, { ...none, selected: g.heart }))).toMatchObject([{ x: 4.5, y: 4.5, r: CONFIG.heartPowerRadius, color: RANGE_COLORS.power }]);
  });

  it('shows how far a Burrow heals while placing it, and with its upgrade once selected', () => {
    const g = game();
    expect(other(rangeMarks(g, { ...none, placing: 'burrow', tile: g.grid.idx(11, 3) }))).toEqual([{ x: 11.5, y: 3.5, r: CONFIG.regenRadius + 1.5, color: RANGE_COLORS.heal }]);
    const burrow = g.addBuilding('burrow', 10, 2, true);
    burrow.level = 2;
    expect(rangeMarks(g, { ...none, selected: burrow })).toEqual([{ x: 11.5, y: 3.5, r: g.healRadius(burrow) + 1.5, color: RANGE_COLORS.heal }]);
  });

  it('shows a building being moved at the pointer, with its current bonuses, instead of where it stands', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 10, 2, true);
    tower.level = 2;
    const marks = rangeMarks(g, { ...none, placing: 'bonetower', moving: tower, tile: g.grid.idx(18, 6), selected: tower });
    expect(other(marks)).toEqual([{ x: 18.5, y: 6.5, r: g.towerRange(tower) + 0.5, color: RANGE_COLORS.keeper }]);
  });
});
