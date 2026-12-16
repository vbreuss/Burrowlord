import { describe, expect, it } from 'vitest';
import { mendable, moveAlongPath } from '../src/sim/ai';
import { t } from '../src/i18n';
import { CHAMPIONS, CONFIG, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import type { Resource, Unit, UnitKind, WaveModifier } from '../src/sim/types';
import { waveFor } from '../src/sim/waves';
import { HOME, makeGame, RICH, run, runUntil } from './helpers';

const OPEN = [
  '################',
  '#Hcccccccccccc.#',
  '#cccccccccccc..#',
  '#cccccccccccc..#',
  '#cccccccccccc..#',
  '################',
];

const game = () => makeGame(OPEN, { resources: RICH, heroAI: false });

const RAID = [
  '######################',
  '#Hcccccccccccccc.G...#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '######################',
];
const raid = (resources: Partial<Record<Resource, number>> = RICH) => makeGame(RAID, { resources, heroAI: false });

describe('damage types', () => {
  it('lets armor soak physical damage and ward soak magic damage', () => {
    const g = game();
    const knight = g.spawnUnit('knight', g.grid.idx(20, 4));
    const paladin = g.spawnUnit('paladin', g.grid.idx(22, 4));
    expect(g.mitigate(knight, 20, false)).toBe(20 - 7);
    expect(g.mitigate(knight, 20, true)).toBe(20);
    expect(g.mitigate(paladin, 20, true)).toBe(10);
  });

  it('gives Warlocks magic bolts', () => {
    const g = game();
    const warlock = g.spawnUnit('warlock', g.grid.idx(10, 4));
    const knight = g.spawnUnit('knight', g.grid.idx(14, 4));
    g.hit(warlock, knight);
    expect(knight.maxHp - knight.hp).toBe(g.damageOf(warlock));
  });
});

describe('flying heroes', () => {
  it('follow the road to the Core instead of flying straight over rock', () => {
    const g = makeGame(
      ['######################', '#Hccccrrrrrrrrrr.G...#', '#ccccccrrrrrrrrr.....#', '#ccccccrrrrrrrrr.....#', '#ccccccccccccccccccc.#', '######################'],
      { heroAI: false },
    );
    const gryphon = g.spawnUnit('gryphon', g.raidRoute()[0]);
    gryphon.stance = 'aggressive';
    let overRock = false;
    expect(runUntil(g, () => {
      overRock ||= !g.grid.isWalkable(g.tileOf(gryphon));
      return gryphon.escaping === true;
    }, 40)).not.toBeNull();
    expect(overRock, 'it takes the open detour the road shows, not the beeline over the rock').toBe(false);
  });

  it('can only be hit by ranged creatures and anti-air towers, and never trigger traps', () => {
    const g = game();
    const gryphon = g.spawnUnit('gryphon', g.grid.idx(20, 4));
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(18, 4));
    const warlock = g.spawnUnit('warlock', g.grid.idx(16, 4));
    const tower = g.addBuilding('bonetower', 16, 8, true);
    expect(g.canHit(gnasher, gryphon)).toBe(false);
    expect(g.canHit(warlock, gryphon)).toBe(true);
    expect(g.canHit(tower, gryphon)).toBe(true);

    const spikes = g.addBuilding('spikes', 24, 6, true);
    gryphon.x = 24;
    gryphon.y = 6;
    gnasher.dead = warlock.dead = true;
    g.buildings.splice(g.buildings.indexOf(tower), 1);
    const hp = gryphon.hp;
    g.step(0.05);
    expect(gryphon.hp).toBe(hp);
    expect(spikes.cooldown).toBe(0);
  });
});

describe('siege engines', () => {
  it('ignore creatures and batter buildings', () => {
    const g = game();
    const ram = g.spawnUnit('ram', g.grid.idx(20, 4));
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(18, 4));
    expect(g.canHit(ram, gnasher)).toBe(false);
    expect(g.canHit(ram, g.addBuilding('bonetower', 16, 6, true))).toBe(true);
  });
});

const HALL = [
  '############################',
  '#Hccccccccccccccccccccc.G...#',
  '#ccccccccccccccccccccccc....#',
  '#ccccccccccccccccccccccc....#',
  '#cccccccccccccccccccccccc...#',
  '#cccccccccccccccccccccccc...#',
  '#cccccccccccccccccccccccc...#',
  '#cccccccccccccccccccccccc...#',
  '############################',
];

