import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { BUILDINGS, KEEPER_BUILDINGS } from '../src/sim/config';
import { HOTKEYS, SPEED_KEY, WALL_HOTKEY } from '../src/ui/text';
import { applyTool, commandAt, confirmPlacement, edgeScroll, leftReleaseAction, placementOrigin, placementRect, rallyAt, rightClickAction, selectInRect, TRAY_SECTIONS, tryPlace } from '../src/ui/tools';
import { makeGame, RICH } from './helpers';

const MAP = [
  '##############',
  '#Hcccccc.G...#',
  '#ccccccc.....#',
  '#ccccccc.....#',
  '#ccccccccrrgi#',
  '##############',
];

const game = (resources = RICH) => makeGame(MAP, { resources, heroAI: false });

describe('building placement', () => {
  it('centres the footprint on the hovered tile', () => {
    expect(placementOrigin(5, 5, 1)).toEqual({ x: 5, y: 5 });
    expect(placementOrigin(5, 5, 2)).toEqual({ x: 5, y: 5 });
    expect(placementOrigin(5, 5, 3)).toEqual({ x: 4, y: 4 });
    const g = game();
    expect(placementRect(g, 'burrow', g.grid.idx(12, 4))).toEqual({ x0: 11, y0: 3, x1: 14, y1: 6 });
  });

  it('places a paid building on free floor in your territory', () => {
    const g = game();
    expect(tryPlace(g, 'burrow', g.grid.idx(12, 4))).toBe(true);
    const burrow = g.buildings.find((b) => b.kind === 'burrow')!;
    expect({ x: burrow.x, y: burrow.y, built: burrow.built }).toEqual({ x: 11, y: 3, built: false });
    expect(g.resources.stone).toBe(RICH.stone - BUILDINGS.burrow.cost.stone!);
  });

  it('refuses rock, overlaps and empty purses, and says why', () => {
    const g = game();
    expect(tryPlace(g, 'burrow', g.grid.idx(19, 9))).toBe(false);
    expect(tryPlace(g, 'burrow', g.grid.idx(5, 5))).toBe(false);
    expect(g.messages.at(-1)?.text).toBe('Needs free open floor.');
    const poor = game({ gold: 0, stone: 0, iron: 0, fungus: 0, souls: 0, crystal: 0 });
    expect(tryPlace(poor, 'burrow', poor.grid.idx(11, 5))).toBe(false);
    expect(poor.messages.at(-1)?.text).toBe('Not enough resources.');
  });

  it('keeps placing the same building while Shift is held, and ends after one without it', () => {
    const g = game();
    expect(confirmPlacement(g, 'burrow', g.grid.idx(12, 4), true), 'Shift keeps the placement going').toBe('again');
    expect(confirmPlacement(g, 'burrow', g.grid.idx(12, 4), true), 'a refused spot keeps placing as before').toBe('failed');
    const fresh = game();
    expect(confirmPlacement(fresh, 'burrow', fresh.grid.idx(12, 4), false), 'without Shift one building ends the placement').toBe('placed');
  });

  it('ends a Shift placement once the next building is unaffordable, and says why', () => {
    const none = { gold: 0, stone: 0, iron: 0, fungus: 0, souls: 0, crystal: 0 };
    const g = game({ ...none, ...BUILDINGS.burrow.cost });
    expect(confirmPlacement(g, 'burrow', g.grid.idx(12, 4), true)).toBe('placed');
    expect(g.messages.at(-1)?.text).toBe('Not enough resources.');
    expect(g.shortage?.cost, 'the resource bar flashes what the next one lacks').toEqual(BUILDINGS.burrow.cost);
  });
});

describe('applyTool', () => {
  it('dig marks rock', () => {
    const g = game();
    applyTool(g, 'dig', { x0: 18, y0: 8, x1: 21, y1: 9 });
    expect(g.grid.marked[g.grid.idx(18, 8)]).toBe(1);
    expect(g.grid.marked[g.grid.idx(20, 8)]).toBe(1);
  });
});

