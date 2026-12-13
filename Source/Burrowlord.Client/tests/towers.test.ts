import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, type TowerAttack } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { Tile, type Building, type BuildingKind } from '../src/sim/types';
import { buildingActions, runAction } from '../src/ui/tools';
import { makeGame, RICH, runUntil } from './helpers';

const MAP = [
  '##################',
  '#Hcccccccccccccww#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#ccccccccccccccll#',
  '#cccccccccccccckk#',
  '##################',
];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4'] as const) g.techs.add(t);
  return g;
}

/** Fires the tower once, ignoring its cooldown. */
function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

describe('tower roster', () => {
  it('lets magic hexes ignore the armor that blunts bone arrows', () => {
    const g = game();
    const hex = g.addBuilding('hextower', 12, 6, true);
    const bone = g.addBuilding('bonetower', 12, 8, true);
    const a = g.spawnUnit('knight', g.grid.idx(16, 6));
    fire(g, hex);
    expect(a.maxHp - a.hp).toBeCloseTo(g.towerDamage(hex));
    const before = a.hp;
    fire(g, bone);
    expect(before - a.hp).toBeCloseTo(Math.max(1, g.towerDamage(bone) - UNIT_ARMOR_KNIGHT));
  });

  it('only lets anti-air towers shoot flyers', () => {
    const g = game();
    const hex = g.addBuilding('hextower', 12, 6, true);
    const bone = g.addBuilding('bonetower', 12, 8, true);
    const gryphon = g.spawnUnit('gryphon', g.grid.idx(16, 6));
    fire(g, hex);
    expect(gryphon.hp).toBe(gryphon.maxHp);
    fire(g, bone);
    expect(gryphon.hp).toBeLessThan(gryphon.maxHp);
  });

  it('sees flyers over rock, but not heroes walking behind it', () => {
    const g = game();
    const bone = g.addBuilding('bonetower', 6, 6, true);
    for (let y = 2; y <= 13; y++) g.grid.setTile(g.grid.idx(12, y), Tile.Rock);
    const gryphon = g.spawnUnit('gryphon', g.grid.idx(14, 6));
    const squire = g.spawnUnit('squire', g.grid.idx(14, 8));
    fire(g, bone);
    expect(gryphon.hp).toBeLessThan(gryphon.maxHp);
    expect(squire.hp).toBe(squire.maxHp);
  });

  it('bursts mortar shells over a group but cannot fire point-blank', () => {
    const g = game();
    const mortar = g.addBuilding('mortar', 8, 6, true);
    const near = g.spawnUnit('squire', g.grid.idx(12, 6));
    fire(g, mortar);
    expect(near.hp).toBe(near.maxHp);
    near.dead = true;
    const group = [18, 20].map((x) => g.spawnUnit('squire', g.grid.idx(x, 6)));
    fire(g, mortar);
    expect(group.every((u) => u.hp < u.maxHp)).toBe(true);
  });

  it('chains prism light between nearby heroes', () => {
    const g = game();
    g.techs.add('runecraft');
    const prism = g.addBuilding('prism', 26, 10, true);
    const heroes = [20, 22, 24].map((x) => g.spawnUnit('squire', g.grid.idx(x, 8)));
    fire(g, prism);
    expect(heroes.every((u) => u.hp < u.maxHp)).toBe(true);
  });

  it('slows every hero near a Gloom Totem without hurting them', () => {
    const g = game();
    const totem = g.addBuilding('totem', 12, 6, true);
    const heroes = [14, 16].map((x) => g.spawnUnit('squire', g.grid.idx(x, 6)));
    fire(g, totem);
    expect(heroes.every((u) => u.slowTimer > 0 && u.hp === u.maxHp)).toBe(true);
  });

  it('stops priests healing near a Hush Totem', () => {
    const g = game();
    const totem = g.addBuilding('totem', 12, 6, true);
    totem.level = 3;
    totem.branch = 1;
    g.spawnUnit('priest', g.grid.idx(16, 6));
    const hurt = g.spawnUnit('squire', g.grid.idx(18, 6));
    hurt.hp = 50;
    g.step(2);
    expect(hurt.hp).toBe(50);
  });
});

