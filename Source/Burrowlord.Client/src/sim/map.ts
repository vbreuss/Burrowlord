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
  G: 'portal',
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
  return { grid, buildings };
}

export const MAP_SIZE = 96;
export const HEART_POS = { x: 12, y: 76 };
export const PORTAL_POS = { x: 76, y: 14 };
/** Crystal, the era-III resource, only forms this far from the Core. */
export const CRYSTAL_MIN_DISTANCE = 36;
/** The map is laid out in cells this many tiles wide, so caverns, veins and the road keep their bulk while buildings snap to single tiles. */
const CELL = 2;
const CELLS = MAP_SIZE / CELL;

/** Blows every tile up into a square `factor` tiles wide; buildings keep their corner. */
export function upscale(map: MapData, factor: number): MapData {
  const grid = new Grid(map.grid.width * factor, map.grid.height * factor);
  for (let i = 0; i < grid.size; i++) grid.tiles[i] = map.grid.tiles[map.grid.idx(Math.floor(grid.x(i) / factor), Math.floor(grid.y(i) / factor))];
  return { grid, buildings: map.buildings.map((b) => ({ kind: b.kind, x: b.x * factor, y: b.y * factor })) };
}

export function generateMap(seed: number): MapData {
  return upscale(layOutCells(seed), CELL);
}

function layOutCells(seed: number): MapData {
  const rng = createRng(seed);
  const heartCell = { x: HEART_POS.x / CELL, y: HEART_POS.y / CELL };
  const portalCell = { x: PORTAL_POS.x / CELL, y: PORTAL_POS.y / CELL };
  const grid = new Grid(CELLS, CELLS);
  const interior = (x: number, y: number) => x > 0 && y > 0 && x < CELLS - 1 && y < CELLS - 1;
  const set = (x: number, y: number, t: Tile) => {
    if (interior(x, y)) grid.tiles[grid.idx(x, y)] = t;
  };
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) grid.tiles[grid.idx(x, y)] = interior(x, y) ? Tile.Rock : Tile.Bedrock;
  }

  const heartCenter = { x: heartCell.x + 1, y: heartCell.y + 1 };
  const nearPlayer = (x: number, y: number, r: number) => Math.abs(x - heartCenter.x) <= r && Math.abs(y - heartCenter.y) <= r;
  const portalCenter = { x: portalCell.x + 1, y: portalCell.y + 1 };
  const nearHeroes = (x: number, y: number, r: number) => Math.abs(x - portalCenter.x) <= r + 4 && Math.abs(y - portalCenter.y) <= r + 4;
  const randomSpot = () => ({ x: 3 + Math.floor(rng() * (CELLS - 6)), y: 3 + Math.floor(rng() * (CELLS - 6)) });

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
  const lane: { x: number; y: number }[] = [];
  carveLane(rng, portalCenter, { x: heartCenter.x + 5, y: heartCenter.y - 3 }, (x, y, t) => {
    lane.push({ x, y });
    set(x, y, t);
  });
  // Crystal hugs the far stretch of the heroes' road, so mining it means working where the raids pass.
  const farLane = lane.filter((p) => Math.hypot(p.x - heartCenter.x, p.y - heartCenter.y) > CRYSTAL_MIN_DISTANCE / CELL && !nearHeroes(p.x, p.y, 1));
  for (let k = 0; k < 7 && farLane.length > 0; k++) {
    const p = farLane[Math.floor(rng() * farLane.length)];
    const angle = rng() * Math.PI * 2;
    const reach = 2 + rng() * 2;
    randomWalk(grid, rng, Math.round(Math.min(CELLS - 2, Math.max(1, p.x + Math.cos(angle) * reach))), Math.round(Math.min(CELLS - 2, Math.max(1, p.y + Math.sin(angle) * reach))), 3 + Math.floor(rng() * 4), Tile.Crystal);
  }
  for (let dy = -1; dy <= 1; dy++) set(heartCenter.x + 6, heartCenter.y + dy, Tile.Gold);
  for (let dx = -1; dx <= 1; dx++) set(heartCenter.x + dx, heartCenter.y - 11, Tile.Iron);

  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= 8) set(heartCenter.x + dx, heartCenter.y + dy, Tile.Floor);
    }
  }
  carveDisc(portalCenter.x, portalCenter.y, 3.5, set);

  return {
    grid,
    buildings: [
      { kind: 'heart', ...heartCell },
      { kind: 'portal', ...portalCell },
    ],
  };
}

function carveDisc(x: number, y: number, r: number, set: (x: number, y: number, t: Tile) => void): void {
  const n = Math.ceil(r);
  for (let dy = -n; dy <= n; dy++) {
    for (let dx = -n; dx <= n; dx++) if (dx * dx + dy * dy <= r * r) set(x + dx, y + dy, Tile.Floor);
  }
}

/**
 * Digs the heroes' winding road to the Core, swelling and narrowing as it goes. Its centre only ever steps towards
 * the goal, so the road is as short as any tunnel and heroes stay on it instead of digging shortcuts.
 */
export function carveLane(rng: Rng, from: { x: number; y: number }, to: { x: number; y: number }, set: (x: number, y: number, t: Tile) => void): void {
  const freq = 0.07 + rng() * 0.08;
  const phase = rng() * Math.PI * 2;
  let radius = 1;
  let { x, y } = from;
  for (let step = 0; x !== to.x || y !== to.y; step++) {
    radius = Math.min(1.8, Math.max(0.8, radius + (rng() - 0.5) * 0.4));
    carveDisc(x, y, rng() < 0.03 ? radius + 1 : radius, set);
    const rx = Math.abs(to.x - x);
    const ry = Math.abs(to.y - y);
    const pX = Math.min(0.95, Math.max(0.05, rx / (rx + ry) + 0.45 * Math.sin(phase + step * freq)));
    if (ry === 0 || (rx > 0 && rng() < pX)) x += Math.sign(to.x - x);
    else y += Math.sign(to.y - y);
  }
  carveDisc(x, y, radius, set);
}

/** Like a random walk, but also spreads over open floor: lakes, lava flows and chasms cut through caves too. */
function flood(grid: Grid, rng: Rng, x: number, y: number, steps: number, tile: Tile): void {
  for (let s = 0; s < steps; s++) {
    const i = grid.idx(x, y);
    if (grid.tiles[i] === Tile.Rock || grid.tiles[i] === Tile.Floor) grid.tiles[i] = tile;
    const dir = Math.floor(rng() * 4);
    x = Math.min(CELLS - 2, Math.max(1, x + (dir === 0 ? 1 : dir === 1 ? -1 : 0)));
    y = Math.min(CELLS - 2, Math.max(1, y + (dir === 2 ? 1 : dir === 3 ? -1 : 0)));
  }
}

function randomWalk(grid: Grid, rng: Rng, x: number, y: number, steps: number, tile: Tile): void {
  for (let s = 0; s < steps; s++) {
    const i = grid.idx(x, y);
    if (grid.tiles[i] === Tile.Rock) grid.tiles[i] = tile;
    const dir = Math.floor(rng() * 4);
    x = Math.min(CELLS - 2, Math.max(1, x + (dir === 0 ? 1 : dir === 1 ? -1 : 0)));
    y = Math.min(CELLS - 2, Math.max(1, y + (dir === 2 ? 1 : dir === 3 ? -1 : 0)));
  }
}
