import { describe, expect, it } from 'vitest';
import { makeGame, RICH, run, runUntil } from './helpers';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { restoreGame, serializeGame } from '../src/sim/save';
import { hasStatus, statusStrength } from '../src/sim/status';
import { Tile, type Building, type TechId, type Unit, type UnitKind } from '../src/sim/types';
import { t } from '../src/i18n';

/** The Core in the top-left corner, the portal far to the east, and a 4×4 bog at tiles (24..27, 8..11) in open floor. */
const MAP = [
  '########################################',
  '#HccccccccccccccccccccccccccccccGcccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccmmccccccccccccccccccccccccc#',
  '#cccccccccccmmccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '########################################',
];

const ERAS: TechId[] = ['era2', 'era3', 'era4'];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const tech of ERAS) g.techs.add(tech);
  return g;
}

/** A Bog Maw on the bog; `branch` 0 is Gorge, 1 Spit, and `mastered` takes it to level 4. */
function maw(g: Game, { rank = 0, branch = -1, mastered = false } = {}): Building {
  const b = g.addBuilding('maw', 24, 8, true);
  b.xp = rank === 0 ? 0 : CONFIG.towerRankXp[rank - 1];
  if (branch >= 0) {
    b.branch = branch;
    b.level = mastered ? 4 : 3;
  }
  return b;
}

/** A hero 3 tiles east of the Maw, on the side its portal lies. */
function hero(g: Game, kind: UnitKind = 'squire', x = 30, y = 9): Unit {
  return g.spawnUnit(kind, g.grid.idx(x, y));
}

const inside = (b: Building) => b.belly ?? [];

