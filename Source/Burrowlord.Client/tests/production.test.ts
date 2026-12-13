import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, UNIT_STATS } from '../src/sim/config';
import { makeGame, RICH, run, runUntil } from './helpers';

const BASE = [
  '##############',
  '#HcccWcccFccc#',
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
    const game = makeGame(BASE, { resources: { fungus: 100 } });
    expect(game.queueUnit(game.heart.id, 'digling')).toBe(true);
    expect(game.resources.fungus).toBe(100 - UNIT_STATS.digling.cost.fungus!);
    run(game, UNIT_STATS.digling.trainTime - 0.5);
    expect(game.diglingCount()).toBe(0);
    run(game, 1);
    expect(game.diglingCount()).toBe(1);
    expect(game.queueUnit(game.heart.id, 'digling')).toBe(true);
    expect(game.queueUnit(game.heart.id, 'digling')).toBe(false);
  });

  it('only trains what the building offers, and only once it is built', () => {
    const game = makeGame(BASE, { resources: RICH });
    const pit = game.buildings.find((b) => b.kind === 'warpit')!;
    expect(game.queueUnit(pit.id, 'digling')).toBe(false);
    expect(game.queueUnit(pit.id, 'gnasher')).toBe(true);
    const site = game.placeBuilding('warpit', 14, 8)!;
    expect(game.queueUnit(site.id, 'gnasher')).toBe(false);
  });

  it('limits the queue length and refunds cancelled items', () => {
    const game = makeGame(BASE, { resources: RICH });
    for (let k = 0; k < CONFIG.queueLimit; k++) expect(game.queueUnit(game.heart.id, 'digling')).toBe(true);
    expect(game.queueUnit(game.heart.id, 'digling')).toBe(false);
    const fungus = game.resources.fungus;
    expect(game.cancelQueued(game.heart.id, 4)).toBe(true);
    expect(game.resources.fungus).toBe(fungus + UNIT_STATS.digling.cost.fungus!);
  });

  it('pauses training while the population is at its cap', () => {
    const game = makeGame(BASE, { resources: RICH, diglings: BUILDINGS.heart.pop });
    for (const u of game.units) u.thinkTimer = 1e9;
    game.queueUnit(game.heart.id, 'digling');
    run(game, UNIT_STATS.digling.trainTime + 2);
    expect(game.diglingCount()).toBe(BUILDINGS.heart.pop);
    expect(game.messages.some((m) => m.text.includes('Population limit'))).toBe(true);
    game.addBuilding('burrow', 18, 8, true);
    run(game, UNIT_STATS.digling.trainTime + 0.5);
    expect(game.diglingCount()).toBe(BUILDINGS.heart.pop! + 1);
  });

  it('new fighters walk to the rally point and guard it', () => {
    const game = makeGame(BASE, { resources: RICH });
    const pit = game.buildings.find((b) => b.kind === 'warpit')!;
    const rally = game.grid.idx(20, 10);
    expect(game.setRally(pit.id, rally)).toBe(true);
    game.queueUnit(pit.id, 'gnasher');
    run(game, UNIT_STATS.gnasher.trainTime + 8);
    const [g] = game.creatures();
    expect(g.kind).toBe('gnasher');
    expect(game.tileOf(g)).toBe(rally);
    expect(g.stance).toBe('guard');
  });
});

describe('fungus farms', () => {
  it('idle diglings tend farms and haul the fungus home', () => {
    const game = makeGame(BASE, { diglings: 1, resources: { fungus: 0 } });
    expect(runUntil(game, () => game.resources.fungus > 0, 40)).not.toBeNull();
    expect(game.resources.fungus).toBe(CONFIG.farmYield);
  });

  it('farms get a tender even while there is digging to do, but never more than half the diglings', () => {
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
    game.markDigRect(18, 2, 37, 13);
    let maxFarmers = 0;
    const done = runUntil(game, () => {
      maxFarmers = Math.max(maxFarmers, game.units.filter((u) => u.activity === 'farm').length);
      return game.resources.fungus > 0 && game.resources.stone > 0;
    }, 60);
    expect(done).not.toBeNull();
    expect(maxFarmers).toBe(1);
  });

  it('a farm takes only one worker at a time', () => {
    const game = makeGame(BASE, { diglings: 3 });
    run(game, 15);
    expect(game.units.filter((u) => u.activity === 'farm')).toHaveLength(1);
  });
});

describe('storage pits', () => {
  it('tiles next to finished storage pits accept deliveries', () => {
    const game = makeGame(BASE, { resources: RICH });
    const pit = game.placeBuilding('storage', 18, 8)!;
    const beside = game.grid.idx(22, 8);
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

describe('War Pit upgrades', () => {
  it('grows into the Shadow Spire and then the Beast Den, each unlocking new creatures and housing more', () => {
    const game = makeGame(BASE, { resources: RICH });
    const pit = game.buildings.find((b) => b.kind === 'warpit')!;
    const [spire, den] = BUILDINGS.warpit.upgrades!;
    const finish = (time: number) => run(game, time + 0.5);
    const cap = game.popCap();
    expect(game.queueUnit(pit.id, 'shade'), 'Shades need the Shadow Spire').toBe(false);
    expect(game.queueUpgrade(pit.id), 'the Spire needs the Blaze Core').toBe(false);

    game.techs.add('era2');
    expect(game.queueUpgrade(pit.id)).toBe(true);
    finish(spire.time);
    expect(pit.level).toBe(2);
    expect(game.trainable(pit)).toEqual(['gnasher', 'shade', 'warlock']);
    expect(game.popCap()).toBe(cap + spire.pop!);
    expect(game.queueUpgrade(pit.id), 'the Den needs the Inferno Core').toBe(false);

    game.techs.add('era3');
    expect(game.queueUpgrade(pit.id)).toBe(true);
    finish(den.time);
    expect(pit.level).toBe(3);
    expect(game.trainable(pit)).toContain('horror');
    expect(game.popCap()).toBe(cap + spire.pop! + den.pop!);
    expect(game.queueUpgrade(pit.id), 'nothing beyond the Beast Den').toBe(false);
    expect(game.queueUnit(pit.id, 'horror')).toBe(true);
  });

  it('is no longer a separate building in the build menu', () => {
    expect(Object.keys(BUILDINGS)).not.toContain('spire');
    expect(Object.keys(BUILDINGS)).not.toContain('den');
  });
});
