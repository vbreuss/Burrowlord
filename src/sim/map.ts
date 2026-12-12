import { Grid } from './grid';
import { createRng, type Rng } from './rng';
import { Tile, type BuildingKind } from './types';

export interface Placement {
  kind: BuildingKind;
  x: number;
  y: number;
}

export interface MapData {
  grid: Grid;
  buildings: Placement[];
  /** Where the hero commander may raise watchtowers. */
  towerSlots: { x: number; y: number }[];
}

const TILE_LEGEND: Record<string, Tile> = {
  '#': Tile.Bedrock,
  r: Tile.Rock,
  g: Tile.Gold,
  i: Tile.Iron,
  '.': Tile.Floor,
  /** Kept from when floor had to be claimed, so older test maps still read naturally. */
  c: Tile.Floor,
  x: Tile.Granite,
  k: Tile.Crystal,
  l: Tile.Lava,
  w: Tile.Water,
  m: Tile.Mud,
  v: Tile.Chasm,
};

/** Upper-case letters mark the top-left tile of a building, which stands on floor. */
const BUILDING_LEGEND: Record<string, BuildingKind> = {
  H: 'heart',
  B: 'burrow',
  S: 'storage',
  F: 'farm',
  W: 'warpit',
  A: 'archive',
  O: 'forge',
  P: 'spire',
  D: 'den',
  K: 'keep',
  R: 'barracks',
  C: 'chapel',
  T: 'tower',
};

/** Builds a map from a text drawing; used by tests and handy for hand-made levels. */
export function parseAscii(rows: string[]): MapData {
  const width = Math.max(...rows.map((r) => r.length));
  const grid = new Grid(width, rows.length);
  const buildings: Placement[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? '#';
      const kind = BUILDING_LEGEND[ch];
      const tile = kind ? Tile.Floor : TILE_LEGEND[ch];
      if (tile === undefined) throw new Error(`Unknown map character '${ch}'`);
      grid.tiles[grid.idx(x, y)] = tile;
      if (kind) buildings.push({ kind, x, y });
    }
  });
  return { grid, buildings, towerSlots: [] };
}

export const MAP_SIZE = 48;
export const HEART_POS = { x: 6, y: 38 };
export const HERO_CAVE = { x0: 31, y0: 2, x1: 45, y1: 16 };

export function generateMap(seed: number): MapData {
  const rng = createRng(seed);
  const grid = new Grid(MAP_SIZE, MAP_SIZE);
  const interior = (x: number, y: number) => x > 0 && y > 0 && x < MAP_SIZE - 1 && y < MAP_SIZE - 1;
  const set = (x: number, y: number, t: Tile) => {
    if (interior(x, y)) grid.tiles[grid.idx(x, y)] = t;
  };
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) grid.tiles[grid.idx(x, y)] = interior(x, y) ? Tile.Rock : Tile.Bedrock;
  }

  const heartCenter = { x: HEART_POS.x + 1, y: HEART_POS.y + 1 };
  const nearPlayer = (x: number, y: number, r: number) => Math.abs(x - heartCenter.x) <= r && Math.abs(y - heartCenter.y) <= r;
  const nearHeroes = (x: number, y: number, r: number) =>
    x >= HERO_CAVE.x0 - r && x <= HERO_CAVE.x1 + r && y >= HERO_CAVE.y0 - r && y <= HERO_CAVE.y1 + r;
  const randomSpot = () => ({ x: 3 + Math.floor(rng() * (MAP_SIZE - 6)), y: 3 + Math.floor(rng() * (MAP_SIZE - 6)) });

  for (let k = 0; k < 10; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 7) && !nearHeroes(p.x, p.y, 3)) randomWalk(grid, rng, p.x, p.y, 7, Tile.Bedrock);
  }
  for (let k = 0; k < 12; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 9) && !nearHeroes(p.x, p.y, 3)) randomWalk(grid, rng, p.x, p.y, 20 + Math.floor(rng() * 25), Tile.Floor);
  }
  for (let k = 0; k < 16; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 4) && !nearHeroes(p.x, p.y, 1)) randomWalk(grid, rng, p.x, p.y, 3 + Math.floor(rng() * 6), Tile.Gold);
  }
  for (let k = 0; k < 10; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 6) && !nearHeroes(p.x, p.y, 1)) randomWalk(grid, rng, p.x, p.y, 3 + Math.floor(rng() * 4), Tile.Iron);
  }
  for (let k = 0; k < 8; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 6) && !nearHeroes(p.x, p.y, 2)) randomWalk(grid, rng, p.x, p.y, 10 + Math.floor(rng() * 12), Tile.Granite);
  }
  for (let k = 0; k < 7; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 5) && !nearHeroes(p.x, p.y, 1)) randomWalk(grid, rng, p.x, p.y, 3 + Math.floor(rng() * 4), Tile.Crystal);
  }
  const features: [Tile, number, number][] = [
    [Tile.Lava, 4, 12],
    [Tile.Water, 4, 12],
    [Tile.Chasm, 4, 8],
  ];
  for (const [tile, count, length] of features) {
    for (let k = 0; k < count; k++) {
      const p = randomSpot();
      if (!nearPlayer(p.x, p.y, 9) && !nearHeroes(p.x, p.y, 3)) flood(grid, rng, p.x, p.y, length + Math.floor(rng() * length), tile);
    }
  }
  for (let i = 0; i < grid.size; i++) {
    const x = grid.x(i);
    const y = grid.y(i);
    const shore = grid.tiles[i] !== Tile.Water && grid.neighbors4(i).some((n) => grid.tiles[n] === Tile.Water);
    if (shore && (grid.tiles[i] === Tile.Floor || grid.tiles[i] === Tile.Rock) && rng() < 0.6 && !nearPlayer(x, y, 8)) grid.tiles[i] = Tile.Mud;
  }
  carveLane(rng,{ x: HERO_CAVE.x0 + 1 + Math.floor(rng() * 5), y: HERO_CAVE.y1 }, { x: heartCenter.x + 5, y: heartCenter.y - 3 }, set);
  for (let dy = -1; dy <= 1; dy++) set(heartCenter.x + 6, heartCenter.y + dy, Tile.Gold);
  for (let dx = -1; dx <= 1; dx++) set(heartCenter.x + dx, heartCenter.y + 7, Tile.Crystal);
  for (let dx = -1; dx <= 1; dx++) set(heartCenter.x + dx, heartCenter.y - 8, Tile.Iron);

  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= 8) set(heartCenter.x + dx, heartCenter.y + dy, Tile.Floor);
    }
  }
  for (const i of grid.tilesInRect(HERO_CAVE.x0, HERO_CAVE.y0, HERO_CAVE.x1, HERO_CAVE.y1)) set(grid.x(i), grid.y(i), Tile.Floor);

  return {
    grid,
    buildings: [
      { kind: 'heart', ...HEART_POS },
      { kind: 'keep', x: 38, y: 7 },
      { kind: 'barracks', x: 33, y: 4 },
      { kind: 'chapel', x: 42, y: 3 },
      { kind: 'tower', x: 33, y: 13 },
    ],
    towerSlots: [
      { x: 38, y: 13 },
      { x: 32, y: 9 },
      { x: 43, y: 12 },
      { x: 42, y: 8 },
    ],
  };
}