describe('Bog Maw', () => {
  it('stands only on mud, under the whole footprint', () => {
    const g = game();
    expect(BUILDINGS.maw.on).toBe(Tile.Mud);
    expect(g.placementProblem('maw', 24, 8)).toBeNull();
    expect(g.placementProblem('maw', 25, 8)).toBe(t().problems.on[Tile.Mud]);
    expect(g.placementProblem('maw', 30, 8)).toBe(t().problems.on[Tile.Mud]);
    expect(g.placeBuilding('maw', 24, 8)).not.toBeNull();
  });

  it('swallows a squire, taking it off the map', () => {
    const g = game();
    const b = maw(g);
    const u = hero(g);
    g.step(0.05);
    expect(inside(b)).toEqual([u]);
    expect(g.units).not.toContain(u);
    expect(g.swallowed()).toEqual([u]);
  });

  it.each<[string, (g: Game) => Unit]>([
    ['a ram', (g) => hero(g, 'ram')],
    ['a golem', (g) => hero(g, 'golem')],
    ['a flyer', (g) => hero(g, 'gryphon')],
    [
      'a champion',
      (g) => {
        const u = hero(g, 'knight');
        u.champion = 'aldric';
        return u;
      },
    ],
  ])('does not swallow %s', (_, spawn) => {
    const g = game();
    const b = maw(g);
    const u = spawn(g);
    run(g, 1);
    expect(inside(b)).toEqual([]);
    expect(g.units).toContain(u);
  });

  it('swallows nothing else while full', () => {
    const g = game();
    const b = maw(g);
    hero(g);
    const second = hero(g, 'squire', 30, 10);
    run(g, 0.5);
    expect(inside(b)).toHaveLength(1);
    expect(g.units).toContain(second);
  });

  it('digests 18% of max HP a second, ignoring armour', () => {
    const g = game();
    const b = maw(g);
    const u = hero(g, 'knight');
    g.step(0.05);
    expect(inside(b)).toEqual([u]);
    const before = u.hp;
    run(g, 1);
    expect(before - u.hp).toBeCloseTo(u.maxHp * 0.18);
  });

  it('counts a hero digested to death as its kill, with souls, tower XP and crew kills', () => {
    const g = game();
    const b = maw(g);
    const crew = g.spawnUnit('gnasher', g.grid.idx(10, 10));
    g.enterTower(crew, b);
    const u = hero(g);
    const souls = g.resources.souls;
    g.step(0.05);
    expect(runUntil(g, () => u.dead, 20)).not.toBeNull();
    expect(inside(b)).toEqual([]);
    expect(g.stats.kills.squire).toBe(1);
    expect(g.resources.souls).toBe(souls + 3);
    expect(b.xp).toBeCloseTo(1);
    expect(crew.xp).toBe(1);
  });

  it('waits its cooldown after letting a hero out before the next swallow', () => {
    const g = game();
    const b = maw(g);
    const u = hero(g);
    u.hp = 0.5;
    g.step(0.05);
    g.step(0.05);
    expect(u.dead).toBe(true);
    const next = hero(g);
    run(g, 0.5);
    expect(g.units).toContain(next);
    run(g, 1);
    expect(inside(b)).toEqual([next]);
  });

  it('makes a swallowed hero drop its Core shard on the spot, which drifts home', () => {
    const g = game();
    maw(g);
    const u = hero(g);
    u.shard = 5;
    u.escaping = true;
    g.step(0.05);
    expect(u.shard).toBe(0);
    expect(g.shards).toHaveLength(1);
    const shard = g.shards[0];
    expect(shard.amount).toBe(5);
    expect(Math.hypot(shard.x - 30, shard.y - 9)).toBeLessThan(0.1);
    const home = g.center(g.heart);
    const far = Math.hypot(shard.x - home.x, shard.y - home.y);
    run(g, 5);
    expect(Math.hypot(shard.x - 30, shard.y - 9)).toBeGreaterThan(1);
    expect(Math.hypot(shard.x - home.x, shard.y - home.y)).toBeLessThan(far);
  });

  it("gives a swallowed thief's loot back", () => {
    const g = game();
    maw(g);
    const u = hero(g, 'thief');
    u.cargo.crystal = 25;
    u.escaping = true;
    const crystal = g.resources.crystal;
    g.step(0.05);
    expect(u.cargo.crystal).toBe(0);
    expect(g.resources.crystal).toBe(crystal + 25);
  });

  it.each([
    ['ruined', (g: Game, b: Building) => g.damage(b, Infinity)],
    ['demolished', (g: Game, b: Building) => g.demolish(b.id)],
  ])('lets its heroes out at its edge with the HP they have left when %s', (_, end) => {
    const g = game();
    const b = maw(g);
    const u = hero(g);
    g.step(0.05);
    run(g, 2);
    const hp = u.hp;
    expect(hp).toBeLessThan(u.maxHp);
    end(g, b);
    expect(inside(b)).toEqual([]);
    expect(g.units).toContain(u);
    expect(u.hp).toBe(hp);
    expect(g.distanceTo(u, b)).toBe(1);
  });

  it('keeps a swallowed hero through save and load, and goes on digesting it', () => {
    const g = game();
    const b = maw(g);
    const u = hero(g);
    g.step(0.05);
    run(g, 1);
    const loaded = restoreGame(JSON.parse(JSON.stringify(serializeGame(g))));
    const held = loaded.building(b.id)!.belly!;
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ id: u.id, kind: 'squire', hp: u.hp, swallowed: u.swallowed });
    expect(loaded.units.some((o) => o.id === u.id)).toBe(false);
    run(loaded, 1);
    expect(held[0].hp).toBeCloseTo(u.hp - u.maxHp * 0.18);
  });

  describe('Gorge', () => {
    it('holds 3 heroes and digests 20% a second, 4 and 30% once mastered', () => {
      for (const [mastered, room] of [
        [false, 3],
        [true, 4],
      ] as const) {
        const g = game();
        const b = maw(g, { branch: 0, mastered });
        const heroes = [8, 9, 10, 11, 12].map((y) => hero(g, 'squire', 30, y));
        run(g, 0.5);
        expect(inside(b)).toHaveLength(room);
        expect(g.units.filter((o) => heroes.includes(o))).toHaveLength(5 - room);
        expect(g.towerAttack(b)!.digest).toBe(mastered ? 0.3 : 0.2);
      }
    });
  });

  describe('Spit', () => {
    it('spits the hero back along its road after 5 s, with 3 Acid and 3 s of Fear, and has room again', () => {
      const g = game();
      const b = maw(g, { branch: 1 });
      const u = hero(g, 'knight');
      g.step(0.05);
      expect(inside(b)).toEqual([u]);
      // Its digest kills any hero before the spit, so the hero is kept whole to reach it.
      const out = runUntil(g, () => ((u.hp = u.maxHp), g.units.includes(u)), 7);
      expect(out).toBeGreaterThanOrEqual(4.95);
      expect(out).toBeLessThanOrEqual(5.1);
      expect(inside(b)).toEqual([]);
      // Out at the east edge (28, 9), then 8 tiles on towards the portal.
      expect(Math.abs(Math.round(u.x) - 28) + Math.abs(Math.round(u.y) - 9)).toBe(8);
      expect(u.x).toBeGreaterThan(28);
      expect(statusStrength(u, 'acid')).toBe(3);
      expect(hasStatus(u, 'fear')).toBe(true);
      expect(u.statuses.fear!.time).toBeGreaterThan(2.9);
    });

    it('digests 22% a second, 27% once mastered, so a hero dies inside before it would be spat', () => {
      for (const mastered of [false, true]) {
        const g = game();
        const b = maw(g, { branch: 1, mastered });
        const u = hero(g, 'knight');
        expect(g.towerAttack(b)!.digest).toBe(mastered ? 0.27 : 0.22);
        runUntil(g, () => inside(b).length > 0, 1);
        expect(runUntil(g, () => u.dead, g.towerAttack(b)!.spit!), `mastered: ${mastered}`).not.toBeNull();
      }
    });
  });

  it('digests 25% faster once Hardened', () => {
    const g = game();
    expect(g.towerAttack(maw(g, { rank: 3 }))!.digest).toBeCloseTo(0.18 * 1.25);
  });

  describe('Glutton', () => {
    const champion = (g: Game) => {
      const u = hero(g, 'knight');
      u.champion = 'aldric';
      return u;
    };

    it('swallows nothing of a champion before Ancient', () => {
      const g = game();
      const b = maw(g, { rank: 4 });
      champion(g);
      run(g, 1);
      expect(inside(b)).toEqual([]);
    });

    it('swallows a champion at Ancient, but lets it go after at most 4 s', () => {
      const g = game();
      const b = maw(g, { rank: 5 });
      const u = champion(g);
      g.step(0.05);
      expect(inside(b)).toEqual([u]);
      const out = runUntil(g, () => g.units.includes(u), 5);
      expect(out).not.toBeNull();
      expect(out!).toBeLessThanOrEqual(4.05);
      expect(u.hp).toBeLessThan(u.maxHp);
    });
  });
});
