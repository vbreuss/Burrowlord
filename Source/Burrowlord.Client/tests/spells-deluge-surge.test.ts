import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, SPELLS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { restoreGame, serializeGame } from '../src/sim/save';
import { applyStatus, hasStatus } from '../src/sim/status';
import type { Building, BuildingKind, SpellKind, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const FIELD = [
  '##################',
  '#Hccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '##################',
];

/** An era-2 Core with both new spells slotted and a full pool of mana. */
function field(): Game {
  const g = makeGame(FIELD, { heroAI: false, resources: RICH });
  g.techs.add('era2');
  expect(g.slotSpell(0, 'deluge')).toBe(true);
  expect(g.slotSpell(1, 'surge')).toBe(true);
  g.mana = g.manaCap();
  return g;
}

/** A hero held in place with HP to spare, standing on the tile at x/y. */
function hero(g: Game, x: number, y = 10, kind: UnitKind = 'squire'): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.hp = u.maxHp = 1e5;
  applyStatus(u, 'root', 1000);
  return u;
}

function tower(g: Game, kind: BuildingKind = 'bonetower', x = 2, y = 10): Building {
  return g.addBuilding(kind, x, y, true);
}

const cast = (g: Game, kind: SpellKind, x: number, y: number) => g.castSpell(kind, g.grid.idx(x, y));
const surge = (g: Game, b: Building) => g.castSpell('surge', b.id);

describe('Deluge', () => {
  it('wets and slows every hero within its radius, flyers too, and none outside', () => {
    const g = field();
    const near = hero(g, 12);
    const flyer = hero(g, 14, 11, 'gryphon');
    const edge = hero(g, 15);
    const far = hero(g, 16);
    expect(cast(g, 'deluge', 12, 10)).toBe(true);
    expect(g.effects).toContainEqual({ type: 'spell', spell: 'deluge', x: 12, y: 10 });
    for (const u of [near, flyer, edge]) {
      expect(u.statuses.wet?.time).toBe(SPELLS.deluge.power![0]);
      expect(u.statuses.slow?.time).toBe(SPELLS.deluge.seconds![0]);
      expect(u.slowMul).toBeCloseTo(1 - CONFIG.delugeSlow);
    }
    expect(hasStatus(far, 'wet')).toBe(false);
    expect(hasStatus(far, 'slow')).toBe(false);
  });

  it('a Wet hero takes a Storm Siphon stun twice as long, and the lightning jumps on further from it', () => {
    const g = field();
    g.techs.add('era3');
    const siphon = tower(g, 'hextower');
    siphon.level = 3;
    siphon.branch = 1;
    const heroes = Array.from({ length: 8 }, (_, k) => hero(g, 6 + 3 * k));
    expect(cast(g, 'deluge', 4, 10), 'only the first hero is within reach').toBe(true);
    expect(heroes.map((u) => hasStatus(u, 'wet'))).toEqual([true, false, false, false, false, false, false, false]);
    for (const u of heroes) delete u.statuses.root;
    siphon.cooldown = 0;
    updateTower(g, siphon, 0);
    const stun = BUILDINGS.hextower.branches![1].attack.stun!;
    expect(heroes[0].statuses.stun!.time).toBe(stun * CONFIG.wetStunMul);
    expect(heroes[1].statuses.stun!.time).toBe(stun);
    const chain = BUILDINGS.hextower.branches![1].attack.chain!;
    expect(heroes.filter((u) => hasStatus(u, 'stun')), 'the chain, plus the jumps from the Wet hero').toHaveLength(1 + chain + CONFIG.wetExtraJumps);
  });

  it('an Unslowable wave is still soaked, but not slowed', () => {
    const g = field();
    const u = hero(g, 12);
    u.modifiers = ['unslowable'];
    expect(cast(g, 'deluge', 12, 10)).toBe(true);
    expect(hasStatus(u, 'wet')).toBe(true);
    expect(hasStatus(u, 'slow')).toBe(false);
  });

  it('refuses solid rock and says why', () => {
    const g = field();
    expect(cast(g, 'deluge', 0, 0)).toBe(false);
    expect(g.messages.at(-1)!.text).toBe(t().problems.groundTarget(t().spells.deluge));
  });

  it('empowered, it costs less, cools down sooner, reaches further and lasts longer', () => {
    const g = field();
    expect(g.empowerSpell('deluge')).toBe(true);
    expect(g.empowerSpell('deluge')).toBe(true);
    const u = hero(g, 16);
    const mana = g.mana;
    expect(cast(g, 'deluge', 12, 10), 'four tiles off: beyond level 1, within level 3').toBe(true);
    expect(mana - g.mana).toBe(24);
    expect(g.spellCooldown.deluge).toBe(12);
    expect(u.statuses.wet?.time).toBe(10);
    expect(u.statuses.slow?.time).toBe(4);
  });
});