/**
 * Digs the heroes' road to the Core. Every bend heads towards the goal, so the lane is as short as any tunnel
 * and heroes stay on it instead of digging shortcuts.
 */
function carveLane(rng: Rng, from: { x: number; y: number }, to: { x: number; y: number }, set: (x: number, y: number, t: Tile) => void): void {
  const fractions = () => [...Array.from({ length: 4 }, () => rng()).sort(), 1];
  const xs = fractions();
  const ys = fractions();
  let { x, y } = from;
  for (let k = 0; k < xs.length; k++) {
    const tx = Math.round(from.x + (to.x - from.x) * xs[k]);
    const ty = Math.round(from.y + (to.y - from.y) * ys[k]);
    for (const axis of rng() < 0.5 ? ['x', 'y'] : ['y', 'x']) {
      while (axis === 'x' ? x !== tx : y !== ty) {
        set(x, y, Tile.Floor);
        if (axis === 'x') x += Math.sign(tx - x);
        else y += Math.sign(ty - y);
      }
    }
  }
  set(x, y, Tile.Floor);
}

/** Like a random walk, but also spreads over open floor: lakes, lava flows and chasms cut through caves too. */
function flood(grid: Grid, rng: Rng, x: number, y: number, steps: number, tile: Tile): void {
  for (let s = 0; s < steps; s++) {
    const i = grid.idx(x, y);
    if (grid.tiles[i] === Tile.Rock || grid.tiles[i] === Tile.Floor) grid.tiles[i] = tile;
    const dir = Math.floor(rng() * 4);
    x = Math.min(MAP_SIZE - 2, Math.max(1, x + (dir === 0 ? 1 : dir === 1 ? -1 : 0)));
    y = Math.min(MAP_SIZE - 2, Math.max(1, y + (dir === 2 ? 1 : dir === 3 ? -1 : 0)));
  }
}

function randomWalk(grid: Grid, rng: Rng, x: number, y: number, steps: number, tile: Tile): void {
  for (let s = 0; s < steps; s++) {
    const i = grid.idx(x, y);
    if (grid.tiles[i] === Tile.Rock) grid.tiles[i] = tile;
    const dir = Math.floor(rng() * 4);
    x = Math.min(MAP_SIZE - 2, Math.max(1, x + (dir === 0 ? 1 : dir === 1 ? -1 : 0)));
    y = Math.min(MAP_SIZE - 2, Math.max(1, y + (dir === 2 ? 1 : dir === 3 ? -1 : 0)));
  }
}
