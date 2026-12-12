import { Room, Tile } from './types';

const WALKABLE = new Set<number>([Tile.Floor, Tile.Claimed, Tile.Portal, Tile.HeroGate]);

export class Grid {
  readonly tiles: Uint8Array;
  readonly rooms: Uint8Array;
  readonly marked: Uint8Array;
  /** Bumped on every change so the renderer and caches know when to rebuild. */
  version = 0;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.tiles = new Uint8Array(width * height);
    this.rooms = new Uint8Array(width * height);
    this.marked = new Uint8Array(width * height);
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
    if (tile !== Tile.Claimed) this.rooms[i] = Room.None;
    if (!this.isDiggable(i)) this.marked[i] = 0;
    this.version++;
  }

  setRoom(i: number, room: Room): void {
    this.rooms[i] = room;
    this.version++;
  }

  setMarked(i: number, on: boolean): void {
    this.marked[i] = on ? 1 : 0;
    this.version++;
  }

  isWalkable(i: number): boolean {
    return WALKABLE.has(this.tiles[i]);
  }

  isDiggable(i: number): boolean {
    const t = this.tiles[i];
    return t === Tile.Rock || t === Tile.Gold;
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
