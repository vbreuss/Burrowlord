import { describe, expect, it } from 'vitest';
import { BUILDINGS, KEEPER_BUILDINGS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { nextTip, terrainSpot, TIPS } from '../src/sim/tips';
import { Tile } from '../src/sim/types';
import { makeGame, RICH } from './helpers';

const row = (inner: string) => `#${inner.padEnd(22, 'c')}#`;
/** A Core in the top-left corner and granite `at` characters to its right: close by, or far beyond its power. */
const world = (at: number) =>
  makeGame(['########################', row(`H${'c'.repeat(at - 2)}xx`), row(''), row(''), row(''), row('cccccccccccccccccccG'), row(''), row(''), '########################'], { resources: RICH });

const tip = (kind: string) => TIPS.find((x) => x.id === `building:${kind}`)!;
const beatFirstWave = (g: Game) => {
  g.waves!.sent = 1;
};

describe('tower introductions', () => {
  it('introduce every tower, trap and the Watch Post', () => {
    const defences = KEEPER_BUILDINGS.filter((k) => BUILDINGS[k].attack || BUILDINGS[k].trap || BUILDINGS[k].watch);
    expect(TIPS.map((x) => x.building).sort()).toEqual([...defences].sort());
    expect(defences).toContain('drum');
    expect(defences).not.toContain('burrow');
  });

  it('hold back the first era’s defences until the first wave is beaten, while the goals teach the Bone Tower', () => {
    const g = world(10);
    expect(tip('hextower').when(g)).toBe(false);
    beatFirstWave(g);
    expect(g.waves!.cleared(g)).toBe(1);
    expect(tip('hextower').when(g)).toBe(true);
    expect(tip('geyser').when(g), 'the Geyser is of the second era').toBe(false);
  });

  it('wait for the era and the research a defence needs', () => {
    const g = world(10);
    expect(tip('totem').when(g)).toBe(false);
    g.techs.add('era2');
    expect(tip('totem').when(g)).toBe(true);
    expect(tip('mortar').when(g), 'the Spore Mortar needs Sporecraft').toBe(false);
    g.techs.add('sporecraft');
    expect(tip('mortar').when(g)).toBe(true);
  });

  it('skip a defence the player has built already', () => {
    const g = world(10);
    beatFirstWave(g);
    g.addBuilding('hextower', 6, 8, true);
    expect(tip('hextower').when(g)).toBe(false);
  });

  it('introduce a tower bound to terrain only once a spot on or beside it is within reach, and show that spot', () => {
    const near = world(6);
    near.techs.add('era2');
    const spot = terrainSpot(near, 'drum', Tile.Granite)!;
    expect(spot).not.toBeNull();
    expect(tip('drum').when(near)).toBe(true);
    expect(tip('drum').focus(near)).toEqual(spot);
    const x = Math.floor(spot.x - BUILDINGS.drum.size / 2);
    const y = Math.floor(spot.y - BUILDINGS.drum.size / 2);
    expect(near.placementProblem('drum', x, y), 'the spot really takes a Quake Drum').toBeNull();

    const far = world(21);
    far.techs.add('era2');
    expect(far.grid.tiles.includes(Tile.Granite), 'the granite is there').toBe(true);
    expect(tip('drum').when(far), 'but out of reach of the Core’s power').toBe(false);
  });

  it('come one after another, each only once', () => {
    const g = world(10);
    beatFirstWave(g);
    const first = nextTip(g, new Set())!;
    expect(first.building).toBe('bonetower');
    expect(nextTip(g, new Set([first.id]))!.id).not.toBe(first.id);
    expect(nextTip(g, new Set(TIPS.map((x) => x.id)))).toBeUndefined();
  });
});
