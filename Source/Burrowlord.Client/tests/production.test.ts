import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, UNIT_STATS } from '../src/sim/config';
import { walkCost } from '../src/sim/ai';
import type { Game } from '../src/sim/game';
import { findPath } from '../src/sim/path';
import { makeGame, RICH, run, runUntil } from './helpers';

const BASE = [
  '##############',
  '#HccccccFcccc#',
  '#cccccccccccc#',
  '#cccccccccccc#',
  '#cccccccccccc#',
  '#cccccccccccc#',
  '#cccccccccccc#',
  '#cccccccccccc#',
  '##############',
];

describe('training units', () => {
  it('the heart trains diglings for fungus', () => {
    const first = CONFIG.diglingBaseCost;
    const second = CONFIG.diglingBaseCost + CONFIG.diglingCostStep;
    const game = makeGame(BASE, { resources: { fungus: first + second } });
    expect(game.queueUnit(game.heart.id, 'digling')).toBe(true);
    expect(game.resources.fungus).toBe(second);
    run(game, UNIT_STATS.digling.trainTime - 0.5);
    expect(game.diglingCount()).toBe(0);
    run(game, 1);
    expect(game.diglingCount()).toBe(1);
    expect(game.queueUnit(game.heart.id, 'digling')).toBe(true);
    expect(game.queueUnit(game.heart.id, 'digling')).toBe(false);
  });

  it('trains fighters in the Core, not in other buildings', () => {
    const game = makeGame(BASE, { resources: RICH });
    const burrow = game.addBuilding('burrow', 18, 8, true);
    expect(game.queueUnit(burrow.id, 'gnasher')).toBe(false);
    expect(game.queueUnit(game.heart.id, 'gnasher')).toBe(true);
  });

  it('limits the queue length and refunds cancelled items', () => {
    const game = makeGame(BASE, { resources: RICH });
    for (let k = 0; k < CONFIG.queueLimit; k++) expect(game.queueUnit(game.heart.id, 'digling')).toBe(true);
    expect(game.queueUnit(game.heart.id, 'digling')).toBe(false);
    const fungus = game.resources.fungus;
    expect(game.cancelQueued(game.heart.id, 4)).toBe(true);
    expect(game.resources.fungus).toBe(fungus + CONFIG.diglingBaseCost + 4 * CONFIG.diglingCostStep);
  });

  it('pauses training while the population is at its cap', () => {
    const game = makeGame(BASE, { resources: RICH });
    for (let k = 0; k < BUILDINGS.heart.pop!; k++) game.spawnUnit('gnasher', game.grid.idx(4 + 2 * k, 13)).thinkTimer = 1e9;
    game.queueUnit(game.heart.id, 'gnasher');
    run(game, UNIT_STATS.gnasher.trainTime + 2);
    expect(game.creatures()).toHaveLength(BUILDINGS.heart.pop!);
    expect(game.messages.some((m) => m.text.includes('Population limit'))).toBe(true);
    game.addBuilding('burrow', 14, 8, true);
    run(game, UNIT_STATS.gnasher.trainTime + 0.5);
    expect(game.creatures()).toHaveLength(BUILDINGS.heart.pop! + 1);
  });

  it('new fighters walk to the rally point and guard it', () => {
    const game = makeGame(BASE, { resources: RICH });
    const rally = game.grid.idx(20, 10);
    expect(game.setRally(game.heart.id, rally)).toBe(true);
    game.queueUnit(game.heart.id, 'gnasher');
    run(game, UNIT_STATS.gnasher.trainTime + 8);
    const [g] = game.creatures();
    expect(g.kind).toBe('gnasher');
    expect(game.tileOf(g)).toBe(rally);
    expect(g.stance).toBe('guard');
  });
});

