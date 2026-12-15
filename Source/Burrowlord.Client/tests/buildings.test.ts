import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import { HOME, makeGame, RICH, run, runUntil } from './helpers';

describe('placing buildings', () => {
  it('explains why a building cannot go somewhere', () => {
    const game = makeGame(HOME, { resources: RICH });
    expect(game.placementProblem('burrow', 16, 2)).toMatch(/open floor/);
    expect(game.placementProblem('burrow', 4, 4)).toMatch(/open floor/);
    expect(game.placementProblem('archive', 10, 2)).toMatch(/Blaze Core/);
    expect(game.placementProblem('heart', 10, 2)).toMatch(/cannot/);
    expect(game.placementProblem('burrow', 10, 2)).toBeNull();
    const poor = makeGame(HOME, { resources: { stone: 0 } });
    expect(poor.placementProblem('burrow', 10, 2)).toMatch(/resources/);
  });

  it('pays the cost, starts unfinished and blocks its tiles', () => {
    const game = makeGame(HOME, { resources: RICH });
    const b = game.placeBuilding('burrow', 10, 2)!;
    expect(b.built).toBe(false);
    expect(b.hp).toBeLessThan(b.maxHp * 0.2);
    expect(game.resources.stone).toBe(RICH.stone - BUILDINGS.burrow.cost.stone!);
    expect(game.grid.isWalkable(game.grid.idx(12, 4))).toBe(false);
    expect(game.placeBuilding('storage', 12, 4)).toBeNull();
  });

  it('pushes units off the footprint', () => {
    const game = makeGame(HOME, { resources: RICH });
    const c = game.spawnUnit('gnasher', game.grid.idx(12, 4));
    game.placeBuilding('burrow', 10, 2);
    expect(game.grid.isWalkable(game.tileOf(c))).toBe(true);
  });

  it('remembers the cost of a building refused for lack of resources, but not one refused for its spot', () => {
    const game = makeGame(HOME, { resources: { stone: 0 } });
    expect(game.placeBuilding('burrow', 16, 2)).toBeNull();
    expect(game.shortage, 'a bad spot is no shortage').toBeNull();
    expect(game.placeBuilding('burrow', 10, 2)).toBeNull();
    expect(game.shortage?.cost).toEqual(BUILDINGS.burrow.cost);
  });
});

describe('refused payments', () => {
  it('remember their cost and when they happened, so the resource bar can flash what is missing', () => {
    const game = makeGame(HOME, { resources: { gold: 5 } });
    run(game, 1);
    expect(game.pay({ gold: 10 })).toBe(false);
    expect(game.shortage).toEqual({ time: game.time, cost: { gold: 10 } });
    expect(game.pay({ gold: 5 })).toBe(true);
    expect(game.shortage?.cost, 'a successful payment leaves the last refusal alone').toEqual({ gold: 10 });
  });
});

describe('construction', () => {
  it('diglings construct buildings; hit points grow with progress', () => {
    const game = makeGame(HOME, { diglings: 1, resources: RICH });
    const b = game.placeBuilding('burrow', 10, 2)!;
    expect(game.popCap()).toBe(BUILDINGS.heart.pop);
    expect(runUntil(game, () => b.built, BUILDINGS.burrow.buildTime + 10)).not.toBeNull();
    expect(b.hp).toBeGreaterThan(b.maxHp * 0.95);
    expect(game.popCap()).toBe(BUILDINGS.heart.pop! + BUILDINGS.burrow.pop!);
    expect(game.messages.some((m) => m.text.includes('Burrow completed'))).toBe(true);
  });

  it('several builders finish sooner, up to a limit', () => {
    const timeWith = (diglings: number) => {
      const game = makeGame(HOME, { diglings, resources: RICH });
      const b = game.placeBuilding('burrow', 10, 2)!;
      return runUntil(game, () => b.built, 120)!;
    };
    const one = timeWith(1);
    const three = timeWith(3);
    expect(three).toBeLessThan(one * 0.6);
    const game = makeGame(HOME, { diglings: CONFIG.maxBuilders + 2, resources: RICH });
    const b = game.placeBuilding('burrow', 10, 2)!;
    run(game, 1);
    expect(game.units.filter((u) => u.activity === 'build' && u.target === b.id)).toHaveLength(CONFIG.maxBuilders);
  });
});

describe('moving buildings', () => {
  it('charges a quarter of the base cost in basic resources only', () => {
    const game = makeGame(HOME, { resources: RICH });
    const archive = game.addBuilding('archive', 10, 2, true);
    expect(game.moveCost(archive)).toEqual({ stone: 25, gold: 25 });
    expect(game.moveBuilding(archive.id, 12, 6)).toBe(true);
    expect(game.resources.stone).toBe(RICH.stone - 25);
    expect(game.resources.gold).toBe(RICH.gold - 25);
    expect(game.resources.iron, 'iron is rare, so moving never charges it').toBe(RICH.iron);
  });

  it('moves an unfinished site for free and builds it from scratch to full HP at the new spot', () => {
    const game = makeGame(HOME, { diglings: 1, resources: RICH });
    const b = game.placeBuilding('burrow', 10, 2)!;
    run(game, 3);
    const stone = game.resources.stone;
    expect(game.moveCost(b), 'a site placed in the wrong spot should not cost extra to correct').toEqual({});
    expect(game.moveBuilding(b.id, 12, 6)).toBe(true);
    expect(game.resources.stone).toBe(stone);
    expect(b.progress).toBe(0);
    expect(runUntil(game, () => b.built, BUILDINGS.burrow.buildTime + 10)).not.toBeNull();
    expect(b.x).toBe(12);
    expect(b.hp, 'a site never built has nothing to keep damaged').toBeGreaterThan(b.maxHp * 0.95);
  });

  it('refuses a move the player cannot afford', () => {
    const game = makeGame(HOME, { resources: { stone: 10 } });
    const burrow = game.addBuilding('burrow', 10, 2, true);
    expect(game.placementProblem('burrow', 12, 6, burrow)).toMatch(/move/);
    expect(game.moveBuilding(burrow.id, 12, 6)).toBe(false);
    expect(game.messages.at(-1)?.text).toMatch(/move/);
    expect(game.shortage?.cost).toEqual(game.moveCost(burrow));
    expect(burrow.x).toBe(10);
    expect(burrow.built).toBe(true);
    expect(game.resources.stone).toBe(10);
  });
});

describe('losing buildings', () => {
  it('demolishing refunds half the cost and frees the ground', () => {
    const game = makeGame(HOME, { resources: RICH });
    const b = game.placeBuilding('burrow', 10, 2)!;
    const stone = game.resources.stone;
    expect(game.demolish(b.id)).toBe(true);
    expect(game.resources.stone).toBe(stone + BUILDINGS.burrow.cost.stone! * CONFIG.demolishRefund);
    expect(game.grid.isWalkable(game.grid.idx(12, 4))).toBe(true);
    expect(game.demolish(game.heart.id)).toBe(false);
  });

  it('destroyed buildings disappear, and losing the heart loses the game', () => {
    const game = makeGame(HOME, { resources: RICH });
    const b = game.placeBuilding('burrow', 10, 2)!;
    game.damage(b, 1e6);
    expect(game.buildings).not.toContain(b);
    expect(game.grid.isWalkable(game.grid.idx(10, 2))).toBe(true);
    game.damage(game.heart, 1e6);
    game.step(0.05);
    expect(game.status).toBe('lost');
  });
});
