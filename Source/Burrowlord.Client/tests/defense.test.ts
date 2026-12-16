import { describe, expect, it } from 'vitest';
import { moveAlongPath } from '../src/sim/ai';
import { BUILDINGS, CONFIG, RELICS, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus, clearStatus, hasStatus } from '../src/sim/status';
import { commandAt, RANGE_COLORS, rangeMarks } from '../src/ui/tools';
import { makeGame, RICH, run, runUntil } from './helpers';

const MAP = [
  '##############',
  '#Hcccccccccc.#',
  '#ccccccccccc.#',
  '#ccccccccccc.#',
  '##############',
];

const game = () => makeGame(MAP, { resources: RICH, heroAI: false });
const tower = (g: Game, x: number, y: number) => g.addBuilding('bonetower', x, y, true);
const base = BUILDINGS.bonetower.attack!;
const unmanned = base.damage * CONFIG.unmannedDamageMul;
/** What one creature adds to each of the tower's shots: its damage per second over the tower's firing interval. */
const crew = (kind: keyof typeof UNIT_STATS) => (UNIT_STATS[kind].damage / UNIT_STATS[kind].cooldown) * base.cooldown * CONFIG.garrisonDamageShare;

describe('Bone Tower', () => {
  it('is available from the first era and shoots heroes in range', () => {
    const g = game();
    expect(g.placementProblem('bonetower', 12, 4)).toBeNull();
    const t = tower(g, 12, 4);
    const hero = g.spawnUnit('squire', g.grid.idx(20, 4));
    run(g, 2);
    expect(hero.hp).toBeLessThan(hero.maxHp);
    expect(g.towerDamage(t), 'in the first era an empty tower fights at full strength').toBe(base.damage);
  });

  it('is weak while empty from the second era on, and fights at full strength, plus its crew, once manned', () => {
    const g = game();
    const t = tower(g, 12, 4);
    expect(g.towerDamage(t), 'the first era needs no crew').toBeCloseTo(base.damage);
    g.techs.add('era2');
    expect(g.era()).toBe(CONFIG.crewNeededFromEra);
    expect(g.towerDamage(t), 'an empty tower fires, but well below its strength').toBeCloseTo(unmanned);
    expect(unmanned).toBeLessThan(base.damage);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(18, 4));
    g.orderGarrison([gnasher.id], t.id);
    run(g, 5);
    expect(t.garrison).toEqual([gnasher]);
    expect(g.towerDamage(t)).toBeCloseTo(base.damage + crew('gnasher'));
    expect(g.towerDamage(t, false), 'splash, chains and extra volleys carry only the tower damage').toBeCloseTo(base.damage);
  });

  it('hits no harder for standing next to towers of its own kind', () => {
    const g = game();
    const a = tower(g, 12, 2);
    tower(g, 16, 2);
    tower(g, 12, 6);
    expect(g.towerDamage(a)).toBeCloseTo(base.damage);
  });

  it('hits harder at a hero another tower holds with a control status, but not one it holds itself or a spell holds', () => {
    const g = game();
    const a = tower(g, 12, 2);
    const other = tower(g, 12, 6);
    const hero = g.spawnUnit('squire', g.grid.idx(20, 2));
    const plain = g.towerDamage(a, true, hero);
    applyStatus(hero, 'slow', 5);
    expect(g.towerDamage(a, true, hero), 'a slow from no tower, as from a spell').toBeCloseTo(plain);
    g.claim(hero, 'slow', a.id);
    expect(g.towerDamage(a, true, hero), 'its own slow').toBeCloseTo(plain);
    g.claim(hero, 'slow', other.id);
    expect(g.towerDamage(a, true, hero)).toBeCloseTo(plain * (1 + CONFIG.comboBonus));
    applyStatus(hero, 'poison', 5);
    g.claim(hero, 'poison', other.id);
    clearStatus(hero, 'slow');
    expect(g.towerDamage(a, true, hero), 'poison holds no hero back').toBeCloseTo(plain);
  });

  it('hits softer the more it is damaged, and mends itself while powered', () => {
    const g = game();
    const a = tower(g, 12, 2);
    a.hp = a.maxHp / 2;
    expect(g.towerDamage(a)).toBeCloseTo(base.damage * (CONFIG.woundedDamageMin + (1 - CONFIG.woundedDamageMin) / 2));
    run(g, 10);
    expect(a.hp).toBeCloseTo(a.maxHp * (0.5 + CONFIG.towerRegen * 10), 0);
  });

  it('takes creatures inside, who add their strength and stay counted as population', () => {
    const g = game();
    const t = tower(g, 12, 4);
    t.level = 2;
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(18, 4));
    const warlock = g.spawnUnit('warlock', g.grid.idx(18, 6));
    const pop = g.popUsed();
    expect(commandAt(g, [gnasher.id, warlock.id], g.grid.idx(12, 4), t)).toBe(2);
    run(g, 5);
    expect(t.garrison).toEqual([gnasher, warlock]);
    expect(g.units.includes(gnasher)).toBe(false);
    expect(g.popUsed()).toBe(pop);
    expect(g.towerDamage(t)).toBeCloseTo(base.damage * CONFIG.upgradeDamageMul + crew('gnasher') + crew('warlock'));
    expect(g.towerRange(t), 'a mixed crew lends the Warlock range at the mixed share').toBeCloseTo(base.range + CONFIG.upgradeRange + CONFIG.crewPerks.warlock!.range! * CONFIG.mixedCrewMul);
  });

  it('has room for one creature per level, releases its garrison on demand and when destroyed', () => {
    const g = game();
    const t = tower(g, 12, 4);
    const ids = [16, 18, 20, 22].map((x) => g.spawnUnit('gnasher', g.grid.idx(x, 2)).id);
    expect(g.orderGarrison(ids, t.id)).toBe(1);
    run(g, 6);
    expect(t.garrison).toHaveLength(1);
    expect(g.releaseGarrison(t.id)).toBe(1);
    expect(g.creatures()).toHaveLength(4);
    t.level = 4;
    expect(g.orderGarrison(ids, t.id)).toBe(4);
    run(g, 6);
    g.damage(t, 1e6);
    expect(g.creatures()).toHaveLength(4);
    expect(g.creatures().every((u) => g.grid.isWalkable(g.tileOf(u)))).toBe(true);
  });

  it('can be upgraded once the Core is the Blaze Core', () => {
    const g = game();
    const t = tower(g, 12, 4);
    expect(g.queueUpgrade(t.id)).toBe(false);
    g.techs.add('era2');
    const iron = g.resources.iron;
    expect(g.queueUpgrade(t.id)).toBe(true);
    expect(g.resources.iron).toBe(iron - BUILDINGS.bonetower.upgrades![0].cost.iron!);
    expect(g.queueUpgrade(t.id)).toBe(false);
    run(g, BUILDINGS.bonetower.upgrades![0].time + 0.5);
    expect(t.level).toBe(2);
    expect(t.maxHp).toBe(BUILDINGS.bonetower.hp * CONFIG.upgradeHpMul);
    expect(g.towerDamage(t)).toBeCloseTo(unmanned * CONFIG.upgradeDamageMul);
    expect(g.towerRange(t)).toBe(base.range + CONFIG.upgradeRange);
    expect(g.canUpgrade(t)).toBe(false);
  });

  it('refunds a cancelled upgrade', () => {
    const g = game();
    g.techs.add('era2');
    const t = tower(g, 12, 4);
    const stone = g.resources.stone;
    g.queueUpgrade(t.id);
    expect(g.cancelLevelUp(t.id)).toBe(true);
    expect(g.resources.stone).toBe(stone);
  });
});

