import { describe, expect, it } from 'vitest';
import { updateTower, updateTrap } from '../src/sim/ai';
import { BUILDINGS, STATUSES } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { accepts, applyStatus, hasStatus, tickStatuses } from '../src/sim/status';
import type { Building, BuildingKind, Entity, GameEffect, Unit } from '../src/sim/types';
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

const spawn = (g: Game, kind: 'squire' | 'gryphon', x: number, y = 10): Unit => g.spawnUnit(kind, g.grid.idx(x, y));

function tower(g: Game, kind: BuildingKind, level = 1, branch = -1, x = 2, y = 10): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.level = level;
  b.branch = branch;
  return b;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

const hits = (g: Game, e: Entity) => g.effects.filter((f): f is Extract<GameEffect, { type: 'hit' }> => f.type === 'hit' && f.target === e.id);
const grounded = STATUSES.grounded.immunity!;
const groundTime = BUILDINGS.bonetower.branches![1].attack.ground!;

describe('grounded', () => {
  it('lets a tower that cannot hit flyers shoot a flyer the Splinter Volley grounded', () => {
    const g = game();
    const hex = tower(g, 'hextower', 1, -1, 2, 10);
    const volley = tower(g, 'bonetower', 3, 1, 2, 6);
    const gryphon = spawn(g, 'gryphon', 8);
    fire(g, hex);
    expect(hits(g, gryphon), 'a Hex Tower cannot hit a flyer in the air').toHaveLength(0);
    fire(g, volley);
    expect(hasStatus(gryphon, 'grounded'), 'the Splinter Volley grounds every flyer it hits').toBe(true);
    const before = hits(g, gryphon).length;
    fire(g, hex);
    expect(hits(g, gryphon).length, 'a grounded flyer counts as a hero on foot').toBe(before + 1);
  });

  it('lets a trap catch a grounded flyer', () => {
    const g = game();
    const spikes = tower(g, 'spikes', 1, -1, 10, 8);
    const gryphon = spawn(g, 'gryphon', 10, 8);
    updateTrap(g, spikes, 0);
    expect(gryphon.hp, 'traps miss a flyer in the air').toBe(gryphon.maxHp);
    expect(spikes.revealed, 'a flyer does not set the trap off').toBeFalsy();
    applyStatus(gryphon, 'grounded', groundTime);
    updateTrap(g, spikes, 0);
    expect(gryphon.hp, 'the spikes reach a grounded flyer').toBeLessThan(gryphon.maxHp);
  });

  it('lasts its time without being extended, then keeps the flyer from being grounded again for the immunity window', () => {
    const g = game();
    const gryphon = spawn(g, 'gryphon', 8);
    applyStatus(gryphon, 'grounded', groundTime);
    tickStatuses(gryphon, groundTime - 1);
    applyStatus(gryphon, 'grounded', groundTime);
    tickStatuses(gryphon, 1);
    expect(g.isFlying(gryphon), 'a new hit does not keep a grounded flyer down any longer').toBe(true);
    expect(accepts(gryphon, 'grounded'), 'cannot be grounded right after landing').toBe(false);
    tickStatuses(gryphon, grounded - 0.5);
    applyStatus(gryphon, 'grounded', groundTime);
    expect(hasStatus(gryphon, 'grounded'), 'still immune just before the window ends').toBe(false);
    tickStatuses(gryphon, 0.5);
    applyStatus(gryphon, 'grounded', groundTime);
    expect(hasStatus(gryphon, 'grounded'), 'can be grounded again once the window is over').toBe(true);
  });

  it('never applies to heroes on foot', () => {
    const g = game();
    const squire = spawn(g, 'squire', 8);
    applyStatus(squire, 'grounded', groundTime);
    expect(hasStatus(squire, 'grounded'), 'only flyers can be grounded').toBe(false);
  });
});

