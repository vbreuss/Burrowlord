import { describe, expect, it } from 'vitest';
import { parseAscii } from '../src/sim/map';
import { findPath } from '../src/sim/path';
import { Tile } from '../src/sim/types';

describe('findPath', () => {
  const { grid } = parseAscii([
    '#####',
    '#...#',
    '#.#.#',
    '#...#',
    '#####',
  ]);
  const walk = (i: number) => (grid.isWalkable(i) ? 1 : Infinity);

  it('finds a shortest 4-connected path including start and goal', () => {
    const start = grid.idx(1, 1);
    const goal = grid.idx(3, 3);
    const path = findPath(grid, start, (i) => i === goal, walk)!;
    expect(path[0]).toBe(start);
    expect(path[path.length - 1]).toBe(goal);
    expect(path).toHaveLength(5);
    for (let k = 1; k < path.length; k++) expect(grid.neighbors4(path[k - 1])).toContain(path[k]);
  });

  it('returns just the start when it already satisfies the goal', () => {
    const start = grid.idx(1, 1);
    expect(findPath(grid, start, (i) => i === start, walk)).toEqual([start]);
  });

  it('returns null when the goal is unreachable', () => {
    expect(findPath(grid, grid.idx(1, 1), (i) => i === grid.idx(2, 2), walk)).toBeNull();
  });

  it('stops at the nearest of several goals', () => {
    const start = grid.idx(1, 1);
    const path = findPath(grid, start, (i) => i === grid.idx(3, 1) || i === grid.idx(1, 2), walk)!;
    expect(path[path.length - 1]).toBe(grid.idx(1, 2));
  });

  it('weighs tile costs, detouring around expensive tiles', () => {
    const { grid: g } = parseAscii([
      '#####',
      '#.r.#',
      '#...#',
      '#####',
    ]);
    const start = g.idx(1, 1);
    const goal = g.idx(3, 1);
    const costWith = (rockCost: number) => (i: number) => (g.isWalkable(i) ? 1 : g.tiles[i] === Tile.Rock ? rockCost : Infinity);
    expect(findPath(g, start, (i) => i === goal, costWith(10))).toHaveLength(5);
    expect(findPath(g, start, (i) => i === goal, costWith(1))).toHaveLength(3);
  });
});