describe('rallying to a tower', () => {
  it('sends fighters fresh from the Core straight into the tower, and next to it once it is full', () => {
    const g = makeGame(['##############', '#Hcccccccccc.#', '#ccccccccccc.#', '#ccccccccccc.#', '#ccccccccccc.#', '##############'], { resources: RICH, heroAI: false });
    const t = g.addBuilding('hextower', 10, 6, true);
    expect(BUILDINGS.hextower.garrison, 'every tower can be manned').toBe(true);
    expect(g.setRally(g.heart.id, g.grid.idx(10, 6))).toBe(true);
    const room = g.crewSlots(t);
    for (let k = 0; k <= room; k++) {
      expect(g.queueUnit(g.heart.id, 'gnasher')).toBe(true);
      run(g, UNIT_STATS.gnasher.trainTime + 0.1);
    }
    run(g, 10);
    expect(t.garrison).toHaveLength(room);
    const extra = g.creatures()[0];
    expect(g.distanceTo(extra, t)).toBeLessThan(4);
  });

  it('sends whoever does not fit to the nearest tower with room, not a farther one', () => {
    const g = makeGame(['################', '#Hcccccccccccc.#', '#ccccccccccccc.#', '#ccccccccccccc.#', '#ccccccccccccc.#', '################'], { resources: RICH, heroAI: false });
    const target = g.addBuilding('hextower', 12, 2, true);
    const near = g.addBuilding('hextower', 12, 6, true);
    const far = g.addBuilding('hextower', 24, 6, true);
    const ids = [6, 18].map((x) => g.spawnUnit('gnasher', g.grid.idx(x, 8)).id);
    expect(g.orderGarrison(ids, target.id)).toBe(2);
    run(g, 10);
    expect(target.garrison).toHaveLength(1);
    expect(near.garrison, 'the overflow mans the closest open tower').toHaveLength(1);
    expect(far.garrison).toHaveLength(0);
  });

  it('only accepts own towers with room for a crew, not other buildings', () => {
    const g = game();
    g.addBuilding('burrow', 18, 2, true);
    expect(g.setRally(g.heart.id, g.grid.idx(18, 2)), 'a Burrow takes no crew').toBe(false);
  });
});