describe('blind', () => {
  const pattern = (g: Game, attacker: Unit, target: Entity): boolean[] =>
    [0, 1, 2, 3].map(() => {
      const before = target.hp;
      g.hit(attacker, target);
      return target.hp < before;
    });

  it('makes every second attack on a creature miss, starting with the first', () => {
    const g = game();
    const squire = spawn(g, 'squire', 20, 8);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(21, 8));
    applyStatus(squire, 'blind', 2);
    expect(pattern(g, squire, gnasher), 'misses and hits alternate').toEqual([false, true, false, true]);
  });

  it('makes every second attack on a building miss, and wears off after its time', () => {
    const g = game();
    const squire = spawn(g, 'squire', 20, 8);
    const storage = tower(g, 'storage', 1, -1, 22, 8);
    applyStatus(squire, 'blind', 2);
    expect(pattern(g, squire, storage), 'misses and hits alternate').toEqual([false, true, false, true]);
    tickStatuses(squire, 2);
    expect(pattern(g, squire, storage), 'every attack lands once the blindness is gone').toEqual([true, true, true, true]);
  });

  it('comes with every Prism Tower hit, at every level and specialisation', () => {
    for (const [level, branch] of [[1, -1], [2, -1], [3, 0], [3, 1]]) {
      const g = game();
      const prism = tower(g, 'prism', level, branch);
      const squire = spawn(g, 'squire', 8);
      fire(g, prism);
      expect(hasStatus(squire, 'blind'), `prism level ${level} branch ${branch} blinds`).toBe(true);
    }
  });
});

describe('Prism specialisations against flyers', () => {
  it('Sun Lance outranges the Marrow Sniper', () => {
    const g = game();
    const lance = tower(g, 'prism', 3, 1);
    const sniper = tower(g, 'bonetower', 3, 0, 2, 6);
    expect(g.towerRange(lance)).toBe(20);
    expect(g.towerRange(lance), 'the era-3 Sun Lance reaches further than the era-2 Marrow Sniper').toBeGreaterThan(g.towerRange(sniper));
    const gryphon = spawn(g, 'gryphon', 23);
    gryphon.x += 19.5 - g.distanceTo(gryphon, lance);
    fire(g, lance);
    expect(hits(g, gryphon), 'hits a flyer 19.5 tiles away').toHaveLength(1);
  });

  it('Sun Lance deals double damage to flyers', () => {
    const g = game();
    const lance = tower(g, 'prism', 3, 1);
    const gryphon = spawn(g, 'gryphon', 8);
    const squire = spawn(g, 'squire', 8, 6);
    const raw = g.towerDamage(lance);
    expect(g.towerDamage(lance, true, gryphon), 'flyers take twice the beam').toBeCloseTo(g.mitigate(gryphon, raw * 2, true));
    expect(g.towerDamage(lance, true, squire), 'heroes on foot take the plain beam').toBeCloseTo(g.mitigate(squire, raw, true));
    fire(g, lance);
    expect(hits(g, gryphon)[0].amount).toBeCloseTo(g.mitigate(gryphon, raw * 2, true));
  });

  it('Refractor chains to a flyer before a nearer hero on foot', () => {
    const firstJump = (level: number, branch: number): 'squire' | 'gryphon' => {
      const g = game();
      const prism = tower(g, 'prism', level, branch);
      spawn(g, 'squire', 8);
      const near = spawn(g, 'squire', 10);
      const gryphon = spawn(g, 'gryphon', 8, 6);
      fire(g, prism);
      const jump = g.shots.find((s) => s.source === undefined)!;
      expect([near.x, gryphon.x]).toContain(jump.toX);
      return jump.toX === gryphon.x && jump.toY === gryphon.y ? 'gryphon' : 'squire';
    };
    expect(firstJump(1, -1), 'a plain Prism jumps to whoever comes first').toBe('squire');
    expect(firstJump(3, 0), 'the Refractor jumps to the flyer first').toBe('gryphon');
  });
});
