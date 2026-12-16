import { describe, expect, it } from 'vitest';
import { addArchive, makeGame, RICH } from './helpers';
import { updateTower } from '../src/sim/ai';
import { towerCounters } from '../src/sim/counters';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { t } from '../src/i18n';
import { applyStatus, clearStatus, hasStatus } from '../src/sim/status';
import { Tile, type Building, type TechId, type Unit, type UnitKind } from '../src/sim/types';

/** The Core in the top-left corner, the portal far to the east, open floor all around, and a block of granite (x) a few tiles east of the Core. */
const MAP = [
  '########################################',
  '#Hcccccxccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccGcccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '########################################',
];

const ERAS: TechId[] = ['era2', 'era3', 'era4'];
const X = 40;
const Y = 8;

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const tech of ERAS) g.techs.add(tech);
  return g;
}

/** A Quake Drum at X/Y: specialised into `branch` (0 Quake, 1 Bone Burst), or plain level 1 for -1. */
function drum(g: Game, branch: number, rank = 0): Building {
  const b = g.addBuilding('drum', X, Y, true);
  if (branch >= 0) {
    b.level = 3;
    b.branch = branch;
  }
  b.xp = rank === 0 ? 0 : CONFIG.towerRankXp[rank - 1];
  return b;
}

/** A hero held in place with HP to spare, `dx` tiles east of the drum's footprint. */
function hero(g: Game, dx: number, kind: UnitKind = 'knight', dy = 0): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(X + 1 + dx, Y + dy));
  u.hp = u.maxHp = 1e5;
  applyStatus(u, 'root', 1000);
  return u;
}