describe('Ember Surge', () => {
  it('hastes the tower for its seconds, on top of a Shrine, and doubles the XP it earns meanwhile', () => {
    const g = field();
    const b = tower(g);
    const base = g.towerCooldown(b);
    g.addBuilding('shrine', 2, 6, true);
    const shrine = g.shrineBonus(b).haste;
    expect(shrine).toBeGreaterThan(0);
    expect(g.towerCooldown(b)).toBeCloseTo(base / (1 + shrine));

    g.gainTowerXp(b, 1);
    expect(b.xp).toBe(1);
    expect(surge(g, b)).toBe(true);
    expect(g.effects).toContainEqual({ type: 'spell', spell: 'surge', ...g.center(b) });
    expect(g.towerCooldown(b)).toBeCloseTo(base / (1 + shrine + SPELLS.surge.power![0]));
    g.gainTowerXp(b, 1);
    expect(b.xp).toBe(1 + CONFIG.surgeXpMul);

    run(g, SPELLS.surge.seconds![0] - 0.1);
    expect(b.surge, 'just before the time runs out').toBeGreaterThan(0);
    run(g, 0.2);
    expect(b.surge).toBe(0);
    expect(g.towerCooldown(b)).toBeCloseTo(base / (1 + shrine));
    g.gainTowerXp(b, 1);
    expect(b.xp).toBe(2 + CONFIG.surgeXpMul);
  });

  it('refuses traps, the Shrine, the Watch Post, ruined and unfinished towers, and ground', () => {
    const g = field();
    const refused = (target: number, problem: string) => {
      expect(g.castSpell('surge', target)).toBe(false);
      expect(g.messages.at(-1)!.text).toBe(problem);
    };
    for (const [kind, x] of [['spikes', 2], ['shrine', 6], ['watch', 10]] as const) refused(g.addBuilding(kind, x, 4, true).id, t().problems.surgeTarget);
    refused(-1, t().problems.surgeTarget);
    refused(g.addBuilding('bonetower', 14, 4, false).id, t().problems.underConstruction);
    const ruin = tower(g, 'bonetower', 18, 4);
    g.damage(ruin, 1e6);
    expect(ruin.ruined).toBe(true);
    refused(ruin.id, t().problems.ruined);
    expect(g.mana).toBe(g.manaCap());
  });

  it('empowered, it costs less, cools down sooner, hastes more and lasts longer', () => {
    const g = field();
    expect(g.empowerSpell('surge')).toBe(true);
    expect(g.empowerSpell('surge')).toBe(true);
    const b = tower(g);
    const base = g.towerCooldown(b);
    const mana = g.mana;
    expect(surge(g, b)).toBe(true);
    expect(mana - g.mana).toBe(28);
    expect(g.spellCooldown.surge).toBe(14);
    expect(b.surge).toBe(10);
    expect(g.towerCooldown(b)).toBeCloseTo(base / 1.75);
  });
});

describe('Deluge and Ember Surge', () => {
  it.each<[SpellKind]>([['deluge'], ['surge']])('%s is known from the second era only', (kind) => {
    const g = makeGame(FIELD, { heroAI: false, resources: RICH });
    expect(SPELLS[kind].era).toBe(2);
    expect(g.knownSpells()).not.toContain(kind);
    g.techs.add('era2');
    expect(g.knownSpells()).toContain(kind);
  });

  it('their timers survive save and load', () => {
    const g = field();
    const b = tower(g);
    const u = hero(g, 20);
    expect(cast(g, 'deluge', 20, 10)).toBe(true);
    expect(surge(g, b)).toBe(true);
    run(g, 2);
    const loaded = restoreGame(JSON.parse(JSON.stringify(serializeGame(g))));
    const lb = loaded.building(b.id)!;
    const lu = loaded.units.find((o) => o.id === u.id)!;
    expect(lb.surge).toBeCloseTo(SPELLS.surge.seconds![0] - 2);
    expect(loaded.towerCooldown(lb)).toBeCloseTo(g.towerCooldown(b));
    expect(lu.statuses.wet?.time).toBeCloseTo(SPELLS.deluge.power![0] - 2);
    expect(lu.statuses.slow?.time).toBeCloseTo(SPELLS.deluge.seconds![0] - 2);
    expect(loaded.spellCooldown.surge).toBeCloseTo(SPELLS.surge.cooldown[0] - 2);
    run(loaded, SPELLS.surge.seconds![0] - 2 + 0.1);
    expect(lb.surge).toBe(0);
  });
});
