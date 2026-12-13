import { describe, expect, it } from 'vitest';
import { isCrowded } from '../src/sim/ai';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii } from '../src/sim/map';
import { applyStatus } from '../src/sim/status';
import { Tile, type Unit, type UnitKind } from '../src/sim/types';
import { run, runUntil } from './helpers';

const WIDTH = 60;
const HEIGHT = 20;
const CORRIDOR_START = 11;
const CORRIDOR_END = 31;
const MID = 7;
const BLOCK_X = CORRIDOR_START + 6;

/** A fine-tile map: the portal's room on the left, the Core's on the right, joined by a one-tile corridor cut through `side` tiles ('f' for fortified earth). */
function hall(side = 'r', heartY = 4): Game {
  const rows = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => {
      if (y === 0 || x === 0 || y === HEIGHT - 1 || x === WIDTH - 1) return '#';
      if (y === 4 && x === 2) return 'G';
      if (y === heartY && x === 52) return 'H';
      if (x >= CORRIDOR_START && x < CORRIDOR_END) return y === MID ? '.' : side === 'f' ? 'r' : side;
      return '.';
    }).join(''),
  );
  const map = parseAscii(rows);
  if (side === 'f') for (let i = 0; i < map.grid.size; i++) if (map.grid.tiles[i] === Tile.Rock) map.grid.setTile(i, Tile.Fortified);
  return new Game(map, { diglings: 0, heroAI: false });
}

const NECK_X = 20;

/** A three-tile-wide corridor squeezed to one tile of mud for two tiles at NECK_X, the neck's sides made of `side` tiles. */
function neck(side: string): Game {
  const rows = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => {
      if (y === 0 || x === 0 || y === HEIGHT - 1 || x === WIDTH - 1) return '#';
      if (y === 4 && x === 2) return 'G';
      if (y === 4 && x === 52) return 'H';
      if (x < CORRIDOR_START || x >= CORRIDOR_END) return '.';
      const inNeck = x >= NECK_X && x < NECK_X + 2;
      if (y === MID) return inNeck ? 'm' : '.';
      if (Math.abs(y - MID) === 1) return inNeck ? side : '.';
      return '#';
    }).join(''),
  );
  return new Game(parseAscii(rows), { diglings: 0, heroAI: false });
}

function raiders(g: Game, kinds: UnitKind[], tile = g.raidRoute()[0]): Unit[] {
  return kinds.map((kind) => {
    const u = g.spawnUnit(kind, tile);
    u.stance = 'aggressive';
    u.anchor = -1;
    return u;
  });
}

/** A rooted Ram fills the corridor tile at BLOCK_X; the heroes start right behind it. */
function jam(g: Game, kinds: UnitKind[]): { ram: Unit; heroes: Unit[] } {
  const [ram] = raiders(g, ['ram'], g.grid.idx(BLOCK_X, MID));
  applyStatus(ram, 'root', 1e6, 1, true);
  return { ram, heroes: raiders(g, kinds, g.grid.idx(BLOCK_X - 1, MID)) };
}

const digging = (u: Unit) => (u.jam?.tile ?? -1) >= 0;

/** Seconds from the moment the hero starts on a jam tile until that tile is floor. */
function digTime(g: Game, u: Unit): number {
  expect(runUntil(g, () => digging(u), 10, 0.01), 'the hero starts digging').not.toBeNull();
  const tile = u.jam!.tile;
  const t = runUntil(g, () => g.grid.tiles[tile] === Tile.Floor, 60, 0.01);
  expect(t, 'the tile is dug out').not.toBeNull();
  return t!;
}

const floorCount = (g: Game) => g.grid.tiles.filter((t) => t === Tile.Floor).length;