describe('left click and drag without a toolbar', () => {
  const rect = (x0: number, y0: number, x1 = x0, y1 = y0) => ({ x0, y0, x1, y1 });

  it('selects a clicked building, selects creatures when dragged from floor, and digs when dragged from earth', () => {
    const g = game();
    expect(leftReleaseAction(g, 'dig', rect(4, 4))).toBe('selectBuilding');
    expect(leftReleaseAction(g, 'dig', rect(10, 4, 15, 7))).toBe('selectUnits');
    expect(leftReleaseAction(g, 'dig', rect(18, 8, 21, 9))).toBe('apply');
  });

  it('applies the wall order picked from the build menu even over open floor', () => {
    const g = game();
    expect(leftReleaseAction(g, 'wall', rect(10, 4, 15, 7))).toBe('apply');
  });

  it('splits building into three menus, buildings, towers and traps, each entry with its own hotkey', () => {
    const [buildings, towers, traps] = TRAY_SECTIONS;
    expect(t().traySections).toEqual(['Buildings', 'Towers', 'Traps']);
    expect(TRAY_SECTIONS).toHaveLength(t().traySections.length);
    expect(towers.items.every((k) => !!BUILDINGS[k].attack)).toBe(true);
    expect(traps.items.every((k) => !!BUILDINGS[k].trap)).toBe(true);
    expect(buildings.items.every((k) => !BUILDINGS[k].attack && !BUILDINGS[k].trap)).toBe(true);
    const all: string[] = TRAY_SECTIONS.flatMap((s) => s.items);
    expect(all, 'walls have their own dock button').not.toContain('wall');
    expect([...all].sort()).toEqual([...KEEPER_BUILDINGS].sort());
    TRAY_SECTIONS.forEach((s, k) => expect(HOTKEYS.length, t().traySections[k]).toBeGreaterThanOrEqual(s.items.length));
    expect(new Set(HOTKEYS).size).toBe(HOTKEYS.length);
    expect(HOTKEYS, 'R toggles Retreat').not.toContain('R');
  });

  it('gives walls a hotkey of their own that clashes with no other key', () => {
    expect(['W', 'A', 'S', 'D', 'F', 'G', 'R', 'H', 'M', ...HOTKEYS], 'camera, stances, help, music and slots').not.toContain(WALL_HOTKEY);
  });

  it('cycles the game speed with a key no letter, digit or slot shortcut uses', () => {
    expect(SPEED_KEY, 'letters and digits all have a job').not.toMatch(/^(Key|Digit|Numpad)/);
    expect(['Space', 'Escape', 'Enter', 'Delete', 'Backspace']).not.toContain(SPEED_KEY);
  });
});

describe('selection and orders', () => {
  it('selects only own creatures inside the rectangle', () => {
    const g = game();
    const inside = g.spawnUnit('gnasher', g.grid.idx(10, 4));
    g.spawnUnit('gnasher', g.grid.idx(2, 8));
    g.spawnUnit('digling', g.grid.idx(10, 6));
    g.spawnUnit('squire', g.grid.idx(12, 4));
    expect(selectInRect(g, { x0: 8, y0: 4, x1: 13, y1: 7 })).toEqual([inside.id]);
  });

  it('right-click attacks a clicked hero, otherwise moves (also onto the portal)', () => {
    const g = game();
    const c = g.spawnUnit('gnasher', g.grid.idx(10, 4));
    const hero = g.spawnUnit('squire', g.grid.idx(16, 4));
    expect(commandAt(g, [c.id], g.grid.idx(16, 4), hero)).toBe(1);
    expect(c.attackTarget).toBe(hero.id);
    expect(commandAt(g, [c.id], g.grid.idx(24, 4), g.portal)).toBe(1);
    expect(c.attackTarget).toBe(-1);
    expect(commandAt(g, [c.id], g.grid.idx(4, 4), g.heart)).toBe(0);
    expect(commandAt(g, [c.id], g.grid.idx(10, 8), null)).toBe(1);
    expect(c.anchor).toBe(g.grid.idx(10, 8));
    expect(commandAt(g, [c.id], -1, null)).toBe(0);
  });
});

describe('rightClickAction', () => {
  const idle = { placing: false, tool: 'dig' as const, selected: 0, building: null };

  it('drops held units even while a building is selected or creatures are commanded', () => {
    const g = game();
    const d = g.spawnUnit('digling', g.grid.idx(10, 4));
    g.pickUp(d.id);
    expect(rightClickAction(g, { ...idle, building: g.heart })).toBe('drop');
    expect(rightClickAction(g, { ...idle, selected: 2 })).toBe('drop');
    expect(rightClickAction(g, { ...idle, placing: true })).toBe('cancelPlacing');
    expect(g.drop(g.grid.idx(10, 8))).toBe(true);
    expect(g.hand.length).toBe(0);
  });

  it('otherwise ends a wall order, commands, or sets a rally point', () => {
    const g = game();
    expect(rightClickAction(g, { ...idle, tool: 'wall', selected: 1 })).toBe('cancelTool');
    expect(rightClickAction(g, { ...idle, selected: 1 })).toBe('command');
    expect(rightClickAction(g, { ...idle, building: g.heart }), 'the Core trains fighters').toBe('rally');
    const burrow = g.addBuilding('burrow', 18, 2, true);
    expect(rightClickAction(g, { ...idle, building: burrow }), 'a Burrow trains nothing').toBe('none');
    expect(rightClickAction(g, idle)).toBe('none');
  });

  it('clears the rally point when the selected building itself is right-clicked, and sets it on floor', () => {
    const g = game();
    const floor = g.grid.idx(12, 4);
    rallyAt(g, g.heart, floor);
    expect(g.heart.rally).toBe(floor);
    rallyAt(g, g.heart, g.grid.idx(g.heart.x, g.heart.y));
    expect(g.heart.rally, 'new units stay at the Core again').toBe(-1);
    expect(g.messages.at(-1)?.text).toBe(t().log.rallyCleared(g.coreName()));
  });
});

describe('edgeScroll', () => {
  it('scrolls toward the edge the pointer is near', () => {
    expect(edgeScroll(500, 400, 1000, 800, 10)).toEqual([0, 0]);
    expect(edgeScroll(3, 400, 1000, 800, 10)).toEqual([-1, 0]);
    expect(edgeScroll(995, 400, 1000, 800, 10)).toEqual([1, 0]);
    expect(edgeScroll(500, 2, 1000, 800, 10)).toEqual([0, -1]);
    expect(edgeScroll(999, 799, 1000, 800, 10)).toEqual([1, 1]);
  });
});
