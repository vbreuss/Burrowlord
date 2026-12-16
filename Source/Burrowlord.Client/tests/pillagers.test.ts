import { describe, expect, it } from 'vitest';
import { pillagerPrey } from '../src/sim/ai';
import { CONFIG } from '../src/sim/config';
import { waveFor } from '../src/sim/waves';
import { makeGame, RICH, run, runUntil } from './helpers';

const MAP = [
  '##################',
  '#Hccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '##################',
];

const pillagersIn = (n: number) => waveFor(n).groups.find((g) => g.kind === 'pillager')?.count ?? 0;

describe('pillagers', () => {
  it('join the waves from wave 8, one more every few waves', () => {
    expect(pillagersIn(CONFIG.pillagersFrom - 1)).toBe(0);
    expect(pillagersIn(CONFIG.pillagersFrom)).toBe(1);
    expect(pillagersIn(CONFIG.pillagersFrom + CONFIG.pillagersEvery)).toBe(2);
  });

  it('prey only on finished farms, quarries, Burrows and braziers that no tower reaches', () => {
    const game = makeGame(MAP, { resources: RICH, heroAI: false });
    const open = game.addBuilding('farm', 2, 8, true);
    const guarded = game.addBuilding('quarry', 26, 8, true);
    game.addBuilding('bonetower', 26, 4, true);
    const burrow = game.addBuilding('burrow', 8, 8, true);
    const site = game.addBuilding('farm', 14, 8, false);
    const storage = game.addBuilding('storage', 20, 2, true);
    expect(game.distanceTo(game.center(game.buildings.find((b) => b.kind === 'bonetower')!), open), 'the open farm lies beyond the tower').toBeGreaterThan(game.towerRange(game.buildings.find((b) => b.kind === 'bonetower')!));
    expect([open, guarded, burrow, site, storage].map((b) => pillagerPrey(game, b))).toEqual([true, false, true, false, false]);
  });

  it('grab what the nearest prey has grown and smash it, and the loot comes back when they die', () => {
    const game = makeGame(MAP, { resources: { fungus: 0 }, heroAI: false });
    const farm = game.addBuilding('farm', 14, 8, true);
    farm.stock = 40;
    const pillager = game.spawnUnit('pillager', game.grid.idx(26, 10));
    pillager.stance = 'aggressive';
    expect(runUntil(game, () => farm.dead, 60), 'the farm falls').not.toBeNull();
    expect(pillager.cargo.fungus, 'it took the stock').toBeGreaterThanOrEqual(40);
    const fungus = game.resources.fungus;
    const loot = pillager.cargo.fungus;
    game.damage(pillager, 1e6);
    expect(game.resources.fungus, 'the loot goes back into your stores').toBe(fungus + loot);
  });

  it('leave a building below half its HP producing nothing until Diglings mend it', () => {
    const game = makeGame(MAP, { resources: { gold: 0 }, heroAI: false });
    const farm = game.addBuilding('farm', 14, 8, true);
    const burrow = game.addBuilding('burrow', 8, 8, true);
    for (const b of [farm, burrow]) b.hp = b.maxHp * (CONFIG.producerDamagedShare - 0.1);
    run(game, 20);
    expect(farm.stock ?? 0).toBe(0);
    expect(game.resources.gold).toBe(0);
    expect(game.goldIncome()).toBe(0);
    game.spawnUnit('digling', game.grid.idx(8, 4));
    expect(runUntil(game, () => farm.hp === farm.maxHp && burrow.hp === burrow.maxHp, 120), 'Diglings mend producers').not.toBeNull();
    run(game, 20);
    expect(farm.stock).toBeGreaterThan(0);
    expect(game.resources.gold).toBeGreaterThan(0);
  });
});