describe('tower range display', () => {
  it('shows the range of the tower being placed, and of hovered or selected towers with their bonuses', () => {
    const g = game();
    const none = { placing: null, moving: null, tile: -1, hovered: null, selected: null };
    expect(rangeMarks(g, none)).toEqual([]);
    const notPower = (marks: { color: number }[]) => marks.filter((m) => m.color !== RANGE_COLORS.power);
    expect(notPower(rangeMarks(g, { ...none, placing: 'bonetower', tile: g.grid.idx(12, 4) }))).toEqual([{ x: 12.5, y: 4.5, r: base.range + 0.5, color: RANGE_COLORS.keeper }]);
    expect(notPower(rangeMarks(g, { ...none, placing: 'storage', tile: g.grid.idx(12, 4) }))).toEqual([]);

    const t = tower(g, 12, 4);
    t.level = 2;
    const marks = rangeMarks(g, { ...none, hovered: t, selected: t });
    expect(marks).toEqual([{ x: 12.5, y: 4.5, r: base.range + CONFIG.upgradeRange + 0.5, color: RANGE_COLORS.keeper }]);
  });
});

describe('traps', () => {
  it('are hidden, walkable ground that heroes never attack', () => {
    const g = game();
    const trap = g.addBuilding('spikes', 16, 4, true);
    expect(g.grid.isWalkable(g.grid.idx(16, 4))).toBe(true);
    expect(g.hostiles('hero').includes(trap)).toBe(false);
  });

  it('are left alone by a hero right beside them while they have not fired', () => {
    const g = game();
    const trap = g.addBuilding('spikes', 16, 4, true);
    g.spawnUnit('paladin', g.grid.idx(19, 4));
    run(g, 5);
    expect(trap.revealed, 'no hero stepped on it').toBeFalsy();
    expect(trap.hp, 'a hidden trap is never a target').toBe(trap.maxHp);
  });

  it('are revealed once they fire, then heroes attack and destroy them', () => {
    const g = game();
    const trap = g.addBuilding('spikes', 16, 4, true);
    const paladin = g.spawnUnit('paladin', g.grid.idx(16, 4));
    paladin.hp = paladin.maxHp = 5000;
    g.step(0.05);
    expect(trap.revealed).toBe(true);
    expect(g.hostiles('hero').includes(trap), 'a trap that went off gave its place away').toBe(true);
    expect(runUntil(g, () => trap.dead, 90), 'heroes smash it in the end').not.toBeNull();
    expect(trap.dead).toBe(true);
    expect(g.buildings.includes(trap)).toBe(false);
  });

  it('hide again once they re-arm, until they fire anew', () => {
    const g = game();
    const trap = g.addBuilding('spikes', 16, 4, true);
    const paladin = g.spawnUnit('paladin', g.grid.idx(16, 4));
    paladin.hp = paladin.maxHp = 5000;
    g.step(0.05);
    expect(trap.revealed).toBe(true);
    paladin.dead = true;
    run(g, BUILDINGS.spikes.trap!.rearm + 0.1);
    expect(trap.revealed, 're-armed and out of sight').toBe(false);
    expect(g.hostiles('hero').includes(trap)).toBe(false);
  });

  it('are hidden again once moved', () => {
    const g = game();
    const trap = g.addBuilding('spikes', 16, 4, true);
    trap.revealed = true;
    expect(g.moveBuilding(trap.id, 12, 4)).toBe(true);
    expect(trap.revealed, 'heroes only know where it used to be').toBe(false);
  });

  it('spikes hurt the hero standing on them, then re-arm', () => {
    const g = game();
    const trap = g.addBuilding('spikes', 16, 4, true);
    trap.hp = 1e6;
    g.spawnUnit('gnasher', g.grid.idx(16, 4));
    const hero = g.spawnUnit('paladin', g.grid.idx(16, 4));
    hero.anchor = g.grid.idx(16, 4);
    g.step(0.05);
    const hit = UNIT_STATS.paladin.hp - (BUILDINGS.spikes.trap!.damage - UNIT_STATS.paladin.armor);
    expect(hero.hp).toBeLessThanOrEqual(hit);
    const after = hero.hp;
    g.units.filter((u) => u.faction === 'keeper').forEach((u) => (u.dead = true));
    run(g, BUILDINGS.spikes.trap!.rearm - 1);
    expect(hero.hp).toBe(after);
    run(g, 1.5);
    expect(hero.hp).toBeLessThan(after);
  });

  it('only heroes set traps off', () => {
    const g = game();
    const trap = g.addBuilding('spikes', 16, 4, true);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(16, 4));
    g.step(0.05);
    expect(gnasher.hp).toBe(gnasher.maxHp);
    expect(trap.cooldown).toBe(0);
  });

  it('tar slows heroes down', () => {
    const g = game();
    g.addBuilding('tar', 16, 4, true);
    const hero = g.spawnUnit('squire', g.grid.idx(16, 4));
    g.step(0.05);
    expect(hero.slowTimer).toBeGreaterThan(0);
    const walk = (slowed: boolean) => {
      const u = g.spawnUnit('squire', g.grid.idx(8, 2));
      if (slowed) Object.assign(u, { slowMul: hero.slowMul, slowTimer: hero.slowTimer });
      u.path = [9, 10, 11, 12, 13, 14, 15, 16].map((x) => g.grid.idx(x, 2));
      moveAlongPath(g, u, 1);
      return u.x - 8;
    };
    expect(walk(true)).toBeCloseTo(walk(false) * BUILDINGS.tar.trap!.slowMul!);
  });

  it('applies only the strongest slow, falling back to a weaker one once the tar wears off', () => {
    const g = game();
    g.addBuilding('bonetower', 12, 4, true).relic = 'frost';
    g.addBuilding('tar', 16, 4, true);
    const hero = g.spawnUnit('squire', g.grid.idx(16, 4));
    const walk = (slowMul: number, slowTimer: number) => {
      const u = g.spawnUnit('squire', g.grid.idx(8, 2));
      Object.assign(u, { slowMul, slowTimer });
      u.path = [9, 10, 11, 12, 13, 14, 15, 16].map((x) => g.grid.idx(x, 2));
      moveAlongPath(g, u, 1);
      u.dead = true;
      return u.x - 8;
    };
    const free = walk(1, 0);
    g.step(1.5);
    expect(walk(hero.slowMul, hero.slowTimer)).toBeCloseTo(free * BUILDINGS.tar.trap!.slowMul!);
    hero.x = 13;
    hero.y = 4;
    for (let k = 0; k < 100; k++) g.step(0.05);
    expect(g.tileOf(hero)).toBe(g.grid.idx(13, 4));
    expect(walk(hero.slowMul, hero.slowTimer)).toBeCloseTo(free * RELICS.frost.slowMul);
  });

  it('fire vents set every hero close to the vent on fire instead of dealing a flat blow', () => {
    const g = game();
    g.addBuilding('vent', 16, 4, true);
    const on = g.spawnUnit('squire', g.grid.idx(16, 4));
    const next = g.spawnUnit('squire', g.grid.idx(18, 4));
    const far = g.spawnUnit('squire', g.grid.idx(22, 4));
    g.step(0.05);
    expect(hasStatus(on, 'fire')).toBe(true);
    expect(hasStatus(next, 'fire'), `within ${BUILDINGS.vent.trap!.radius} tiles`).toBe(true);
    expect(hasStatus(far, 'fire')).toBe(false);
    expect(on.hp, 'no flat damage, only the burn to come').toBe(on.maxHp);
  });
});
