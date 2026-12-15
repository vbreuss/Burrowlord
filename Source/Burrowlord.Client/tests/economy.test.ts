import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS, RESOURCE_ERA, TECHS, UNIT_ERA, UNIT_STATS } from '../src/sim/config';
import { t } from '../src/i18n';
import { RESOURCES, type Cost, type TechId, type UnitKind } from '../src/sim/types';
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
  it('idle diglings fetch the stone a quarry yields and haul it home, without ever exhausting it', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { stone: 0 } });
    game.addBuilding('quarry', 12, 4, true);
    expect(runUntil(game, () => game.resources.stone > 0, 60)).not.toBeNull();
    expect(runUntil(game, () => game.resources.stone >= 4 * game.carryCap('stone'), 240)).not.toBeNull();
  });
});

describe('stone storage', () => {
  it('keeps every bit of stone delivered, however much there already is, without any Storage Pit', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { stone: 2000 } });
    const [u] = game.units;
    u.cargo.stone = 20;
    game.deliver(u);
    expect(game.resources.stone, 'stone has no storage limit').toBe(2020);
    expect(u.cargo.stone).toBe(0);
  });

  it('diglings keep working a quarry however much stone is stored', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { stone: 2000 } });
    game.addBuilding('quarry', 12, 4, true);
    expect(runUntil(game, () => game.resources.stone > 2000, 90), 'a large stockpile must not stop quarrying').not.toBeNull();
  });
});

describe('burrow gold', () => {
  it('every finished burrow earns 30 gold a minute', () => {
    const game = makeGame(BASE, { diglings: 0, resources: { gold: 0 } });
    run(game, 10);
    expect(game.resources.gold).toBe(0);
    game.addBuilding('burrow', 10, 4, true);
    game.addBuilding('burrow', 16, 4, true);
    run(game, 60.1);
    expect(game.resources.gold, 'two burrows for a minute').toBe(60);
    expect(game.earned.gold).toBe(game.resources.gold);
  });

  it('pays each burrow’s gold in chunks every pay interval, each shown at the burrow', () => {
    const game = makeGame(BASE, { diglings: 0, resources: { gold: 0 } });
    const burrow = game.addBuilding('burrow', 10, 4, true);
    const chunk = Math.round(CONFIG.burrowGold * CONFIG.burrowPayInterval);
    const amounts = new Set<number>();
    for (let k = 0; k < Math.round(60.1 / 0.05); k++) {
      game.step(0.05);
      amounts.add(game.resources.gold);
    }
    const payouts = 60 / CONFIG.burrowPayInterval;
    expect(game.resources.gold, 'one burrow for a minute').toBe(30);
    expect([...amounts], 'gold only arrives in whole chunks').toEqual(Array.from({ length: payouts + 1 }, (_, k) => k * chunk));
    const paid = game.effects.filter((e) => e.type === 'deliver' && e.resource === 'gold');
    expect(paid, 'every chunk floats up from the burrow').toEqual(Array(payouts).fill({ type: 'deliver', ...game.center(burrow), resource: 'gold', amount: chunk }));
  });

  it('pays more gold at each level of the burrow', () => {
    const minuteAt = (level: number) => {
      const game = makeGame(BASE, { diglings: 0, resources: { gold: 0 } });
      game.addBuilding('burrow', 10, 4, true).level = level;
      run(game, 60.1);
      return game.resources.gold;
    };
    expect([1, 2, 3, 4].map(minuteAt)).toEqual([30, 36, 48, 60]);
  });

  it('makes every further burrow cost more stone, counting those still being built but not the destroyed', () => {
    const game = makeGame(BASE, { diglings: 0, resources: { stone: 1000 } });
    const base = BUILDINGS.burrow.cost.stone!;
    expect(game.buildingCost('burrow').stone).toBe(base);
    game.addBuilding('burrow', 10, 4, true);
    expect(game.buildingCost('burrow').stone).toBe(base + CONFIG.burrowCostStep);
    expect(game.placeBuilding('burrow', 16, 4)).not.toBeNull();
    expect(game.resources.stone, 'the second burrow was paid at the raised price').toBe(1000 - base - CONFIG.burrowCostStep);
    expect(game.buildingCost('burrow').stone, 'the unfinished one counts too').toBe(base + 2 * CONFIG.burrowCostStep);
    game.buildings.find((b) => b.kind === 'burrow')!.dead = true;
    expect(game.buildingCost('burrow').stone).toBe(base + CONFIG.burrowCostStep);
    expect(game.buildingCost('farm'), 'other buildings keep their price').toEqual(BUILDINGS.farm.cost);
  });

  it('an unpowered burrow earns nothing', () => {
    const hall = ['################################', ...Array.from({ length: 5 }, (_, k) => (k === 0 ? '#H' : '#c') + 'c'.repeat(29) + '#'), '################################'];
    const game = makeGame(hall, { diglings: 0, resources: { gold: 0 }, heroAI: false });
    const burrow = game.addBuilding('burrow', 56, 4, true);
    expect(game.isPowered(burrow), 'the burrow stands beyond the Core’s reach').toBe(false);
    run(game, 60.1);
    expect(game.resources.gold).toBe(0);
    expect(game.effects.some((e) => e.type === 'deliver' && e.resource === 'gold')).toBe(false);
  });
});