describe('raiding heroes', () => {
  const offRoute = (g: ReturnType<typeof makeGame>, kind: 'storage' | 'bonetower', hero: UnitKind = 'squire') => {
    const b = g.addBuilding(kind, 24, 11, true);
    const gap = Math.min(...g.raidRoute().map((i) => g.distanceTo({ x: g.grid.x(i), y: g.grid.y(i) }, b)));
    expect(gap, 'the building stands 6 tiles off the shown route').toBeCloseTo(6, 0);
    if (kind === 'bonetower') {
      g.addBuilding('relay', 18, 11, true);
      g.step(0.05);
      expect(g.isPowered(b), 'a powered tower, so it shoots').toBe(true);
    }
    const squire = g.spawnUnit(hero, g.raidRoute()[0]);
    squire.stance = 'aggressive';
    return { b, squire };
  };

  it('walk past a building off their route that leaves them alone', () => {
    const g = makeGame(HALL, { resources: RICH, heroAI: false });
    const { squire } = offRoute(g, 'storage');
    let fought = false;
    const breached = runUntil(g, () => {
      fought ||= squire.activity === 'fight';
      return squire.escaping === true;
    }, 40);
    expect(breached, 'it marches on to the Core').not.toBeNull();
    expect(fought, 'a Storage Pit is no decoy').toBe(false);
  });

  it('march on past a tower off their route that shoots them', () => {
    const g = makeGame(HALL, { resources: RICH, heroAI: false });
    const { b: tower, squire } = offRoute(g, 'bonetower');
    let fought = false;
    const breached = runUntil(g, () => {
      fought ||= squire.activity === 'fight';
      return squire.escaping === true || squire.dead;
    }, 40);
    expect(breached).not.toBeNull();
    expect(squire.struckBy?.has(tower.id), 'the tower did shoot it').toBe(true);
    expect(fought, 'only sappers leave their route for a tower that shoots them').toBe(false);
  });

  it('send Dwarves, the sappers, after a tower off their route that shoots them', () => {
    const g = makeGame(HALL, { resources: RICH, heroAI: false });
    const { b: tower } = offRoute(g, 'bonetower', 'dwarf');
    expect(runUntil(g, () => tower.hp < tower.maxHp - 20, 30), 'a tower that shot the Dwarf is worth tearing down').not.toBeNull();
  });
});

describe('siege engines', () => {
  it('go for the most tightly packed towers before a nearer lone one', () => {
    const g = makeGame(HALL, { resources: RICH, heroAI: false });
    const lone = g.addBuilding('bonetower', 18, 2, true);
    const packed = [g.addBuilding('bonetower', 10, 4, true), g.addBuilding('bonetower', 10, 7, true), g.addBuilding('bonetower', 13, 7, true)];
    const ram = g.spawnUnit('ram', g.grid.idx(20, 4));
    ram.stance = 'aggressive';
    ram.anchor = -1;
    expect(g.distanceTo(ram, lone)).toBeLessThan(Math.min(...packed.map((b) => g.distanceTo(ram, b))));
    run(g, 12);
    expect(lone.hp, 'the lone tower is left alone').toBe(lone.maxHp);
    expect(packed.some((b) => b.hp < b.maxHp)).toBe(true);
  });

  it('shake the buildings around the one they batter with every blow, the Ember Core aside', () => {
    const g = makeGame(HALL, { resources: RICH, heroAI: false });
    const target = g.addBuilding('storage', 10, 4, true);
    const near = g.addBuilding('storage', 10, 7, true);
    const far = g.addBuilding('storage', 18, 4, true);
    const ram = g.spawnUnit('ram', g.grid.idx(14, 4));
    const splash = UNIT_STATS.ram.buildingSplash!;
    expect(g.distanceTo(g.center(target), near)).toBeLessThanOrEqual(splash.radius);
    expect(g.distanceTo(g.center(target), far)).toBeGreaterThan(splash.radius);
    const core = g.heart.hp;
    g.hit(ram, target);
    expect(target.maxHp - target.hp).toBeCloseTo(g.damageOf(ram));
    expect(near.maxHp - near.hp).toBeCloseTo(g.damageOf(ram) * splash.share);
    expect(far.hp).toBe(far.maxHp);
    expect(g.heart.hp).toBe(core);
  });
});