describe('fungus farms', () => {
  /** Fungus Diglings brought home, leaving out what the Core grows by itself. */
  const farmDeliveries = (game: Game) =>
    game.effects.flatMap((e) => (e.type === 'deliver' && e.resource === 'fungus' && game.tileOf(e) !== game.tileOf(game.center(game.heart)) ? [e] : []));

  it('idle diglings fetch a full pack once the farm has grown one, and haul it home', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { fungus: 0 } });
    const farm = game.buildings.find((b) => b.kind === 'farm')!;
    const [u] = game.units;
    const grown = runUntil(game, () => u.activity === 'farm', 120)!;
    expect(grown, 'nobody walks to a farm that has not grown a pack yet').toBeGreaterThanOrEqual(game.carryCap('fungus') / game.farmGrowth(farm) - 1);
    expect(runUntil(game, () => farmDeliveries(game).length > 0, 60)).not.toBeNull();
    expect(farmDeliveries(game)[0]).toMatchObject({ amount: game.carryCap('fungus') });
  });

  it('brings in more fungus with more farms, not with more diglings', () => {
    const fungus = (farms: number, diglings: number) => {
      const game = makeGame(BASE, { diglings, resources: { fungus: 0 } });
      for (const x of [8, 16].slice(0, farms - 1)) game.addBuilding('farm', x, 8, true);
      const minutes = 4;
      run(game, minutes * 60);
      return game.earned.fungus - Math.round(CONFIG.coreFungus * 60) * minutes;
    };
    const one = fungus(1, 4);
    expect(one, 'a single farm grows only so much').toBeLessThanOrEqual(CONFIG.farmGrowth.fungus! * 240);
    expect(fungus(1, 1), 'extra diglings do not make one farm grow faster').toBeGreaterThanOrEqual(one - CONFIG.carry.fungus);
    expect(fungus(3, 4), 'three farms bring in about three times as much').toBeGreaterThanOrEqual(2.5 * one);
  });

  it('a farm grows only while powered, and stops once its stock is full', () => {
    const hall = ['################################', ...Array.from({ length: 5 }, (_, k) => (k === 0 ? '#H' : '#c') + 'c'.repeat(29) + '#'), '################################'];
    const game = makeGame(hall, { heroAI: false });
    const near = game.addBuilding('farm', 16, 4, true);
    const far = game.addBuilding('farm', 56, 4, true);
    expect(game.isPowered(far), 'the far farm stands beyond the Core’s reach').toBe(false);
    run(game, 60);
    expect(near.stock).toBeCloseTo(CONFIG.farmGrowth.fungus! * 60, 0);
    expect(far.stock ?? 0).toBe(0);
    run(game, 120);
    expect(near.stock, 'growth stops at the farm’s stock').toBe(game.farmCap(near));
  });

  it.each(['farm', 'quarry'] as const)('each upgrade of a %s makes it grow faster and hold more, the last one twice as much', (kind) => {
    const game = makeGame(BASE);
    const b = game.addBuilding(kind, 16, 8, true);
    const at = (level: number) => {
      b.level = level;
      return [game.farmGrowth(b), game.farmCap(b)];
    };
    const [growth, cap] = at(1);
    expect([2, 3, 4].map(at)).toEqual([1.25, 1.5, 2].map((m) => [growth * m, cap * m]));
  });

  it('a farm with a full pack grown is fetched even while there is digging to do, by one digling at a time', () => {
    const game = makeGame(
      [
        '####################',
        '#HcccFcccrrrrrrrrrr#',
        '#ccccccccrrrrrrrrrr#',
        '#ccccccccrrrrrrrrrr#',
        '#ccccccccrrrrrrrrrr#',
        '#ccccccccrrrrrrrrrr#',
        '#ccccccccrrrrrrrrrr#',
        '####################',
      ],
      { diglings: 4, resources: { fungus: 0, stone: 0 } },
    );
    game.buildings.find((b) => b.kind === 'farm')!.stock = 60;
    game.markDigRect(18, 2, 37, 13);
    let maxFarmers = 0;
    const done = runUntil(game, () => {
      maxFarmers = Math.max(maxFarmers, game.units.filter((u) => u.activity === 'farm').length);
      return farmDeliveries(game).length > 0 && game.resources.stone > 0;
    }, 60);
    expect(done).not.toBeNull();
    expect(maxFarmers).toBe(1);
  });

  it('a tender keeps harvesting until its pack is full, and takes only what grew', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { fungus: 0 } });
    game.techs.add('bigPacks');
    const farm = game.buildings.find((b) => b.kind === 'farm')!;
    farm.stock = game.farmCap(farm);
    expect(runUntil(game, () => farmDeliveries(game).length > 0, 60)).not.toBeNull();
    expect(farmDeliveries(game)[0]).toMatchObject({ amount: game.carryCap('fungus') });
    expect(farm.stock, 'the pack came out of the farm’s stock').toBeLessThan(game.farmCap(farm) - game.carryCap('fungus') + 10);
  });

  it('a farm with priority is fetched before anything gets built', () => {
    const tended = (priority: boolean) => {
      const game = makeGame(BASE, { diglings: 1, resources: RICH });
      const farm = game.buildings.find((b) => b.kind === 'farm')!;
      farm.priority = priority;
      farm.stock = 60;
      game.addBuilding('storage', 14, 10, false);
      const u = game.units.find((o) => o.kind === 'digling')!;
      run(game, 2);
      return u.activity;
    };
    expect(tended(false)).toBe('build');
    expect(tended(true)).toBe('farm');
  });

  it('a farm takes only one worker at a time', () => {
    const game = makeGame(BASE, { diglings: 3 });
    game.buildings.find((b) => b.kind === 'farm')!.stock = 60;
    run(game, 3);
    expect(game.units.filter((u) => u.activity === 'farm')).toHaveLength(1);
  });

  it.each(['farm', 'quarry', 'storage'] as const)('a %s filling a corridor lets creatures through only if it is a farm or quarry', (kind) => {
    const game = makeGame([
      '################',
      '#Hcc############',
      '#ccc############',
      '#ccccccccccccc##',
      '#ccccccccccccc##',
      '################',
    ]);
    game.addBuilding(kind, 16, 6, true);
    const path = findPath(game.grid, game.grid.idx(24, 7), (i) => i === game.grid.idx(8, 7), walkCost(game));
    expect(path !== null).toBe(!!BUILDINGS[kind].farm);
  });
});

