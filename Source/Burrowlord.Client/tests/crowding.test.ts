import { describe, expect, it } from 'vitest';
import { isCrowded } from '../src/sim/ai';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii } from '../src/sim/map';
import { applyStatus, statusStrength } from '../src/sim/status';
import type { Unit, UnitKind } from '../src/sim/types';
import { run, runUntil } from './helpers';

const WIDTH = 60;
const HEIGHT = 14;
const CORRIDOR_START = 11;
const CORRIDOR_END = 31;
const MID = 7;

/** A fine-tile map, not upscaled: the portal's room on the left, the Core's on the right, joined by a corridor `lanes` tiles wide. */
function hall(lanes: number): Game {
  const top = MID - Math.floor(lanes / 2);
  const rows = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => {
      const room = y >= 1 && y <= HEIGHT - 2 && ((x >= 1 && x < CORRIDOR_START) || (x >= CORRIDOR_END && x <= WIDTH - 2));
      const corridor = x >= CORRIDOR_START && x < CORRIDOR_END && y >= top && y < top + lanes;
      if (y === 4 && x === 2) return 'G';
      if (y === 4 && x === 52) return 'H';
      return room || corridor ? '.' : '#';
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

const squires = (n: number): UnitKind[] => Array.from({ length: n }, () => 'squire');

/** Seconds until every hero has left the corridor at its far end. */
function timeThrough(lanes: number, n: number): number {
  const g = hall(lanes);
  const heroes = raiders(g, squires(n));
  const t = runUntil(g, () => heroes.every((h) => h.x >= CORRIDOR_END), 60);
  expect(t, 'every squire gets through').not.toBeNull();
  return t!;
}

/** Hero weight on each tile, flyers left out. */
function loads(g: Game): Map<number, number> {
  const out = new Map<number, number>();
  for (const u of g.heroes()) if (!g.isFlying(u)) out.set(g.tileOf(u), (out.get(g.tileOf(u)) ?? 0) + (UNIT_STATS[u.kind].crowd ?? 1));
  return out;
}

describe('crowding', () => {
  it('jams a wave in a one-tile corridor but lets it flow through a four-tile one', () => {
    expect(timeThrough(1, 1), 'a lone squire is never held up').toBeCloseTo(timeThrough(4, 1), 5);
    const narrow = timeThrough(1, 20);
    const wide = timeThrough(4, 20);
    expect(narrow / wide, `20 squires take ${narrow}s through one tile and ${wide}s through four`).toBeGreaterThan(1.12);
  });

  it('never packs more than the capacity onto a tile once the heroes have left the portal', () => {
    const g = hall(1);
    const heroes = raiders(g, squires(10));
    run(g, 1.5);
    for (let k = 0; k < 100; k++) {
      run(g, 0.05);
      const portalTile = g.raidRoute()[0];
      for (const [tile, load] of loads(g)) if (tile !== portalTile) expect(load, `tile ${tile} after ${g.time.toFixed(2)}s`).toBeLessThanOrEqual(CONFIG.crowdCapacity);
    }
    expect(heroes.some((h) => h.x > CORRIDOR_START), 'the wave moves on meanwhile').toBe(true);
  });

  it('spreads heroes sideways across a broad way', () => {
    const g = hall(8);
    const heroes = raiders(g, squires(12));
    let rows = 0;
    runUntil(g, () => {
      rows = Math.max(rows, new Set(heroes.filter((h) => h.x >= CORRIDOR_START && h.x < CORRIDOR_END).map((h) => Math.round(h.y))).size);
      return heroes.every((h) => h.x >= CORRIDOR_END);
    }, 30);
    expect(rows, 'the wave walks the corridor side by side, not in single file').toBeGreaterThanOrEqual(2);
  });

  it('lets a Battering Ram fill a one-tile corridor alone, holding back the heroes behind it', () => {
    const g = hall(1);
    const start = g.grid.idx(CORRIDOR_START + 2, MID);
    const [ram] = raiders(g, ['ram'], start);
    const behind = raiders(g, squires(3), g.grid.idx(CORRIDOR_START, MID));
    let shared = false;
    let passed = false;
    runUntil(g, () => {
      shared ||= behind.some((s) => g.tileOf(s) === g.tileOf(ram));
      passed ||= behind.some((s) => s.x > ram.x);
      return ram.x >= CORRIDOR_END - 1;
    }, 30);
    expect(shared, 'no squire steps onto the Ram\'s tile').toBe(false);
    expect(passed, 'no squire gets past the Ram').toBe(false);
  });

  it('lets flyers pass over a jam and does not count them', () => {
    const g = hall(1);
    const [ram] = raiders(g, ['ram'], g.grid.idx(CORRIDOR_START + 2, MID));
    const [gryphon] = raiders(g, ['gryphon'], g.grid.idx(CORRIDOR_START, MID));
    expect(runUntil(g, () => gryphon.x > ram.x + 1, 10), 'the Gryphon overtakes the Ram in the corridor').not.toBeNull();

    const open = hall(1);
    const perched = open.grid.idx(CORRIDOR_START + 4, MID);
    for (let k = 0; k < 3; k++) open.spawnUnit('gryphon', perched);
    const [squire] = raiders(open, ['squire'], open.grid.idx(CORRIDOR_START, MID));
    expect(runUntil(open, () => squire.x > CORRIDOR_START + 5, 5), 'a squire walks under three perched Gryphons').not.toBeNull();
    expect(isCrowded(open, squire), 'it never had to wait').toBe(false);
  });

  it('neither blocks nor counts keeper creatures', () => {
    const tile = (g: Game) => g.grid.idx(CORRIDOR_START + 6, MID);
    const homebound = (g: Game, at: number) => {
      const [h] = raiders(g, ['squire'], at);
      h.escaping = true;
      return h;
    };

    const g = hall(1);
    const diglings = [g.spawnUnit('digling', tile(g)), g.spawnUnit('digling', tile(g))];
    for (const d of diglings) applyStatus(d, 'root', 60);
    const squire = homebound(g, g.grid.idx(CORRIDOR_END - 1, MID));
    expect(runUntil(g, () => squire.x < CORRIDOR_START + 5, 8), 'a squire walks through two Diglings held on one tile').not.toBeNull();
    expect(isCrowded(g, squire), 'it never had to wait').toBe(false);

    const h = hall(1);
    for (let k = 0; k < 2; k++) applyStatus(homebound(h, tile(h)), 'root', 60);
    const digling = h.spawnUnit('digling', h.grid.idx(CORRIDOR_START, MID));
    expect(runUntil(h, () => digling.x > CORRIDOR_START + 7, 8), 'a Digling walks through two heroes held on one tile').not.toBeNull();
  });

  it('keeps a hero that stops to fight on its tile, blocking the corridor behind it', () => {
    const g = hall(1);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(CORRIDOR_START + 12, MID));
    gnasher.maxHp = gnasher.hp = 1e6;
    gnasher.stance = 'guard';
    gnasher.anchor = g.tileOf(gnasher);
    const heroes = raiders(g, squires(5), g.grid.idx(CORRIDOR_START, MID));
    run(g, 5);
    expect(heroes.some((h) => h.activity === 'fight'), 'the front squires fight the Gnasher').toBe(true);
    expect(heroes.some((h) => isCrowded(g, h)), 'the squires behind them wait in the corridor').toBe(true);
  });

  it('counts as crowded on Unslowable heroes, without slowing anyone', () => {
    const g = hall(1);
    const [blocker] = raiders(g, ['ram'], g.grid.idx(CORRIDOR_START + 2, MID));
    applyStatus(blocker, 'root', 60, 1, true);
    const behind = raiders(g, squires(3), g.grid.idx(CORRIDOR_START, MID));
    for (const s of behind) s.modifiers = ['unslowable'];
    run(g, 2);
    const crowded = behind.filter((s) => isCrowded(g, s));
    expect(crowded.length, 'Unslowable does not shake off a jam').toBeGreaterThan(0);
    expect(crowded.every((s) => statusStrength(s, 'slow') === 0), 'being crowded is no slow').toBe(true);
  });

  it('plays out the same on every run', () => {
    const snapshot = () => {
      const g = hall(2);
      const heroes = raiders(g, [...squires(8), 'ram', ...squires(4)]);
      run(g, 8);
      return heroes.map((h) => [h.x, h.y, h.activity]);
    };
    expect(snapshot(), 'the jam resolves in unit-id order, never by chance').toEqual(snapshot());
  });
});

describe('choke points', () => {
  const corridorTiles = (g: Game) => g.raidRoute().filter((i) => g.grid.x(i) >= CORRIDOR_START && g.grid.x(i) < CORRIDOR_END);

  it('marks the route where the way is one or two tiles across', () => {
    for (const lanes of [1, 2]) {
      const g = hall(lanes);
      const chokes = g.chokePoints();
      expect(corridorTiles(g).every((i) => chokes.has(i)), `a ${lanes}-tile corridor is one long choke point`).toBe(true);
    }
  });

  it('leaves broad ways and open rooms unmarked', () => {
    const g = hall(3);
    const chokes = g.chokePoints();
    expect(corridorTiles(g).some((i) => chokes.has(i)), 'a three-tile corridor is no choke point').toBe(false);
    expect([...chokes].every((i) => g.grid.x(i) >= CORRIDOR_START - 1 && g.grid.x(i) <= CORRIDOR_END), 'nothing in the rooms is marked').toBe(true);
  });
});
