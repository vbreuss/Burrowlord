import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS, RESOURCE_ERA, TECHS, UNIT_ERA, UNIT_STATS } from '../src/sim/config';
import { RESOURCES, type Cost, type UnitKind } from '../src/sim/types';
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

describe('stone storage', () => {
  it('the Core holds a capped amount of stone and every storage pit adds more', () => {
    const game = makeGame(BASE, { diglings: 0 });
    expect(game.stoneCap()).toBe(CONFIG.stoneCap);
    game.addBuilding('storage', 6, 2, true);
    expect(game.stoneCap()).toBe(CONFIG.stoneCap + CONFIG.stonePerPit);
  });

  it('stone delivered beyond the cap is lost, and the player is told once', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { stone: CONFIG.stoneCap - 5 } });
    const [u] = game.units;
    u.cargo.stone = 20;
    game.deliver(u);
    u.cargo.stone = 20;
    game.deliver(u);
    expect(game.resources.stone, 'the excess spills away').toBe(CONFIG.stoneCap);
    expect(u.cargo.stone).toBe(0);
    expect(game.messages.filter((m) => m.text.includes('Stone storage is full')), 'the warning is throttled').toHaveLength(1);
  });

  it('diglings leave the quarry alone while stone is full', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { stone: CONFIG.stoneCap } });
    game.addBuilding('quarry', 6, 2, true);
    run(game, 20);
    expect(game.units[0].activity, 'quarrying into a full store would only waste the stone').not.toBe('farm');
    expect(game.resources.stone).toBe(CONFIG.stoneCap);
  });
});

describe('burrow gold', () => {
  it('every finished burrow earns 20 gold a minute', () => {
    const game = makeGame(BASE, { diglings: 0, resources: { gold: 0 } });
    run(game, 10);
    expect(game.resources.gold).toBe(0);
    game.addBuilding('burrow', 5, 2, true);
    game.addBuilding('burrow', 8, 2, true);
    run(game, 60.1);
    expect(game.resources.gold, 'two burrows for a minute').toBe(40);
    expect(game.earned.gold).toBe(game.resources.gold);
  });
});

describe('resource tiers', () => {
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
    const rare = RESOURCES.filter((r) => RESOURCE_ERA[r] > 1 && (cost[r] ?? 0) > 0).map((r) => RESOURCE_ERA[r]);
    expect(rare, 'era 1 is built from stone, fungus and gold alone; each later era needs exactly its own rare resource').toEqual(era === 1 ? [] : [era]);
  });
});
