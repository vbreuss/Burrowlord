import { afterEach, describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, STATUSES, UNIT_STATS, type StatusRule } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { accepts, applyStatus, clearStatus, hasStatus, statusStrength, tickStatuses } from '../src/sim/status';
import type { Building, GameEffect, Unit } from '../src/sim/types';
import { makeGame, RICH } from './helpers';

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

const hero = (g: Game, x = 20, y = 8): Unit => g.spawnUnit('squire', g.grid.idx(x, y));
const hits = (g: Game, u: Unit) => g.effects.filter((e): e is Extract<GameEffect, { type: 'hit' }> => e.type === 'hit' && e.target === u.id);

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

describe('status store', () => {
  const original = { ...STATUSES.root };
  const rootRule = (rule: StatusRule) => (STATUSES.root = rule);
  afterEach(() => (STATUSES.root = original));

  it('is ticked by the game update and forgets a status once it wears off', () => {
    const g = game();
    const u = hero(g);
    applyStatus(u, 'root', 1);
    g.step(0.5);
    expect(u.statuses.root!.time).toBeCloseTo(0.5);
    g.step(0.6);
    expect(hasStatus(u, 'root')).toBe(false);
    expect(u.statuses.root, 'an ended status without immunity leaves nothing behind').toBeUndefined();
  });

  it('strongest wins: a stronger status takes over, an equal one extends, a weaker one is ignored', () => {
    const u = hero(game());
    applyStatus(u, 'slow', 3, 0.4);
    applyStatus(u, 'slow', 5, 0.2);
    expect(u.statuses.slow).toMatchObject({ time: 3, strength: 0.4 });
    applyStatus(u, 'slow', 4, 0.4);
    expect(u.statuses.slow).toMatchObject({ time: 4, strength: 0.4 });
    applyStatus(u, 'slow', 1, 0.6);
    expect(u.statuses.slow, 'a stronger slow takes over even when it is shorter').toMatchObject({ time: 1, strength: 0.6 });
  });

  it('strongest wins: a weaker status lands once the stronger one has worn off', () => {
    const u = hero(game());
    applyStatus(u, 'slow', 1, 0.6);
    tickStatuses(u, 1);
    applyStatus(u, 'slow', 2, 0.2);
    expect(statusStrength(u, 'slow')).toBe(0.2);
  });

  it('refresh: keeps the longer time and takes the new strength', () => {
    rootRule({ stacking: 'refresh' });
    const u = hero(game());
    applyStatus(u, 'root', 3, 2);
    applyStatus(u, 'root', 1, 5);
    expect(u.statuses.root).toMatchObject({ time: 3, strength: 5, stacks: 1 });
    applyStatus(u, 'root', 4, 1);
    expect(u.statuses.root).toMatchObject({ time: 4, strength: 1 });
  });

  it('stack: adds stacks up to the cap and restarts the time with every new stack', () => {
    rootRule({ stacking: 'stack', maxStacks: 3 });
    const u = hero(game());
    for (let k = 0; k < 5; k++) {
      applyStatus(u, 'root', 2);
      tickStatuses(u, 1);
    }
    expect(u.statuses.root).toMatchObject({ stacks: 3, time: 1 });
  });

  it('permanent: never wears off and adds up strength to its cap', () => {
    rootRule({ stacking: 'permanent', cap: 5 });
    const u = hero(game());
    applyStatus(u, 'root', 1, 2);
    applyStatus(u, 'root', 1, 2);
    tickStatuses(u, 1000);
    expect(statusStrength(u, 'root')).toBe(4);
    applyStatus(u, 'root', 1, 2);
    expect(statusStrength(u, 'root'), 'strength stops at the cap').toBe(5);
  });

  it('immunity window: refuses the status for a while after it ends', () => {
    rootRule({ stacking: 'strongest', immunity: 2 });
    const u = hero(game());
    applyStatus(u, 'root', 1);
    tickStatuses(u, 1);
    expect(hasStatus(u, 'root')).toBe(false);
    applyStatus(u, 'root', 1);
    expect(hasStatus(u, 'root'), 'still immune').toBe(false);
    tickStatuses(u, 1.9);
    expect(accepts(u, 'root')).toBe(false);
    tickStatuses(u, 0.2);
    applyStatus(u, 'root', 1);
    expect(hasStatus(u, 'root'), 'the window has closed').toBe(true);
  });

  it('clear removes a status without leaving an immunity window', () => {
    rootRule({ stacking: 'strongest', immunity: 2 });
    const u = hero(game());
    applyStatus(u, 'root', 5);
    clearStatus(u, 'root');
    expect(hasStatus(u, 'root')).toBe(false);
    expect(accepts(u, 'root')).toBe(true);
  });

  it('the unslowable modifier refuses slows through the immunity hook, but not roots', () => {
    const u = hero(game());
    u.modifiers = ['unslowable'];
    expect(accepts(u, 'slow')).toBe(false);
    expect(accepts(u, 'root')).toBe(true);
    applyStatus(u, 'slow', 3, 0.5);
    applyStatus(u, 'root', 3);
    expect(hasStatus(u, 'slow')).toBe(false);
    expect(hasStatus(u, 'root')).toBe(true);
  });

  it('keeps the old slow and root fields as views of the store', () => {
    const u = hero(game());
    applyStatus(u, 'slow', 2, 0.4);
    expect(u.slowTimer).toBe(2);
    expect(u.slowMul).toBeCloseTo(0.6);
    u.rootTimer = 3;
    expect(u.statuses.root!.time).toBe(3);
  });
});

