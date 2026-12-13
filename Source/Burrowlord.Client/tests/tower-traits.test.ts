import { describe, expect, it } from 'vitest';
import { makeGame, RICH, run } from './helpers';
import { BUILDINGS, CONFIG, STATUSES, TECH_EFFECTS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus, statusStrength } from '../src/sim/status';
import type { Building, BuildingKind, TechId, Unit, UnitKind } from '../src/sim/types';

const MAP = [
  '###################',
  '#Hcccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '###################',
];

const ERAS: TechId[] = ['era2', 'era3', 'era4'];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const tech of ERAS) g.techs.add(tech);
  return g;
}

/** XP that reaches exactly `rank` with the thresholds in CONFIG. */
const xpFor = (rank: number) => (rank === 0 ? 0 : CONFIG.towerRankXp[rank - 1]);

function tower(g: Game, kind: BuildingKind, rank: number, x = 12, y = 6): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.xp = xpFor(rank);
  return b;
}

/** A hero held in place with HP to spare. */
function hero(g: Game, x = 16, y = 6, kind: UnitKind = 'knight'): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.hp = u.maxHp = 1e5;
  applyStatus(u, 'root', 1000);
  return u;
}

const trait = (kind: BuildingKind) => BUILDINGS[kind].trait!;

describe('Hardened tower traits', () => {
  it('turn on at Hardened, rank 3, and not before', () => {
    const g = game();
    expect(g.towerTrait(tower(g, 'bonetower', 2))).toBeUndefined();
    expect(g.towerTrait(tower(g, 'bonetower', 3, 20))).toBe(trait('bonetower'));
    expect(CONFIG.traitRank).toBe(3);
  });

  it.each([['bonetower'], ['totem']] as [BuildingKind][])('%s: reaches 2 tiles further', (kind) => {
    const g = game();
    const before = g.towerRange(tower(g, kind, 2));
    const after = g.towerRange(tower(g, kind, 3, 20));
    expect(trait(kind).range).toBe(2);
    expect(after - before).toBeCloseTo(2);
  });

  it('Hex Tower: its magic ignores 0.1 more ward, on top of Unweaving', () => {
    const g = game();
    const warded = hero(g);
    warded.modifiers = ['warded'];
    const share = (b: Building) => g.towerDamage(b, true, warded) / g.towerDamage(b);
    const ward = CONFIG.wardedWard;
    const hardened = tower(g, 'hextower', 3, 20);
    expect(share(tower(g, 'hextower', 2))).toBeCloseTo(1 - ward);
    expect(share(hardened)).toBeCloseTo(1 - (ward - trait('hextower').ward!));
    g.techs.add('unweaving');
    expect(share(hardened)).toBeCloseTo(1 - (ward - trait('hextower').ward! - TECH_EFFECTS.unweaving.ward));
  });

  it('Spore Mortar: its minimum range drops from 4 to 2', () => {
    const g = game();
    expect(g.towerAttack(tower(g, 'mortar', 2))!.minRange).toBe(4);
    expect(g.towerAttack(tower(g, 'mortar', 3, 20))!.minRange).toBe(2);
  });

  it('Geyser Tower: Wet lasts 2 s longer', () => {
    const g = game();
    const base = BUILDINGS.geyser.attack!.wet!;
    expect(g.towerAttack(tower(g, 'geyser', 2))!.wet).toBe(base);
    expect(g.towerAttack(tower(g, 'geyser', 3, 20))!.wet).toBe(base + 2);
  });

  it('Prism Tower: one more chain jump, but nothing for the Sun Lance, which does not chain', () => {
    const g = game();
    const base = BUILDINGS.prism.attack!.chain!;
    expect(g.towerAttack(tower(g, 'prism', 2))!.chain).toBe(base);
    expect(g.towerAttack(tower(g, 'prism', 3, 20))!.chain).toBe(base + 1);
    const lance = tower(g, 'prism', 3, 28);
    lance.level = 3;
    lance.branch = 1;
    expect(g.towerAttack(lance)!.chain).toBe(0);
  });

  describe('Magma Cannon: Slag', () => {
    /** A hero kept burning from the cannon's fire for `seconds`. */
    function burn(rank: number, seconds: number): { g: Game; u: Unit } {
      const g = game();
      const magma = tower(g, 'magma', rank, 4, 4);
      const u = hero(g, 24, 10);
      applyStatus(u, 'fire', 1000);
      g.claim(u, 'fire', magma.id);
      run(g, seconds);
      return { g, u };
    }

    it('takes 1 armour for every 3 s the hero burns, at Hardened only', () => {
      const { slag } = trait('magma');
      expect(slag).toEqual({ seconds: 3, acid: 1 });
      expect(statusStrength(burn(2, 7).u, 'acid')).toBe(0);
      expect(statusStrength(burn(3, 7).u, 'acid')).toBe(2);
    });

    it('stops at the Acid cap', () => {
      const cap = STATUSES.acid.stacking === 'permanent' ? STATUSES.acid.cap : 0;
      const { g, u } = burn(3, 3 * (cap + 3) + 0.5);
      expect(statusStrength(u, 'acid')).toBe(cap);
      g.techs.add('deepRot');
      run(g, 3 * 3);
      expect(statusStrength(u, 'acid'), 'Deep Rot raises the cap as for any Acid').toBeGreaterThan(cap);
    });
  });

  describe('Abyssal Eye: reveals stealthed heroes in its range', () => {
    /** A thief under the Shadow Queen's shroud, more than the shroud's reach from the Eye but within its range. */
    function stealthed(rank: number): { g: Game; eye: Building; thief: Unit } {
      const g = game();
      const eye = tower(g, 'eye', rank, 4, 4);
      const thief = hero(g, 20, 10, 'thief');
      applyStatus(thief, 'shroud', 1000, 6);
      return { g, eye, thief };
    }

    it('reveals a stealthed thief at Hardened', () => {
      const { g, eye, thief } = stealthed(3);
      expect(g.isStealthed(thief)).toBe(true);
      expect(g.distanceTo(thief, eye)).toBeLessThanOrEqual(g.towerRange(eye));
      expect(g.canHit(eye, thief)).toBe(true);
    });

    it('does not below Hardened', () => {
      const { g, eye, thief } = stealthed(2);
      expect(g.isStealthed(thief)).toBe(true);
      expect(g.canHit(eye, thief)).toBe(false);
    });
  });
});