describe('storage pits', () => {
  it('tiles next to finished storage pits accept deliveries', () => {
    const game = makeGame(BASE, { resources: RICH });
    const pit = game.placeBuilding('storage', 14, 8)!;
    const beside = game.grid.idx(18, 8);
    expect(game.isDropOff(beside)).toBe(false);
    game.advanceConstruction(pit, 100);
    expect(game.isDropOff(beside)).toBe(true);
  });
});

describe('Digling refill', () => {
  it('starts a real game with five Diglings', () => {
    expect(CONFIG.startDiglings).toBe(5);
  });

  it('has the Core grow lost Diglings back for free, one at a time, up to the starting number', () => {
    const game = makeGame(BASE, { diglings: 3 });
    const gold = game.resources.gold;
    for (const u of game.units.slice(0, 2)) u.dead = true;
    run(game, CONFIG.diglingRefill - 1);
    expect(game.diglingCount(), 'regrowing takes time').toBe(1);
    run(game, 2);
    expect(game.diglingCount()).toBe(2);
    run(game, CONFIG.diglingRefill);
    expect(game.diglingCount()).toBe(3);
    run(game, CONFIG.diglingRefill * 2);
    expect(game.diglingCount(), 'never beyond the starting number').toBe(3);
    expect(game.resources.gold, 'regrown Diglings cost nothing').toBe(gold);
  });
});

