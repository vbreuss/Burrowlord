import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { RESOURCES, Tile } from '../src/sim/types';
import { TwoStep } from '../src/ui/confirm';
import { HOTKEYS, WALL_HOTKEY } from '../src/ui/text';
import { ControlGroups, DEMOLISH_CONFIRM, demolishKey, fieldFighters, GROUP_KEYS, ofKind, SELECT_ALL_KEY, selectionKinds } from '../src/ui/tools';
import { HOME, makeGame, RICH, run } from './helpers';

describe('selecting all fighters', () => {
  it('picks only own fighters in the field', () => {
    const game = makeGame(HOME, { resources: RICH, heroAI: false });
    const field = game.spawnUnit('gnasher', game.grid.idx(10, 4));
    game.spawnUnit('digling', game.grid.idx(10, 6));
    game.spawnUnit('squire', game.grid.idx(12, 6));
    const held = game.spawnUnit('gnasher', game.grid.idx(10, 2));
    game.pickUp(held.id);
    const tower = game.addBuilding('bonetower', 12, 4, true);
    const manning = game.spawnUnit('gnasher', game.grid.idx(10, 6));
    expect(game.enterTower(manning, tower)).toBe(true);
    expect(fieldFighters(game), 'no Diglings, heroes, held or garrisoned creatures').toEqual([field.id]);
  });

  it('uses keys that clash with no other binding', () => {
    const taken = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyR', 'KeyH', 'KeyM', `Key${WALL_HOTKEY}`, 'Space', 'Escape', 'Delete', ...HOTKEYS.map((k) => `Key${k}`)];
    for (let d = 1; d <= 6; d++) taken.push(`Digit${d}`);
    expect(taken, 'camera, stances, help, music, menus, spells and slots').not.toContain(SELECT_ALL_KEY);
    for (const key of GROUP_KEYS) expect(taken).not.toContain(key);
  });
});

describe('control groups', () => {
  const setup = () => {
    const game = makeGame(HOME, { resources: RICH, heroAI: false });
    const a = game.spawnUnit('gnasher', game.grid.idx(10, 4));
    const b = game.spawnUnit('gnasher', game.grid.idx(10, 6));
    return { game, a, b, groups: new ControlGroups() };
  };

  it('recalls the assigned creatures, and asks to centre the view on a quick second press', () => {
    const { game, a, b, groups } = setup();
    groups.assign('Digit7', [a.id, b.id]);
    expect(groups.recall(game, 'Digit7', 10)).toEqual({ ids: [a.id, b.id], centre: false });
    expect(groups.recall(game, 'Digit7', 10.2), 'a second press within 300 ms centres the view').toEqual({ ids: [a.id, b.id], centre: true });
    expect(groups.recall(game, 'Digit7', 10.6).centre, 'presses 400 ms apart only select').toBe(false);
    expect(groups.recall(game, 'Digit8', 10.7).ids, 'an unassigned group is empty').toEqual([]);
    groups.assign('Digit7', [b.id]);
    expect(groups.recall(game, 'Digit7', 20).ids, 'assigning again replaces the group').toEqual([b.id]);
  });

  it('drops dead creatures for good but keeps those resting in a tower', () => {
    const { game, a, b, groups } = setup();
    groups.assign('Digit9', [a.id, b.id]);
    game.damage(a, 1e6);
    run(game, 0.1);
    const tower = game.addBuilding('bonetower', 12, 2, true);
    expect(game.enterTower(b, tower)).toBe(true);
    expect(groups.recall(game, 'Digit9', 10).ids, 'only creatures in the field are selected').toEqual([]);
    game.releaseGarrison(tower.id);
    expect(groups.recall(game, 'Digit9', 20).ids, 'the dead one is gone, the one back from the tower returns').toEqual([b.id]);
  });

  it('lists the keys that hold creatures, in key order', () => {
    const { a, b, groups } = setup();
    expect(groups.keys(), 'no group yet').toEqual([]);
    groups.assign('Digit9', [a.id]);
    groups.assign('Digit7', [b.id]);
    groups.assign('Digit8', []);
    expect(groups.keys(), 'an empty assignment is no group').toEqual(['Digit7', 'Digit9']);
  });
});

describe('selection by kind', () => {
  const setup = () => {
    const game = makeGame(HOME, { resources: RICH, heroAI: false });
    const g1 = game.spawnUnit('gnasher', game.grid.idx(10, 4));
    const s = game.spawnUnit('shade', game.grid.idx(10, 6));
    const g2 = game.spawnUnit('gnasher', game.grid.idx(12, 6));
    const d = game.spawnUnit('digling', game.grid.idx(12, 4));
    return { game, ids: [s.id, g1.id, d.id, g2.id], g1, g2 };
  };

  it('counts each commandable kind, largest first', () => {
    const { game, ids } = setup();
    expect(selectionKinds(game, ids), 'Diglings take no orders').toEqual([
      { kind: 'gnasher', count: 2 },
      { kind: 'shade', count: 1 },
    ]);
  });

  it('narrows the selection to one kind', () => {
    const { game, ids, g1, g2 } = setup();
    expect(ofKind(game, ids, 'gnasher')).toEqual([g1.id, g2.id]);
  });
});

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
