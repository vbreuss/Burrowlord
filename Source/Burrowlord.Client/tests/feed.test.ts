import { describe, expect, it } from 'vitest';
import { groupMessages, missingResources, RateTracker } from '../src/ui/feed';
import { buildingActions, runAction } from '../src/ui/tools';
import { TECHS } from '../src/sim/config';
import { makeGame, RICH, run } from './helpers';

const earned = (gold: number) => ({ gold, stone: 0, iron: 0, fungus: 0, souls: 0, crystal: 0 });

describe('income tracking', () => {
  it('the game totals everything delivered and harvested, unaffected by spending', () => {
    const game = makeGame(['#######', '#Hcccr#', '#ccccr#', '#ccccr#', '#######'], { diglings: 1 });
    game.markDigRect(10, 2, 11, 7);
    run(game, 40);
    expect(game.earned.stone).toBeGreaterThan(0);
    const before = game.earned.stone;
    game.pay({ stone: 10 });
    expect(game.earned.stone).toBe(before);
    const hero = game.spawnUnit('squire', game.grid.idx(8, 6));
    game.damage(hero, 1e6);
    expect(game.earned.souls).toBeGreaterThan(0);
  });

  it('rates are per minute over a sliding window and reset when time restarts', () => {
    const t = new RateTracker(60);
    expect(t.update(0, earned(0)).gold).toBe(0);
    for (let s = 1; s <= 30; s++) t.update(s, earned(s * 2));
    expect(t.update(30, earned(60)).gold).toBeCloseTo(120);
    for (let s = 31; s <= 200; s++) t.update(s, earned(60));
    expect(t.update(200, earned(60)).gold).toBe(0);
    expect(t.update(5, earned(0)).gold).toBe(0);
  });
});

describe('toasts', () => {
  it('drop old messages and merge repeats into the newest position', () => {
    const msgs = [
      { text: 'old', time: 0 },
      { text: 'Population limit', time: 10 },
      { text: 'Farm completed', time: 11 },
      { text: 'Population limit', time: 12 },
      { text: 'Population limit', time: 13 },
    ];
    expect(groupMessages(msgs, 14, 8, 5)).toEqual([
      { text: 'Farm completed', count: 1, age: 3 },
      { text: 'Population limit', count: 3, age: 1 },
    ]);
    expect(groupMessages(msgs, 14, 8, 1)).toHaveLength(1);
  });
});

describe('missingResources', () => {
  it('lists what the cost needs more of', () => {
    expect(missingResources(earned(10), { gold: 20, stone: 0 })).toEqual(['gold']);
    expect(missingResources(earned(30), { gold: 20 })).toEqual([]);
  });
});

describe('building actions', () => {
  it('gives the Ember Core one upgrade slot for the next era, first like every upgrade, then its training', () => {
    const game = makeGame(['#####', '#Hcc#', '#ccc#', '#ccc#', '#####'], { resources: RICH });
    const actions = buildingActions(game.heart);
    expect(actions).toEqual([{ type: 'advance' }, ...(['digling', 'gnasher', 'shade', 'warlock', 'horror', 'fiend'] as const).map((unit) => ({ type: 'unit', unit }))]);
    expect(runAction(game, game.heart, actions[0])).toBe(true);
    expect(game.heart.levelUp).toMatchObject({ type: 'tech', tech: 'era2' });
    expect(runAction(game, game.heart, actions[0]), 'one era at a time').toBe(false);
    run(game, TECHS.era2.time + 0.5);
    expect(game.nextEra()).toBe('era3');
    expect(runAction(game, game.heart, actions[0])).toBe(true);
    expect(game.heart.levelUp).toMatchObject({ type: 'tech', tech: 'era3' });
  });

  it('puts the upgrade in the first slot on every building that has one', () => {
    const game = makeGame(['#####', '#Hcc#', '#ccc#', '#ccc#', '#####'], { resources: RICH });
    for (const kind of ['burrow', 'bonetower'] as const) {
      expect(buildingActions(game.addBuilding(kind, 0, 0, false))[0], kind).toEqual({ type: 'upgrade' });
    }
  });
});
