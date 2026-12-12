import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS, TECHS, UNIT_ERA, UNIT_STATS } from '../src/sim/config';
import type { Cost, Resource, UnitKind } from '../src/sim/types';
import { makeGame, run, runUntil } from './helpers';

const BASE = [
  '##############',
  '#Hccccccccccc#',
  '#cccccccccccc#',
  '#cccccccccccc#',
  '#cccccccccccc#',
  '#cccccccccccc#',
  '##############',
];

describe('stone quarries', () => {
  it('idle diglings work a quarry and haul the stone home, without ever exhausting it', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { stone: 0 } });
    game.addBuilding('quarry', 6, 2, true);
    expect(runUntil(game, () => game.resources.stone > 0, 40)).not.toBeNull();
    expect(runUntil(game, () => game.resources.stone >= CONFIG.quarryYield * 4, 120)).not.toBeNull();
  });
});

describe('burrow gold', () => {
  it('every finished burrow earns a steady trickle of gold', () => {
    const game = makeGame(BASE, { diglings: 0, resources: { gold: 0 } });
    run(game, 10);
    expect(game.resources.gold).toBe(0);
    game.addBuilding('burrow', 5, 2, true);
    game.addBuilding('burrow', 8, 2, true);
    run(game, 10);
    expect(game.resources.gold).toBeCloseTo(20 * CONFIG.burrowGold, 0);
    expect(game.earned.gold).toBe(game.resources.gold);
  });
});

describe('resource tiers', () => {
  const ADVANCED: Record<number, Resource> = { 2: 'iron', 3: 'crystal', 4: 'souls' };
  const items: { name: string; era: number; cost: Cost }[] = [];
  const unitEra = new Map<UnitKind, number>();
  for (const kind of KEEPER_BUILDINGS) {
    const def = BUILDINGS[kind];
    items.push({ name: def.name, era: def.era, cost: def.cost });
    for (const u of def.trains ?? []) unitEra.set(u, def.era);
    for (const up of def.upgrades ?? []) {
      items.push(up);
      for (const u of up.trains ?? []) unitEra.set(u, up.era);
    }
    for (const branch of def.branches ?? []) items.push(branch);
  }
  for (const [u, era] of unitEra) items.push({ name: UNIT_STATS[u].name, era: UNIT_ERA[u] ?? era, cost: UNIT_STATS[u].cost });
  for (const tech of Object.values(TECHS)) items.push(tech);

  it.each(items)('$name costs its era’s advanced resource and none from other eras', ({ era, cost }) => {
    const advanced = Object.values(ADVANCED).filter((r) => (cost[r] ?? 0) > 0);
    expect(advanced, 'era 1 is built from stone, fungus and gold alone; each later era needs exactly its own rare resource').toEqual(era === 1 ? [] : [ADVANCED[era]]);
  });
});
