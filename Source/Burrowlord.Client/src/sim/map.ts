import { CONFIG, DIFFICULTY } from './config';
import { Grid } from './grid';
import { createRng, type Rng } from './rng';
import { Tile, type BuildingKind, type Difficulty } from './types';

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
  q: Tile.CrystalFloor,
};

/** Upper-case letters mark the top-left tile of a building, which stands on floor. */
const BUILDING_LEGEND: Record<string, BuildingKind> = {
  H: 'heart',
  B: 'burrow',
  S: 'storage',
  F: 'farm',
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
/** Radius of the round clearing around the Core: as far as it powers at the start, so its whole building area is open. */
export const CORE_CLEARING = CONFIG.heartPowerRadius;
/** Placed so the Core's clearing sits as far from the left border as from the bottom one. */
export const HEART_POS = { x: CORE_CLEARING, y: MAP_SIZE - 6 - CORE_CLEARING };
export const PORTAL_POS = { x: 76, y: 14 };
/** Crystal, the era-III resource, only forms this far from the Core. */
export const CRYSTAL_MIN_DISTANCE = 36;

/** Blows every tile up into a square `factor` tiles wide; buildings keep their corner. */
export function upscale(map: MapData, factor: number): MapData {
  const grid = new Grid(map.grid.width * factor, map.grid.height * factor);
  for (let i = 0; i < grid.size; i++) grid.tiles[i] = map.grid.tiles[map.grid.idx(Math.floor(grid.x(i) / factor), Math.floor(grid.y(i) / factor))];
  return { grid, buildings: map.buildings.map((b) => ({ kind: b.kind, x: b.x * factor, y: b.y * factor })) };
}

export function generateMap(seed: number, difficulty: Difficulty = 'medium'): MapData {
  const rng = createRng(seed);
  const grid = new Grid(MAP_SIZE, MAP_SIZE);
  const interior = (x: number, y: number) => x > 0 && y > 0 && x < MAP_SIZE - 1 && y < MAP_SIZE - 1;
  const set = (x: number, y: number, t: Tile) => {
    if (interior(x, y)) grid.tiles[grid.idx(x, y)] = t;
  };
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) grid.tiles[grid.idx(x, y)] = interior(x, y) ? Tile.Rock : Tile.Bedrock;
  }

  const heartCenter = { x: HEART_POS.x + 3, y: HEART_POS.y + 3 };
  const nearPlayer = (x: number, y: number, r: number) => Math.abs(x - heartCenter.x) <= r && Math.abs(y - heartCenter.y) <= r;
  const portalCenter = { x: PORTAL_POS.x + 3, y: PORTAL_POS.y + 3 };
  const nearHeroes = (x: number, y: number, r: number) => Math.abs(x - portalCenter.x) <= r + 8 && Math.abs(y - portalCenter.y) <= r + 8;
  const randomSpot = () => ({ x: 6 + Math.floor(rng() * (MAP_SIZE - 12)), y: 6 + Math.floor(rng() * (MAP_SIZE - 12)) });

  for (let k = 0; k < 10; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 14) && !nearHeroes(p.x, p.y, 6)) randomWalk(grid, rng, p.x, p.y, 14, Tile.Bedrock);
  }
  for (let k = 0; k < 12; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 18) && !nearHeroes(p.x, p.y, 6)) randomWalk(grid, rng, p.x, p.y, 40 + Math.floor(rng() * 50), Tile.Floor);
  }
  for (let k = 0; k < 16; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 8) && !nearHeroes(p.x, p.y, 2)) randomWalk(grid, rng, p.x, p.y, 6 + Math.floor(rng() * 12), Tile.Gold);
  }
  for (let k = 0; k < 10; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 12) && !nearHeroes(p.x, p.y, 2)) randomWalk(grid, rng, p.x, p.y, 6 + Math.floor(rng() * 8), Tile.Iron);
  }
  for (let k = 0; k < 8; k++) {
    const p = randomSpot();
    if (!nearPlayer(p.x, p.y, 12) && !nearHeroes(p.x, p.y, 4)) randomWalk(grid, rng, p.x, p.y, 20 + Math.floor(rng() * 24), Tile.Granite);
  }
  const features: [Tile, number, number][] = [
    [Tile.Lava, 4, 24],
    [Tile.Water, 4, 24],
    [Tile.Chasm, 4, 16],
  ];
  // Retried until every feature lands, since the Geyser Tower, Magma Cannon, Bog Maw and Abyssal Eye need their terrain on every map.
  for (const [tile, count, length] of features) {
    for (let placed = 0, tries = 0; placed < count && tries < 100; tries++) {
      const p = randomSpot();
      if (nearPlayer(p.x, p.y, 18) || nearHeroes(p.x, p.y, 6)) continue;
      // A lava flow wells up from a pool wide enough for a Magma Cannon to stand on, a lake from a bog wide enough for a Bog Maw.
      const pool = tile === Tile.Lava ? Tile.Lava : tile === Tile.Water ? Tile.Mud : undefined;
      if (pool !== undefined) {
        for (let dy = -3; dy <= 2; dy++) for (let dx = -3; dx <= 2; dx++) if (Math.hypot(dx + 0.5, dy + 0.5) <= 2.5) set(p.x + dx, p.y + dy, pool);
      }
      flood(grid, rng, p.x, p.y, length + Math.floor(rng() * length), tile);
      placed++;
    }
  }
  const nearWater = (x: number, y: number) =>
    grid.tilesInRect(x - 2, y - 2, x + 2, y + 2).some((n) => grid.tiles[n] === Tile.Water && Math.abs(grid.x(n) - x) + Math.abs(grid.y(n) - y) <= 2);
  for (let i = 0; i < grid.size; i++) {
    const x = grid.x(i);
    const y = grid.y(i);
    const shore = grid.tiles[i] !== Tile.Water && nearWater(x, y);
    if (shore && (grid.tiles[i] === Tile.Floor || grid.tiles[i] === Tile.Rock) && rng() < 0.6 && !nearPlayer(x, y, 16)) grid.tiles[i] = Tile.Mud;
  }
  const lane: { x: number; y: number }[] = [];
  carveLane(rng, portalCenter, { x: heartCenter.x + 10, y: heartCenter.y - 6 }, (x, y, t) => {
    lane.push({ x, y });
    set(x, y, t);
  });
  // Crystal hugs the far stretch of the heroes' road, so mining it means working where the raids pass.
  const farLane = lane.filter((p) => Math.hypot(p.x - heartCenter.x, p.y - heartCenter.y) > CRYSTAL_MIN_DISTANCE && !nearHeroes(p.x, p.y, 2));
  for (let k = 0; k < 7 && farLane.length > 0; k++) {
    const p = farLane[Math.floor(rng() * farLane.length)];
    const angle = rng() * Math.PI * 2;
    const reach = 4 + rng() * 4;
    randomWalk(grid, rng, Math.round(p.x + Math.cos(angle) * reach), Math.round(p.y + Math.sin(angle) * reach), 6 + Math.floor(rng() * 8), Tile.Crystal);
  }
  // Grows southwards only: the heroes' road ends north-east of the Core and never reaches below the seam's top rows.
  for (let dy = -3; dy < DIFFICULTY[difficulty].goldSeam - 3; dy++) for (let dx = 0; dx <= 1; dx++) set(heartCenter.x + CORE_CLEARING + dx, heartCenter.y + dy, Tile.Gold);
  // Four rows deep, enough iron near home to carry you through era 2 without raiding far veins.
  for (let dx = -3; dx <= 2; dx++) for (let dy = -2; dy <= 1; dy++) set(heartCenter.x + dx, heartCenter.y - 22 + dy, Tile.Iron);

  for (let dy = -CORE_CLEARING; dy < CORE_CLEARING; dy++) {
    for (let dx = -CORE_CLEARING; dx < CORE_CLEARING; dx++) {
      if (Math.hypot(dx + 0.5, dy + 0.5) <= CORE_CLEARING) set(heartCenter.x + dx, heartCenter.y + dy, Tile.Floor);
    }
  }
  carveDisc(portalCenter.x, portalCenter.y, 7, set);
  // The road leaves the portal towards the Core, to the south-west, so lodes on its east and north rims never block it.
  placeLode(portalCenter, 0, Tile.IronLode, set);
  placeLode(portalCenter, -Math.PI / 2, Tile.CrystalLode, set);

  return {
    grid,
    buildings: [
      { kind: 'heart', ...HEART_POS },
      { kind: 'portal', ...PORTAL_POS },
    ],
  };
}