describe('requirements', () => {
  const problem = (g: Game, kind: BuildingKind, x: number, y: number) => g.placementProblem(kind, x, y);

  it('needs research for the Spore Mortar and Prism Tower', () => {
    const g = game();
    expect(problem(g, 'mortar', 10, 4)).toMatch(/Sporecraft/);
    g.techs.add('sporecraft');
    expect(problem(g, 'mortar', 10, 4)).toBeNull();
    expect(problem(g, 'prism', 26, 10)).toMatch(/Runecraft/);
  });

  it('needs water, lava or crystal next to the Geyser, Magma Cannon and Prism', () => {
    const g = game();
    g.techs.add('runecraft');
    expect(problem(g, 'geyser', 10, 4)).toMatch(/water/);
    expect(problem(g, 'geyser', 28, 4)).toBeNull();
    expect(problem(g, 'magma', 10, 4)).toMatch(/lava/);
    expect(problem(g, 'magma', 26, 6)).toBeNull();
    expect(problem(g, 'prism', 10, 4)).toMatch(/crystal/);
    expect(problem(g, 'prism', 28, 10)).toBeNull();
  });
});

describe('specialisation', () => {
  it('picks one of two branches after the upgrade, and only once', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 12, 6, true);
    const pick = (branch: number) => runAction(g, tower, buildingActions(tower).find((a) => a.type === 'branch' && a.branch === branch)!);
    expect(pick(0)).toBe(false);
    tower.level = 2;
    const gold = g.resources.gold;
    expect(pick(0)).toBe(true);
    expect(pick(1)).toBe(false);
    expect(g.resources.gold).toBe(gold - BUILDINGS.bonetower.branches![0].cost.gold!);
    expect(runUntil(g, () => tower.level === 3, BUILDINGS.bonetower.branches![0].time + 1)).not.toBeNull();
    expect(tower.branch).toBe(0);
    expect(g.towerAttack(tower)!.damage).toBe(BUILDINGS.bonetower.branches![0].attack.damage);
    expect(g.towerAttack(tower)!.air).toBe(true);
    expect(pick(1)).toBe(false);
  });

  it('upgrades hit harder and further before any specialisation', () => {
    const g = game();
    const tower = g.addBuilding('hextower', 12, 6, true);
    const base = BUILDINGS.hextower.attack!;
    tower.level = 2;
    expect(g.towerAttack(tower)).toMatchObject({ damage: base.damage * CONFIG.upgradeDamageMul, range: base.range + CONFIG.upgradeRange });
  });

  it('keeps the level-2 bonus on every stat a specialisation does not name', () => {
    const g = game();
    const mortar = g.addBuilding('mortar', 12, 6, true);
    const base = BUILDINGS.mortar.attack!;
    mortar.level = 3;
    mortar.branch = 0;
    expect(g.towerAttack(mortar)).toMatchObject({
      damage: base.damage * CONFIG.upgradeDamageMul,
      range: base.range + CONFIG.upgradeRange,
      ...BUILDINGS.mortar.branches![0].attack,
    });
  });

  /** Branches allowed below level-2 dps on their main target because they hit more heroes per shot instead. */
  const TRADES_DPS_FOR_TARGETS = ['eye:1'];

  it('never makes a specialisation weaker than plain level 2', () => {
    const g = game();
    const dps = (a: TowerAttack) => a.damage / a.cooldown;
    const targets = (a: TowerAttack) => (a.multi ?? 1) * (1 + (a.chain ?? 0));
    for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
      const branches = BUILDINGS[kind].branches;
      if (!branches) continue;
      const tower = g.addBuilding(kind, 0, 0, true);
      tower.level = 2;
      const level2 = g.towerAttack(tower)!;
      branches.forEach((_, branch) => {
        tower.level = 3;
        tower.branch = branch;
        const special = g.towerAttack(tower)!;
        const id = `${kind}:${branch}`;
        if (TRADES_DPS_FOR_TARGETS.includes(id)) expect(dps(special) * targets(special), id).toBeGreaterThan(dps(level2) * targets(level2));
        else expect(dps(special), id).toBeGreaterThanOrEqual(dps(level2));
      });
      tower.dead = true;
    }
  });
});

const UNIT_ARMOR_KNIGHT = 7;
