import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus } from '../src/sim/status';
import type { Building, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run, runUntil } from './helpers';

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

const base = BUILDINGS.bonetower.attack!;
const hp = BUILDINGS.bonetower.hp;
const perks = CONFIG.crewPerks;

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4'] as const) g.techs.add(t);
  return g;
}

function boneTower(g: Game): Building {
  return g.addBuilding('bonetower', 12, 6, true);
}

function man(g: Game, b: Building, ...kinds: UnitKind[]): Unit[] {
  return kinds.map((kind) => {
    const u = g.spawnUnit(kind, g.grid.idx(4, 10));
    g.enterTower(u, b);
    return u;
  });
}

/** A hero held in place, so it neither walks off nor closes in. */
function rooted(g: Game, kind: UnitKind, x: number, y: number): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  applyStatus(u, 'root', 1000);
  return u;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

describe('Gnasher crew', () => {
  it('adds 30 % tower HP that leaves with it, keeping the share of HP left', () => {
    const g = game();
    const t = boneTower(g);
    g.damage(t, hp / 2);
    man(g, t, 'gnasher');
    expect(t.maxHp).toBeCloseTo(hp * (1 + perks.gnasher!.hp!));
    expect(t.hp / t.maxHp, 'manning a tower neither heals nor wounds it').toBeCloseTo(0.5);
    g.releaseGarrison(t.id);
    expect(t.maxHp).toBeCloseTo(hp);
    expect(t.hp, 'releasing the crew gives back no free HP').toBeCloseTo(hp / 2);
  });

  it('repairs the tower 1 % of max HP per second on top of its own mending, but not while a hero is within 6', () => {
    const g = game();
    const t = boneTower(g);
    man(g, t, 'gnasher');
    t.hp = t.maxHp / 2;
    run(g, 10);
    expect(t.hp).toBeCloseTo(t.maxHp * (0.5 + 10 * (perks.gnasher!.repair! + CONFIG.towerRegen)), 0);
    const before = t.hp;
    const squire = rooted(g, 'squire', 18, 6);
    expect(g.distanceTo(squire, t)).toBeLessThanOrEqual(CONFIG.crewRepairSafeRange);
    run(g, 3);
    expect(t.hp, 'a hero close by stops the repairs, leaving only the mending').toBeCloseTo(before + 3 * CONFIG.towerRegen * t.maxHp);
  });
});

describe('Shade crew', () => {
  it('makes the tower fire 15 % faster', () => {
    const g = game();
    const t = boneTower(g);
    man(g, t, 'shade');
    rooted(g, 'squire', 18, 6);
    fire(g, t);
    expect(t.cooldown).toBeCloseTo(base.cooldown / (1 + perks.shade!.haste!));
  });

  it('leaps out after a fast hero in range, but not a slow one, and goes back inside once the chase is over', () => {
    const g = game();
    const t = boneTower(g);
    const [shade] = man(g, t, 'shade');
    rooted(g, 'squire', 18, 6);
    run(g, 0.1);
    expect(t.garrison, 'a slow hero does not draw the Shade out').toEqual([shade]);
    const scout = rooted(g, 'scout', 20, 8);
    expect(UNIT_STATS.scout.speed).toBeGreaterThan(CONFIG.fastSpeed);
    run(g, 0.1);
    expect(t.garrison).toEqual([]);
    expect(shade.attackTarget).toBe(scout.id);
    expect(shade.sortie).toBe(t.id);
    expect(runUntil(g, () => scout.dead, 20), 'the Shade and its tower bring the scout down').not.toBeNull();
    expect(runUntil(g, () => t.garrison.includes(shade), 20), 'the Shade returns to its tower').not.toBeNull();
    expect(shade.sortie).toBeUndefined();
  });

  it('leaps out after thieves too', () => {
    const g = game();
    const t = boneTower(g);
    const [shade] = man(g, t, 'shade');
    const thief = rooted(g, 'thief', 20, 8);
    run(g, 0.1);
    expect(shade.attackTarget).toBe(thief.id);
  });
});

describe('Warlock crew', () => {
  it('adds 1 range and turns the main shot magic, while splash and chains keep the tower kind', () => {
    const g = game();
    const t = boneTower(g);
    man(g, t, 'warlock');
    expect(g.towerRange(t)).toBeCloseTo(base.range + perks.warlock!.range!);
    expect(g.towerShotMagic(t)).toBe(true);
    expect(g.towerShotMagic(t, false)).toBe(false);
    const knight = rooted(g, 'knight', 16, 6);
    fire(g, t);
    const share = (UNIT_STATS.warlock.damage / UNIT_STATS.warlock.cooldown) * base.cooldown * CONFIG.garrisonDamageShare;
    expect(knight.maxHp - knight.hp, 'the knight’s armour no longer blunts the arrow').toBeCloseTo(base.damage + share);
  });
});

