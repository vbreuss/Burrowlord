import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { makeGame, runUntil } from './helpers';

const TUNNEL = [
  '################',
  '#Hcccrrrrrrrrrr#',
  '#ccccrrrrrr....#',
  '#ccccrrrrrrrrrr#',
  '################',
];

describe('fog of war', () => {
  it('reveals tiles within vision range of open ground connected to the heart', () => {
    const game = makeGame(TUNNEL);
    const edge = 4 + CONFIG.visionRadius;
    expect(game.revealed[game.grid.idx(edge, 2)]).toBe(1);
    expect(game.revealed[game.grid.idx(edge + 1, 2)]).toBe(0);
  });

  it('keeps disconnected caves hidden', () => {
    const game = makeGame(TUNNEL);
    expect(game.revealed[game.grid.idx(12, 2)]).toBe(0);
  });

  it('own units see around themselves', () => {
    const game = makeGame(TUNNEL);
    game.spawnUnit('gnasher', game.grid.idx(12, 2));
    game.step(0.05);
    expect(game.revealed[game.grid.idx(12 + CONFIG.unitSight, 2)]).toBe(1);
  });

  it('digging pushes the revealed area outward', () => {
    const game = makeGame(TUNNEL, { diglings: 1 });
    game.markDigRect(5, 2, 5, 2);
    expect(runUntil(game, () => game.grid.tiles[game.grid.idx(5, 2)] !== Tile.Rock, 15)).not.toBeNull();
    game.step(0.05);
    expect(game.revealed[game.grid.idx(5 + CONFIG.visionRadius, 2)]).toBe(1);
  });

  it('unexplored tiles can be marked; marks on undiggable ones vanish when revealed', () => {
    const game = makeGame(TUNNEL, { diglings: 2 });
    game.markDigRect(5, 2, 11, 2);
    expect(game.grid.marked[game.grid.idx(11, 2)]).toBe(1);
    expect(runUntil(game, () => game.grid.isOpen(game.grid.idx(10, 2)), 120)).not.toBeNull();
    game.step(0.05);
    expect(game.grid.marked[game.grid.idx(11, 2)]).toBe(0);
  });

  it('explored tiles that cannot be dug are never marked', () => {
    const game = makeGame(TUNNEL);
    game.markDigRect(4, 2, 4, 2);
    expect(game.grid.marked[game.grid.idx(4, 2)]).toBe(0);
  });
});
