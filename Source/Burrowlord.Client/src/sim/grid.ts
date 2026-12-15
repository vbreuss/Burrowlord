import { Tile } from './types';

export const TERRAIN_SPEED = { water: 0.5, mud: 0.6 };

export class Grid {
  readonly tiles: Uint8Array;
  readonly marked: Uint8Array;
  /** Wall work ordered on a tile: refill it if open, fortify it if earth. */
  readonly walled: Uint8Array;
  /** Id of the building covering each tile, or -1. */
  readonly occupant: Int32Array;
  /** Occupied tiles units can still walk over (traps). */
  readonly passable: Uint8Array;
  /** Occupied tiles only the keeper's own units can walk over (their towers), so towers never wall them off from each other. */
  readonly ownPassable: Uint8Array;
  /** Bumped on every change so the renderer and caches know when to rebuild. */
  version = 0;
  /** Tiles within burning reach of lava, rebuilt when the grid changes; pathfinding asks this for every step. */
  private readonly lavaNear: Uint8Array;
  private lavaVersion = -1;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.tiles = new Uint8Array(width * height);
    this.marked = new Uint8Array(width * height);
    this.walled = new Uint8Array(width * height);
    this.occupant = new Int32Array(width * height).fill(-1);
    this.passable = new Uint8Array(width * height);
    this.ownPassable = new Uint8Array(width * height);
    this.lavaNear = new Uint8Array(width * height);
  }

  get size(): number {
    return this.width * this.height;
  }

  idx(x: number, y: number): number {
    return y * this.width + x;
  }

  x(i: number): number {
    return i % this.width;
  }

  y(i: number): number {
    return Math.floor(i / this.width);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  setTile(i: number, tile: Tile): void {
    this.tiles[i] = tile;
    if (!this.isMineable(i)) this.marked[i] = 0;
    this.version++;
  }

  setMarked(i: number, on: boolean): void {
    this.marked[i] = on ? 1 : 0;
    this.version++;
  }

  setWalled(i: number, on: boolean): void {
    this.walled[i] = on ? 1 : 0;
    this.version++;
  }

  setOccupant(i: number, id: number, passable = false, ownPassable = false): void {
    this.occupant[i] = id;
    this.passable[i] = id >= 0 && passable ? 1 : 0;
    this.ownPassable[i] = id >= 0 && ownPassable ? 1 : 0;
    this.version++;
  }

  /** Not a wall: nothing blocks sight here, though lava and chasms still block walking. */
  isOpen(i: number): boolean {
    const t = this.tiles[i];
    return t === Tile.Floor || t === Tile.CrystalFloor || t === Tile.Lava || t === Tile.Water || t === Tile.Mud || t === Tile.Chasm;
  }

  /** Floor: the only open ground that can be walled up, and that most buildings stand on. */
  isGround(i: number): boolean {
    return this.tiles[i] === Tile.Floor || this.tiles[i] === Tile.CrystalFloor;
  }

  /** `own`: for the keeper's own units, which also walk through the keeper's towers. */
  isWalkable(i: number, own = false): boolean {
    const t = this.tiles[i];
    return this.isOpen(i) && t !== Tile.Lava && t !== Tile.Chasm && (this.occupant[i] < 0 || this.passable[i] === 1 || (own && this.ownPassable[i] === 1));
  }

  isDiggable(i: number): boolean {
    const t = this.tiles[i];
    return t === Tile.Rock || t === Tile.Gold || t === Tile.Iron || t === Tile.Fortified || t === Tile.Granite || t === Tile.Crystal;
  }

  /** A lode: mined by Diglings without ever being dug out; solid as bedrock to everything else. */
  isLode(i: number): boolean {
    return this.tiles[i] === Tile.IronLode || this.tiles[i] === Tile.CrystalLode;
  }

  /** What Diglings can be ordered to dig: diggable earth, or a lode. */
  isMineable(i: number): boolean {
    return this.isDiggable(i) || this.isLode(i);
  }

  /** Speed multiplier for walking on this tile. */
  speedAt(i: number): number {
    const t = this.tiles[i];
    return t === Tile.Water ? TERRAIN_SPEED.water : t === Tile.Mud ? TERRAIN_SPEED.mud : 1;
  }

  /** True within two steps of lava, where units get burnt. */
  nearLava(i: number): boolean {
    if (this.lavaVersion !== this.version) {
      this.lavaVersion = this.version;
      this.lavaNear.fill(0);
      for (let k = 0; k < this.size; k++) {
        if (this.tiles[k] !== Tile.Lava) continue;
        const x = this.x(k);
        const y = this.y(k);
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = Math.abs(dy) - 2; dx <= 2 - Math.abs(dy); dx++) {
            if ((dx || dy) && this.inBounds(x + dx, y + dy)) this.lavaNear[this.idx(x + dx, y + dy)] = 1;
          }
        }
      }
    }
    return this.lavaNear[i] === 1;
  }

  neighbors4(i: number): number[] {
    const x = this.x(i);
    const y = this.y(i);
    const out: number[] = [];
    if (x > 0) out.push(i - 1);
    if (x < this.width - 1) out.push(i + 1);
    if (y > 0) out.push(i - this.width);
    if (y < this.height - 1) out.push(i + this.width);
    return out;
  }

  tilesInRect(x0: number, y0: number, x1: number, y1: number): number[] {
    const out: number[] = [];
    const minX = Math.max(0, Math.min(x0, x1));
    const maxX = Math.min(this.width - 1, Math.max(x0, x1));
    const minY = Math.max(0, Math.min(y0, y1));
    const maxY = Math.min(this.height - 1, Math.max(y0, y1));
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) out.push(this.idx(x, y));
    return out;
  }
}
