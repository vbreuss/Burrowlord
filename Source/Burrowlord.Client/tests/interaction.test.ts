import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { RESOURCES, Tile } from '../src/sim/types';
import { TwoStep } from '../src/ui/confirm';
import { DEMOLISH_CONFIRM, demolishKey } from '../src/ui/tools';
import { HOME, makeGame, RICH, run } from './helpers';

describe('demolishing with the keyboard', () => {
  const setup = () => {
    const game = makeGame(HOME, { resources: RICH });
    return { game, b: game.addBuilding('burrow', 10, 2, true), arm: new TwoStep<number>(DEMOLISH_CONFIRM) };
  };

  it('needs a second Delete press within the confirm window', () => {
    const { game, b, arm } = setup();
    demolishKey(game, arm, 'Delete', b, 10);
    expect(game.building(b.id), 'one press only arms the demolish').toBeDefined();
    demolishKey(game, arm, 'Delete', b, 11.5);
    expect(game.building(b.id), 'a second press within 2 s demolishes').toBeUndefined();
  });

  it('lets the arm run out', () => {
    const { game, b, arm } = setup();
    demolishKey(game, arm, 'Delete', b, 10);
    demolishKey(game, arm, 'Delete', b, 13);
    expect(game.building(b.id), 'presses 3 s apart never demolish').toBeDefined();
  });

  it('ignores Backspace', () => {
    const { game, b, arm } = setup();
    expect(demolishKey(game, arm, 'Backspace', b, 10)).toBe(false);
    expect(demolishKey(game, arm, 'Backspace', b, 10.5)).toBe(false);
    expect(game.building(b.id), 'Backspace is no demolish key').toBeDefined();
  });
});

describe('two-step confirm', () => {
  it('confirms only a second press on the same target within the window', () => {
    const arm = new TwoStep<string>(3);
    expect(arm.press('quit', 0)).toBe(false);
    expect(arm.armed('quit', 2.9)).toBe(true);
    expect(arm.armed('quit', 3), 'the button reverts after 3 s').toBe(false);
    expect(arm.press('restart', 1), 'another button arms itself instead').toBe(false);
    expect(arm.press('quit', 1.5), 'pressing another button disarmed the first').toBe(false);
    expect(arm.press('quit', 2)).toBe(true);
    expect(arm.armed('quit', 2), 'confirming disarms').toBe(false);
  });

  it('can be cancelled', () => {
    const arm = new TwoStep<number>(2);
    arm.press(1, 0);
    arm.cancel();
    expect(arm.press(1, 0.5)).toBe(false);
  });
});

describe('demolish refund', () => {
  it('matches what demolishing actually returns, queued upgrade included', () => {
    const game = makeGame(HOME, { resources: RICH });
    const quarry = game.addBuilding('quarry', 16, 6, true);
    const burrow = game.addBuilding('burrow', 10, 2, true);
    expect(game.queueUpgrade(burrow.id)).toBe(true);
    for (const b of [quarry, burrow]) {
      const before = { ...game.resources };
      const refund = game.demolishRefund(b);
      game.demolish(b.id);
      for (const r of RESOURCES) expect(game.resources[r] - before[r], `${b.kind} refund of ${r}`).toBe(refund[r] ?? 0);
    }
  });
});

describe('hand of the lord', () => {
  it('picks up own units and drops them only on free floor in your territory', () => {
    const game = makeGame(HOME);
    const c = game.spawnUnit('gnasher', game.grid.idx(10, 2));
    expect(game.pickUp(c.id)).toBe(true);
    expect(game.units).not.toContain(c);
    expect(game.drop(game.grid.idx(18, 2))).toBe(false);
    expect(game.drop(game.grid.idx(4, 4))).toBe(false);
    expect(game.drop(game.grid.idx(12, 6))).toBe(true);
    expect([c.x, c.y]).toEqual([12, 6]);
  });

  it('cannot pick up heroes and holds a limited number of units', () => {
    const game = makeGame(HOME);
    const hero = game.spawnUnit('squire', game.grid.idx(10, 2));
    expect(game.pickUp(hero.id)).toBe(false);
    const units = Array.from({ length: CONFIG.handCapacity + 1 }, () => game.spawnUnit('digling', game.grid.idx(10, 4)));
    expect(units.map((u) => game.pickUp(u.id)).filter(Boolean)).toHaveLength(CONFIG.handCapacity);
  });

  it('a picked-up digling drops its job', () => {
    const game = makeGame(HOME, { diglings: 1 });
    const d = game.units[0];
    game.markDigRect(18, 2, 18, 2);
    run(game, 0.5);
    expect(d.activity).not.toBe('idle');
    game.pickUp(d.id);
    expect(d.activity).toBe('idle');
    run(game, 5);
    expect(game.grid.tiles[game.grid.idx(18, 2)]).toBe(Tile.Rock);
  });
});