describe('jammed heroes dig the narrow way wider', () => {
  it('starts digging only after being crowded for two seconds without a break', () => {
    const g = hall();
    const { heroes: [squire] } = jam(g, ['squire']);
    expect(runUntil(g, () => isCrowded(g, squire), 5), 'the squire jams behind the Ram').not.toBeNull();
    run(g, 1.5);
    squire.waits = [];
    run(g, 0.05);
    expect(squire.jam, 'a break in the jam resets the count').toBeUndefined();
    expect(runUntil(g, () => isCrowded(g, squire), 5)).not.toBeNull();
    run(g, CONFIG.jamDigDelay - 0.1);
    expect(digging(squire), 'not yet two seconds crowded').toBe(false);
    run(g, 0.2);
    expect(digging(squire), 'two seconds crowded').toBe(true);
  });

  it('digs the side tile nearest its goal, ties to the lower tile index, never one on its path', () => {
    const level = hall();
    const { heroes: [a] } = jam(level, ['squire']);
    runUntil(level, () => digging(a), 10);
    expect(a.jam!.tile, 'with the goal level with the corridor, up and down tie and the lower index wins').toBe(level.grid.idx(BLOCK_X - 1, MID - 1));

    const low = hall('r', 11);
    const { heroes: [b] } = jam(low, ['squire']);
    runUntil(low, () => digging(b), 10);
    expect(b.jam!.tile, 'with the Core below the corridor, the tile below is nearer the goal').toBe(low.grid.idx(BLOCK_X - 1, MID + 1));
    expect(b.path.includes(b.jam!.tile), 'the tile is off its path').toBe(false);
  });

  it('lets only one hero dig a tile at a time', () => {
    const g = hall();
    const { heroes } = jam(g, ['squire', 'squire']);
    expect(g.tileOf(heroes[0]), 'both squires share the tile behind the Ram').toBe(g.tileOf(heroes[1]));
    runUntil(g, () => heroes.some(digging), 10);
    run(g, 0.2);
    expect(heroes.filter(digging).length, 'the second squire does not join in').toBe(1);
  });

  it(`digs out at most ${CONFIG.jamDigMax} tiles per hero and jam`, () => {
    const g = hall();
    const before = floorCount(g);
    const { heroes: [squire] } = jam(g, ['squire']);
    run(g, 30);
    expect(isCrowded(g, squire), 'still jammed').toBe(true);
    expect(floorCount(g) - before, 'tiles dug out').toBe(CONFIG.jamDigMax);
    expect(squire.jam!.dug).toBe(CONFIG.jamDigMax);
  });

  it('stops digging and loses the work once no longer crowded', () => {
    const g = hall();
    const { ram, heroes: [squire] } = jam(g, ['squire']);
    runUntil(g, () => digging(squire), 10);
    const tile = squire.jam!.tile;
    run(g, 0.5);
    ram.dead = true;
    expect(runUntil(g, () => squire.x > BLOCK_X + 2, 5), 'the squire walks on once the way is free').not.toBeNull();
    expect(squire.jam, 'the dig is dropped').toBeUndefined();
    expect(g.grid.tiles[tile], 'the half-dug tile stays rock').toBe(Tile.Rock);
  });

  it('stands still while digging', () => {
    const g = hall();
    const { heroes: [squire] } = jam(g, ['squire']);
    runUntil(g, () => digging(squire), 10);
    const at = { x: squire.x, y: squire.y };
    run(g, 0.5);
    expect({ x: squire.x, y: squire.y }, 'a sitting target for the towers').toEqual(at);
  });

  it('lets Dwarves dig a jam open far faster, and fortified walls hold out four times as long', () => {
    const timeFor = (side: string, kind: UnitKind) => {
      const g = hall(side);
      return digTime(g, jam(g, [kind]).heroes[0]);
    };
    const rock = timeFor('r', 'squire');
    expect(rock, 'a squire digs rock in the hero dig time').toBeCloseTo(CONFIG.heroDigWork, 1);
    expect(timeFor('r', 'dwarf'), 'Dwarves dig at their dig multiplier').toBeCloseTo(CONFIG.heroDigWork * UNIT_STATS.dwarf.digMul!, 1);
    expect(timeFor('f', 'squire') / rock, 'fortified earth').toBeCloseTo(CONFIG.fortifiedDigMul, 1);
  });

  it('never digs into bedrock', () => {
    const g = hall('#');
    const before = floorCount(g);
    jam(g, ['squire']);
    run(g, 15);
    expect(floorCount(g), 'bedrock sides stay whole').toBe(before);
  });

  it('keeps the shown route where it was when a straight corridor is widened', () => {
    const g = hall();
    const route = [...g.raidRoute()];
    jam(g, ['squire']);
    run(g, 15);
    expect(g.raidRoute(), 'the dug pockets beside the corridor do not move the route').toEqual(route);
  });

  it('opens a held choke point so the jammed wave and the next one get through faster', () => {
    const outcome = (side: string) => {
      const g = neck(side);
      const [ram] = raiders(g, ['ram'], g.grid.idx(NECK_X + 2, MID));
      applyStatus(ram, 'root', 1e6, 1, true);
      const first = raiders(g, Array.from({ length: 20 }, () => 'squire'));
      run(g, 15);
      ram.dead = true;
      const released = runUntil(g, () => first.every((h) => h.x >= CORRIDOR_END), 60);
      for (const h of first) h.dead = true;
      run(g, 0.05);
      const second = raiders(g, Array.from({ length: 20 }, () => 'squire'));
      const next = runUntil(g, () => second.every((h) => h.x >= CORRIDOR_END), 60);
      expect(released, 'the jammed wave gets through').not.toBeNull();
      expect(next, 'the next wave gets through').not.toBeNull();
      return { released: released!, next: next! };
    };
    const widened = outcome('r');
    const held = outcome('#');
    expect(widened.released, `once the Ram falls, the wave clears the widened neck in ${widened.released}s, the unbreakable one in ${held.released}s`).toBeLessThan(held.released);
    expect(widened.next, `the next wave takes ${widened.next}s through the widened neck, ${held.next}s through the unbreakable one`).toBeLessThan(held.next);
  });

  it('plays out the same on every run', () => {
    const snapshot = () => {
      const g = hall();
      const heroes = raiders(g, [...Array.from({ length: 10 }, () => 'squire' as const), 'dwarf', 'ram']);
      run(g, 12);
      return { heroes: heroes.map((h) => [h.x, h.y, h.jam?.tile]), tiles: [...g.grid.tiles] };
    };
    expect(snapshot(), 'jam digging never depends on chance').toEqual(snapshot());
  });
});
