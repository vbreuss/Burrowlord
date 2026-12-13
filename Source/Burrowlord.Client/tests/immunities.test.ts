import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii, upscale } from '../src/sim/map';
import { applyStatus, hasStatus, ignite, immunities } from '../src/sim/status';
import type { Building, BuildingKind, Unit, UnitKind } from '../src/sim/types';
import { waveFor } from '../src/sim/waves';
import { makeGame, RICH, run, runUntil } from './helpers';

const MAP = [
  '##############################',
  '#Hccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccc#',
  '##############################',
];

/** A world with a hero portal, for heroes sent by a real wave. */
const WORLD = [
  '########################',
  '#Hccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr.G......#',
  '#cccccrrrrrrrrr........#',
  '########################',
];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4'] as const) g.techs.add(t);
  return g;
}

const spawn = (g: Game, kind: UnitKind, x: number, y = 8): Unit => g.spawnUnit(kind, g.grid.idx(x, y));
const lost = (u: Unit) => u.maxHp - u.hp;
const shownImmune = (g: Game, u: Unit) => g.effects.some((e) => e.type === 'immune' && e.target === u.id);

function tower(g: Game, kind: BuildingKind, branch: number, x = 2, y = 2): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.level = 3;
  b.branch = branch;
  return b;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

/** The Abyssal Eye's lightning branch: a stunning chain that also reaches flyers. */
const lightning = (g: Game) => tower(g, 'eye', 1);
/** The Mortar's Plague branch: splash hits that poison. */
const plague = (g: Game) => tower(g, 'mortar', 0);

describe('hero immunities', () => {
  it('give every hero at most one immunity, stun and root counting as one', () => {
    for (const kind of Object.keys(UNIT_STATS) as UnitKind[]) {
      const kinds = new Set((UNIT_STATS[kind].immune ?? []).map((i) => (i === 'root' ? 'stun' : i)));
      expect(kinds.size, kind).toBeLessThanOrEqual(1);
    }
  });

  it('pair each immunity of the Paladin, Ram, Gryphon and Dwarf with one weakness, and leave the Knight without either', () => {
    const pick = (k: UnitKind) => ({ immune: UNIT_STATS[k].immune, weak: UNIT_STATS[k].weak });
    expect(pick('paladin')).toEqual({ immune: ['poison'], weak: ['lightning'] });
    expect(pick('ram')).toEqual({ immune: ['stun', 'root'], weak: ['fire'] });
    expect(pick('gryphon')).toEqual({ immune: ['ground'], weak: ['lightning'] });
    expect(pick('dwarf')).toEqual({ immune: ['fire'], weak: ['poison'] });
    expect(pick('knight')).toEqual({ immune: undefined, weak: undefined });
  });

  it('keep poison off the Paladin, yet the poison hit itself still lands', () => {
    const g = game();
    const paladin = spawn(g, 'paladin', 12);
    fire(g, plague(g));
    expect(hasStatus(paladin, 'poison'), 'no stacks from the Plague Mortar').toBe(false);
    expect(lost(paladin), 'immunities never cover plain damage').toBeGreaterThan(0);
    g.step(0.05);
    expect(shownImmune(g, paladin), 'the blocked poison is shown as Immune').toBe(true);
  });

  it('keep stun and root off the Battering Ram', () => {
    const g = game();
    const ram = spawn(g, 'ram', 12);
    fire(g, lightning(g));
    expect(hasStatus(ram, 'stun'), 'lightning does not stun it').toBe(false);
    expect(lost(ram), 'the lightning still hurts').toBeGreaterThan(0);
    applyStatus(ram, 'root', 3);
    expect(hasStatus(ram, 'root'), 'roots count as the same immunity').toBe(false);
    g.step(0.05);
    expect(shownImmune(g, ram)).toBe(true);
  });

  it('still let the Boulder Thrower stun the Ram and a Pitfall swallow it, the counters built against siege', () => {
    const g = game();
    const ram = spawn(g, 'ram', 14);
    fire(g, tower(g, 'mortar', 1));
    expect(hasStatus(ram, 'stun'), 'the siege stun lands').toBe(true);
    const golem = spawn(g, 'golem', 14, 9);
    fire(g, tower(g, 'mortar', 1, 2, 7));
    expect(hasStatus(golem, 'stun'), 'the Iron Golem stays unstunnable even by Boulders').toBe(false);
    const pit = g.addBuilding('pitfall', 20, 4, true);
    const other = spawn(g, 'ram', 20, 4);
    runUntil(g, () => !!pit.sprung, 1);
    expect(hasStatus(other, 'root'), 'the Pitfall holds it').toBe(true);
  });

  it('keep fire off the Dwarf, from towers, burning ground and a burning neighbour alike', () => {
    const g = game();
    const dwarf = spawn(g, 'dwarf', 12);
    const magma = tower(g, 'magma', -1, 4, 6);
    magma.level = 1;
    fire(g, magma);
    expect(hasStatus(dwarf, 'fire'), 'the Magma Cannon does not set it alight').toBe(false);
    expect(lost(dwarf), 'its shell still hurts').toBeGreaterThan(0);
    g.scorch({ x: 12, y: 8 }, 1, 5);
    const squire = spawn(g, 'squire', 12, 9);
    ignite(squire);
    run(g, 2);
    expect(hasStatus(dwarf, 'fire'), 'neither the ground nor the burning Squire beside it ignite it').toBe(false);
    expect(shownImmune(g, dwarf)).toBe(true);
  });

  it('carry the Gryphon over Tar Pits, poison clouds and burning ground until it is grounded', () => {
    const g = game();
    const tar = g.addBuilding('tar', 10, 4, true);
    tar.hp = 1e6;
    g.addBuilding('spore', 16, 4, true).hp = 1e6;
    g.scorch({ x: 22, y: 4 }, 1, 60);
    const fly = (x: number) => [spawn(g, 'gryphon', x, 4), spawn(g, 'squire', x, 4)] as const;
    const [overTar, onTar] = fly(10);
    const [overSpores, inSpores] = fly(16);
    const [overFire, inFire] = fly(22);
    g.step(0.05);
    expect([hasStatus(onTar, 'tarred'), hasStatus(inSpores, 'poison'), hasStatus(inFire, 'fire')], 'the ground effects work on heroes on foot').toEqual([true, true, true]);
    expect([hasStatus(overTar, 'tarred'), hasStatus(overSpores, 'poison'), hasStatus(overFire, 'fire')], 'but not on the flying Gryphon').toEqual([false, false, false]);
    expect(immunities(overFire)).toEqual(['ground']);
    expect(shownImmune(g, overTar), 'the trap going off beneath it shows Immune').toBe(true);

    applyStatus(overFire, 'grounded', 10);
    expect(immunities(overFire), 'a grounded Gryphon loses its immunity').toEqual([]);
    g.step(0.05);
    expect(hasStatus(overFire, 'fire'), 'and burns like anyone on foot').toBe(true);
  });
});

