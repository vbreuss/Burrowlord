import { describe, expect, it } from 'vitest';
import { Room } from '../src/sim/types';
import { applyTool, commandAt, edgeScroll, selectInRect } from '../src/ui/tools';
import { makeGame } from './helpers';

const MAP = [
  '#######',
  '#cccLcr#',
  '#cHcccr#',
  '#######',
];

describe('applyTool', () => {
  it('switches back to digging after a room was built', () => {
    const game = makeGame(MAP, { gold: 1000 });
    expect(applyTool(game, 'hatchery', { x0: 3, y0: 1, x1: 3, y1: 2 })).toBe('dig');
    expect(game.countRoom(Room.Hatchery)).toBe(2);
  });

  it('keeps the room tool when nothing could be built', () => {
    const game = makeGame(MAP, { gold: 0 });
    expect(applyTool(game, 'lair', { x0: 3, y0: 1, x1: 3, y1: 2 })).toBe('lair');
    expect(applyTool(makeGame(MAP), 'lair', { x0: 6, y0: 1, x1: 6, y1: 1 })).toBe('lair');
  });

  it('dig marks and sell sells, both staying selected', () => {
    const game = makeGame(MAP);
    expect(applyTool(game, 'dig', { x0: 6, y0: 1, x1: 6, y1: 2 })).toBe('dig');
    expect(game.grid.marked[game.grid.idx(6, 1)]).toBe(1);
    expect(applyTool(game, 'sell', { x0: 4, y0: 1, x1: 4, y1: 1 })).toBe('sell');
    expect(game.countRoom(Room.Lair)).toBe(0);
  });
});

describe('banner tool', () => {
  it('plants the banner, and clicking it again takes it down', () => {
    const game = makeGame(MAP, { gold: 1000 });
    expect(applyTool(game, 'banner', { x0: 5, y0: 2, x1: 5, y1: 2 })).toBe('banner');
    expect(game.banner).toBe(game.grid.idx(5, 2));
    applyTool(game, 'banner', { x0: 5, y0: 2, x1: 5, y1: 2 });
    expect(game.banner).toBe(-1);
  });

  it('command tool drags do not dig', () => {
    const game = makeGame(MAP);
    applyTool(game, 'command', { x0: 6, y0: 1, x1: 6, y1: 2 });
    expect(game.grid.marked[game.grid.idx(6, 1)]).toBe(0);
  });
});

describe('selection and orders', () => {
  it('selects only own creatures inside the rectangle', () => {
    const game = makeGame(MAP);
    const inside = game.spawnUnit('gnasher', game.grid.idx(4, 2));
    game.spawnUnit('gnasher', game.grid.idx(1, 1));
    game.spawnUnit('digling', game.grid.idx(4, 1));
    game.spawnUnit('squire', game.grid.idx(5, 2));
    expect(selectInRect(game, { x0: 3, y0: 1, x1: 5, y1: 2 })).toEqual([inside.id]);
  });

  it('right-click attacks a clicked hero, otherwise moves', () => {
    const game = makeGame(MAP);
    const c = game.spawnUnit('gnasher', game.grid.idx(4, 2));
    const hero = game.spawnUnit('squire', game.grid.idx(5, 2));
    expect(commandAt(game, [c.id], game.grid.idx(5, 2), hero)).toBe(1);
    expect(c.attackTarget).toBe(hero.id);
    expect(commandAt(game, [c.id], game.grid.idx(1, 1), null)).toBe(1);
    expect(c.anchor).toBe(game.grid.idx(1, 1));
    expect(commandAt(game, [c.id], -1, null)).toBe(0);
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