describe('Ember Core breach', () => {
  it('lets a hero tear a shard out of the Core; the Core only loses HP when it escapes through the portal', () => {
    const g = raid();
    const souls = g.resources.souls;
    const knight = g.spawnUnit('knight', g.grid.idx(10, 6));
    knight.stance = 'aggressive';
    expect(g.canHit(knight, g.heart)).toBe(false);
    expect(runUntil(g, () => knight.escaping === true, 30)).not.toBeNull();
    expect(knight.shard).toBe(10);
    expect(g.heart.hp, 'a stolen shard costs nothing until it gets away').toBe(100);
    expect(g.shardsAtLarge()).toEqual({ count: 1, amount: 10 });
    expect(runUntil(g, () => knight.dead, 60)).not.toBeNull();
    expect(g.distanceTo(knight, g.portal!), 'it only disappears once it reaches its portal').toBeLessThanOrEqual(2);
    expect(g.heart.hp, 'an escaped shard is lost for good').toBe(90);
    expect(g.resources.souls, 'an escaped hero pays no souls').toBe(souls);
  });

  it('drops the shard where the carrier dies, and the shard drifts home', () => {
    const g = raid();
    const knight = g.spawnUnit('knight', g.grid.idx(10, 6));
    knight.stance = 'aggressive';
    runUntil(g, () => knight.escaping === true, 30);
    run(g, 2);
    expect(knight.attackTarget, 'a carrier flees instead of fighting').toBe(-1);
    g.damage(knight, 9999);
    expect(g.shards).toHaveLength(1);
    const [shard] = g.shards;
    expect({ x: shard.x, y: shard.y }).toEqual({ x: knight.x, y: knight.y });
    expect(runUntil(g, () => g.shards.length === 0, 200)).not.toBeNull();
    expect(g.heart.hp, 'the shard came home, so nothing was lost').toBe(100);
  });

  it('lets another hero snatch up a dropped shard and carry it on to the portal', () => {
    const g = raid();
    const knight = g.spawnUnit('knight', g.grid.idx(10, 6));
    knight.stance = 'aggressive';
    runUntil(g, () => knight.escaping === true, 30);
    run(g, 2);
    g.damage(knight, 9999);
    const squire = g.spawnUnit('squire', g.tileOf(knight));
    squire.stance = 'guard';
    squire.anchor = g.tileOf(knight);
    run(g, 0.1);
    expect(g.shards).toHaveLength(0);
    expect(squire.shard).toBe(10);
    expect(squire.escaping).toBe(true);
    expect(runUntil(g, () => squire.dead, 60)).not.toBeNull();
    expect(g.heart.hp).toBe(90);
  });

  it('slows a hero carrying a shard home to 70% of its normal speed', () => {
    const g = raid();
    const carrier = g.spawnUnit('knight', g.grid.idx(10, 4));
    const runner = g.spawnUnit('knight', g.grid.idx(10, 8));
    carrier.escaping = runner.escaping = true;
    carrier.shard = 10;
    const start = { carrier: g.distanceTo(carrier, g.portal!), runner: g.distanceTo(runner, g.portal!) };
    run(g, 2);
    const carried = start.carrier - g.distanceTo(carrier, g.portal!);
    const ran = start.runner - g.distanceTo(runner, g.portal!);
    expect(carried / ran, 'a shard weighs its carrier down').toBeCloseTo(CONFIG.shardCarrierSpeedMul, 1);
  });

  it('makes Archers walk up to the Core to breach it rather than shooting from afar', () => {
    const g = raid();
    const archer = g.spawnUnit('archer', g.grid.idx(24, 6));
    archer.stance = 'aggressive';
    expect(runUntil(g, () => archer.escaping === true, 30)).not.toBeNull();
    expect(g.distanceTo(archer, g.heart), 'its bow range does not count for a breach').toBeLessThanOrEqual(CONFIG.breachReach);
  });

  it('never lets heroes carry off more of the Core than it has left; latecomers flee empty-handed', () => {
    const g = raid();
    g.shards.push({ id: 99, x: 10, y: 3, amount: 95, path: [], pathVersion: -1 });
    const knight = g.spawnUnit('knight', g.grid.idx(5, 3));
    g.breach(knight);
    expect(knight.shard, 'only 5 of the Core are still in place').toBe(5);
    const squire = g.spawnUnit('squire', g.grid.idx(5, 2));
    g.breach(squire);
    expect(squire.shard, 'nothing is left to tear out').toBe(0);
    expect(squire.escaping, 'it heads home all the same').toBe(true);
    expect(g.shardsAtLarge().amount).toBe(100);
  });

  it('loses the game once enough heroes break through', () => {
    const g = game();
    for (let i = 0; i < 4; i++) g.spawnUnit('ram', g.grid.idx(8 + 2 * i, 6)).stance = 'aggressive';
    runUntil(g, () => g.status === 'lost', 30);
    expect(g.status).toBe('lost');
  });
});

