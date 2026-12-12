import { describe, expect, it } from 'vitest';
import { Room } from '../src/sim/types';
import { applyTool, edgeScroll } from '../src/ui/tools';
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

describe('edgeScroll', () => {
  it('scrolls toward the edge the pointer is near', () => {
    expect(edgeScroll(500, 400, 1000, 800, 10)).toEqual([0, 0]);
    expect(edgeScroll(3, 400, 1000, 800, 10)).toEqual([-1, 0]);
    expect(edgeScroll(995, 400, 1000, 800, 10)).toEqual([1, 0]);
    expect(edgeScroll(500, 2, 1000, 800, 10)).toEqual([0, -1]);
    expect(edgeScroll(999, 799, 1000, 800, 10)).toEqual([1, 1]);
  });
});
