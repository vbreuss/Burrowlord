import { describe, expect, it } from 'vitest';
import { heroCost } from '../src/sim/ai';
import { Game } from '../src/sim/game';
import { generateMap, HEART_POS, MAP_SIZE, parseAscii } from '../src/sim/map';
import { findPath } from '../src/sim/path';
import { Room, Tile } from '../src/sim/types';

describe('parseAscii', () => {
  it('maps every legend character to its tile and room', () => {
    const grid = parseAscii(['#rg.', 'cHPE', 'TLFX']);
    expect(Array.from(grid.tiles)).toEqual([
      Tile.Bedrock, Tile.Rock, Tile.Gold, Tile.Floor,
      Tile.Claimed, Tile.Heart, Tile.Portal, Tile.HeroGate,
      Tile.Claimed, Tile.Claimed, Tile.Claimed, Tile.Claimed,
    ]);
    expect(Array.from(grid.rooms.slice(8))).toEqual([Room.Treasury, Room.Lair, Room.Hatchery, Room.Training]);
  });

  it('pads short rows with bedrock', () => {
    const grid = parseAscii(['cc', 'c']);
    expect(grid.tiles[grid.idx(1, 1)]).toBe(Tile.Bedrock);
  });

  it('rejects unknown characters', () => {
    expect(() => parseAscii(['c?'])).toThrow();
  });
});

describe('generateMap', () => {
  const count = (tiles: Uint8Array, t: Tile) => tiles.filter((v) => v === t).length;

  it('creates a bedrock-bordered map with exactly one heart, portal and hero gate', () => {
    const grid = generateMap(42);
    expect(grid.width).toBe(MAP_SIZE);
    expect(grid.height).toBe(MAP_SIZE);
    for (let k = 0; k < MAP_SIZE; k++) {
      expect(grid.tiles[grid.idx(k, 0)]).toBe(Tile.Bedrock);
      expect(grid.tiles[grid.idx(k, MAP_SIZE - 1)]).toBe(Tile.Bedrock);
      expect(grid.tiles[grid.idx(0, k)]).toBe(Tile.Bedrock);
      expect(grid.tiles[grid.idx(MAP_SIZE - 1, k)]).toBe(Tile.Bedrock);
    }
    expect(count(grid.tiles, Tile.Heart)).toBe(1);
    expect(count(grid.tiles, Tile.Portal)).toBe(1);
    expect(count(grid.tiles, Tile.HeroGate)).toBe(1);
  });

  it('starts the player with a claimed 5x5 area around the heart and some gold', () => {
    const grid = generateMap(7);
    for (const i of grid.tilesInRect(HEART_POS.x - 2, HEART_POS.y - 2, HEART_POS.x + 2, HEART_POS.y + 2)) {
      expect([Tile.Claimed, Tile.Heart]).toContain(grid.tiles[i]);
    }
    expect(count(grid.tiles, Tile.Gold)).toBeGreaterThan(4);
  });

  it('is deterministic per seed and varies between seeds', () => {
    expect(Array.from(generateMap(5).tiles)).toEqual(Array.from(generateMap(5).tiles));
    expect(Array.from(generateMap(5).tiles)).not.toEqual(Array.from(generateMap(6).tiles));
  });

  it('always lets heroes reach the heart and the player reach the portal', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const game = Game.create(seed);
      const hero = game.spawnUnit('squire', game.gateIdx);
      const cost = heroCost(game, hero);
      const toHeart = findPath(game.grid, game.gateIdx, (i) => game.grid.neighbors4(i).includes(game.heartIdx), cost);
      const toPortal = findPath(game.grid, game.grid.idx(HEART_POS.x + 1, HEART_POS.y), (i) => i === game.portalIdx, cost);
      expect(toHeart, `seed ${seed}`).not.toBeNull();
      expect(toPortal, `seed ${seed}`).not.toBeNull();
    }
  });
});
