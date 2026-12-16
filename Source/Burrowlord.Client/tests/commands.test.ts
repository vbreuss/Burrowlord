import { describe, expect, it } from 'vitest';
import { de } from '../src/i18n/de';
import { en } from '../src/i18n/en';
import { updateTower } from '../src/sim/ai';
import { commandOf, commandProblem, commandReady, useCommand } from '../src/sim/commands';
import { BUILDINGS, COMMAND, KEEPER_BUILDINGS, TOWER_COMMANDS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { hasStatus } from '../src/sim/status';
import type { BuildingKind, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '######################',
  '#Hcccccccccccccc.G...#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccccccc#',
  '#cccccccccccccccccccc#',
  '######################',
];

/** A game in the Blaze Core, where commands open. */
const game = () => {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  g.techs.add('era2');
  return g;
};
const ready = (g: Game, kind: BuildingKind, x = 14, y = 4) => {
  const b = g.addBuilding(kind, x, y, true);
  b.commandCharge = COMMAND.charge;
  return b;
};
const hero = (g: Game, x: number, y: number, kind: UnitKind = 'squire'): Unit => {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.rootTimer = 99;
  return u;
};

describe('tower commands', () => {
  it('give every tower one command of its own, named and explained in both languages', () => {
    const towers = KEEPER_BUILDINGS.filter((k) => BUILDINGS[k].attack);
    expect(Object.keys(TOWER_COMMANDS).sort()).toEqual([...towers].sort());
    expect(new Set(Object.values(TOWER_COMMANDS)).size).toBe(towers.length);
    for (const id of Object.values(TOWER_COMMANDS)) for (const strings of [en, de]) expect(strings.commands[id!].text, id).not.toBe('');
  });

  it('open with the Blaze Core and charge only while heroes are in reach', () => {
    const g = makeGame(MAP, { resources: RICH, heroAI: false });
    const tower = g.addBuilding('bonetower', 14, 4, true);
    hero(g, 20, 4);
    run(g, 5);
    expect(tower.commandCharge ?? 0, 'nothing in the first era').toBe(0);
    g.techs.add('era2');
    run(g, 5);
    expect(tower.commandCharge).toBeCloseTo(5, 0);
    for (const h of g.heroes()) h.dead = true;
    run(g, 5);
    expect(tower.commandCharge, 'no heroes, no charge').toBeCloseTo(5, 0);
    expect(commandReady(g, tower)).toBe(false);
  });

  it('are used by the tower itself on auto once enough heroes are in reach, never by hand', () => {
    const g = game();
    const auto = ready(g, 'bonetower', 14, 2);
    const manual = ready(g, 'bonetower', 14, 7);
    manual.commandManual = true;
    hero(g, 20, 4);
    updateTower(g, auto, 0.05);
    expect(auto.quickened ?? 0, 'one hero is no reason').toBe(0);
    hero(g, 20, 5);
    hero(g, 21, 4);
    updateTower(g, auto, 0.05);
    updateTower(g, manual, 0.05);
    expect(auto.quickened).toBeGreaterThan(0);
    expect(manual.quickened ?? 0).toBe(0);
    expect(manual.commandCharge).toBe(COMMAND.charge);
  });

  it('only add to a tower: one never used fights as before', () => {
    const g = game();
    const used = ready(g, 'bonetower', 14, 2);
    const unused = g.addBuilding('bonetower', 14, 7, true);
    expect(g.towerDamage(unused)).toBe(g.towerDamage(used));
    expect(g.towerCooldown(unused)).toBe(g.towerCooldown(used));
  });

  it('Volley and Long Breath make the tower fire faster for a while', () => {
    for (const kind of ['bonetower', 'flue'] as const) {
      const g = game();
      const b = ready(g, kind);
      const before = g.towerCooldown(b);
      expect(useCommand(g, b)).toBe(true);
      const id = commandOf(b) as 'volley' | 'breath';
      expect(g.towerCooldown(b)).toBeCloseTo(before / (1 + COMMAND[id].haste));
      run(g, COMMAND[id].seconds + 0.1);
      expect(g.towerCooldown(b)).toBeCloseTo(before);
      expect(b.commandCharge).toBeLessThan(COMMAND.charge);
    }
  });

  it('Bind roots the toughest hero in reach, Flash blinds them all, Terror frightens them all', () => {
    const g = game();
    const weak = g.spawnUnit('squire', g.grid.idx(20, 4));
    const tough = g.spawnUnit('knight', g.grid.idx(21, 4));
    expect(hasStatus(tough, 'root')).toBe(false);
    useCommand(g, ready(g, 'hextower'));
    expect(hasStatus(tough, 'root')).toBe(true);
    expect(hasStatus(weak, 'root')).toBe(false);
    useCommand(g, ready(g, 'prism', 14, 7));
    expect([weak, tough].every((u) => hasStatus(u, 'blind'))).toBe(true);
    useCommand(g, ready(g, 'totem', 18, 7));
    expect([weak, tough].every((u) => hasStatus(u, 'fear'))).toBe(true);
  });

  it('Barrage, Flood and Eruption need a spot within range and hit around it', () => {
    const g = game();
    const mortar = ready(g, 'mortar', 8, 4);
    const near = hero(g, 20, 4);
    const far = hero(g, 20, 9);
    expect(commandProblem(g, mortar, { x: 40, y: 4 })).toBe(en.problems.commandOutOfRange);
    expect(useCommand(g, mortar, { x: 40, y: 4 })).toBe(false);
    expect(useCommand(g, mortar, { x: 20, y: 4 })).toBe(true);
    expect(near.hp).toBeLessThan(near.maxHp);
    expect(far.hp).toBe(far.maxHp);
    useCommand(g, ready(g, 'geyser', 14, 7), { x: 20, y: 4 });
    expect(hasStatus(near, 'wet')).toBe(true);
    expect(hasStatus(far, 'wet')).toBe(false);
    useCommand(g, ready(g, 'magma', 14, 2), { x: 20, y: 9 });
    run(g, 1.2);
    expect(far.hp).toBeLessThan(far.maxHp);
  });

  it('Tremor reaches twice as far and shakes Burrowers up', () => {
    const g = game();
    const drum = ready(g, 'drum', 14, 4);
    const range = g.towerRange(drum);
    const burrower = hero(g, 14 + Math.ceil(range * 1.6), 4, 'burrower');
    expect(g.distanceTo(burrower, drum)).toBeGreaterThan(range);
    useCommand(g, drum);
    expect(burrower.burrowed).toBe(false);
    expect(burrower.hp).toBeLessThan(burrower.maxHp);
  });

  it('Overcharge makes the next throws heavier, and Doom marks the toughest hero anywhere', () => {
    const g = game();
    const spear = ready(g, 'spear');
    useCommand(g, spear);
    expect(g.heavyShotMul(spear)).toBe(COMMAND.overcharge.mul * (g.heavyShotMul({ ...spear, overcharge: 0 })));
    const tough = hero(g, 40, 9, 'knight');
    hero(g, 20, 4);
    useCommand(g, ready(g, 'eye', 2, 8));
    expect(hasStatus(tough, 'mark')).toBe(true);
  });

  it('Spew spits every swallowed hero back up the road, and needs one to spit', () => {
    const g = game();
    const maw = ready(g, 'maw', 14, 4);
    expect(commandProblem(g, maw)).toBe(en.problems.commandNothingToSpew);
    const u = hero(g, 16, 4);
    g.swallow(maw, u);
    expect(useCommand(g, maw)).toBe(true);
    expect(maw.belly).toEqual([]);
    expect(g.units).toContain(u);
  });

  it('refuse to fire at nobody, so the charge is kept', () => {
    const g = game();
    const hex = ready(g, 'hextower');
    expect(commandProblem(g, hex)).toBe(en.problems.commandNoTarget);
    expect(useCommand(g, hex)).toBe(false);
    expect(hex.commandCharge).toBe(COMMAND.charge);
    const mortar = ready(g, 'mortar', 8, 4);
    hero(g, 20, 4);
    expect(useCommand(g, mortar, { x: 20, y: 9 }), 'a spot with no hero near').toBe(false);
    expect(useCommand(g, mortar, { x: 20, y: 4 })).toBe(true);
  });

  it('let a Bog Maw on auto spew only with a full belly and heroes crowding it', () => {
    const g = game();
    const maw = ready(g, 'maw', 14, 4);
    maw.cooldown = 99;
    g.swallow(maw, hero(g, 16, 4));
    expect(maw.belly!.length).toBe(g.towerAttack(maw)!.swallow);
    updateTower(g, maw, 0.05);
    expect(maw.belly, 'nobody else near: it keeps digesting').toHaveLength(1);
    for (let k = 0; k < COMMAND.autoHeroes; k++) hero(g, 17, 3 + k);
    updateTower(g, maw, 0.05);
    expect(maw.belly).toHaveLength(0);
  });

  it('fall silent with the tower: no command while a Disruptor jams it', () => {
    const g = game();
    const b = ready(g, 'bonetower');
    hero(g, 16, 4, 'disruptor');
    expect(g.jammed(b)).toBe(true);
    expect(commandReady(g, b)).toBe(false);
    expect(useCommand(g, b)).toBe(false);
  });
});
