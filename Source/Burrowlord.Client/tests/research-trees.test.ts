import { describe, expect, it } from 'vitest';
import { heroDigTime, updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, SPELLS, STATUSES, TECH_EFFECTS as FX, TECHS, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { accepts, applyStatus, hasStatus, ignite } from '../src/sim/status';
import { Tile, type Building, type BuildingKind, type TechId, type Unit, type UnitKind } from '../src/sim/types';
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

function game(...techs: TechId[]): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4', ...techs] as TechId[]) g.techs.add(t);
  return g;
}

function tower(g: Game, kind: BuildingKind, branch = -1, x = 12, y = 6): Building {
  const b = g.addBuilding(kind, x, y, true);
  if (branch >= 0) {
    b.level = 3;
    b.branch = branch;
  }
  return b;
}

function hero(g: Game, kind: UnitKind, x: number, y = 8): Unit {
  return g.spawnUnit(kind, g.grid.idx(x, y));
}

/** A hero held in place, so it neither walks off nor closes in. */
function rooted(g: Game, kind: UnitKind, x: number, y = 8): Unit {
  const u = hero(g, kind, x, y);
  applyStatus(u, 'root', 1000);
  return u;
}

function man(g: Game, b: Building, ...kinds: UnitKind[]): Unit[] {
  return kinds.map((kind) => {
    const u = g.spawnUnit(kind, g.grid.idx(4, 10));
    g.enterTower(u, b);
    return u;
  });
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

/** Runs `measure` on a game without the research and on one with it. */
function compare<T>(tech: TechId, measure: (g: Game) => T): [T, T] {
  return [measure(game()), measure(game(tech))];
}

const TREES: [string, BuildingKind, TechId[]][] = [
  ['crews', 'forge', ['drilledCrews', 'veterans', 'bondedCrews']],
  ['physical', 'sanctum', ['serratedBolts', 'heavyShells', 'skyBarbs']],
  ['arcane', 'archive', ['focus', 'unweaving', 'lingeringHex']],
  ['poison', 'archive', ['venomBolts', 'virulence', 'contagion']],
  ['fire', 'archive', ['pitch', 'wildfire', 'inferno']],
  ['lightning', 'archive', ['stormRods', 'conductors', 'overcharge']],
  ['acid', 'archive', ['corrodedSpikes', 'deepRot']],
  ['reaping', 'archive', ['soulHarvest', 'graveCall']],
  ['earthworks', 'archive', ['deeperTar', 'resonance', 'quicksand', 'bedrock']],
];

describe('research trees', () => {
  it.each(TREES)('the %s tree is researched at the %s, each node after the one before', (_, kind, nodes) => {
    nodes.forEach((tech, k) => {
      expect(BUILDINGS[kind].researches).toContain(tech);
      expect(TECHS[tech].requires).toBe(nodes[k - 1]);
    });
  });

  it.each(['crews', 'poison', 'fire', 'lightning', 'acid', 'reaping'])('the last node of the %s tree costs souls', (name) => {
    const nodes = TREES.find(([n]) => n === name)![2];
    expect(TECHS[nodes.at(-1)!].cost.souls).toBeGreaterThan(0);
  });

  it('a node waits for the one before it', () => {
    const g = game();
    const forge = g.addBuilding('forge', 10, 2, true);
    expect(g.queueTech(forge.id, 'veterans')).toBe(false);
    expect(g.queueTech(forge.id, 'drilledCrews')).toBe(true);
    run(g, TECHS.drilledCrews.time + 0.5);
    expect(g.techs.has('drilledCrews')).toBe(true);
    expect(g.queueTech(forge.id, 'veterans')).toBe(true);
  });

  it('the Bone Sanctum is built from the Blaze Core on and researches the physical tree', () => {
    const g = makeGame(MAP, { resources: RICH, heroAI: false });
    expect(g.placementProblem('sanctum', 10, 2)).not.toBeNull();
    g.techs.add('era2');
    expect(g.placementProblem('sanctum', 10, 2)).toBeNull();
    const sanctum = g.addBuilding('sanctum', 10, 2, true);
    expect(g.queueTech(sanctum.id, 'serratedBolts')).toBe(true);
  });

  it.each([
    ['venomBolts', 'mortar', 0],
    ['pitch', 'magma', -1],
    ['pitch', 'flue', -1],
    ['venomBolts', 'flue', 1],
    ['stormRods', 'hextower', 1],
    ['corrodedSpikes', 'bonetower', 0],
    ['soulHarvest', 'eye', 0],
  ] as [TechId, BuildingKind, number][])('%s opens once a built %s deals hits of its line', (tech, kind, branch) => {
    const g = game();
    expect(g.canResearch(tech)).toBe(false);
    g.addBuilding(kind, 12, 6, false);
    expect(g.canResearch(tech), 'a tower still being built does not count').toBe(false);
    const b = tower(g, kind, -1, 20, 6);
    if (branch >= 0) {
      expect(g.canResearch(tech), 'the plain tower does not deal these hits').toBe(false);
      b.level = 3;
      b.branch = branch;
    }
    expect(g.canResearch(tech)).toBe(true);
  });
});

describe('Forge: crews', () => {
  it('Drilled Crews raise the share of their damage crews add', () => {
    const [before, after] = compare('drilledCrews', (g) => {
      const b = tower(g, 'bonetower');
      man(g, b, 'gnasher');
      return g.towerDamage(b);
    });
    const crew = (UNIT_STATS.gnasher.damage / UNIT_STATS.gnasher.cooldown) * BUILDINGS.bonetower.attack!.cooldown;
    const own = BUILDINGS.bonetower.attack!.damage;
    expect(before).toBeCloseTo(own + crew * CONFIG.garrisonDamageShare);
    expect(after).toBeCloseTo(own + crew * (CONFIG.garrisonDamageShare + FX.drilledCrews.share));
  });

  it('Veterans start every crew at rank 1, and kills still raise it further', () => {
    const g = game();
    const b = tower(g, 'bonetower');
    const [gnasher] = man(g, b, 'gnasher');
    expect(g.crewRank(gnasher)).toBe(0);
    g.techs.add('veterans');
    expect(g.crewRank(gnasher)).toBe(1);
    expect(g.crewPerk(b, 'hp')).toBeCloseTo(CONFIG.crewPerks.gnasher!.hp! * CONFIG.crewRankMul[1]);
    gnasher.xp = CONFIG.crewRankXp[1];
    expect(g.crewRank(gnasher)).toBe(2);
  });

  it('Bonded Crews make every crew perk 50 % stronger', () => {
    const [before, after] = compare('bondedCrews', (g) => {
      const b = tower(g, 'bonetower');
      man(g, b, 'shade');
      return g.crewPerk(b, 'haste');
    });
    expect(before).toBeCloseTo(CONFIG.crewPerks.shade!.haste!);
    expect(after).toBeCloseTo(CONFIG.crewPerks.shade!.haste! * FX.bondedCrews.perkMul);
  });
});

describe('Bone Sanctum: physical', () => {
  it('Serrated Bolts let physical towers ignore 2 armour, magic towers are untouched', () => {
    const [before, after] = compare('serratedBolts', (g) => {
      const knight = hero(g, 'knight', 24);
      return [g.towerDamage(tower(g, 'bonetower', 0), true, knight), g.towerDamage(tower(g, 'hextower', -1, 12, 10), true, knight)];
    });
    expect(after[0] - before[0]).toBeCloseTo(FX.serratedBolts.armor);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it('Heavy Shells widen the splash of physical towers by 0.5, reaching heroes just outside it', () => {
    const [before, after] = compare('heavyShells', (g) => {
      const mortar = tower(g, 'mortar');
      const geyser = tower(g, 'geyser', 0, 4, 10);
      rooted(g, 'knight', 24);
      const outside = rooted(g, 'knight', 27, 9);
      fire(g, mortar);
      return { mortar: g.towerAttack(mortar)!.splash, magic: g.towerAttack(geyser)!.splash, hit: outside.hp < outside.maxHp };
    });
    expect(after.mortar).toBe(before.mortar! + FX.heavyShells.splash);
    expect(after.magic, 'a magic splash keeps its size').toBe(before.magic);
    expect(before.hit).toBe(false);
    expect(after.hit).toBe(true);
  });

  it('Sky Barbs make physical towers hit flyers 25 % harder', () => {
    const [before, after] = compare('skyBarbs', (g) => {
      const gryphon = hero(g, 'gryphon', 20);
      return [g.towerDamage(tower(g, 'bonetower'), true, gryphon), g.towerDamage(tower(g, 'prism', -1, 12, 10), true, gryphon)];
    });
    const raw = BUILDINGS.bonetower.attack!.damage * CONFIG.unmannedDamageMul;
    expect(before[0]).toBeCloseTo(raw - UNIT_STATS.gryphon.armor);
    expect(after[0]).toBeCloseTo(raw * FX.skyBarbs.flyerMul - UNIT_STATS.gryphon.armor);
    expect(after[1], 'magic towers are untouched').toBeCloseTo(before[1]);
  });
});

describe('Dark Archive: arcane', () => {
  it('Focus gives magic towers 1 more range', () => {
    const [before, after] = compare('focus', (g) => [g.towerRange(tower(g, 'hextower')), g.towerRange(tower(g, 'bonetower', -1, 12, 10))]);
    expect(after[0]).toBe(before[0] + FX.focus.range);
    expect(after[1]).toBe(before[1]);
  });

  it('Unweaving lets magic towers ignore 0.15 ward', () => {
    const [before, after] = compare('unweaving', (g) => g.towerDamage(tower(g, 'hextower'), true, hero(g, 'paladin', 20)));
    const raw = BUILDINGS.hextower.attack!.damage * CONFIG.unmannedDamageMul;
    expect(before).toBeCloseTo(raw * (1 - UNIT_STATS.paladin.ward!));
    expect(after).toBeCloseTo(raw * (1 - UNIT_STATS.paladin.ward! + FX.unweaving.ward));
  });

  it('Lingering Hex makes Mark, poison and fire last 50 % longer', () => {
    const [before, after] = compare('lingeringHex', (g) => {
      const curse = tower(g, 'hextower', 0);
      const marked = hero(g, 'squire', 20);
      fire(g, curse);
      const poisoned = hero(g, 'squire', 30, 12);
      g.poison(poisoned, 1);
      const magma = tower(g, 'magma', -1, 4, 10);
      const burning = hero(g, 'squire', 14, 12);
      fire(g, magma);
      return [marked.statuses.mark!.time, poisoned.statuses.poison!.time, burning.statuses.fire!.time];
    });
    expect(before).toEqual([BUILDINGS.hextower.branches![0].attack.mark, CONFIG.poisonDuration, CONFIG.burnTime]);
    expect(after).toEqual(before.map((s) => s * FX.lingeringHex.durationMul));
  });
});

describe('Dark Archive: elements', () => {
  it('Venom Bolts poison every hero a Bone Tower hits', () => {
    const [before, after] = compare('venomBolts', (g) => {
      const squire = hero(g, 'squire', 20);
      fire(g, tower(g, 'bonetower'));
      return squire.statuses.poison?.stacks ?? 0;
    });
    expect(before).toBe(0);
    expect(after).toBe(FX.venomBolts.poison);
  });

  it('Virulence lets poison stack to 7 instead of 5', () => {
    const [before, after] = compare('virulence', (g) => {
      const squire = hero(g, 'squire', 20);
      g.poison(squire, 10);
      return squire.statuses.poison!.stacks;
    });
    expect(before).toBe(STATUSES.poison.stacking === 'stack' && STATUSES.poison.maxStacks);
    expect(after).toBe(FX.virulence.maxStacks);
  });

  it('Contagion passes a poisoned hero’s stacks to the nearest hero when it dies', () => {
    const [before, after] = compare('contagion', (g) => {
      const dying = hero(g, 'squire', 20);
      const near = hero(g, 'squire', 23);
      const far = hero(g, 'squire', 30);
      g.poison(dying, 3);
      g.damage(dying, 10000);
      return [near.statuses.poison?.stacks ?? 0, far.statuses.poison?.stacks ?? 0];
    });
    expect(before).toEqual([0, 0]);
    expect(after).toEqual([3, 0]);
  });

  it('Pitch makes fire last 4 s instead of 3', () => {
    const [before, after] = compare('pitch', (g) => {
      const squire = hero(g, 'squire', 22);
      fire(g, tower(g, 'magma'));
      return squire.statuses.fire!.time;
    });
    expect(before).toBe(CONFIG.burnTime);
    expect(after).toBe(FX.pitch.burnTime);
  });

  it('Wildfire spreads fire to heroes 2.5 tiles away instead of 1.5', () => {
    const [before, after] = compare('wildfire', (g) => {
      const torch = rooted(g, 'squire', 20);
      const neighbour = rooted(g, 'squire', 22);
      ignite(torch, g.burnTime());
      run(g, 1);
      return hasStatus(neighbour, 'fire');
    });
    expect(before).toBe(false);
    expect(after).toBe(true);
  });

  it('Inferno makes burning heroes take 20 % more from physical towers only', () => {
    const [before, after] = compare('inferno', (g) => {
      const knight = hero(g, 'knight', 24);
      const cold = hero(g, 'knight', 24, 10);
      ignite(knight);
      const sniper = tower(g, 'bonetower', 0);
      return [g.towerDamage(sniper, true, knight), g.towerDamage(sniper, true, cold), g.towerDamage(tower(g, 'hextower', -1, 12, 10), true, knight)];
    });
    expect(after[0]).toBeCloseTo(before[0] * FX.inferno.damageMul);
    expect(after[1], 'a hero not on fire takes the same').toBeCloseTo(before[1]);
    expect(after[2], 'magic towers are untouched').toBeCloseTo(before[2]);
  });

  it('Storm Rods make Hex Tower and Prism Tower hits stun for 0.2 s', () => {
    const [before, after] = compare('stormRods', (g) => {
      const hexed = hero(g, 'squire', 20);
      fire(g, tower(g, 'hextower'));
      const shot = hero(g, 'squire', 20, 12);
      fire(g, tower(g, 'bonetower', -1, 12, 12));
      return [hexed.statuses.stun?.time ?? 0, g.towerAttack(tower(g, 'prism', -1, 4, 10))!.stun ?? 0, shot.statuses.stun?.time ?? 0];
    });
    expect(before).toEqual([0, 0, 0]);
    expect(after).toEqual([FX.stormRods.stun, FX.stormRods.stun, 0]);
  });

  it('Conductors add a chain jump to lightning towers only', () => {
    const [before, after] = compare('conductors', (g) => [g.towerAttack(tower(g, 'hextower', 1))!.chain, g.towerAttack(tower(g, 'eye', 1, 4, 10))!.chain, g.towerAttack(tower(g, 'prism', 0, 20, 2))!.chain]);
    expect(after[0]).toBe(before[0]! + FX.conductors.jumps);
    expect(after[1]).toBe(before[1]! + FX.conductors.jumps);
    expect(after[2], 'the Prism does not stun, so it is no lightning tower').toBe(before[2]);
  });

  it('Overcharge lets a stunned hero be stunned again after 1.5 s instead of 2', () => {
    const [before, after] = compare('overcharge', (g) => {
      const squire = rooted(g, 'squire', 20);
      applyStatus(squire, 'stun', 0.2);
      run(g, 0.2 + FX.overcharge.immunity + 0.1);
      return accepts(squire, 'stun');
    });
    expect(before).toBe(false);
    expect(after).toBe(true);
  });

  it('Corroded Spikes put 2 Acid on every hero a Spike Trap hits', () => {
    const [before, after] = compare('corrodedSpikes', (g) => {
      g.addBuilding('spikes', 12, 2, true);
      const knight = hero(g, 'knight', 12, 2);
      g.step(0.05);
      return g.armorLost(knight);
    });
    expect(before).toBe(0);
    expect(after).toBe(FX.corrodedSpikes.acid);
  });

  it('Deep Rot lets Acid eat up to 7 armour instead of 5', () => {
    const [before, after] = compare('deepRot', (g) => {
      const knight = hero(g, 'knight', 20);
      g.corrode(knight, 10);
      return g.armorLost(knight);
    });
    expect(before).toBe(STATUSES.acid.stacking === 'permanent' && STATUSES.acid.cap);
    expect(after).toBe(FX.deepRot.cap);
  });

  it('Soul Harvest makes every magic tower reap', () => {
    const [before, after] = compare('soulHarvest', (g) => [g.towerAttack(tower(g, 'hextower'))!.reap, g.towerAttack(tower(g, 'geyser', 0, 4, 10))!.reap, g.towerAttack(tower(g, 'bonetower', -1, 20, 2))!.reap]);
    expect(before.map(Boolean)).toEqual([false, false, false]);
    expect(after.map(Boolean)).toEqual([true, true, false]);
  });

  it('Grave Call makes risen skeletons last 25 s instead of 15', () => {
    const [before, after] = compare('graveCall', (g) => {
      const squire = hero(g, 'squire', 20);
      applyStatus(squire, 'mark', 5);
      g.damage(squire, 10000);
      return g.units.find((u) => u.kind === 'skeleton')!.raised!.time;
    });
    expect(before).toBe(CONFIG.raiseDeadTime);
    expect(after).toBe(FX.graveCall.raiseDeadTime);
  });
});

describe('Dark Archive: earthworks', () => {
  it('Deeper Tar slows heroes in a Tar Pit to 45 % speed instead of 50 %', () => {
    const [before, after] = compare('deeperTar', (g) => {
      g.addBuilding('tar', 12, 2, true);
      const squire = hero(g, 'squire', 12, 2);
      g.step(0.05);
      return squire.slowMul;
    });
    expect(before).toBeCloseTo(BUILDINGS.tar.trap!.slowMul!);
    expect(after).toBeCloseTo(FX.deeperTar.slowMul);
  });

  it('Resonance widens every Ember Shrine’s range by 2', () => {
    const [before, after] = compare('resonance', (g) => {
      const shrine = tower(g, 'shrine', -1, 12, 6);
      const far = tower(g, 'bonetower', -1, 20, 6);
      return { range: g.shrineAura(shrine)!.range, haste: g.shrineBonus(far).haste, distance: g.distanceTo(g.center(far), shrine) };
    });
    expect(after.range).toBe(before.range + FX.resonance.range);
    expect(before.distance).toBeGreaterThan(before.range);
    expect(before.distance).toBeLessThanOrEqual(after.range);
    expect(before.haste).toBe(0);
    expect(after.haste).toBe(BUILDINGS.shrine.shrine!.haste);
  });

  it('Quicksand makes roots from towers, Pitfalls and the Soul Snare last 1 s longer', () => {
    const [before, after] = compare('quicksand', (g) => {
      const whirlpool = g.towerAttack(tower(g, 'geyser', 1))!.root!;
      g.addBuilding('pitfall', 4, 10, true);
      const pitted = hero(g, 'knight', 4, 10);
      g.step(0.05);
      const snared = hero(g, 'squire', 30);
      g.castSpell('snare', g.tileOf(snared));
      return [whirlpool, pitted.statuses.root!.time, snared.statuses.root!.time];
    });
    expect(before).toEqual([BUILDINGS.geyser.branches![1].attack.root, BUILDINGS.pitfall.trap!.pit!.root - 0.05, SPELLS.snare.power![0]]);
    expect(after.map((s, k) => s - before[k])).toEqual([FX.quicksand.root, FX.quicksand.root, FX.quicksand.root].map((s) => expect.closeTo(s)));
  });

  it('Bedrock makes heroes take ×6 instead of ×4 to dig through fortified earth', () => {
    const [before, after] = compare('bedrock', (g) => {
      const i = g.grid.idx(20, 4);
      g.grid.setTile(i, Tile.Fortified);
      return heroDigTime(g, hero(g, 'squire', 20, 6), i);
    });
    expect(before).toBeCloseTo(CONFIG.heroDigWork * CONFIG.fortifiedDigMul);
    expect(after).toBeCloseTo(CONFIG.heroDigWork * FX.bedrock.fortifiedDigMul);
  });
});