describe('hit effects', () => {
  it('carry the damage kind of the attack', () => {
    const g = game();
    const target = hero(g);
    g.hit(g.spawnUnit('gnasher', g.grid.idx(18, 8)), target);
    g.hit(g.spawnUnit('warlock', g.grid.idx(16, 8)), target);
    expect(hits(g, target).map((e) => [e.damage, e.magic])).toEqual([
      ['physical', false],
      ['magic', true],
    ]);
  });

  it('are resisted when armor or ward took more than half the raw damage', () => {
    const g = game();
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(18, 8));
    const knight = g.spawnUnit('knight', g.grid.idx(20, 8));
    knight.modifiers = ['armored'];
    const squire = hero(g, 20, 10);
    g.hit(gnasher, knight);
    g.hit(gnasher, squire);
    expect(hits(g, knight)[0].resisted, 'armor 10 takes 10 of 18').toBe(true);
    expect(hits(g, squire)[0].resisted, 'armor 1 takes 1 of 18').toBe(false);
  });

  it('are not resisted when ward takes exactly half', () => {
    const g = game();
    const paladin = g.spawnUnit('paladin', g.grid.idx(20, 8));
    g.hit(g.spawnUnit('warlock', g.grid.idx(16, 8)), paladin);
    expect(UNIT_STATS.paladin.ward).toBe(0.5);
    expect(hits(g, paladin)[0]).toMatchObject({ damage: 'magic', resisted: false, amount: UNIT_STATS.warlock.damage / 2 });
  });

  it('are emitted for every hero a splash hits', () => {
    const g = game();
    const mortar = g.addBuilding('mortar', 8, 6, true);
    const group = [18, 20].map((x) => hero(g, x, 6));
    fire(g, mortar);
    for (const u of group) expect(hits(g, u), `squire at ${u.x}`).toHaveLength(1);
  });

  it('are emitted for every hero a chain jumps to', () => {
    const g = game();
    const prism = g.addBuilding('prism', 26, 10, true);
    const heroes = [20, 22, 24].map((x) => hero(g, x, 8));
    fire(g, prism);
    for (const u of heroes) expect(hits(g, u)[0], `squire at ${u.x}`).toMatchObject({ damage: 'magic', magic: true });
  });

  it('are emitted when a trap hurts a hero', () => {
    const g = game();
    g.addBuilding('spikes', 16, 4, true).hp = 1e6;
    const paladin = g.spawnUnit('paladin', g.grid.idx(16, 4));
    g.step(0.05);
    const amount = BUILDINGS.spikes.trap!.damage - UNIT_STATS.paladin.armor;
    expect(hits(g, paladin)).toEqual([expect.objectContaining({ damage: 'physical', amount, resisted: false })]);
  });
});