describe('Horror crew', () => {
  /** A Bone Tower with an optional Horror inside, a Storage Pit nearer to a raiding Battering Ram, and the ram. */
  function siege(horror: boolean): { tower: Building; decoy: Building } {
    const g = game();
    const tower = boneTower(g);
    if (horror) man(g, tower, 'horror');
    const decoy = g.addBuilding('storage', 16, 10, true);
    const ram = g.spawnUnit('ram', g.grid.idx(21, 10));
    ram.stance = 'aggressive';
    ram.anchor = -1;
    expect(g.distanceTo(ram, decoy)).toBeLessThan(g.distanceTo(ram, tower));
    expect(g.distanceTo(ram, tower)).toBeLessThanOrEqual(CONFIG.heroAggroRange);
    run(g, 12);
    return { tower, decoy };
  }

  it('adds 60 % tower HP', () => {
    const g = game();
    const t = boneTower(g);
    man(g, t, 'horror');
    expect(t.maxHp).toBeCloseTo(hp * (1 + perks.horror!.hp!));
  });

  it('draws siege engines to its tower before anything nearer', () => {
    const plain = siege(false);
    expect(plain.decoy.hp, 'without a Horror the ram rams the nearest building').toBeLessThan(plain.decoy.maxHp);
    const taunted = siege(true);
    expect(taunted.decoy.hp).toBe(taunted.decoy.maxHp);
    expect(taunted.tower.hp).toBeLessThan(taunted.tower.maxHp);
  });
});

describe('Fiend crew', () => {
  it('makes every 4th main shot deal double', () => {
    const g = game();
    const t = boneTower(g);
    man(g, t, 'fiend');
    const ram = rooted(g, 'ram', 16, 6);
    const dealt: number[] = [];
    for (let k = 0; k < 2 * CONFIG.fiendEvery; k++) {
      const before = ram.hp;
      fire(g, t);
      dealt.push(before - ram.hp);
    }
    const plain = dealt[0];
    expect(dealt.map((d) => d / plain)).toEqual([1, 1, 1, 1 + perks.fiend!.heavy!, 1, 1, 1, 1 + perks.fiend!.heavy!].map((m) => expect.closeTo(m)));
  });
});

describe('mixed crews', () => {
  it('lend each perk at 75 % once a tower holds more than one kind', () => {
    const g = game();
    const pair = boneTower(g);
    pair.level = 2;
    man(g, pair, 'gnasher', 'gnasher');
    const upgradedHp = hp * CONFIG.upgradeHpMul;
    expect(pair.maxHp, 'creatures of one kind add up in full').toBeCloseTo(upgradedHp * (1 + 2 * perks.gnasher!.hp!));
    const mixed = g.addBuilding('bonetower', 12, 10, true);
    mixed.level = 2;
    man(g, mixed, 'gnasher', 'warlock');
    expect(mixed.maxHp).toBeCloseTo(upgradedHp * (1 + CONFIG.mixedCrewMul * perks.gnasher!.hp!));
    expect(g.crewPerk(mixed, 'repair')).toBeCloseTo(CONFIG.mixedCrewMul * perks.gnasher!.repair!);
    expect(g.towerRange(mixed)).toBeCloseTo(base.range + CONFIG.upgradeRange + CONFIG.mixedCrewMul * perks.warlock!.range!);
    expect(g.towerShotMagic(mixed), 'the magic shot is not watered down').toBe(true);
  });
});

describe('crew veterancy', () => {
  it('ranks creatures up from their tower’s kills, three times, each rank strengthening their perk', () => {
    const g = game();
    const t = boneTower(g);
    const [gnasher] = man(g, t, 'gnasher');
    expect(g.crewRank(gnasher)).toBe(0);
    for (let k = 0; k < CONFIG.crewRankXp[0]; k++) {
      const squire = rooted(g, 'squire', 16, 6);
      squire.hp = 1;
      fire(g, t);
      expect(squire.dead).toBe(true);
    }
    expect(gnasher.xp).toBe(CONFIG.crewRankXp[0]);
    expect(g.crewRank(gnasher)).toBe(1);
    expect(t.maxHp, 'the rank-up raises the tower HP at once').toBeCloseTo(hp * (1 + perks.gnasher!.hp! * CONFIG.crewRankMul[1]));
    g.creditKills(t, CONFIG.crewRankXp[1] - CONFIG.crewRankXp[0]);
    expect(g.crewRank(gnasher)).toBe(2);
    g.creditKills(t, 1000);
    expect(g.crewRank(gnasher), 'three ranks at most').toBe(3);
    expect(g.crewPerk(t, 'repair')).toBeCloseTo(perks.gnasher!.repair! * CONFIG.crewRankMul[3]);
    g.releaseGarrison(t.id);
    expect(g.crewRank(gnasher), 'the creature keeps its rank outside').toBe(3);
    expect(t.maxHp).toBeCloseTo(hp);
  });
});
