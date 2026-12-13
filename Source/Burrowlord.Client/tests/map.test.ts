import { describe, expect, it } from 'vitest';
import { heroCost } from '../src/sim/ai';
import { BUILDINGS, CONFIG, DIFFICULTY } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { carveLane, CORE_CLEARING, CRYSTAL_MIN_DISTANCE, generateMap, HEART_POS, MAP_SIZE, parseAscii, PORTAL_POS } from '../src/sim/map';
import { findPath } from '../src/sim/path';
import { createRng } from '../src/sim/rng';
import { DIFFICULTIES, Tile, type Difficulty } from '../src/sim/types';

describe('parseAscii', () => {
  it('maps tile characters and records building corners', () => {
    const map = parseAscii(['#rgi.c', 'Hcc.G.']);
    expect(Array.from(map.grid.tiles.slice(0, 6))).toEqual([Tile.Bedrock, Tile.Rock, Tile.Gold, Tile.Iron, Tile.Floor, Tile.Floor]);
    expect(map.buildings).toEqual([
      { kind: 'heart', x: 0, y: 1 },
      { kind: 'portal', x: 4, y: 1 },
    ]);
    expect(map.grid.tiles[map.grid.idx(0, 1)]).toBe(Tile.Floor);
    expect(map.grid.tiles[map.grid.idx(4, 1)]).toBe(Tile.Floor);
  });

  it('rejects unknown characters', () => {
    expect(() => parseAscii(['c?'])).toThrow();
  });
});

