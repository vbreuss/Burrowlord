import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import { HOME, makeGame, RICH, run, runUntil } from './helpers';

describe('placing buildings', () => {
  it('explains why a building cannot go somewhere', () => {
    const game = makeGame(HOME, { resources: RICH });
    expect(game.placementProblem('burrow', 8, 1)).toMatch(/claimed ground/);
    expect(game.placementProblem('burrow', 2, 2)).toMatch(/claimed ground/);
    expect(game.placementProblem('archive', 5, 1)).toMatch(/Warren/);
    expect(game.placementProblem('heart', 5, 1)).toMatch(/cannot/);
    expect(game.placementProblem('burrow', 5, 1)).toBeNull();
    const poor = makeGame(HOME, { resources: { stone: 0 } });
    expect(poor.placementProblem('burrow', 5, 1)).toMatch(/resources/);
  });

  it('cannot build on unexplored ground', () => {
    const game = makeGame(['##############', '#Hcccrrrrcccc#', '#ccccrrrrcccc#', '#ccccrrrrcccc#', '##############'], { resources: RICH });
    expect(game.revealed[game.grid.idx(10, 1)]).toBe(0);
    expect(game.placementProblem('burrow', 10, 1)).toMatch(/claimed ground/);
  });

  it('pays the cost, starts unfinished and blocks its tiles', () => {
    const game = makeGame(HOME, { resources: RICH });
    const b = game.placeBuilding('burrow', 5, 1)!;
    expect(b.built).toBe(false);
    expect(b.hp).toBeLessThan(b.maxHp * 0.2);
    expect(game.resources.stone).toBe(RICH.stone - BUILDINGS.burrow.cost.stone!);
    expect(game.grid.isWalkable(game.grid.idx(6, 2))).toBe(false);
    expect(game.placeBuilding('storage', 6, 2)).toBeNull();
  });

  it('pushes units off the footprint', () => {
    const game = makeGame(HOME, { resources: RICH });
    const c = game.spawnUnit('gnasher', game.grid.idx(6, 2));
    game.placeBuilding('burrow', 5, 1);
    expect(game.grid.isWalkable(game.tileOf(c))).toBe(true);
  });
});

describe('construction', () => {
  it('diglings construct buildings; hit points grow with progress', () => {
    const game = makeGame(HOME, { diglings: 1, resources: RICH });
    const b = game.placeBuilding('burrow', 5, 1)!;
    expect(game.popCap()).toBe(BUILDINGS.heart.pop);
    expect(runUntil(game, () => b.built, BUILDINGS.burrow.buildTime + 10)).not.toBeNull();
    expect(b.hp).toBeGreaterThan(b.maxHp * 0.95);
    expect(game.popCap()).toBe(BUILDINGS.heart.pop! + BUILDINGS.burrow.pop!);
    expect(game.messages.some((m) => m.text.includes('Burrow completed'))).toBe(true);
  });

  it('several builders finish sooner, up to a limit', () => {
    const timeWith = (diglings: number) => {
      const game = makeGame(HOME, { diglings, resources: RICH });
      const b = game.placeBuilding('warpit', 5, 1)!;
      return runUntil(game, () => b.built, 120)!;
    };
    const one = timeWith(1);
    const three = timeWith(3);
    expect(three).toBeLessThan(one * 0.6);
    const game = makeGame(HOME, { diglings: CONFIG.maxBuilders + 2, resources: RICH });
    const b = game.placeBuilding('warpit', 5, 1)!;
    run(game, 1);
    expect(game.units.filter((u) => u.activity === 'build' && u.target === b.id)).toHaveLength(CONFIG.maxBuilders);
  });
});

describe('losing buildings', () => {
  it('demolishing refunds half the cost and frees the ground', () => {
    const game = makeGame(HOME, { resources: RICH });
    const b = game.placeBuilding('burrow', 5, 1)!;
    const stone = game.resources.stone;
    expect(game.demolish(b.id)).toBe(true);
    expect(game.resources.stone).toBe(stone + BUILDINGS.burrow.cost.stone! * CONFIG.demolishRefund);
    expect(game.grid.isWalkable(game.grid.idx(6, 2))).toBe(true);
    expect(game.demolish(game.heart.id)).toBe(false);
  });

  it('destroyed buildings disappear, and losing the heart loses the game', () => {
    const game = makeGame(HOME, { resources: RICH });
    const b = game.placeBuilding('burrow', 5, 1)!;
    game.damage(b, 1e6);
    expect(game.buildings).not.toContain(b);
    expect(game.grid.isWalkable(game.grid.idx(5, 1))).toBe(true);
    game.damage(game.heart, 1e6);
    game.step(0.05);
    expect(game.status).toBe('lost');
  });
});