describe('Diglings outside population', () => {
  it('lets the Core train a fighter with five Diglings and no Burrow', () => {
    const game = makeGame(BASE, { resources: RICH, diglings: 5 });
    expect(game.queueUnit(game.heart.id, 'gnasher')).toBe(true);
    run(game, UNIT_STATS.gnasher.trainTime + 0.5);
    expect(game.creatures().map((u) => u.kind), 'Diglings do not fill the Core\'s population').toEqual(['gnasher']);
  });

  it('counts only fighters as population', () => {
    const game = makeGame(BASE, { diglings: 5 });
    expect(game.popUsed()).toBe(0);
    game.spawnUnit('gnasher', game.grid.idx(10, 4));
    expect(game.popUsed()).toBe(UNIT_STATS.gnasher.pop);
  });

  it('raises the Digling price with every Digling owned, held or queued', () => {
    const game = makeGame(BASE, { resources: RICH, diglings: 5 });
    const price = (owned: number) => CONFIG.diglingBaseCost + CONFIG.diglingCostStep * owned;
    expect(game.unitCost('digling')).toEqual({ fungus: 125 });
    expect(game.pickUp(game.units[0].id)).toBe(true);
    expect(game.unitCost('digling'), 'a Digling in the hand still counts').toEqual({ fungus: price(5) });
    const fungus = game.resources.fungus;
    for (let k = 0; k < 4; k++) expect(game.queueUnit(game.heart.id, 'digling')).toBe(true);
    expect(game.resources.fungus, 'each queued Digling raises the next one\'s price').toBe(fungus - price(5) - price(6) - price(7) - price(8));
    expect(game.unitCost('digling'), 'the 10th Digling').toEqual({ fungus: 185 });
    expect(game.unitCost('gnasher')).toEqual(UNIT_STATS.gnasher.cost);
  });

  it('refunds exactly what a cancelled Digling cost', () => {
    const game = makeGame(BASE, { resources: RICH, diglings: 5 });
    const fungus = game.resources.fungus;
    game.queueUnit(game.heart.id, 'digling');
    game.queueUnit(game.heart.id, 'digling');
    expect(game.cancelQueued(game.heart.id, 0)).toBe(true);
    expect(game.resources.fungus, 'the 125 paid for the first comes back, not today\'s price').toBe(fungus - 140);
    expect(game.cancelQueued(game.heart.id, 0)).toBe(true);
    expect(game.resources.fungus).toBe(fungus);
  });
});

describe('fighters by era', () => {
  it('unlocks stronger fighters in the Core as it grows', () => {
    const game = makeGame(BASE, { resources: RICH });
    const core = game.heart.id;
    expect(game.queueUnit(core, 'shade'), 'Shades need the Blaze Core').toBe(false);
    expect(game.queueUnit(core, 'warlock'), 'Warlocks need the Blaze Core').toBe(false);
    game.techs.add('era2');
    expect(game.queueUnit(core, 'shade')).toBe(true);
    expect(game.queueUnit(core, 'warlock')).toBe(true);
    expect(game.queueUnit(core, 'horror'), 'Horrors need the Inferno Core').toBe(false);
    game.techs.add('era3');
    expect(game.queueUnit(core, 'horror')).toBe(true);
    expect(game.queueUnit(core, 'fiend'), 'Fiends need the Abyssal Core').toBe(false);
    game.techs.add('era4');
    expect(game.queueUnit(core, 'fiend')).toBe(true);
  });

  it('keeps training while the Core grows into the next era', () => {
    const game = makeGame(BASE, { resources: RICH });
    expect(game.queueTech(game.heart.id, 'era2')).toBe(true);
    for (let k = 0; k < CONFIG.queueLimit; k++) expect(game.queueUnit(game.heart.id, 'gnasher'), 'the era advance takes no queue slot').toBe(true);
    run(game, UNIT_STATS.gnasher.trainTime + 0.5);
    expect(game.creatures().filter((u) => u.kind === 'gnasher'), 'training does not wait for the era advance').toHaveLength(1);
    expect(game.heart.levelUp).toMatchObject({ type: 'tech', tech: 'era2' });
  });
});
