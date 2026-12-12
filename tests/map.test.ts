import { describe, expect, it } from 'vitest';
import { heroCost } from '../src/sim/ai';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { generateMap, HEART_POS, HERO_CAVE, MAP_SIZE, parseAscii } from '../src/sim/map';
import { findPath } from '../src/sim/path';
import { Tile } from '../src/sim/types';

describe('parseAscii', () => {
  it('maps tile characters and records building corners', () => {
    const map = parseAscii(['#rgi.c', 'Hcc.K.']);
    expect(Array.from(map.grid.tiles.slice(0, 6))).toEqual([Tile.Bedrock, Tile.Rock, Tile.Gold, Tile.Iron, Tile.Floor, Tile.Claimed]);
    expect(map.buildings).toEqual([
      { kind: 'heart', x: 0, y: 1 },
      { kind: 'keep', x: 4, y: 1 },
    ]);
    expect(map.grid.tiles[map.grid.idx(0, 1)]).toBe(Tile.Claimed);
    expect(map.grid.tiles[map.grid.idx(4, 1)]).toBe(Tile.Floor);
  });

  it('rejects unknown characters', () => {
    expect(() => parseAscii(['c?'])).toThrow();
  });
});

describe('generateMap', () => {
  const count = (tiles: Uint8Array, t: Tile) => tiles.filter((v) => v === t).length;

  it('is a bedrock-bordered map with a heart, a hero base, gold and iron', () => {
    const { grid, buildings } = generateMap(42);
    expect(grid.width).toBe(MAP_SIZE);
    for (let k = 0; k < MAP_SIZE; k++) {
      expect(grid.tiles[grid.idx(k, 0)]).toBe(Tile.Bedrock);
      expect(grid.tiles[grid.idx(0, k)]).toBe(Tile.Bedrock);
    }
    expect(buildings.map((b) => b.kind).sort()).toEqual(['barracks', 'chapel', 'heart', 'keep', 'tower']);
    expect(count(grid.tiles, Tile.Gold)).toBeGreaterThan(5);
    expect(count(grid.tiles, Tile.Iron)).toBeGreaterThan(3);
  });

  it('puts every building on open ground of its own side', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { grid, buildings, towerSlots } = generateMap(seed);
      for (const b of [...buildings, ...towerSlots.map((s) => ({ ...s, kind: 'tower' as const }))]) {
        const want = BUILDINGS[b.kind].faction === 'keeper' ? Tile.Claimed : Tile.Floor;
        const size = BUILDINGS[b.kind].size;
        for (const i of grid.tilesInRect(b.x, b.y, b.x + size - 1, b.y + size - 1)) expect(grid.tiles[i], `${b.kind} seed ${seed}`).toBe(want);
      }
    }
  });

  it('gives the player claimed ground around the heart', () => {
    const { grid } = generateMap(3);
    for (const i of grid.tilesInRect(HEART_POS.x - 2, HEART_POS.y - 2, HEART_POS.x + 4, HEART_POS.y + 4)) expect(grid.tiles[i]).toBe(Tile.Claimed);
  });

  it('opens free floor beyond the claimed ground around the heart', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { grid } = generateMap(seed);
      for (const i of grid.tilesInRect(HEART_POS.x - 4, HEART_POS.y - 4, HEART_POS.x + 6, HEART_POS.y + 6)) {
        if (Math.abs(grid.x(i) - HEART_POS.x - 1) + Math.abs(grid.y(i) - HEART_POS.y - 1) > 8) continue;
        expect(grid.isOpen(i), `seed ${seed} tile ${grid.x(i)},${grid.y(i)}`).toBe(true);
      }
    }
  });

  it('scatters open caverns across the rock, away from both bases', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { grid } = generateMap(seed);
      const caverns = grid.tiles.filter((t, i) => {
        const x = grid.x(i);
        const y = grid.y(i);
        const farFromHeart = Math.max(Math.abs(x - HEART_POS.x - 1), Math.abs(y - HEART_POS.y - 1)) > 6;
        const outsideHeroCave = x < HERO_CAVE.x0 || x > HERO_CAVE.x1 || y < HERO_CAVE.y0 || y > HERO_CAVE.y1;
        return t === Tile.Floor && farFromHeart && outsideHeroCave;
      }).length;
      expect(caverns, `seed ${seed}`).toBeGreaterThan(40);
    }
  });

  it('is deterministic per seed and varies between seeds', () => {
    expect(Array.from(generateMap(5).grid.tiles)).toEqual(Array.from(generateMap(5).grid.tiles));
    expect(Array.from(generateMap(5).grid.tiles)).not.toEqual(Array.from(generateMap(6).grid.tiles));
  });

  it('always lets heroes tunnel from their base to the heart', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const game = Game.create(seed);
      const barracks = game.buildings.find((b) => b.kind === 'barracks')!;
      const start = game.tilesAround(barracks)[0];
      const hero = game.spawnUnit('squire', start);
      const path = findPath(game.grid, start, (i) => game.grid.neighbors4(i).some((n) => game.grid.occupant[n] === game.heart.id), heroCost(game, hero));
      expect(path, `seed ${seed}`).not.toBeNull();
    }
  });

  it('plays a whole opening: diglings mine, and the first raid reaches the dungeon', () => {
    const game = Game.create(3);
    const h = game.heart;
    game.markDigRect(h.x - 6, h.y - 6, h.x + 8, h.y + 8);
    const stone = game.resources.stone;
    let attacked = false;
    for (let t = 0; t < CONFIG.heroFirstRaid + 240; t += 0.05) {
      game.step(0.05);
      attacked ||= game.heroes().some((u) => u.stance === 'aggressive' && game.distanceTo(u, h) < 6);
    }
    expect(game.resources.stone).toBeGreaterThan(stone);
    expect(game.commander!.raids).toBeGreaterThan(0);
    expect(attacked).toBe(true);
  });
});
