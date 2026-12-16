import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { nextTip, terrainSpot, TIPS, type NudgeId } from '../src/sim/tips';
import { Tile } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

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
    expect(TIPS.flatMap((x) => (x.building ? [x.building] : [])).sort()).toEqual([...defences].sort());
    expect(defences).toContain('drum');
    expect(defences).not.toContain('burrow');
  });

  it('hold back the first era’s defences until the first wave is beaten and their own wave has marched, while the goals teach the Bone Tower', () => {
    const g = world(10);
    expect(tip('hextower').when(g)).toBe(false);
    beatFirstWave(g);
    expect(g.waves!.cleared(g)).toBe(1);
    expect(tip('spikes').when(g)).toBe(true);
    expect(tip('hextower').when(g), 'the Hex Tower waits for its wave').toBe(false);
    g.waves!.sent = BUILDINGS.hextower.unlockWave!;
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
    const nudges = new Set(TIPS.filter((x) => !x.building).map((x) => x.id));
    const first = nextTip(g, nudges)!;
    expect(first.building).toBe('bonetower');
    expect(nextTip(g, new Set([...nudges, first.id]))!.id).not.toBe(first.id);
    expect(nextTip(g, new Set(TIPS.map((x) => x.id)))).toBeUndefined();
  });

  it('skip every nudge for a player who wants only new things', () => {
    const g = world(10);
    beatFirstWave(g);
    g.resources.souls = CONFIG.spellEmpowerCost[0];
    expect(nextTip(g, new Set())?.building, 'a nudge is due').toBeUndefined();
    expect(nextTip(g, new Set(), true)?.building).toBe('bonetower');
  });
});

describe('nudges', () => {
  const nudge = (id: NudgeId) => TIPS.find((x) => x.id === id)!;
  const quiet = () => world(10);

  it('come before any tower introduction, the most urgent first', () => {
    const ids = TIPS.map((x) => x.id);
    expect(ids.indexOf('shard')).toBe(0);
    expect(ids.indexOf('empower')).toBeLessThan(ids.findIndex((id) => id.startsWith('building:')));
  });

  it('point at a hero carrying a shard of the Core home, and at a thief', () => {
    const g = quiet();
    expect(nudge('shard').when(g)).toBe(false);
    const hero = g.spawnUnit('squire', g.grid.idx(30, 6));
    hero.stance = 'aggressive';
    hero.shard = 5;
    expect(nudge('shard').when(g)).toBe(true);
    expect(nudge('shard').focus(g)).toEqual({ x: hero.x, y: hero.y });
    expect(nudge('thief').when(g)).toBe(false);
    g.spawnUnit('thief', g.grid.idx(32, 6));
    expect(nudge('thief').when(g)).toBe(true);
  });

  it('point at an empty tower only while heroes march, and not once a creature is on its way', () => {
    const g = quiet();
    const tower = g.addBuilding('bonetower', 10, 8, true);
    expect(nudge('unmanned').when(g), 'nobody to shoot at').toBe(false);
    g.spawnUnit('squire', g.grid.idx(30, 6)).stance = 'aggressive';
    expect(nudge('unmanned').when(g), 'in the first era an empty tower fights at full strength').toBe(false);
    g.techs.add('era2');
    expect(nudge('unmanned').when(g)).toBe(true);
    expect(nudge('unmanned').focus(g)).toEqual(g.center(tower));
    const crew = g.spawnUnit('gnasher', g.grid.idx(8, 6));
    g.orderGarrison([crew.id], tower.id);
    expect(nudge('unmanned').when(g)).toBe(false);
  });

  it('point at a building cut off from power', () => {
    const g = quiet();
    run(g, 0.1);
    expect(nudge('unpowered').when(g)).toBe(false);
    const far = g.addBuilding('bonetower', 40, 12, true);
    run(g, 0.1);
    expect(g.isPowered(far)).toBe(false);
    expect(nudge('unpowered').focus(g)).toEqual(g.center(far));
  });

  it('tell of champions, modifiers, relics and souls to spare when they first matter', () => {
    const g = quiet();
    expect(nudge('champion').when(g)).toBe(false);
    g.waves!.sent = CONFIG.championEvery - 1;
    expect(nudge('champion').when(g)).toBe(true);
    expect(nudge('modifier').when(g)).toBe(false);
    g.waves!.sent = CONFIG.modifiersFrom - 1;
    expect(nudge('modifier').when(g)).toBe(true);
    expect(nudge('relic').when(g)).toBe(false);
    g.relics.push('ember');
    expect(nudge('relic').when(g)).toBe(true);
    g.resources.souls = CONFIG.spellEmpowerCost[0] - 1;
    expect(nudge('empower').when(g)).toBe(false);
    g.resources.souls = CONFIG.spellEmpowerCost[0];
    expect(nudge('empower').when(g)).toBe(true);
    g.spellLevel.bolt = 2;
    expect(nudge('empower').when(g), 'the player has found out').toBe(false);
  });

  it('tell of a known spell left out of the slots once a spell has been cast, and of a slot standing empty', () => {
    const g = quiet();
    expect(nudge('grimoire').when(g), 'not before the first spell').toBe(false);
    g.spellsCast = 1;
    expect(nudge('grimoire').when(g)).toBe(true);
    expect(nudge('spellSlot').when(g)).toBe(false);
    g.techs.add('era2');
    expect(nudge('spellSlot').when(g)).toBe(true);
    g.slotSpell(1, 'cavein');
    expect(nudge('spellSlot').when(g)).toBe(false);
    expect(nudge('grimoire').when(g), 'the Unveil and the Reclaim are known from the second era but not slotted').toBe(true);
  });
});