const BEND = [
  '##############',
  '#H..##########',
  '#...........##',
  '#...#######.##',
  '####rrrrrrr.##',
  '####rrrrrrr.##',
  '####rrrrrrr.##',
  '####rrrrrrr.##',
  '####rrrrrrr.##',
  '#########G..##',
  '#########...##',
  '#########...##',
  '##############',
];

describe('dropped Core shards', () => {
  const dropAt = (x: number, y: number) => {
    const g = makeGame(BEND, { resources: RICH, heroAI: false });
    const carrier = g.spawnUnit('knight', g.grid.idx(x, y));
    carrier.shard = 10;
    carrier.escaping = true;
    g.damage(carrier, 9999);
    expect(g.shards).toHaveLength(1);
    return { g, shard: g.shards[0] };
  };

  it('follow the road round the bend to the Core and never cut through earth', () => {
    const { g, shard } = dropAt(22, 14);
    let offRoad = false;
    const took = runUntil(g, () => {
      offRoad ||= !g.grid.isOpen(g.tileOf(shard));
      return g.shards.length === 0;
    }, 60);
    expect(took, 'the shard makes it home along the road').not.toBeNull();
    expect(offRoad, 'a shard cannot tunnel through rock').toBe(false);
    expect(g.heart.hp).toBe(100);
  });

  it('drift at 0.6 tiles per second', () => {
    const { g, shard } = dropAt(22, 16);
    const start = { x: shard.x, y: shard.y };
    run(g, 5);
    expect(Math.abs(Math.hypot(shard.x - start.x, shard.y - start.y) - 0.6 * 5), 'within one step of 0.6 tiles/s').toBeLessThanOrEqual(0.6 * 0.05);
  });

  it('stay on the road where the next hero marching on the Core snatches them up', () => {
    const { g } = dropAt(22, 10);
    run(g, 8);
    const squire = g.spawnUnit('squire', g.grid.idx(22, 17));
    squire.stance = 'aggressive';
    expect(runUntil(g, () => squire.shard === 10, 20), 'the shard is still on the hero\'s way').not.toBeNull();
    expect(g.shards).toHaveLength(0);
  });

  it('are home once within 3 tiles of the Core centre', () => {
    const { g, shard } = dropAt(12, 4);
    const home = g.center(g.heart);
    let last = Infinity;
    expect(runUntil(g, () => {
      if (g.shards.length === 0) return true;
      last = Math.hypot(home.x - shard.x, home.y - shard.y);
      return false;
    }, 20)).not.toBeNull();
    expect(last, 'it vanishes as it crosses the 3-tile line').toBeLessThanOrEqual(3 + 0.6 * 0.05);
    expect(last).toBeGreaterThan(3);
    expect(g.messages.some((m) => m.text.includes('drifted safely back')), 'the player hears it came home').toBe(true);
  });
});