/** Sets the rim tiles just outside the portal clearing within a narrow arc around `angle`, so each touches its floor. */
function placeLode(center: { x: number; y: number }, angle: number, tile: Tile, set: (x: number, y: number, t: Tile) => void): void {
  for (let dy = -8; dy <= 8; dy++) {
    for (let dx = -8; dx <= 8; dx++) {
      const d = Math.hypot(dx, dy);
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - angle), Math.cos(Math.atan2(dy, dx) - angle)));
      if (d > 7 && d <= 8 && off <= 0.3) set(center.x + dx, center.y + dy, tile);
    }
  }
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
  const freq = 0.035 + rng() * 0.04;
  const phase = rng() * Math.PI * 2;
  let radius = 2;
  let { x, y } = from;
  for (let step = 0; x !== to.x || y !== to.y; step++) {
    radius = Math.min(3.6, Math.max(1.6, radius + (rng() - 0.5) * 0.4));
    carveDisc(x, y, rng() < 0.015 ? radius + 2 : radius, set);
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
  walk(grid, rng, x, y, steps, (i) => {
    if (grid.tiles[i] === Tile.Rock || grid.tiles[i] === Tile.Floor) grid.tiles[i] = tile;
  });
}

function randomWalk(grid: Grid, rng: Rng, x: number, y: number, steps: number, tile: Tile): void {
  walk(grid, rng, x, y, steps, (i) => {
    if (grid.tiles[i] === Tile.Rock) grid.tiles[i] = tile;
  });
}

/** Wanders a tile at a time with a brush two tiles wide, so veins and caves keep their bulk without snapping to a coarse grid. */
function walk(grid: Grid, rng: Rng, x: number, y: number, steps: number, paint: (i: number) => void): void {
  x = Math.min(grid.width - 3, Math.max(1, x));
  y = Math.min(grid.height - 3, Math.max(1, y));
  for (let s = 0; s < steps; s++) {
    for (const i of grid.tilesInRect(x, y, x + 1, y + 1)) paint(i);
    const dir = Math.floor(rng() * 4);
    x = Math.min(grid.width - 3, Math.max(1, x + (dir === 0 ? 1 : dir === 1 ? -1 : 0)));
    y = Math.min(grid.height - 3, Math.max(1, y + (dir === 2 ? 1 : dir === 3 ? -1 : 0)));
  }
}