function pulse(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

const lost = (u: Unit) => u.maxHp - u.hp;

describe('Quake Drum', () => {
  it('pulses every 3.5s over 4 tiles for 24 physical damage, with no aim to pick', () => {
    const g = game();
    const b = drum(g, -1);
    expect(BUILDINGS.drum).toMatchObject({ era: 2, size: 2, hp: 600, cost: { stone: 120, iron: 50 }, buildTime: 18, garrison: true, masteredBy: 'earthMastery', near: Tile.Granite });
    expect(g.towerAttack(b)).toMatchObject({ damage: 24, range: 4, cooldown: 3.5, aura: true });
    expect(g.towerAttack(b)!.magic).toBeUndefined();
    expect(g.hasTargetMode(b), 'a pulse picks no target').toBe(false);
    expect(towerCounters(g.towerAttack(b)!)).toEqual({ strong: ['burrowing', 'groups'], weak: ['skirmisher'], cantHit: ['flying', 'ethereal'] });
    b.level = 3;
    b.branch = 0;
    expect(towerCounters(g.towerAttack(b)!).strong, 'the quake undoes tunnelling').toEqual(['burrowing', 'groups', 'tunneller']);
  });

  it('Quake: hits every hero on foot within its radius at once, and no flyers unless grounded', () => {
    const g = game();
    const b = drum(g, 0);
    const range = g.towerRange(b);
    const near = [hero(g, 2), hero(g, 3, 'squire', 3), hero(g, Math.floor(range), 'scout')];
    const far = hero(g, Math.ceil(range) + 2);
    const gryphon = hero(g, 1, 'gryphon', 1);
    pulse(g, b);
    for (const u of near) expect(lost(u), u.kind).toBeGreaterThan(0);
    expect(lost(far), 'out of reach').toBe(0);
    expect(lost(gryphon), 'flyers are out of reach of the pulse').toBe(0);
    expect(b.cooldown).toBeCloseTo(g.towerCooldown(b));
    expect(g.effects.some((e) => e.type === 'pulse' && e.radius === range && !e.strong), 'the pulse ring shows its reach').toBe(true);

    applyStatus(gryphon, 'grounded', 3);
    pulse(g, b);
    expect(lost(gryphon), 'a grounded flyer counts as a hero on foot').toBeGreaterThan(0);
  });

  it('Bone Burst: a heavier pulse over a wider radius that hits flyers too, and no stun', () => {
    const g = game();
    const b = drum(g, 1);
    expect(g.towerAttack(b)).toMatchObject({ damage: 40, air: true });
    expect(g.towerAttack(b)!.quake).toBeUndefined();
    const knight = hero(g, 2);
    const gryphon = hero(g, 1, 'gryphon', 1);
    pulse(g, b);
    expect(lost(knight)).toBeGreaterThan(0);
    expect(lost(gryphon)).toBeGreaterThan(0);
    expect(hasStatus(knight, 'stun')).toBe(false);
    b.level = 4;
    expect(g.towerAttack(b)!.damage, 'mastered').toBe(55);
  });

  it('Quake stuns, but is no lightning: a Paladin takes normal damage, Wet does not lengthen it and the lightning research stays locked', () => {
    const g = game();
    const b = drum(g, 0);
    const paladin = hero(g, 2, 'paladin');
    const wet = hero(g, 2, 'squire', 2);
    applyStatus(wet, 'wet', 10);
    const expected = g.towerDamage(b, true, paladin);
    pulse(g, b);
    expect(lost(paladin), 'no weakness bonus').toBeCloseTo(expected);
    expect(paladin.statuses.stun!.time).toBeCloseTo(0.8);
    expect(wet.statuses.stun!.time, 'Wet only lengthens lightning').toBeCloseTo(0.8);
    expect(g.hasTowerLine('lightning')).toBe(false);
    addArchive(g, 20, 2);
    expect(g.canResearch('stormRods')).toBe(false);

    const hex = g.addBuilding('hextower', 4, 14, true);
    hex.level = 3;
    hex.branch = 1;
    expect(g.canResearch('stormRods'), 'a real lightning tower opens it').toBe(true);
  });

  it('Quake still stuns heroes under the Stormcaller’s Stormward, which only holds off lightning', () => {
    const g = game();
    const b = drum(g, 0);
    const u = hero(g, 2);
    applyStatus(u, 'stormward', 100);
    applyStatus(u, 'stun', 1);
    expect(hasStatus(u, 'stun'), 'Stormward holds off other stuns').toBe(false);
    pulse(g, b);
    expect(hasStatus(u, 'stun')).toBe(true);
  });

  it('Quake does not stun the Battering Ram or the Iron Golem, which are immune to stuns', () => {
    const g = game();
    const b = drum(g, 0);
    const ram = hero(g, 2, 'ram');
    const golem = hero(g, 2, 'golem', 3);
    pulse(g, b);
    for (const u of [ram, golem]) {
      expect(lost(u), u.kind).toBeGreaterThan(0);
      expect(hasStatus(u, 'stun'), u.kind).toBe(false);
      expect(u.shrugged, u.kind).toBe(true);
    }
  });

  it('Quake wipes out a hero’s tunnelling and a jam’s widening; Bone Burst does not', () => {
    for (const [branch, wiped] of [[0, true], [1, false]] as const) {
      const g = game();
      const b = drum(g, branch);
      const tunneller = hero(g, 2, 'dwarf');
      tunneller.digProgress = 1.5;
      const jammed = hero(g, 3, 'squire', 2);
      jammed.jam = { since: 0, dug: 1, tile: g.grid.idx(X + 4, Y + 3), progress: 1.2 };
      pulse(g, b);
      expect(tunneller.digProgress, `branch ${branch}`).toBe(wiped ? 0 : 1.5);
      expect(jammed.jam.progress, `branch ${branch}`).toBe(wiped ? 0 : 1.2);
      expect(jammed.jam.tile, 'the hero still means to widen the same tile').toBe(g.grid.idx(X + 4, Y + 3));
    }
  });

  it('Quake’s mastery widens the pulse by 1', () => {
    const g = game();
    const b = drum(g, 0);
    const before = g.towerRange(b);
    b.level = 4;
    expect(g.towerRange(b)).toBe(before + 1);
  });

  it('Hardened trait: +1 radius', () => {
    const g = game();
    const raw = g.towerRange(drum(g, 0));
    const g2 = game();
    expect(g2.towerRange(drum(g2, 0, CONFIG.traitRank))).toBe(raw + 1);
  });

  it('Drumroll: at Ancient, every 5th pulse hits twice as hard and stuns twice as long', () => {
    const g = game();
    const b = drum(g, 0, CONFIG.awakeningRank);
    const u = hero(g, 2);
    const hits: number[] = [];
    const stuns: number[] = [];
    for (let k = 0; k < 10; k++) {
      const before = u.hp;
      clearStatus(u, 'stun');
      pulse(g, b);
      hits.push(before - u.hp);
      stuns.push(u.statuses.stun!.time);
    }
    for (const k of [4, 9]) {
      expect(hits[k], `pulse ${k + 1}`).toBeCloseTo(hits[0] * 2);
      expect(stuns[k], `pulse ${k + 1}`).toBeCloseTo(1.6);
    }
    for (const k of [0, 1, 2, 3, 5, 6, 7, 8]) {
      expect(hits[k], `pulse ${k + 1}`).toBeCloseTo(hits[0]);
      expect(stuns[k], `pulse ${k + 1}`).toBeCloseTo(0.8);
    }
    expect(g.effects.filter((e) => e.type === 'pulse' && e.strong)).toHaveLength(2);
  });

  it('has no Drumroll before Ancient', () => {
    const g = game();
    const b = drum(g, 0, CONFIG.awakeningRank - 1);
    const u = hero(g, 2);
    const hits: number[] = [];
    for (let k = 0; k < 5; k++) {
      const before = u.hp;
      pulse(g, b);
      hits.push(before - u.hp);
    }
    expect(hits[4]).toBeCloseTo(hits[0]);
  });

  it('must stand next to granite', () => {
    const g = game();
    expect(g.grid.tiles[g.grid.idx(14, 2)]).toBe(Tile.Granite);
    expect(g.placementProblem('drum', 16, 2), 'beside the granite').toBeNull();
    expect(g.placementProblem('drum', 16, 4), 'touching it at a corner').toBeNull();
    expect(g.placementProblem('drum', 18, 2)).toBe(t().problems.near[Tile.Granite]);
    expect(g.placementProblem('drum', 18, 2)).toMatch(/granite/);
  });
});
