import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { CONFIG, SPELL_KINDS, SPELLS, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { restoreGame, serializeGame } from '../src/sim/save';
import { applyStatus, hasStatus } from '../src/sim/status';
import type { TechId, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run, runUntil } from './helpers';

const FIELD = [
  '##################',
  '#Hccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '##################',
];

/** A long road from the portal to the Core, so the heroes of a wave stay well out of Heartfire's reach. */
const RAID = [
  '##############################',
  '#Hccccccccccccccccccccccc...G#',
  '#ccccccccccccccccccccccc.....#',
  '##############################',
];

const ERAS: TechId[] = ['era2', 'era3', 'era4'];

/** An era-4 Core with Heartfire in the third slot and a full pool of mana. */
function era4(rows: string[], heroAI: boolean): Game {
  const g = makeGame(rows, { heroAI, resources: RICH });
  for (const e of ERAS) g.techs.add(e);
  expect(g.slotSpell(2, 'heartfire')).toBe(true);
  g.mana = g.manaCap();
  return g;
}

/** A hero held in place with HP to spare, standing `dx` tiles east of the Core's centre. */
function hero(g: Game, dx: number, kind: UnitKind = 'squire'): Unit {
  const c = g.center(g.heart);
  const u = g.spawnUnit(kind, g.grid.idx(Math.round(c.x + dx), Math.round(c.y)));
  u.hp = u.maxHp = 1e5;
  applyStatus(u, 'root', 1000);
  return u;
}

const distance = (g: Game, u: Unit) => Math.hypot(u.x - g.center(g.heart).x, u.y - g.center(g.heart).y);

function heartfire(g: Game): boolean {
  g.mana = g.manaCap();
  return g.castSpell('heartfire', g.heart.id);
}

const startWave = (g: Game) => expect(g.waves!.callEarly(g)).toBe(true);

describe('Heartfire', () => {
  it('damages and fears every hero within the radius of the Core, flyers too, and none outside', () => {
    const g = era4(FIELD, false);
    const r = SPELLS.heartfire.radius![0];
    const near = hero(g, 3);
    const flyer = hero(g, 6, 'gryphon');
    const edge = hero(g, r - 0.5);
    const far = hero(g, r + 1.5);
    expect(distance(g, edge)).toBeLessThanOrEqual(r);
    expect(distance(g, far)).toBeGreaterThan(r);
    expect(heartfire(g)).toBe(true);
    const c = g.center(g.heart);
    expect(g.effects).toContainEqual({ type: 'spell', spell: 'heartfire', x: c.x, y: c.y });
    for (const u of [near, flyer, edge]) {
      expect(u.hp, u.kind).toBeLessThan(u.maxHp);
      expect(hasStatus(u, 'fear'), u.kind).toBe(true);
      expect(u.statuses.fear?.time).toBe(SPELLS.heartfire.seconds![0]);
    }
    expect(far.hp).toBe(far.maxHp);
    expect(hasStatus(far, 'fear')).toBe(false);
  });

  it('deals its power plus a share of the max HP as magic damage, cut by ward', () => {
    const g = era4(FIELD, false);
    const plain = hero(g, 3);
    const mage = hero(g, 4, 'battlemage');
    const ward = UNIT_STATS.battlemage.ward!;
    expect(ward).toBeGreaterThan(0);
    expect(heartfire(g)).toBe(true);
    const raw = SPELLS.heartfire.power![0] + CONFIG.heartfireHpShare * 1e5;
    expect(plain.maxHp - plain.hp).toBeCloseTo(raw);
    expect(mage.maxHp - mage.hp).toBeCloseTo(raw * (1 - ward));
  });

  it('leaves a hero immune to fear unafraid, but still burns it', () => {
    const g = era4(FIELD, false);
    const fearless = hero(g, 4);
    fearless.champion = 'aldric';
    expect(heartfire(g)).toBe(true);
    expect(fearless.hp).toBeLessThan(fearless.maxHp);
    expect(hasStatus(fearless, 'fear'), 'champions are immune to fear').toBe(false);
  });

  it('grows stronger with its level', () => {
    const g = era4(FIELD, false);
    g.spellLevel.heartfire = 3;
    const r = SPELLS.heartfire.radius![2];
    const edge = hero(g, r - 0.5);
    expect(distance(g, edge)).toBeGreaterThan(SPELLS.heartfire.radius![0]);
    expect(heartfire(g)).toBe(true);
    expect(edge.maxHp - edge.hp).toBeCloseTo(SPELLS.heartfire.power![2] + CONFIG.heartfireHpShare * 1e5);
    expect(edge.statuses.fear?.time).toBe(SPELLS.heartfire.seconds![2]);
    expect(SPELLS.heartfire.mana).toEqual([80, 80, 80]);
  });

  it('needs the Core as its target', () => {
    const g = era4(FIELD, false);
    const mana = g.manaCap();
    g.mana = mana;
    expect(g.castSpell('heartfire', g.grid.idx(10, 6))).toBe(false);
    expect(g.messages.at(-1)!.text).toBe(t().problems.heartfireTarget(g.coreName()));
    expect(g.mana, 'no mana spent').toBe(mana);
  });

  it('cast during wave N, it is locked through wave N+1 and ready when wave N+2 starts', () => {
    const g = era4(RAID, true);
    startWave(g);
    expect(heartfire(g)).toBe(true);
    expect(g.spellReadyAt('heartfire')).toBe(3);
    expect(g.spellCooldown.heartfire, 'no cooldown in seconds').toBe(0);
    startWave(g);
    expect(heartfire(g)).toBe(false);
    expect(g.messages.at(-1)!.text).toBe(t().problems.spellNotReadyUntil(t().spells.heartfire, 3));
    run(g, 3);
    expect(heartfire(g), 'time alone does not ready it').toBe(false);
    startWave(g);
    expect(g.spellReadyAt('heartfire')).toBe(0);
    expect(heartfire(g)).toBe(true);
  });

  it('cast in the break before wave N+1, it is locked through wave N+1 and ready when wave N+2 starts', () => {
    const g = era4(RAID, true);
    startWave(g);
    const slay = () => g.heroes().forEach((h) => g.damage(h, 1e9));
    expect(runUntil(g, () => (slay(), g.waves!.resting(g)), 120), 'wave 1 beaten').not.toBeNull();
    expect(heartfire(g)).toBe(true);
    expect(g.spellReadyAt('heartfire')).toBe(3);
    expect(runUntil(g, () => g.waves!.sent === 2, CONFIG.waveBreak + 5), 'wave 2 comes on its own').not.toBeNull();
    expect(heartfire(g)).toBe(false);
    startWave(g);
    expect(heartfire(g), 'calling wave 3 early counts as its start').toBe(true);
  });

  it('cannot be swapped out of its slot or moved while it cools down', () => {
    const g = era4(RAID, true);
    startWave(g);
    expect(heartfire(g)).toBe(true);
    expect(g.spellLocked('heartfire')).toBe(true);
    expect(g.slotSpell(2, 'cavein')).toBe(false);
    expect(g.messages.at(-1)!.text).toBe(t().problems.spellLocked(t().spells.heartfire));
    expect(g.slotSpell(0, 'heartfire')).toBe(false);
    startWave(g);
    expect(g.slotSpell(2, 'cavein'), 'still locked through the next wave').toBe(false);
    startWave(g);
    expect(g.spellLocked('heartfire')).toBe(false);
    expect(g.slotSpell(2, 'cavein')).toBe(true);
  });

  it('keeps its wave cooldown through save and load', () => {
    const g = era4(RAID, true);
    startWave(g);
    expect(heartfire(g)).toBe(true);
    const loaded = restoreGame(JSON.parse(JSON.stringify(serializeGame(g))));
    expect(loaded.spellReadyAt('heartfire')).toBe(3);
    expect(loaded.spellLocked('heartfire')).toBe(true);
    startWave(loaded);
    expect(heartfire(loaded)).toBe(false);
    startWave(loaded);
    expect(heartfire(loaded)).toBe(true);
  });

  it('is known from era 4 only', () => {
    expect(SPELL_KINDS.filter((k) => SPELLS[k].era === 4)).toEqual(['heartfire']);
    const g = makeGame(FIELD, { heroAI: false, resources: RICH });
    for (const e of ERAS.slice(0, 2)) g.techs.add(e);
    expect(g.era()).toBe(3);
    expect(g.knownSpells()).not.toContain('heartfire');
    expect(g.slotSpell(2, 'heartfire')).toBe(false);
    expect(g.messages.at(-1)!.text).toBe(t().problems.spellUnknown(t().spells.heartfire));
    g.techs.add('era4');
    expect(g.knownSpells()).toContain('heartfire');
    expect(g.slotSpell(2, 'heartfire')).toBe(true);
  });
});
