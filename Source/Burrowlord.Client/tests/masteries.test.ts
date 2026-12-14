import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, TECHS, type TowerAttack } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus, hasStatus } from '../src/sim/status';
import type { Building, BuildingKind, TechId, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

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

const MASTERY_TECH: Record<'boneMastery' | 'arcaneMastery' | 'earthMastery', BuildingKind[]> = {
  boneMastery: ['bonetower', 'mortar', 'flue', 'magma'],
  arcaneMastery: ['hextower', 'prism', 'eye'],
  earthMastery: ['totem', 'geyser', 'shrine', 'maw'],
};

function game(...techs: TechId[]): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4', ...techs] as TechId[]) g.techs.add(t);
  return g;
}

/** A tower specialised in `branch`, mastered when `level` is 4. */
function tower(g: Game, kind: BuildingKind, branch: number, level = 4, x = 12, y = 6): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.level = level;
  b.branch = branch;
  return b;
}

function hero(g: Game, kind: UnitKind, x: number, y = 8): Unit {
  return g.spawnUnit(kind, g.grid.idx(x, y));
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

const hurt = (u: Unit) => u.hp < u.maxHp;

describe('Mastery research', () => {
  it.each(Object.entries(MASTERY_TECH))('%s is the last node of its tree, costs souls and unlocks level 4 for %j', (tech, kinds) => {
    const def = TECHS[tech as TechId];
    expect(def.cost.souls).toBeGreaterThan(0);
    expect(def.era).toBe(4);
    expect(Object.values(TECHS).filter((t) => t.requires === tech)).toEqual([]);
    for (const kind of kinds) expect(BUILDINGS[kind].masteredBy).toBe(tech);
  });

  it.each([
    ['boneMastery', 'skyBarbs', 'sanctum'],
    ['arcaneMastery', 'lingeringHex', 'archive'],
    ['earthMastery', 'bedrock', 'archive'],
  ] as [TechId, TechId, BuildingKind][])('%s follows %s at the %s', (tech, before, kind) => {
    expect(TECHS[tech].requires).toBe(before);
    expect(BUILDINGS[kind].researches).toContain(tech);
  });

  it.each(Object.entries(MASTERY_TECH).flatMap(([tech, kinds]) => kinds.map((kind) => [kind, tech] as [BuildingKind, TechId])))(
    'a specialised %s is mastered to level 4 once %s is researched',
    (kind, tech) => {
      const g = game();
      const b = tower(g, kind, 0, 2);
      expect(g.canMaster(b), 'not before it is specialised').toBe(false);
      b.level = 3;
      expect(g.canMaster(b), 'not before the research').toBe(false);
      const other = (Object.keys(MASTERY_TECH) as TechId[]).filter((t) => t !== tech);
      other.forEach((t) => g.techs.add(t));
      expect(g.canMaster(b), 'another tree’s Mastery does not count').toBe(false);
      g.techs.add(tech);
      expect(g.canMaster(b)).toBe(true);
      const mastery = BUILDINGS[kind].branches![0].mastery!;
      const souls = g.resources.souls;
      expect(g.queueMastery(b.id)).toBe(true);
      expect(g.resources.souls).toBe(souls - mastery.cost.souls!);
      expect(g.queueMastery(b.id), 'only once at a time').toBe(false);
      run(g, mastery.time + 0.5);
      expect(b.level).toBe(4);
      expect(g.canMaster(b), 'level 4 is the last').toBe(false);
    },
  );

  it('waits for the Abyssal Core', () => {
    const g = makeGame(MAP, { resources: RICH, heroAI: false });
    for (const t of ['era2', 'era3', 'boneMastery'] as TechId[]) g.techs.add(t);
    expect(g.canMaster(tower(g, 'bonetower', 0, 3))).toBe(false);
    g.techs.add('era4');
    expect(g.canMaster(g.buildings.find((b) => b.kind === 'bonetower')!)).toBe(true);
  });
});

describe('mastery perks', () => {
  it('Marrow Sniper shoots heroes with an aura first', () => {
    const shot = (level: number) => {
      const g = game();
      const knight = hero(g, 'knight', 20);
      const bearer = hero(g, 'shieldbearer', 30, 10);
      fire(g, tower(g, 'bonetower', 0, level));
      return [hurt(knight), hurt(bearer)];
    };
    expect(shot(3)).toEqual([true, false]);
    expect(shot(4)).toEqual([false, true]);
  });

  it('Splinter Volley fires at 4 heroes at once', () => {
    const struck = (level: number) => {
      const g = game();
      const heroes = [16, 18, 20, 22, 24].map((x) => hero(g, 'squire', x));
      fire(g, tower(g, 'bonetower', 1, level));
      return heroes.filter(hurt).length;
    };
    expect(struck(3)).toBe(3);
    expect(struck(4)).toBe(4);
  });

  it('Curse Spire spreads its Mark to the nearest other hero nearby', () => {
    const marked = (level: number) => {
      const g = game();
      const target = hero(g, 'squire', 18);
      const near = hero(g, 'squire', 20);
      const far = hero(g, 'squire', 30);
      fire(g, tower(g, 'hextower', 0, level));
      return [target, near, far].map((u) => hasStatus(u, 'mark'));
    };
    expect(marked(3)).toEqual([true, false, false]);
    expect(marked(4)).toEqual([true, true, false]);
  });

  it('Storm Siphon chains 4 times and Wet heroes count double', () => {
    const g = game();
    const siphon = tower(g, 'hextower', 1);
    const dry = hero(g, 'squire', 20);
    const wet = hero(g, 'squire', 20, 10);
    applyStatus(wet, 'wet', 5);
    expect(g.towerAttack(siphon)!.chain).toBe(4);
    expect(g.towerDamage(siphon, true, wet)).toBeCloseTo(2 * g.towerDamage(siphon, true, dry));
    siphon.level = 3;
    expect(g.towerDamage(siphon, true, wet)).toBeCloseTo(g.towerDamage(siphon, true, dry));
  });

  it('Dread Totem makes feared heroes take 50 % more damage from everything', () => {
    const taken = (level: number, feared: boolean) => {
      const g = game();
      tower(g, 'totem', 0, level);
      const u = hero(g, 'squire', 30);
      if (feared) applyStatus(u, 'fear', 5);
      g.damage(u, 100);
      return u.maxHp - u.hp;
    };
    expect(taken(3, true)).toBeCloseTo(100);
    expect(taken(4, false)).toBeCloseTo(100);
    expect(taken(4, true)).toBeCloseTo(150);
  });

  it('Hush Totem makes the heroes it silences take 25 % more damage from everything', () => {
    const taken = (level: number, x: number) => {
      const g = game();
      tower(g, 'totem', 1, level);
      const u = hero(g, 'squire', x);
      g.damage(u, 100);
      return u.maxHp - u.hp;
    };
    expect(taken(3, 16)).toBeCloseTo(100);
    expect(taken(4, 34), 'out of its range').toBeCloseTo(100);
    expect(taken(4, 16)).toBeCloseTo(125);
  });

  it('Plague Mortar puts 3 poison stacks on every hero it hits', () => {
    const g = game();
    const u = hero(g, 'squire', 24);
    fire(g, tower(g, 'mortar', 0));
    expect(u.statuses.poison!.stacks).toBe(3);
  });

  const STATS: [BuildingKind, number, keyof TowerAttack][] = [
    ['mortar', 1, 'splash'],
    ['geyser', 0, 'wet'],
    ['geyser', 1, 'rootEvery'],
    ['flue', 0, 'burningGround'],
    ['flue', 1, 'poison'],
    ['magma', 0, 'damage'],
    ['magma', 1, 'burningGround'],
    ['prism', 0, 'blind'],
    ['prism', 1, 'flyerMul'],
    ['eye', 0, 'cooldown'],
    ['eye', 1, 'stun'],
    ['maw', 0, 'swallow'],
    ['maw', 1, 'spitTiles'],
  ];
  it.each(STATS)('the mastered %s (branch %i) takes its own %s', (kind, branch, stat) => {
    const g = game();
    const b = tower(g, kind, branch, 3);
    const before = g.towerAttack(b)![stat];
    b.level = 4;
    expect(g.towerAttack(b)![stat]).toBe(BUILDINGS[kind].branches![branch].mastery!.attack![stat]);
    expect(g.towerAttack(b)![stat]).not.toBe(before);
  });

  it.each([
    [0, 'reach'],
    [1, 'plunder'],
  ] as const)('the mastered Ember Shrine (branch %i) raises its %s', (branch, stat) => {
    const g = game();
    const shrine = tower(g, 'shrine', branch, 3);
    const before = g.shrineAura(shrine)![stat];
    shrine.level = 4;
    expect(g.shrineAura(shrine)![stat]).toBe(BUILDINGS.shrine.branches![branch].mastery!.shrine![stat]);
    expect(g.shrineAura(shrine)![stat]).toBeGreaterThan(before);
  });
});