describe('hero weaknesses', () => {
  it(`deal ${CONFIG.weaknessMul}× lightning damage to the Paladin and the Gryphon, and plain damage to the Knight`, () => {
    for (const [kind, mul] of [
      ['paladin', CONFIG.weaknessMul],
      ['gryphon', CONFIG.weaknessMul],
      ['knight', 1],
    ] as const) {
      const g = game();
      const u = spawn(g, kind, 12);
      const eye = lightning(g);
      const expected = g.towerDamage(eye, true, u) * mul;
      fire(g, eye);
      expect(lost(u), kind).toBeCloseTo(expected);
    }
  });

  it(`deal ${CONFIG.weaknessMul}× fire damage to the Battering Ram while it burns`, () => {
    const g = game();
    const ram = spawn(g, 'ram', 12);
    const squire = spawn(g, 'squire', 20);
    ignite(ram);
    ignite(squire);
    run(g, 1);
    expect(lost(ram)).toBeCloseTo(CONFIG.burnDamage * CONFIG.weaknessMul);
    expect(lost(squire), 'a hero without the weakness burns as usual').toBeCloseTo(CONFIG.burnDamage);
  });

  it(`deal ${CONFIG.weaknessMul}× poison damage to the Dwarf, from the poison and from a poisoning hit`, () => {
    const g = game();
    const dwarf = spawn(g, 'dwarf', 12);
    const mortar = plague(g);
    const hit = g.towerDamage(mortar, true, dwarf);
    fire(g, mortar);
    expect(lost(dwarf), 'the Plague Mortar shell').toBeCloseTo(hit * CONFIG.weaknessMul);
    const before = lost(dwarf);
    const stacks = dwarf.statuses.poison!.stacks;
    run(g, 1, 1 / 16);
    expect(lost(dwarf) - before, 'the poison it left').toBeCloseTo(stacks * CONFIG.poisonDps * CONFIG.weaknessMul);
  });
});

describe('new wave modifiers', () => {
  it(`Shielded: the first ${CONFIG.shieldedAbsorb} damage each hero takes is absorbed`, () => {
    const g = game();
    const u = spawn(g, 'knight', 12);
    u.barrier = CONFIG.shieldedAbsorb;
    g.damage(u, 40);
    expect(lost(u), 'all of it absorbed').toBe(0);
    g.damage(u, 40);
    expect(lost(u), 'only what the shield had left is absorbed').toBe(80 - CONFIG.shieldedAbsorb);
    g.damage(u, 40);
    expect(lost(u), 'the spent shield absorbs nothing').toBe(120 - CONFIG.shieldedAbsorb);
  });

  it('Shielded: every hero of the wave marches out with a full shield', () => {
    const n = Array.from({ length: 60 }, (_, k) => CONFIG.modifiersFrom + k).find((k) => waveFor(k).modifiers.includes('shielded'))!;
    const g = new Game(upscale(parseAscii(WORLD), 2), { diglings: 0 });
    g.waves!.sent = n - 1;
    g.waves!.callEarly(g);
    run(g, CONFIG.waveSpawnInterval * 3);
    const heroes = g.heroes().filter((h) => h.wave === n);
    expect(heroes.length).toBeGreaterThan(0);
    for (const h of heroes) expect(h.barrier).toBe(CONFIG.shieldedAbsorb);
  });

  it('Purified: heroes shrug off poison, a Knight as much as a Dwarf weak to it, while the poison hit still lands', () => {
    const g = game();
    const knight = spawn(g, 'knight', 12);
    const dwarf = spawn(g, 'dwarf', 12, 9);
    for (const u of [knight, dwarf]) u.modifiers = ['purified'];
    expect(immunities(knight)).toEqual(['poison']);
    expect(immunities(dwarf), 'on top of its own fire immunity').toEqual(['fire', 'poison']);
    fire(g, plague(g));
    expect([hasStatus(knight, 'poison'), hasStatus(dwarf, 'poison')]).toEqual([false, false]);
    expect(lost(knight)).toBeGreaterThan(0);
    g.step(0.05);
    expect(shownImmune(g, knight)).toBe(true);
  });

  it('both join the pool every modified wave draws from', () => {
    const drawn = new Set(Array.from({ length: 200 }, (_, k) => waveFor(CONFIG.modifiersFrom + k).modifiers).flat());
    expect(drawn.has('shielded') && drawn.has('purified')).toBe(true);
  });
});