describe('thieves', () => {
  it('raid the nearest store and drop the loot back into it when killed', () => {
    const g = raid({ gold: 200 });
    const pit = g.addBuilding('storage', 20, 6, true);
    const thief = g.spawnUnit('thief', g.grid.idx(30, 6));
    thief.stance = 'aggressive';
    expect(runUntil(g, () => thief.escaping === true, 30)).not.toBeNull();
    expect(g.distanceTo(thief, pit), 'it robs the nearest store, not the far-away Core').toBeLessThanOrEqual(2);
    expect(thief.cargo.gold).toBe(CONFIG.thiefLoot.gold);
    expect(g.resources.gold).toBe(200 - CONFIG.thiefLoot.gold);
    expect(g.heart.hp, 'thieves take resources, not the Core’s life').toBe(100);
    g.damage(thief, 9999);
    expect(g.resources.gold).toBe(200);
  });

  it('steal the rarest resource you have stored first, falling back to the basics', () => {
    const loot = (resources: Partial<Record<Resource, number>>) => {
      const g = raid({ gold: 0, stone: 0, fungus: 0, iron: 0, crystal: 0, souls: 0, ...resources });
      const thief = g.spawnUnit('thief', g.grid.idx(12, 6));
      thief.stance = 'aggressive';
      runUntil(g, () => thief.escaping === true, 30);
      return Object.fromEntries(Object.entries(thief.cargo).filter(([, v]) => v > 0));
    };
    expect(loot({ souls: 5, crystal: 100, iron: 100, gold: 100 })).toEqual({ souls: 5 });
    expect(loot({ crystal: 100, iron: 100, gold: 100 })).toEqual({ crystal: CONFIG.thiefLoot.crystal });
    expect(loot({ iron: 100, gold: 100 })).toEqual({ iron: CONFIG.thiefLoot.iron });
    expect(loot({ gold: 100, stone: 100, fungus: 100 })).toEqual({ gold: CONFIG.thiefLoot.gold });
    expect(loot({ stone: 100, fungus: 100 })).toEqual({ fungus: CONFIG.thiefLoot.fungus });
  });

  it('keep what they stole once they reach the portal', () => {
    const g = raid({ gold: 200 });
    const thief = g.spawnUnit('thief', g.grid.idx(24, 6));
    thief.stance = 'aggressive';
    expect(runUntil(g, () => thief.dead, 60)).not.toBeNull();
    expect(g.resources.gold).toBe(200 - CONFIG.thiefLoot.gold);
  });

  it('join the raids from a later wave on', () => {
    expect(waveFor(CONFIG.thievesFrom - 1).groups.some((gr) => gr.kind === 'thief')).toBe(false);
    expect(waveFor(CONFIG.thievesFrom).groups.some((gr) => gr.kind === 'thief')).toBe(true);
  });
});

describe('sheltering diglings', () => {
  it('sends idle Diglings into the Core, where heroes cannot attack them', () => {
    const g = game();
    const digling = g.spawnUnit('digling', g.grid.idx(20, 6));
    expect(runUntil(g, () => g.isSheltered(digling), 20)).not.toBeNull();
    const squire = g.spawnUnit('squire', g.tileOf(digling));
    squire.stance = 'guard';
    squire.anchor = g.tileOf(digling);
    expect(g.canHit(squire, digling)).toBe(false);
    run(g, 5);
    expect(digling.hp, 'nothing can reach a digling hiding in the Core').toBe(digling.maxHp);
  });

  it('lets a sheltering Digling come out again for work, where it can be attacked', () => {
    const g = makeGame(HOME, { resources: RICH, heroAI: false });
    const digling = g.spawnUnit('digling', g.grid.idx(7, 7));
    expect(runUntil(g, () => g.isSheltered(digling), 20)).not.toBeNull();
    g.grid.setMarked(g.grid.idx(18, 2), true);
    expect(runUntil(g, () => digling.activity === 'dig', 5)).not.toBeNull();
    expect(g.isSheltered(digling)).toBe(false);
  });
});

