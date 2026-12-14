import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { hasStatus, ignite, statusStrength } from '../src/sim/status';
import type { Building, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '##################',
  '#Hcccccccccccccll#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '##################',
];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3'] as const) g.techs.add(t);
  return g;
}

const spawn = (g: Game, x: number, y: number, kind: UnitKind = 'squire') => g.spawnUnit(kind, g.grid.idx(x, y));
const burnt = (u: { hp: number; maxHp: number }) => u.maxHp - u.hp;

function magma(g: Game, level: number, branch = -1): Building {
  const b = g.addBuilding('magma', 10, 8, true);
  b.level = level;
  b.branch = branch;
  return b;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

describe('burning', () => {
  it(`deals ${CONFIG.burnDamage} damage once a second for ${CONFIG.burnTime} s, through armor and ward`, () => {
    const g = game();
    const paladin = spawn(g, 20, 8, 'paladin');
    paladin.modifiers = ['armored', 'warded'];
    ignite(paladin);
    run(g, 0.75, 0.25);
    expect(burnt(paladin), 'the first tick comes after a full second').toBe(0);
    run(g, 0.25, 0.25);
    expect(burnt(paladin), 'armor and ward take nothing off a tick').toBe(CONFIG.burnDamage);
    run(g, 2, 0.25);
    expect(burnt(paladin)).toBe(CONFIG.burnDamage * CONFIG.burnTime);
    expect(hasStatus(paladin, 'fire')).toBe(false);
    run(g, 2, 0.25);
    expect(burnt(paladin), 'a fire that went out deals nothing more').toBe(CONFIG.burnDamage * CONFIG.burnTime);
  });

  it('is refreshed, not stacked, by a new fire', () => {
    const g = game();
    const u = spawn(g, 20, 8);
    ignite(u);
    run(g, 2, 0.25);
    ignite(u);
    expect(u.statuses.fire).toMatchObject({ time: CONFIG.burnTime, stacks: 1, strength: 1 });
    run(g, 1, 0.25);
    expect(burnt(u), 'still one tick a second').toBe(CONFIG.burnDamage * 3);
    run(g, 3, 0.25);
    expect(burnt(u), 'the refreshed fire runs its full time again').toBe(CONFIG.burnDamage * 5);
  });

  it('spreads once a second to the nearest hero within reach that is not yet burning, the lower id on a tie', () => {
    const g = game();
    const torch = spawn(g, 20, 8);
    const first = spawn(g, 21, 8);
    const second = spawn(g, 19, 8);
    const far = spawn(g, 20, 10);
    ignite(torch);
    run(g, 0.75, 0.25);
    expect(hasStatus(first, 'fire')).toBe(false);
    run(g, 0.25, 0.25);
    expect(hasStatus(first, 'fire'), 'same distance as the other, but the lower id').toBe(true);
    expect(hasStatus(second, 'fire'), 'only one hero catches fire per second').toBe(false);
    run(g, 1, 0.25);
    expect(hasStatus(second, 'fire')).toBe(true);
    run(g, 4, 0.25);
    expect(hasStatus(far, 'fire'), `2 tiles is beyond the ${CONFIG.burnSpread}-tile reach`).toBe(false);
    expect(burnt(far)).toBe(0);
  });

  it('stops a regenerating hero from healing over time', () => {
    const g = game();
    const u = spawn(g, 20, 8);
    u.modifiers = ['regenerating'];
    u.hp = 100;
    run(g, 1, 0.25);
    expect(u.hp, 'heals while not burning').toBeCloseTo(100 + u.maxHp * CONFIG.regeneratingRate);
    const before = u.hp;
    ignite(u);
    run(g, 1, 0.25);
    expect(u.hp, 'only the burn, no healing').toBeCloseTo(before - CONFIG.burnDamage);
    run(g, CONFIG.burnTime, 0.25);
    const out = u.hp;
    run(g, 1, 0.25);
    expect(u.hp, 'heals again once the fire is out').toBeGreaterThan(out);
  });
});

describe('Tarred', () => {
  function tarred(g: Game) {
    g.addBuilding('tar', 16, 4, true);
    const u = spawn(g, 16, 4);
    g.step(0.05);
    return u;
  }

  it('doubles the fire a hero in a Tar Pit catches, and catching fire burns the tar away', () => {
    const g = game();
    const u = tarred(g);
    expect(hasStatus(u, 'tarred')).toBe(true);
    ignite(u);
    expect(hasStatus(u, 'tarred')).toBe(false);
    expect(statusStrength(u, 'fire')).toBe(CONFIG.tarredFireMul);
    u.x = 30;
    u.y = 12;
    run(g, 1, 0.25);
    expect(burnt(u)).toBe(CONFIG.burnDamage * CONFIG.tarredFireMul);
  });

  it(`lasts ${CONFIG.tarredTime} s after leaving the pit`, () => {
    const g = game();
    const u = tarred(g);
    u.x = 30;
    u.y = 12;
    run(g, CONFIG.tarredTime - 0.5, 0.25);
    expect(hasStatus(u, 'tarred')).toBe(true);
    run(g, 0.75, 0.25);
    expect(hasStatus(u, 'tarred')).toBe(false);
    ignite(u);
    run(g, 1, 0.25);
    expect(burnt(u), 'the tar has worn off, so the fire is a plain one').toBe(CONFIG.burnDamage);
  });

  it('keeps a hotter fire hot when a plain fire refreshes it', () => {
    const g = game();
    const u = tarred(g);
    ignite(u);
    ignite(u);
    expect(u.statuses.fire).toMatchObject({ time: CONFIG.burnTime, strength: CONFIG.tarredFireMul });
  });
});

describe('Magma Cannon', () => {
  it.each([
    ['level 1', 1, -1],
    ['level 2', 2, -1],
    ['Eruption', 2, 0],
  ])('%s sets every hero it hits on fire', (_, level, branch) => {
    const g = game();
    const b = magma(g, level, branch);
    const group = [spawn(g, 18, 10), spawn(g, 19, 11)];
    fire(g, b);
    for (const u of group) expect(hasStatus(u, 'fire'), `squire at ${u.x},${u.y}`).toBe(true);
  });

  it('Lava Flow replaces Flame Jet at the same cost and era, with range 11, the splash and physical shells of level 2, and 110 damage', () => {
    const lavaFlow = BUILDINGS.magma.branches![1];
    expect(lavaFlow.cost).toEqual(BUILDINGS.magma.branches![0].cost);
    expect(lavaFlow.era).toBe(BUILDINGS.magma.branches![0].era);
    const g = game();
    const attack = g.towerAttack(magma(g, 2, 1))!;
    expect(attack).toMatchObject({ damage: 110, range: 11, splash: BUILDINGS.magma.attack!.splash, burningGround: 7 });
    expect(attack.magic, 'paladins no longer halve it').toBeFalsy();
  });

  it('Lava Flow leaves the tiles it hits burning for 7 s, setting heroes on foot alight but not flyers', () => {
    const g = game();
    const b = magma(g, 2, 1);
    spawn(g, 18, 10);
    fire(g, b);
    const splash = BUILDINGS.magma.attack!.splash!;
    expect(g.burningGround.get(g.grid.idx(18, 10))).toBe(7);
    expect(g.burningGround.has(g.grid.idx(18 + splash, 10)), 'the edge of the splash burns').toBe(true);
    expect(g.burningGround.has(g.grid.idx(18 + splash + 1, 10)), 'beyond the splash does not').toBe(false);
    const walker = spawn(g, 20, 11);
    const flyer = spawn(g, 19, 9, 'gryphon');
    const outside = spawn(g, 18 + splash + 1, 10);
    g.step(0.05);
    expect(hasStatus(walker, 'fire')).toBe(true);
    expect(hasStatus(flyer, 'fire'), 'flyers pass over burning ground').toBe(false);
    expect(hasStatus(outside, 'fire')).toBe(false);
    for (const u of g.units) u.dead = true;
    run(g, 7);
    expect(g.burningGround.size, 'with nobody left to shoot at, the ground stops burning after 7 s').toBe(0);
    b.cooldown = Infinity;
    const late = spawn(g, 18, 10);
    g.step(0.05);
    expect(hasStatus(late, 'fire')).toBe(false);
  });
});