describe('generateMap', () => {
  const count = (tiles: Uint8Array, t: Tile) => tiles.filter((v) => v === t).length;

  it('is a bedrock-bordered map with a heart, a hero portal, gold and iron', () => {
    const { grid, buildings } = generateMap(42);
    expect(grid.width).toBe(MAP_SIZE);
    for (let k = 0; k < MAP_SIZE; k++) {
      expect(grid.tiles[grid.idx(k, 0)]).toBe(Tile.Bedrock);
      expect(grid.tiles[grid.idx(0, k)]).toBe(Tile.Bedrock);
    }
    expect(buildings.map((b) => b.kind).sort()).toEqual(['heart', 'portal']);
    expect(count(grid.tiles, Tile.Gold)).toBeGreaterThan(20);
    expect(count(grid.tiles, Tile.Iron)).toBeGreaterThan(12);
  });

  it('puts every building on open floor', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { grid, buildings } = generateMap(seed);
      for (const b of buildings) {
        const size = BUILDINGS[b.kind].size;
        for (const i of grid.tilesInRect(b.x, b.y, b.x + size - 1, b.y + size - 1)) expect(grid.tiles[i], `${b.kind} seed ${seed}`).toBe(Tile.Floor);
      }
    }
  });

  it('opens free floor around the heart', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { grid } = generateMap(seed);
      for (const i of grid.tilesInRect(HEART_POS.x - 10, HEART_POS.y - 10, HEART_POS.x + 15, HEART_POS.y + 15)) {
        if (Math.hypot(grid.x(i) - HEART_POS.x - 2.5, grid.y(i) - HEART_POS.y - 2.5) > CORE_CLEARING) continue;
        expect(grid.isOpen(i), `seed ${seed} tile ${grid.x(i)},${grid.y(i)}`).toBe(true);
      }
    }
  });

  it('keeps the heart clearing as far from the left border as from the bottom one', () => {
    const { grid } = generateMap(1);
    const clearing = grid.tiles.map((_, i) => i).filter((i) => Math.hypot(grid.x(i) - HEART_POS.x - 2.5, grid.y(i) - HEART_POS.y - 2.5) <= CORE_CLEARING);
    const left = Math.min(...clearing.map((i) => grid.x(i)));
    const bottom = MAP_SIZE - 1 - Math.max(...clearing.map((i) => grid.y(i)));
    expect(left).toBe(bottom);
  });

  it('scatters open caverns across the rock, away from the Core and the portal', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { grid } = generateMap(seed);
      const caverns = grid.tiles.filter((t, i) => {
        const x = grid.x(i);
        const y = grid.y(i);
        const farFromHeart = Math.max(Math.abs(x - HEART_POS.x - 2.5), Math.abs(y - HEART_POS.y - 2.5)) > 13;
        const farFromPortal = Math.max(Math.abs(x - PORTAL_POS.x - 2.5), Math.abs(y - PORTAL_POS.y - 2.5)) > 9;
        return t === Tile.Floor && farFromHeart && farFromPortal;
      }).length;
      expect(caverns, `seed ${seed}`).toBeGreaterThan(160);
    }
  });

  it('is deterministic per seed and varies between seeds', () => {
    expect(Array.from(generateMap(5).grid.tiles)).toEqual(Array.from(generateMap(5).grid.tiles));
    expect(Array.from(generateMap(5).grid.tiles)).not.toEqual(Array.from(generateMap(6).grid.tiles));
  });

  it('always lets heroes tunnel from their base to the heart', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const game = Game.create(seed);
      const start = game.tilesAround(game.portal!)[0];
      const hero = game.spawnUnit('squire', start);
      const path = findPath(game.grid, start, (i) => game.grid.neighbors4(i).some((n) => game.grid.occupant[n] === game.heart.id), heroCost(game, hero));
      expect(path, `seed ${seed}`).not.toBeNull();
    }
  });

  it('digs an open road from the hero base to the Core, so raiders never have to tunnel', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const game = Game.create(seed);
      const route = game.raidRoute();
      expect(route.length, `seed ${seed}`).toBeGreaterThan(40);
      expect(route.every((i) => game.grid.isWalkable(i)), `seed ${seed}`).toBe(true);
    }
  });

  it('keeps crystal far from the Core, and every map has some', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { grid } = generateMap(seed);
      const crystal = [...grid.tiles.keys()].filter((i) => grid.tiles[i] === Tile.Crystal);
      expect(crystal.length, `seed ${seed}`).toBeGreaterThan(0);
      const nearest = Math.min(...crystal.map((i) => Math.hypot(grid.x(i) - HEART_POS.x - 2.5, grid.y(i) - HEART_POS.y - 2.5)));
      expect(nearest, `seed ${seed}: the era-III resource must be a trek away`).toBeGreaterThan(CRYSTAL_MIN_DISTANCE - 10);
    }
  });

  it('gives every map water, a chasm, a lava pool a Magma Cannon can stand on and a bog a Bog Maw can stand on', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { grid } = generateMap(seed);
      const square = (x: number, y: number, size: number, t: Tile) => grid.tilesInRect(x, y, x + size - 1, y + size - 1).every((i) => grid.tiles[i] === t);
      // Its sides need ground Diglings can walk on, or dig out, to reach it.
      const sides = (x: number, y: number) => [...grid.tilesInRect(x, y - 1, x + 3, y - 1), ...grid.tilesInRect(x, y + 4, x + 3, y + 4), ...grid.tilesInRect(x - 1, y, x - 1, y + 3), ...grid.tilesInRect(x + 4, y, x + 4, y + 3)];
      const reachable = (x: number, y: number) => sides(x, y).some((i) => grid.isWalkable(i) || grid.isDiggable(i));
      const walkableSide = (x: number, y: number) => sides(x, y).some((i) => grid.isWalkable(i));
      const spots = (size: number, t: Tile) => [...grid.tiles.keys()].filter((i) => grid.x(i) + size <= MAP_SIZE && grid.y(i) + size <= MAP_SIZE && square(grid.x(i), grid.y(i), size, t));
      expect(spots(4, Tile.Lava).some((i) => reachable(grid.x(i), grid.y(i))), `seed ${seed}: lava`).toBe(true);
      expect(spots(4, Tile.Mud).some((i) => walkableSide(grid.x(i), grid.y(i))), `seed ${seed}: mud`).toBe(true);
      expect(spots(2, Tile.Water).length, `seed ${seed}: water`).toBeGreaterThan(0);
      expect(grid.tiles.includes(Tile.Chasm), `seed ${seed}: chasm`).toBe(true);
    }
  });

  it('gives every map a spot next to lava for a Wyrm Flue that Diglings can dig their way to', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { grid } = generateMap(seed);
      const open = (i: number) => grid.isWalkable(i) || grid.isDiggable(i);
      const reached = new Set([grid.idx(HEART_POS.x - 1, HEART_POS.y - 1)]);
      for (const i of reached) for (const n of grid.neighbors4(i)) if (open(n)) reached.add(n);
      const spot = (x: number, y: number) => {
        const tiles = grid.tilesInRect(x, y, x + 1, y + 1);
        const around = grid.tilesInRect(x - 1, y - 1, x + 2, y + 2).filter((i) => !tiles.includes(i));
        return tiles.every((i) => grid.isGround(i) || grid.isDiggable(i)) && tiles.some((i) => reached.has(i)) && around.some((i) => grid.tiles[i] === Tile.Lava);
      };
      expect([...grid.tiles.keys()].some((i) => grid.x(i) > 0 && grid.y(i) > 0 && grid.x(i) + 2 < MAP_SIZE && grid.y(i) + 2 < MAP_SIZE && spot(grid.x(i), grid.y(i))), `seed ${seed}`).toBe(true);
    }
  });

  it('gives every map granite with room for a Quake Drum beside it, which Diglings can dig their way to from the Core', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { grid } = generateMap(seed);
      const start = grid.idx(HEART_POS.x + 3, HEART_POS.y + 3);
      const reached = new Set([start]);
      for (const queue = [start]; queue.length > 0; ) {
        for (const n of grid.neighbors4(queue.pop()!)) {
          if (reached.has(n) || !(grid.isWalkable(n) || grid.isDiggable(n))) continue;
          reached.add(n);
          queue.push(n);
        }
      }
      const room = (i: number) => reached.has(i) && (grid.tiles[i] === Tile.Rock || grid.tiles[i] === Tile.Floor);
      const spot = [...reached].some((i) => {
        const [x, y] = [grid.x(i), grid.y(i)];
        const footprint = grid.tilesInRect(x, y, x + 1, y + 1);
        return footprint.length === 4 && footprint.every(room) && grid.tilesInRect(x - 1, y - 1, x + 2, y + 2).some((n) => grid.tiles[n] === Tile.Granite);
      });
      expect(spot, `seed ${seed}`).toBe(true);
    }
  });

  it('gives every map a 24-tile iron seam within reach of the Core', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { grid } = generateMap(seed);
      const near = grid.tilesInRect(HEART_POS.x - 10, HEART_POS.y - 30, HEART_POS.x + 15, HEART_POS.y);
      expect(near.filter((i) => grid.tiles[i] === Tile.Iron).length, `seed ${seed}`).toBeGreaterThanOrEqual(24);
    }
  });

  it('lays a longer gold seam beside the Core the easier the game', () => {
    const seam = (difficulty: Difficulty) => {
      const { grid } = generateMap(5, difficulty);
      const x = HEART_POS.x + 3 + CORE_CLEARING;
      return grid.tilesInRect(x, 0, x + 1, MAP_SIZE - 1).filter((i) => grid.tiles[i] === Tile.Gold && Math.abs(grid.y(i) - HEART_POS.y - 3) < 12).length;
    };
    for (const d of DIFFICULTIES) expect(seam(d), d).toBeGreaterThanOrEqual(2 * DIFFICULTY[d].goldSeam);
    expect(seam('easy')).toBeGreaterThan(seam('medium'));
    expect(seam('medium')).toBeGreaterThan(seam('hard'));
  });

  it('rims the portal clearing with an iron and a crystal lode that Diglings can reach from the Core', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { grid } = generateMap(seed);
      const reached = new Set([grid.idx(HEART_POS.x - 1, HEART_POS.y - 1)]);
      for (const i of reached) for (const n of grid.neighbors4(i)) if (grid.isWalkable(n) || grid.isDiggable(n)) reached.add(n);
      for (const lode of [Tile.IronLode, Tile.CrystalLode]) {
        const tiles = [...grid.tiles.keys()].filter((i) => grid.tiles[i] === lode);
        expect(tiles.length, `seed ${seed}`).toBeGreaterThan(2);
        for (const i of tiles) {
          expect(Math.hypot(grid.x(i) - PORTAL_POS.x - 3, grid.y(i) - PORTAL_POS.y - 3), `seed ${seed}`).toBeLessThanOrEqual(8);
          expect(grid.neighbors4(i).some((n) => reached.has(n) && grid.isWalkable(n)), `seed ${seed} tile ${grid.x(i)},${grid.y(i)}`).toBe(true);
        }
      }
    }
  });

  it('keeps the hero road narrow on average', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const carved = new Set<string>();
      carveLane(createRng(seed), { x: 0, y: 0 }, { x: 60, y: 40 }, (x, y) => carved.add(`${x},${y}`));
      expect(carved.size / 100, `seed ${seed}`).toBeLessThan(7.2);
    }
  });

  it('plays a whole opening: diglings mine, and the first wave reaches the dungeon', () => {
    const game = Game.create(3);
    const h = game.heart;
    game.markDigRect(h.x - 12, h.y - 12, h.x + 17, h.y + 17);
    const stone = game.resources.stone;
    let attacked = false;
    for (let t = 0; t < CONFIG.waveFirst + 240; t += 0.05) {
      game.step(0.05);
      attacked ||= game.heroes().some((u) => u.stance === 'aggressive' && game.distanceTo(u, h) < 12);
    }
    expect(game.resources.stone).toBeGreaterThan(stone);
    expect(game.waves!.sent).toBeGreaterThan(0);
    expect(attacked).toBe(true);
  }, 30000);
});