describe('tower repair', () => {
  it('leaves towers to mend themselves: Diglings never go to repair one', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 16, 4, true);
    tower.hp = tower.maxHp / 2;
    for (let k = 0; k < 4; k++) g.spawnUnit('digling', g.grid.idx(8, 6));
    run(g, 1);
    expect(mendable(g, tower)).toBe(false);
    expect(g.units.filter((u) => u.activity === 'mend')).toHaveLength(0);
  });

  it('has a powered tower mend itself slowly, heroes near or not, and an unpowered one crumble', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 16, 4, true);
    tower.hp = tower.maxHp / 2;
    const hero = g.spawnUnit('scout', g.grid.idx(26, 4));
    hero.stance = 'guard';
    hero.anchor = g.grid.idx(26, 4);
    run(g, 10);
    expect(tower.hp).toBeCloseTo(tower.maxHp * (0.5 + 10 * CONFIG.towerRegen), 0);
    const cut = g.addBuilding('bonetower', 60, 4, true);
    cut.hp = cut.maxHp / 2;
    run(g, 1);
    expect(g.isPowered(cut)).toBe(false);
    expect(cut.hp).toBeLessThan(cut.maxHp / 2);
  });

  it('leaves a destroyed tower as a harmless, walkable ruin that rises again by itself, hitting softer until it is whole', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 16, 4, true);
    const hero = g.spawnUnit('squire', g.grid.idx(24, 4));
    hero.stance = 'guard';
    hero.anchor = g.grid.idx(24, 4);
    const full = g.towerDamage(tower);
    g.damage(tower, 1e6);
    expect(g.buildings, 'a ruin stays on the map').toContain(tower);
    expect(tower.ruined).toBe(true);
    expect(g.canHit(hero, tower), 'heroes leave rubble alone').toBe(false);
    expect(g.grid.isWalkable(g.grid.idx(16, 4)), 'rubble never walls off a route').toBe(true);
    run(g, 2);
    expect(hero.hp, 'a ruin does not shoot').toBe(hero.maxHp);

    hero.dead = true;
    expect(runUntil(g, () => tower.built, CONFIG.towerReviveShare / CONFIG.towerRegen + 5)).not.toBeNull();
    expect(tower.ruined).toBe(false);
    expect(tower.hp).toBeCloseTo(tower.maxHp * CONFIG.towerReviveShare, 0);
    expect(g.towerDamage(tower)).toBeCloseTo(full * (CONFIG.woundedDamageMin + (1 - CONFIG.woundedDamageMin) * CONFIG.towerReviveShare), 1);
    expect(g.grid.isWalkable(g.grid.idx(16, 4)), 'the risen tower blocks its ground again').toBe(false);
  });

  it('lets Diglings ignore heroes carrying spoils home and repair a Burrow in their path', () => {
    const g = raid();
    const burrow = g.addBuilding('burrow', 14, 2, true);
    burrow.hp = burrow.maxHp / 2;
    const digling = g.spawnUnit('digling', g.grid.idx(10, 6));
    const carrier = g.spawnUnit('knight', g.grid.idx(18, 8));
    carrier.escaping = true;
    carrier.shard = 10;
    expect(g.distanceTo(carrier, burrow)).toBeLessThanOrEqual(CONFIG.towerRepairSafeRange);
    expect(mendable(g, burrow), 'a carrier cannot attack, so repairs ahead of it are safe').toBe(true);
    g.step(0.05);
    expect(digling.activity, 'a carrier is no reason to run').not.toBe('flee');
    expect(runUntil(g, () => burrow.hp >= burrow.maxHp, CONFIG.towerRepairTime + 10)).not.toBeNull();
  });
});

describe('champion abilities', () => {
  it('Shield Wall halves the damage Sir Aldric and the heroes near him take while it lasts', () => {
    const g = game();
    const wall = CHAMPIONS.aldric.shieldWall!;
    const aldric = g.spawnUnit('knight', g.grid.idx(16, 4));
    aldric.champion = 'aldric';
    const near = g.spawnUnit('squire', g.grid.idx(16 + wall.radius - 1, 4));
    const far = g.spawnUnit('squire', g.grid.idx(16 + wall.radius + 4, 4));
    const hurt = (u: typeof near) => {
      const hp = u.hp;
      g.damage(u, 40);
      return hp - u.hp;
    };
    expect(hurt(near), 'no shield before the first cast').toBe(40);
    run(g, wall.every + 0.1);
    expect(hurt(near)).toBe(40 * wall.damageMul);
    expect(hurt(aldric)).toBe(40 * wall.damageMul);
    expect(hurt(far), 'out of reach of the wall').toBe(40);
    expect(g.messages.some((m) => m.text.includes(t().log.shieldWall(t().champions.aldric.name)))).toBe(true);
    run(g, wall.duration);
    expect(hurt(near), 'the wall has worn off').toBe(40);
  });

  it('Mending Light heals every hero within her radius by a quarter of their max HP, again and again', () => {
    const g = game();
    const light = CHAMPIONS.elune.mendingLight!;
    const elune = g.spawnUnit('priest', g.grid.idx(4, 4));
    elune.champion = 'elune';
    elune.rootTimer = elune.cooldown = 99;
    const near = g.spawnUnit('squire', g.grid.idx(6, 4));
    const far = g.spawnUnit('squire', g.grid.idx(4 + CHAMPIONS.elune.healRadius! + 4, 4));
    near.hp = far.hp = 10;
    run(g, light.every - 0.5);
    expect(near.hp, 'not cast yet').toBe(10);
    run(g, 0.6);
    expect(near.hp).toBeCloseTo(10 + near.maxHp * light.heal);
    expect(far.hp, 'outside her radius').toBe(10);
    run(g, light.every);
    expect(near.hp).toBeCloseTo(10 + 2 * near.maxHp * light.heal);
    expect(g.messages.some((m) => m.text.includes(t().log.mendingLight(t().champions.elune.name)))).toBe(true);
  });

  it('Smoke hides Swift Kestrel from towers and creatures for a few seconds, once, when she drops below half health', () => {
    const g = game();
    const smoke = CHAMPIONS.kestrel.smoke!;
    const kestrel = g.spawnUnit('scout', g.grid.idx(28, 4));
    kestrel.champion = 'kestrel';
    kestrel.maxHp = kestrel.hp = 400;
    const tower = g.addBuilding('bonetower', 2, 8, true);
    const warlock = g.spawnUnit('warlock', g.grid.idx(2, 6));
    const targetable = () => g.canHit(tower, kestrel) && g.canHit(warlock, kestrel);
    g.damage(kestrel, 150);
    expect(targetable(), 'still above half health').toBe(true);
    g.damage(kestrel, 60);
    expect(targetable(), 'below half health she vanishes in smoke').toBe(false);
    expect(g.messages.some((m) => m.text.includes(t().log.smoke(t().champions.kestrel.name)))).toBe(true);
    run(g, smoke.duration - 0.2);
    expect(targetable()).toBe(false);
    run(g, 0.3);
    expect(targetable(), 'the smoke has cleared').toBe(true);
    g.damage(kestrel, 20);
    expect(targetable(), 'only once per life').toBe(true);
  });
});

