import { describe, expect, it } from 'vitest';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import { makeGame, run } from './helpers';

const MAP = [
  '##############',
  '#Hcccccccccc.#',
  '#ccccccccccc.#',
  '#ccccccccccc.#',
  '##############',
];

const game = (fungus: number) => makeGame(MAP, { resources: { fungus }, heroAI: false });

describe('fighter upkeep', () => {
  it('has every fighter eat fungus by its size, wherever it is, while Diglings eat nothing', () => {
    const g = game(1000);
    const start = g.upkeep();
    expect(start, 'the starting Diglings are free').toBe(0);
    g.spawnUnit('gnasher', g.grid.idx(10, 4));
    g.spawnUnit('horror', g.grid.idx(14, 4));
    expect(g.upkeep()).toBeCloseTo((UNIT_STATS.gnasher.pop + UNIT_STATS.horror.pop) * CONFIG.fighterUpkeep);
    const t = g.addBuilding('bonetower', 18, 2, true);
    const crew = g.spawnUnit('gnasher', g.grid.idx(20, 6));
    g.orderGarrison([crew.id], t.id);
    run(g, 5);
    expect(t.garrison).toEqual([crew]);
    expect(g.upkeep(), 'tower crews eat too').toBeCloseTo((2 * UNIT_STATS.gnasher.pop + UNIT_STATS.horror.pop) * CONFIG.fighterUpkeep);
  });

  it('takes the upkeep out of the fungus stock over time', () => {
    const g = game(1000);
    for (let x = 6; x < 14; x += 2) g.spawnUnit('gnasher', g.grid.idx(x, 6)).stance = 'guard';
    const rate = g.upkeep();
    run(g, 20);
    expect(g.resources.fungus).toBeCloseTo(1000 - rate * 20, -1);
    expect(g.hungry).toBe(false);
  });

  it('leaves fighters hungry and hitting half as hard when the fungus runs out, until fed again', () => {
    const g = game(2);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(10, 4));
    for (const x of [14, 18]) g.spawnUnit('gnasher', g.grid.idx(x, 4)).stance = 'guard';
    gnasher.stance = 'guard';
    const full = g.damageOf(gnasher);
    run(g, 19);
    expect(g.resources.fungus).toBe(0);
    expect(g.hungry).toBe(true);
    expect(g.damageOf(gnasher)).toBeCloseTo(full * CONFIG.hungryDamageMul);
    expect(g.messages.some((m) => m.text.includes('starving'))).toBe(true);

    g.resources.fungus = 500;
    run(g, 5);
    expect(g.hungry).toBe(false);
    expect(g.damageOf(gnasher)).toBe(full);
  });

  it('is no longer hungry once there is nobody left to feed', () => {
    const g = game(2);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(10, 4));
    gnasher.stance = 'guard';
    run(g, 20);
    expect(g.hungry).toBe(true);
    gnasher.dead = true;
    run(g, 1);
    expect(g.hungry).toBe(false);
  });
});
