import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii } from '../src/sim/map';
import { hasStatus } from '../src/sim/status';
import { RICH, run } from './helpers';

const MID = 7;

/** A fine-tile map, not upscaled: the portal's room on the left, the Core's on the right close enough to power the far end of the one-tile corridor from x 11 to 30. */
function hall(): Game {
  const rows = Array.from({ length: 14 }, (_, y) =>
    Array.from({ length: 60 }, (_, x) => {
      const room = y >= 1 && y <= 12 && ((x >= 1 && x < 11) || (x >= 31 && x <= 58));
      if (y === 4 && x === 2) return 'G';
      if (y === MID && x === 40) return 'H';
      return room || (x >= 11 && x < 31 && y === MID) ? '.' : '#';
    }).join(''),
  );
  return new Game(parseAscii(rows), { diglings: 0, heroAI: false, resources: RICH });
}

/** A paladin with HP to spare, held on the tile. */
function victim(g: Game, x: number, y: number) {
  const u = g.spawnUnit('paladin', g.grid.idx(x, y));
  u.hp = u.maxHp = 5000;
  u.anchor = g.grid.idx(x, y);
  return u;
}

describe('traps', () => {
  it('take a single tile', () => {
    for (const k of KEEPER_BUILDINGS.filter((k) => BUILDINGS[k].trap)) expect(BUILDINGS[k].size, k).toBe(1);
  });

  it('hit harder and re-arm faster on a choke point', () => {
    const g = hall();
    const choke = g.addBuilding('spikes', 28, MID, true);
    const open = g.addBuilding('spikes', 48, 3, true);
    expect(g.onChokePoint(choke)).toBe(true);
    expect(g.onChokePoint(open)).toBe(false);
    const jammed = victim(g, 28, MID);
    const free = victim(g, 48, 3);
    g.step(0.05);
    const armor = UNIT_STATS.paladin.armor;
    expect(free.maxHp - free.hp).toBeCloseTo(BUILDINGS.spikes.trap!.damage - armor);
    expect(jammed.maxHp - jammed.hp).toBeCloseTo(BUILDINGS.spikes.trap!.damage * CONFIG.chokeTrap.power - armor);
    jammed.dead = free.dead = true;
    run(g, BUILDINGS.spikes.trap!.rearm / CONFIG.chokeTrap.rearmSpeed + 0.1);
    expect(choke.cooldown, 'the choke trap is ready again').toBe(0);
    expect(open.cooldown).toBeGreaterThan(0);
  });

  it('leave the heroes they catch Exposed to towers', () => {
    const g = hall();
    g.addBuilding('tar', 48, 3, true);
    const caught = victim(g, 48, 3);
    const missed = victim(g, 52, 3);
    g.step(0.05);
    expect(hasStatus(caught, 'exposed')).toBe(true);
    expect(hasStatus(missed, 'exposed')).toBe(false);
    const tower = g.addBuilding('bonetower', 50, 10, true);
    for (const u of [caught, missed]) u.hp = u.maxHp;
    g.damage(caught, 100, 1, undefined, tower);
    g.damage(missed, 100, 1, undefined, tower);
    expect(caught.maxHp - caught.hp).toBeCloseTo(100 * CONFIG.exposedDamageMul);
    expect(missed.maxHp - missed.hp).toBeCloseTo(100);
    caught.hp = caught.maxHp;
    g.damage(caught, 100);
    expect(caught.maxHp - caught.hp, 'only towers profit').toBeCloseTo(100);
  });

  it('can be upgraded once in the second era', () => {
    const g = hall();
    const trap = g.addBuilding('spikes', 48, 3, true);
    expect(g.queueUpgrade(trap.id)).toBe(false);
    g.techs.add('era2');
    expect(g.queueUpgrade(trap.id)).toBe(true);
    run(g, BUILDINGS.spikes.upgrades![0].time + 0.5);
    expect(trap.level).toBe(2);
    expect(g.trapStats(trap).damage).toBe(BUILDINGS.spikes.upgrades![0].trap!.damage);
    const hero = victim(g, 48, 3);
    g.step(0.05);
    expect(hero.maxHp - hero.hp).toBeCloseTo(BUILDINGS.spikes.upgrades![0].trap!.damage! - UNIT_STATS.paladin.armor);
  });
});