describe('wave modifiers on a hero', () => {
  const modified = (g: Game, kind: UnitKind, modifiers: WaveModifier[], x = 20) => {
    const u = g.spawnUnit(kind, g.grid.idx(x, 4));
    u.modifiers = modifiers;
    return u;
  };
  /** Tiles the unit covers in one second along an open row. */
  const walk = (g: Game, u: Unit) => {
    u.x = 8;
    u.y = 2;
    u.path = [9, 10, 11, 12, 13, 14, 15, 16].map((x) => g.grid.idx(x, 2));
    moveAlongPath(g, u, 1);
    return u.x - 8;
  };

  it('armored: +3 armour', () => {
    const g = game();
    const plain = g.spawnUnit('knight', g.grid.idx(18, 4));
    const armored = modified(g, 'knight', ['armored']);
    expect(g.armorOf(armored)).toBe(g.armorOf(plain) + 3);
    expect(g.mitigate(armored, 20, false)).toBe(20 - 7 - 3);
  });

  it('warded: at least 0.3 ward, while the Paladin keeps its higher one', () => {
    const g = game();
    expect(g.mitigate(modified(g, 'squire', ['warded']), 20, true)).toBeCloseTo(20 * 0.7);
    expect(g.mitigate(modified(g, 'paladin', ['warded'], 22), 20, true)).toBeCloseTo(10);
  });

  it('unslowable: ignores slows, but a root still holds it', () => {
    const g = game();
    g.addBuilding('tar', 16, 4, true);
    const plain = g.spawnUnit('squire', g.grid.idx(16, 4));
    const free = modified(g, 'squire', ['unslowable'], 16);
    g.step(0.05);
    expect(plain.slowTimer).toBeGreaterThan(0);
    expect(free.slowTimer).toBe(0);
    const fresh = g.spawnUnit('squire', g.grid.idx(4, 2));
    expect(walk(g, free)).toBeCloseTo(walk(g, fresh));
    free.rootTimer = 2;
    expect(walk(g, free)).toBe(0);
  });

  it('regenerating: heals 1% of max health a second, but not while carrying a shard', () => {
    const g = game();
    const u = modified(g, 'squire', ['regenerating']);
    u.hp = u.maxHp / 2;
    run(g, 1);
    expect(u.hp).toBeCloseTo(u.maxHp * 0.51);
    u.shard = 5;
    const hp = u.hp;
    run(g, 1);
    expect(u.hp).toBe(hp);
  });

  it('hasted: walks 1.2 times as fast', () => {
    const g = game();
    const plain = g.spawnUnit('squire', g.grid.idx(4, 2));
    const hasted = modified(g, 'squire', ['hasted']);
    expect(walk(g, hasted)).toBeCloseTo(walk(g, plain) * 1.2);
  });
});
