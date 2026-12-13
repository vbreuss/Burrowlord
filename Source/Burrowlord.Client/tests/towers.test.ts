import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, UNIT_STATS, type TowerAttack } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { hasStatus } from '../src/sim/status';
import { Tile, type Building, type BuildingKind, type TargetMode, type UnitKind } from '../src/sim/types';
import { buildingActions, runAction } from '../src/ui/tools';
import { makeGame, RICH, run, runUntil } from './helpers';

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

function man(g: Game, b: Building, ...kinds: UnitKind[]): void {
  for (const kind of kinds) g.enterTower(g.spawnUnit(kind, g.grid.idx(4, 4)), b);
}

/** One physical creature's share of a tower shot against this much armor: its own armored hit rate over the tower's firing interval. */
function crewShare(tower: BuildingKind, kind: UnitKind, armor: number): number {
  const u = UNIT_STATS[kind];
  return (Math.max(1, u.damage - armor) / u.cooldown) * BUILDINGS[tower].attack!.cooldown * CONFIG.garrisonDamageShare;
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

  it('lets armor blunt a Bone Tower crew of Gnashers as it would on foot', () => {
    const g = game();
    const bone = g.addBuilding('bonetower', 12, 6, true);
    man(g, bone, 'gnasher', 'gnasher', 'gnasher');
    const knight = g.spawnUnit('knight', g.grid.idx(16, 6));
    fire(g, bone);
    const shot = Math.max(1, BUILDINGS.bonetower.attack!.damage - UNIT_STATS.knight.armor) + 3 * crewShare('bonetower', 'gnasher', UNIT_STATS.knight.armor);
    expect(knight.maxHp - knight.hp, 'armor soaks each Gnasher hit, not one big volley').toBeCloseTo(shot);
  });

  it('keeps a Hex Tower crew of Gnashers physical, so armor soaks their share', () => {
    const g = game();
    const hex = g.addBuilding('hextower', 12, 6, true);
    man(g, hex, 'gnasher', 'gnasher');
    const knight = g.spawnUnit('knight', g.grid.idx(16, 6));
    fire(g, hex);
    const shot = BUILDINGS.hextower.attack!.damage + 2 * crewShare('hextower', 'gnasher', UNIT_STATS.knight.armor);
    expect(knight.maxHp - knight.hp, 'only the hex itself is magic').toBeCloseTo(shot);
  });

  it('lets a Warlock crew turn Bone Tower arrows magic, so ward soaks the whole main shot', () => {
    const g = game();
    const bone = g.addBuilding('bonetower', 12, 6, true);
    man(g, bone, 'warlock');
    const paladin = g.spawnUnit('paladin', g.grid.idx(16, 6));
    fire(g, bone);
    const warlock = UNIT_STATS.warlock;
    const ward = 1 - UNIT_STATS.paladin.ward!;
    const share = (warlock.damage * ward / warlock.cooldown) * BUILDINGS.bonetower.attack!.cooldown * CONFIG.garrisonDamageShare;
    const shot = BUILDINGS.bonetower.attack!.damage * ward + share;
    expect(paladin.maxHp - paladin.hp, 'armor no longer blunts the arrow, ward does').toBeCloseTo(shot);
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

  it('fears every hero near a Gloom Totem without hurting or slowing them', () => {
    const g = game();
    const totem = g.addBuilding('totem', 12, 6, true);
    const heroes = [14, 16].map((x) => g.spawnUnit('squire', g.grid.idx(x, 6)));
    fire(g, totem);
    expect(heroes.every((u) => hasStatus(u, 'fear') && !hasStatus(u, 'slow') && u.hp === u.maxHp)).toBe(true);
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
});

describe('terrain', () => {
  const TERRAIN = [
    '##################',
    '#Hcccccccvvcwwccc#',
    '#cccccccccccrrrrr#',
    '#cccccccccccllllr#',
    '#cccccccccccllllr#',
    '#cccccccccccmrvvr#',
    '#cccccccccccqqkkc#',
    '##################',
  ];
  const g = () => {
    const game = makeGame(TERRAIN, { resources: RICH, heroAI: false });
    for (const t of ['era2', 'era3', 'era4', 'runecraft', 'sporecraft'] as const) game.techs.add(t);
    return game;
  };
  const problem = (g: Game, kind: BuildingKind, x: number, y: number) => g.placementProblem(kind, x, y);

  it('stands the Geyser Tower on water and the Magma Cannon on lava, never on floor', () => {
    const game = g();
    expect(problem(game, 'geyser', 10, 8)).toMatch(/water/);
    expect(problem(game, 'geyser', 24, 2)).toBeNull();
    expect(problem(game, 'magma', 10, 8)).toMatch(/lava/);
    expect(problem(game, 'magma', 24, 6)).toBeNull();
    expect(problem(game, 'bonetower', 24, 2), 'other towers still need floor').toMatch(/open floor/);
  });

  it('refuses lava that Diglings cannot reach to build on', () => {
    expect(problem(g(), 'magma', 28, 6)).toMatch(/Diglings/);
  });

  it('stands the Prism Tower only on the crystal floor a dug-out vein leaves behind', () => {
    const game = g();
    expect(problem(game, 'prism', 10, 8)).toMatch(/crystal floor/);
    expect(problem(game, 'prism', 24, 12)).toBeNull();
    expect(problem(game, 'prism', 28, 12), 'the vein itself is no floor yet').toMatch(/crystal floor/);
    const vein = game.grid.idx(28, 12);
    expect(game.digOut(vein)).toEqual({ resource: 'crystal', amount: CONFIG.digYield.crystal });
    expect(game.grid.tiles[vein]).toBe(Tile.CrystalFloor);
    expect(problem(game, 'bonetower', 24, 12), 'crystal floor is floor for every other building too').toBeNull();
  });

  it('puts the Abyssal Eye at the edge of a chasm', () => {
    const game = g();
    expect(problem(game, 'eye', 10, 8)).toMatch(/chasm/);
    expect(problem(game, 'eye', 14, 2)).toBeNull();
  });

  it('spreads the Spore Mortar wider and its poison deeper next to mud', () => {
    const game = g();
    const boost = BUILDINGS.mortar.terrainBoost!;
    const plain = game.addBuilding('mortar', 10, 8, true);
    const muddy = game.addBuilding('mortar', 20, 10, true);
    expect(game.towerAttack(plain)!.splash).toBe(BUILDINGS.mortar.attack!.splash);
    expect(game.towerAttack(muddy)!.splash).toBe(BUILDINGS.mortar.attack!.splash! + boost.splash);
    for (const b of [plain, muddy]) {
      b.level = 3;
      b.branch = 0;
    }
    expect(game.towerAttack(plain)!.poison).toBe(BUILDINGS.mortar.branches![0].attack.poison);
    expect(game.towerAttack(muddy)!.poison).toBe(BUILDINGS.mortar.branches![0].attack.poison! + boost.poison);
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
      if (!branches || !BUILDINGS[kind].attack) continue;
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

describe('rebuilding ruins', () => {
  const RUIN_COST = { stone: 54, gold: 36 };

  function ruinedTower(stone: number): { g: Game; tower: Building } {
    const g = makeGame(MAP, { resources: { stone, gold: 1000, iron: 1000 }, heroAI: false });
    const tower = g.addBuilding('bonetower', 16, 4, true);
    tower.level = 3;
    tower.branch = 0;
    g.damage(tower, 1e6);
    g.spawnUnit('digling', g.grid.idx(8, 10));
    return { g, tower };
  }

  it('charges 30% of the basic resources invested, base cost plus upgrade plus specialisation', () => {
    const { g, tower } = ruinedTower(1000);
    expect(g.rebuildCost(tower)).toEqual(RUIN_COST);
  });

  it('waits until the rebuild is affordable, then charges it exactly once', () => {
    const { g, tower } = ruinedTower(RUIN_COST.stone - 1);
    run(g, 15);
    expect(tower.ruined, 'Diglings do not start a rebuild nobody can pay for').toBe(true);
    expect(tower.hp).toBe(0);
    expect(g.messages.filter((m) => /afford to rebuild/.test(m.text)), 'the warning is throttled').toHaveLength(1);
    expect(g.resources.stone).toBe(RUIN_COST.stone - 1);

    g.resources.stone = 1000;
    expect(runUntil(g, () => tower.built, CONFIG.towerRepairTime + 10)).not.toBeNull();
    expect(g.resources.stone).toBe(1000 - RUIN_COST.stone);
    expect(g.resources.gold).toBe(1000 - RUIN_COST.gold);
    expect(g.resources.iron, 'iron is rare, so a rebuild never charges it').toBe(1000);
  });

  it('mends a damaged tower that is not ruined for free', () => {
    const g = makeGame(MAP, { resources: { stone: 1000, gold: 1000 }, heroAI: false });
    const tower = g.addBuilding('bonetower', 16, 4, true);
    tower.hp = tower.maxHp / 2;
    g.spawnUnit('digling', g.grid.idx(8, 10));
    expect(runUntil(g, () => tower.hp >= tower.maxHp, CONFIG.towerRepairTime + 10)).not.toBeNull();
    expect(g.resources.stone).toBe(1000);
    expect(g.resources.gold).toBe(1000);
  });
});

describe('targeting modes', () => {
  function duel(mode: TargetMode) {
    const g = game();
    const tower = g.addBuilding('bonetower', 12, 6, true);
    tower.target = mode;
    const near = g.spawnUnit('squire', g.grid.idx(15, 6));
    const far = g.spawnUnit('squire', g.grid.idx(19, 6));
    return { g, tower, near, far };
  }

  it('shoots the closer hero when set to nearest', () => {
    const { g, tower, near, far } = duel('nearest');
    far.hp = 10;
    fire(g, tower);
    expect(near.hp).toBeLessThan(near.maxHp);
    expect(far.hp).toBe(10);
  });

  it('shoots the hero with more hp when set to strongest', () => {
    const { g, tower, near, far } = duel('strongest');
    near.hp = 50;
    fire(g, tower);
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(near.hp).toBe(50);
  });

  it('shoots the hero with less hp when set to weakest', () => {
    const { g, tower, near, far } = duel('weakest');
    far.hp = 50;
    fire(g, tower);
    expect(far.hp).toBeLessThan(50);
    expect(near.hp).toBe(near.maxHp);
  });

  it('shoots a shard carrier over a closer hero when set to first', () => {
    const { g, tower, near, far } = duel('first');
    far.shard = 20;
    far.escaping = true;
    fire(g, tower);
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(near.hp).toBe(near.maxHp);
  });

  it('cycles through every mode and keeps it when the tower is moved', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 12, 6, true);
    expect(tower.target).toBe('nearest');
    const seen = [1, 2, 3, 4, 5, 6].map(() => (g.cycleTargetMode(tower.id), tower.target));
    expect(seen).toEqual(['first', 'strongest', 'weakest', 'champion', 'flyers', 'nearest']);
    g.cycleTargetMode(tower.id);
    g.cycleTargetMode(tower.id);
    expect(g.moveBuilding(tower.id, 16, 6)).toBe(true);
    expect(tower.target, 'moving rebuilds the tower but it keeps its orders').toBe('strongest');
  });

  it('gives aura towers no mode, since they touch every hero in range', () => {
    const g = game();
    const totem = g.addBuilding('totem', 12, 6, true);
    expect(g.cycleTargetMode(totem.id)).toBe(false);
    expect(totem.target).toBe('nearest');
    totem.target = 'weakest';
    const heroes = [14, 16].map((x) => g.spawnUnit('squire', g.grid.idx(x, 6)));
    heroes[0].hp = 50;
    fire(g, totem);
    expect(heroes.every((u) => hasStatus(u, 'fear'))).toBe(true);
  });

  it('gives traps no mode', () => {
    const g = game();
    const trap = g.addBuilding('spikes', 16, 4, true);
    expect(g.cycleTargetMode(trap.id)).toBe(false);
  });
});

const UNIT_ARMOR_KNIGHT = 7;
