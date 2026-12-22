import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { de } from '../src/i18n/de';
import { moveAlongPath, updateTower } from '../src/sim/ai';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import { heroTraits } from '../src/sim/counters';
import type { Game } from '../src/sim/game';
import { accepts, applyStatus, hasStatus, ignite } from '../src/sim/status';
import type { Building, StatusKind, Unit, UnitKind } from '../src/sim/types';
import { ROSTER, waveFor } from '../src/sim/waves';
import { UNIT_ICON } from '../src/ui/text';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '##################',
  '#Hccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '##################',
];

const NEW_HEROES: UnitKind[] = ['shieldbearer', 'standardbearer', 'battlemage', 'salamander', 'plaguedoctor', 'golem'];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4', 'sporecraft'] as const) g.techs.add(t);
  return g;
}

const hero = (g: Game, x: number, y = 8, kind: UnitKind = 'squire'): Unit => g.spawnUnit(kind, g.grid.idx(x, y));
const lost = (u: Unit) => u.maxHp - u.hp;

function tower(g: Game, kind: Building['kind'], x: number, y: number, level = 1, branch = -1): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.level = level;
  b.branch = branch;
  return b;
}

/** What one hit of the attacker does to a fresh squire standing at x, with or without a hero of `kind` beside it. */
function hitWith(attacker: (g: Game) => Unit | Building, kind: UnitKind | null, x = 20): number {
  const g = game();
  if (kind) hero(g, x + 2, 8, kind);
  const target = hero(g, x);
  g.hit(attacker(g), target);
  return lost(target);
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

describe('Shieldbearer', () => {
  const bone = (g: Game) => tower(g, 'bonetower', 16, 4);

  it('halves single-target physical hits from towers and creatures on the heroes within its aura', () => {
    const aura = UNIT_STATS.shieldbearer.aura!;
    expect(aura).toMatchObject({ radius: 3, guard: 0.5 });
    expect(hitWith(bone, 'shieldbearer')).toBeCloseTo(hitWith(bone, null) * 0.5);
    const gnasher = (g: Game) => hero(g, 19, 8, 'gnasher');
    expect(hitWith(gnasher, 'shieldbearer')).toBeCloseTo(hitWith(gnasher, null) * 0.5);
  });

  it('guards itself too, but nobody beyond its radius', () => {
    const g = game();
    const bearer = hero(g, 20, 8, 'shieldbearer');
    const far = hero(g, 24, 8);
    expect(g.aura(bearer, 'guard')).toBe(0.5);
    expect(g.aura(far, 'guard'), '4 tiles off').toBe(0);
  });

  it('does nothing against splash, chain or magic', () => {
    const mortar = (g: Game) => tower(g, 'mortar', 12, 4);
    expect(hitWith(mortar, 'shieldbearer'), 'splash').toBe(hitWith(mortar, null));
    const hex = (g: Game) => tower(g, 'hextower', 16, 4);
    expect(hitWith(hex, 'shieldbearer'), 'magic').toBe(hitWith(hex, null));
    const g = game();
    hero(g, 22, 8, 'shieldbearer');
    expect(g['singleTarget'](tower(g, 'eye', 14, 2, 3, 1)), 'a chain hits more than one').toBe(false);
  });
});

describe('Standard-bearer', () => {
  it('lends the heroes within 4 tiles a quarter more speed and 2 armour, and is fast and fragile itself', () => {
    const g = game();
    hero(g, 20, 8, 'standardbearer');
    const near = hero(g, 24, 8);
    const far = hero(g, 25, 8);
    expect(g.armorOf(near) - g.armorOf(far)).toBe(2);
    expect(heroTraits('standardbearer')).toEqual(['fast']);
    expect(UNIT_STATS.standardbearer.hp).toBeLessThan(UNIT_STATS.squire.hp);
  });

  it('makes the heroes around it march 25 % faster', () => {
    const walked = (banner: boolean) => {
      const g = game();
      if (banner) hero(g, 10, 12, 'standardbearer');
      const u = hero(g, 10);
      u.path = [g.grid.idx(30, 8)];
      moveAlongPath(g, u, 0.5);
      return u.x - 10;
    };
    expect(walked(true)).toBeCloseTo(walked(false) * 1.25);
  });
});

describe('Battle Mage', () => {
  const CLEANSED: StatusKind[] = ['slow', 'mark', 'poison', 'fire'];
  const afflict = (u: Unit) => {
    for (const k of [...CLEANSED, 'root'] as StatusKind[]) applyStatus(u, k, 100);
  };

  it('every 6 s strips slow, Mark, poison and fire off every hero within 4 tiles, but nothing else', () => {
    const g = game();
    hero(g, 20, 8, 'battlemage');
    const near = hero(g, 24, 8, 'knight');
    const far = hero(g, 20, 13, 'knight');
    afflict(near);
    afflict(far);
    run(g, 5.9);
    expect(CLEANSED.every((k) => hasStatus(near, k)), 'not before its time').toBe(true);
    run(g, 0.2);
    expect(CLEANSED.some((k) => hasStatus(near, k))).toBe(false);
    expect(hasStatus(near, 'root'), 'root is not on its list').toBe(true);
    expect(CLEANSED.every((k) => hasStatus(far, k)), '5 tiles off').toBe(true);
  });

  it('cannot cleanse while a Hush Totem silences it, and does so the moment the silence lifts', () => {
    const g = game();
    const hush = tower(g, 'totem', 8, 4, 3, 1);
    const mage = hero(g, 12, 8, 'battlemage');
    const ally = hero(g, 14, 8, 'knight');
    expect(g.isPowered(hush)).toBe(true);
    afflict(ally);
    run(g, 8);
    expect(hasStatus(ally, 'mark'), 'silenced').toBe(true);
    hush.dead = true;
    g.step(0.05);
    expect(hasStatus(ally, 'mark')).toBe(false);
    expect(mage.dead).toBe(false);
  });

  it('cannot be feared, is warded 0.3, heals, and wears no armour', () => {
    const g = game();
    expect(accepts(hero(g, 20, 8, 'battlemage'), 'fear')).toBe(false);
    expect(heroTraits('battlemage')).toEqual(['warded', 'healer']);
    expect(UNIT_STATS.battlemage.ward).toBe(0.3);
  });
});

describe('Plague Doctor', () => {
  it('cannot be poisoned and every 5 s cures the heroes within 3 tiles of poison', () => {
    const g = game();
    const doctor = hero(g, 20, 8, 'plaguedoctor');
    applyStatus(doctor, 'poison', 100);
    expect(hasStatus(doctor, 'poison')).toBe(false);
    const near = hero(g, 23, 8, 'knight');
    const far = hero(g, 24, 8, 'knight');
    for (const u of [near, far]) applyStatus(u, 'poison', 100);
    run(g, 4.9);
    expect(hasStatus(near, 'poison')).toBe(true);
    run(g, 0.2);
    expect(hasStatus(near, 'poison')).toBe(false);
    expect(hasStatus(far, 'poison'), '4 tiles off').toBe(true);
  });

  it('burns for 1.5 times the damage', () => {
    const burn = (kind: UnitKind) => {
      const g = game();
      const u = hero(g, 20, 8, kind);
      ignite(u);
      run(g, 1.02);
      return lost(u);
    };
    expect(CONFIG.weaknessMul).toBe(1.5);
    expect(burn('plaguedoctor')).toBeCloseTo(burn('squire') * 1.5);
  });
});

describe('Salamander Knight', () => {
  it('never catches fire, from towers, traps or burning heroes', () => {
    const g = game();
    const knight = hero(g, 20, 8, 'salamander');
    ignite(knight);
    fire(g, tower(g, 'magma', 14, 4));
    expect(hasStatus(knight, 'fire')).toBe(false);
    const torch = hero(g, 21, 8);
    ignite(torch);
    run(g, 1.1);
    expect(hasStatus(knight, 'fire'), 'a burning neighbour cannot spread to it').toBe(false);
  });

  it('takes 1.5 times the poison damage', () => {
    const poisoned = (kind: UnitKind) => {
      const g = game();
      const u = hero(g, 20, 8, kind);
      applyStatus(u, 'poison', 100);
      run(g, 1);
      return lost(u);
    };
    expect(poisoned('salamander')).toBeCloseTo(poisoned('squire') * 1.5);
  });
});

describe('Iron Golem', () => {
  it('is never stunned by lightning, yet takes its full damage', () => {
    const g = game();
    const golem = hero(g, 20, 8, 'golem');
    const siphon = tower(g, 'hextower', 16, 4, 3, 1);
    const expected = g.towerDamage(siphon, true, golem);
    fire(g, siphon);
    expect(hasStatus(golem, 'stun')).toBe(false);
    expect(lost(golem)).toBeCloseTo(expected);
    expect(expected, 'it has no ward against magic').toBe(g.towerDamage(siphon, true));
  });

  it('shrugs off the Boulder Thrower stun, and is a dwarven siege engine that fills a tile on its own', () => {
    const g = game();
    const golem = hero(g, 22, 8, 'golem');
    fire(g, tower(g, 'mortar', 8, 6, 3, 1));
    expect(lost(golem)).toBeGreaterThan(0);
    expect(hasStatus(golem, 'stun')).toBe(false);
    expect(heroTraits('golem')).toContain('siege');
    expect(UNIT_STATS.golem.crowd).toBe(CONFIG.crowdCapacity);
  });
});

describe('new hero roster', () => {
  it('gives every new hero on foot a crowding weight, 1 unless set heavier', () => {
    for (const kind of NEW_HEROES) expect(UNIT_STATS[kind].crowd ?? 1, kind).toBe(kind === 'golem' ? 2 : 1);
  });

  it('debuts each new hero on its own wave between 13 and 25, after the original heroes', () => {
    const from = (kind: UnitKind) => ROSTER.find((r) => r.kind === kind)?.from;
    expect((['squire', 'archer', 'scout', 'priest', 'knight', 'dwarf', 'gryphon', 'paladin', 'ram'] as UnitKind[]).map(from)).toEqual([1, 3, 6, 8, 11, 12, 14, 16, 17]);
    const debuts = NEW_HEROES.map(from);
    for (const r of ROSTER) expect(ROSTER.filter((o) => o.from === r.from).length, `at most two heroes debut on wave ${r.from}`).toBeLessThanOrEqual(2);
    for (const [k, kind] of NEW_HEROES.entries()) {
      expect(debuts[k], kind).toBeGreaterThanOrEqual(13);
      expect(debuts[k], kind).toBeLessThanOrEqual(25);
      expect(waveFor(debuts[k]!).groups.slice(0, 2).map((g) => g.kind), `${kind} is a theme of its debut`).toContain(kind);
      for (let n = 1; n < debuts[k]!; n++) expect(waveFor(n).groups.some((g) => g.kind === kind), `${kind} before wave ${n}`).toBe(false);
    }
  });

  it('names, describes, draws and gives a counter hint for every new hero in both languages', () => {
    for (const kind of NEW_HEROES) {
      expect(UNIT_STATS[kind].faction).toBe('hero');
      expect(UNIT_ICON[kind]).toContain('<svg');
      for (const strings of [en, de]) {
        expect(strings.units[kind].name, kind).not.toBe('');
        expect(strings.units[kind].text, kind).not.toBe('');
        expect(strings.counterHints[kind], kind).toBeTruthy();
      }
    }
  });
});

