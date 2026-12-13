import { describe, expect, it } from 'vitest';
import { groupMessages, missingResources, RateTracker } from '../src/ui/feed';
import { buildingActions, runAction } from '../src/ui/tools';
import { TECHS } from '../src/sim/config';
import type { MessageLevel } from '../src/sim/game';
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
      { text: 'old', time: 0, level: 'info' as const },
      { text: 'Population limit', time: 10, level: 'info' as const },
      { text: 'Farm completed', time: 11, level: 'info' as const },
      { text: 'Population limit', time: 12, level: 'info' as const },
      { text: 'Population limit', time: 13, level: 'info' as const },
    ];
    expect(groupMessages(msgs, 14, 8, 5)).toEqual([
      { text: 'Farm completed', count: 1, age: 3, level: 'info', at: undefined },
      { text: 'Population limit', count: 3, age: 1, level: 'info', at: undefined },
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

describe('toast priorities', () => {
  const msg = (text: string, time: number, level: MessageLevel = 'info', at?: { x: number; y: number }) => ({ text, time, level, at });

  it('never turns routine messages into toasts', () => {
    const msgs = [msg('A Squire has been slain.', 1, 'routine'), msg('Your Gnasher was killed!', 2, 'routine'), msg('Farm completed.', 3)];
    expect(groupMessages(msgs, 4, 8, 4).map((t) => t.text)).toEqual(['Farm completed.']);
  });

  it('keeps every critical toast when info floods the window', () => {
    const msgs = [
      ...[0, 1, 2, 3].map((k) => msg(`critical ${k}`, k, 'critical', { x: k, y: k })),
      ...[0, 1, 2, 3, 4, 5].map((k) => msg(`info ${k}`, 4 + k)),
    ];
    const toasts = groupMessages(msgs, 10, 20, 4);
    expect(toasts.map((t) => t.text)).toEqual(['critical 0', 'critical 1', 'critical 2', 'critical 3']);
    expect(toasts[2]).toMatchObject({ level: 'critical', at: { x: 2, y: 2 } });
    expect(groupMessages(msgs.slice(2), 10, 20, 4).map((t) => t.text), 'info fills the slots critical toasts leave free').toEqual(['critical 2', 'critical 3', 'info 4', 'info 5']);
  });

  it('keeps a critical toast for at least 6 s even when the default ttl is shorter', () => {
    const msgs = [msg('Your Farm was destroyed!', 0, 'critical'), msg('Farm completed.', 0)];
    expect(groupMessages(msgs, 5.9, 3, 4).map((t) => t.text)).toEqual(['Your Farm was destroyed!']);
    expect(groupMessages(msgs, 6.1, 3, 4)).toEqual([]);
  });

  it('merges repeats only within the same level', () => {
    const msgs = [msg('Power!', 1, 'critical'), msg('Power!', 2), msg('Power!', 3, 'critical'), msg('Power!', 4)];
    expect(groupMessages(msgs, 5, 8, 4)).toEqual([
      { text: 'Power!', count: 2, age: 2, level: 'critical', at: undefined },
      { text: 'Power!', count: 2, age: 1, level: 'info', at: undefined },
    ]);
  });
});

describe('message classification', () => {
  it('logs an escaped shard as critical at the place it escaped', () => {
    const game = makeGame(['#######', '#Hcccr#', '#ccccr#', '#ccccr#', '#######']);
    const hero = game.spawnUnit('squire', game.grid.idx(8, 6));
    hero.shard = 5;
    game.escape(hero);
    expect(game.messages.at(-1)).toMatchObject({ level: 'critical', at: { x: hero.x, y: hero.y } });
  });

  it('logs a slain squire as routine', () => {
    const game = makeGame(['#######', '#Hcccr#', '#ccccr#', '#ccccr#', '#######']);
    game.damage(game.spawnUnit('squire', game.grid.idx(8, 6)), 1e6);
    expect(game.messages.at(-1)).toMatchObject({ level: 'routine' });
  });
});