describe('core fungus', () => {
  it('the Core grows a little fungus on its own, in chunks shown at the Core', () => {
    const game = makeGame(BASE, { diglings: 0, resources: { fungus: 0 } });
    run(game, 60.1);
    expect(game.resources.fungus).toBe(Math.round(CONFIG.coreFungus * 60));
    const chunk = Math.round(CONFIG.coreFungus * CONFIG.burrowPayInterval);
    expect(game.effects.filter((e) => e.type === 'deliver' && e.resource === 'fungus')).toEqual(Array(6).fill({ type: 'deliver', ...game.center(game.heart), resource: 'fungus', amount: chunk }));
  });
});

describe('resource tiers', () => {
  const items: { name: string; era: number; cost: Cost }[] = [];
  const unitEra = new Map<UnitKind, number>();
  for (const kind of KEEPER_BUILDINGS) {
    const def = BUILDINGS[kind];
    const text = t().buildings[kind];
    items.push({ name: text.name, era: def.era, cost: def.cost });
    for (const u of def.trains ?? []) unitEra.set(u, def.era);
    (def.upgrades ?? []).forEach((up, k) => {
      if (!def.farm) items.push({ name: text.upgrades![k], era: up.era, cost: up.cost });
      for (const u of up.trains ?? []) unitEra.set(u, up.era);
    });
    (def.branches ?? []).forEach((branch, k) => items.push({ name: text.branches![k].name, era: branch.era, cost: branch.cost }));
  }
  for (const [u, era] of unitEra) items.push({ name: t().units[u].name, era: UNIT_ERA[u] ?? era, cost: UNIT_STATS[u].cost });
  for (const [id, tech] of Object.entries(TECHS)) items.push({ name: t().techs[id as TechId].name, era: tech.era, cost: tech.cost });

  it.each(items)('$name costs its era’s advanced resource and none from other eras', ({ era, cost }) => {
    const rare = RESOURCES.filter((r) => RESOURCE_ERA[r] > 1 && (cost[r] ?? 0) > 0).map((r) => RESOURCE_ERA[r]);
    expect(rare, 'era 1 is built from stone, fungus and gold alone; each later era needs exactly its own rare resource').toEqual(era === 1 ? [] : [era]);
  });

  it.each(KEEPER_BUILDINGS.filter((kind) => BUILDINGS[kind].farm))('%s upgrades cost basic resources, and souls from Era 3 on', (kind) => {
    for (const up of BUILDINGS[kind].upgrades!) {
      const rare = RESOURCES.filter((r) => RESOURCE_ERA[r] > 1 && (up.cost[r] ?? 0) > 0);
      expect(rare, `the Era ${up.era} upgrade`).toEqual(up.era >= 3 ? ['souls'] : []);
    }
  });
});
