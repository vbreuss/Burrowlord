import { Grid } from './grid';
import { createRng, type Rng } from './rng';
import { Room, Tile } from './types';

const LEGEND: Record<string, [Tile, Room]> = {
  '#': [Tile.Bedrock, Room.None],
  r: [Tile.Rock, Room.None],
  g: [Tile.Gold, Room.None],
  '.': [Tile.Floor, Room.None],
  c: [Tile.Claimed, Room.None],
  H: [Tile.Heart, Room.None],
  P: [Tile.Portal, Room.None],
  E: [Tile.HeroGate, Room.None],
  T: [Tile.Claimed, Room.Treasury],
  L: [Tile.Claimed, Room.Lair],
  F: [Tile.Claimed, Room.Hatchery],
  X: [Tile.Claimed, Room.Training],
};

/** Builds a grid from a text drawing; used by tests and handy for hand-made levels. */
export function parseAscii(rows: string[]): Grid {
  const width = Math.max(...rows.map((r) => r.length));
  const grid = new Grid(width, rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? '#';
      const entry = LEGEND[ch];
      if (!entry) throw new Error(`Unknown map character '${ch}'`);
      const i = grid.idx(x, y);
      grid.tiles[i] = entry[0];
      grid.rooms[i] = entry[1];
    }
  });
  return grid;
}

export const MAP_SIZE = 40;
export const HEART_POS = { x: 7, y: 20 };
export const PORTAL_POS = { x: 13, y: 16 };
export const GATE_POS = { x: 32, y: 29 };

export function generateMap(seed: number): Grid {
  const rng = createRng(seed);
  const grid = new Grid(MAP_SIZE, MAP_SIZE);
  const interior = (x: number, y: number) => x > 0 && y > 0 && x < MAP_SIZE - 1 && y < MAP_SIZE - 1;
  const set = (x: number, y: number, t: Tile) => {
    if (interior(x, y)) grid.tiles[grid.idx(x, y)] = t;
  };
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) grid.tiles[grid.idx(x, y)] = interior(x, y) ? Tile.Rock : Tile.Bedrock;
  }

  const landmarks = [HEART_POS, PORTAL_POS, GATE_POS];
  const nearLandmark = (x: number, y: number, r: number) =>
    landmarks.some((p) => Math.abs(p.x - x) <= r && Math.abs(p.y - y) <= r);

  for (let k = 0; k < 7; k++) {
    const x = 3 + Math.floor(rng() * (MAP_SIZE - 6));
    const y = 3 + Math.floor(rng() * (MAP_SIZE - 6));
    if (!nearLandmark(x, y, 5)) randomWalk(grid, rng, x, y, 6, Tile.Bedrock);
  }
  for (let k = 0; k < 12; k++) {
    const x = 3 + Math.floor(rng() * (MAP_SIZE - 6));
    const y = 3 + Math.floor(rng() * (MAP_SIZE - 6));
    if (!nearLandmark(x, y, 3)) randomWalk(grid, rng, x, y, 3 + Math.floor(rng() * 6), Tile.Gold);
  }
  for (let dy = -1; dy <= 1; dy++) set(HEART_POS.x + 5, HEART_POS.y + dy, Tile.Gold);
  set(HEART_POS.x + 6, HEART_POS.y, Tile.Gold);

  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(HEART_POS.x + dx, HEART_POS.y + dy, Tile.Claimed);
  set(HEART_POS.x, HEART_POS.y, Tile.Heart);

  set(PORTAL_POS.x, PORTAL_POS.y, Tile.Portal);
  for (const n of grid.neighbors4(grid.idx(PORTAL_POS.x, PORTAL_POS.y))) set(grid.x(n), grid.y(n), Tile.Floor);

  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) set(GATE_POS.x + dx, GATE_POS.y + dy, Tile.Floor);
  set(GATE_POS.x, GATE_POS.y, Tile.HeroGate);
  return grid;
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
