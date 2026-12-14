import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { heroDigTime, silenced } from '../src/sim/ai';
import { CHAMPIONS, CONFIG, SPELL_KINDS, SPELLS, TECH_EFFECTS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus, hasStatus } from '../src/sim/status';
import { Tile, type SpellKind, type TechId, type Unit, type UnitKind } from '../src/sim/types';
import { spellText } from '../src/ui/text';
import { makeGame, RICH, run } from './helpers';

/** The Core in the top-left corner, the portal far to the east of it, open floor all around. */
const MAP = [
  '########################################',
  '#HccccccccccccccccccccccccccccccGcccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '########################################',
];

const ERAS: TechId[] = ['era2', 'era3', 'era4'];

/** An era-4 Core with the spell slotted at the level, and a full pool of mana. */
function field(kind: SpellKind, level: number): Game {
  const g = makeGame(MAP, { heroAI: false, resources: RICH });
  for (const e of ERAS) g.techs.add(e);
  if (!g.loadout().includes(kind)) expect(g.slotSpell(2, kind)).toBe(true);
  g.spellLevel[kind] = level;
  g.mana = g.manaCap();
  return g;
}

/** A hero held in place with HP to spare, standing on the tile at x/y. */
function hero(g: Game, x: number, y: number, kind: UnitKind = 'squire'): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.hp = u.maxHp = 1e5;
  applyStatus(u, 'root', 1000);
  return u;
}

const cast = (g: Game, kind: SpellKind, x: number, y: number) => g.castSpell(kind, g.grid.idx(x, y));

describe('level 3 of every spell', () => {
  it('Ember Bolt sets the hero on fire for the research-lengthened burn time only at level 3', () => {
    for (const level of [2, 3]) {
      const g = field('bolt', level);
      g.techs.add('pitch');
      const u = hero(g, 20, 5);
      expect(g.castSpell('bolt', u.id)).toBe(true);
      expect(hasStatus(u, 'fire'), `level ${level}`).toBe(level === 3);
      if (level === 3) expect(u.statuses.fire!.time).toBe(TECH_EFFECTS.pitch.burnTime);
    }
  });

  it("Ember Bolt's fire respects fire immunity: a Salamander Knight does not burn", () => {
    const g = field('bolt', 3);
    const salamander = hero(g, 20, 5, 'salamander');
    expect(g.castSpell('bolt', salamander.id)).toBe(true);
    expect(hasStatus(salamander, 'fire')).toBe(false);
    expect(salamander.hp, 'the bolt itself still hits').toBeLessThan(salamander.maxHp);
  });

  it("Ember Bolt's fire burns a tarred hero hotter, and a hero weak to fire takes more from the bolt", () => {
    const g = field('bolt', 3);
    const plain = hero(g, 20, 5);
    const tarred = hero(g, 22, 5);
    applyStatus(tarred, 'tarred', 10);
    const weak = hero(g, 24, 5, 'plaguedoctor');
    for (const u of [plain, tarred, weak]) {
      g.spellCooldown.bolt = 0;
      g.mana = g.manaCap();
      expect(g.castSpell('bolt', u.id)).toBe(true);
    }
    expect(plain.statuses.fire!.strength).toBe(1);
    expect(tarred.statuses.fire!.strength).toBe(CONFIG.tarredFireMul);
    expect(hasStatus(tarred, 'tarred'), 'the tar burns away').toBe(false);
    expect(weak.maxHp - weak.hp).toBeCloseTo(g.mitigate(weak, SPELLS.bolt.power![2], true) * CONFIG.weaknessMul);
  });

  it('Cave-in brings the earth down fortified only at level 3, and heroes take fortifiedDigMul times as long to dig through it', () => {
    const tiles: Record<number, Tile> = {};
    const times: Record<number, number> = {};
    for (const level of [2, 3]) {
      const g = field('cavein', level);
      const digger = hero(g, 35, 8);
      const i = g.grid.idx(20, 5);
      expect(cast(g, 'cavein', 20, 5)).toBe(true);
      tiles[level] = g.grid.tiles[i];
      times[level] = heroDigTime(g, digger, i);
    }
    expect(tiles[2]).toBe(Tile.Rock);
    expect(tiles[3]).toBe(Tile.Fortified);
    expect(times[3] / times[2]).toBeCloseTo(CONFIG.fortifiedDigMul);
  });

  it('Soul Snare keeps snared heroes from healing or being healed only at level 3', () => {
    for (const level of [2, 3]) {
      const g = field('snare', level);
      const priest = g.spawnUnit('priest', g.grid.idx(20, 5));
      const wounded = g.spawnUnit('squire', g.grid.idx(21, 5));
      wounded.hp = wounded.maxHp / 2;
      expect(cast(g, 'snare', 20, 5)).toBe(true);
      expect(silenced(g, priest), `level ${level}`).toBe(level === 3);
      g.heal(wounded, 10);
      expect(wounded.hp, `level ${level}`).toBe(wounded.maxHp / 2 + (level === 3 ? 0 : 10));
      if (level === 3) expect(wounded.statuses.hushed!.time, 'as long as the snare holds').toBe(wounded.statuses.root!.time);
    }
  });

  it('Unveil Marks the heroes it reveals at every level, and every hero in its reach only at level 3', () => {
    for (const level of [1, 2, 3]) {
      const g = field('unveil', level);
      const thief = hero(g, 20, 5, 'thief');
      applyStatus(thief, 'shroud', 1000, CHAMPIONS.shadow.buff.strength);
      const squire = hero(g, 21, 5);
      expect(cast(g, 'unveil', 20, 5)).toBe(true);
      expect(hasStatus(thief, 'unveiled')).toBe(true);
      expect(thief.statuses.mark?.time, `level ${level}`).toBe(SPELLS.unveil.seconds![level - 1]);
      expect(squire.statuses.mark?.time ?? 0, `level ${level}`).toBe(level === 3 ? SPELLS.unveil.seconds![2] : 0);
    }
  });

  it('Reclaim heals the Core for a quarter of every shard it brings home only at level 3', () => {
    for (const level of [2, 3]) {
      const g = field('reclaim', level);
      g.heart.hp = g.heart.maxHp - 100;
      g.shards.push({ id: 1, x: 20, y: 5, amount: 20, path: [], pathVersion: -1 });
      const carrier = hero(g, 21, 5);
      carrier.shard = 40;
      expect(cast(g, 'reclaim', 20, 5)).toBe(true);
      expect(g.shards).toHaveLength(0);
      expect(carrier.statuses.stun!.time).toBe(SPELLS.reclaim.power![level - 1]);
      expect(g.heart.hp, `level ${level}`).toBe(g.heart.maxHp - 100 + (level === 3 ? 60 * 0.25 : 0));
    }
  });

  it('Deluge slows by 40% instead of 30% only at level 3, and soaks for 10s', () => {
    for (const level of [2, 3]) {
      const g = field('deluge', level);
      const u = hero(g, 20, 5);
      expect(cast(g, 'deluge', 20, 5)).toBe(true);
      expect(u.slowMul, `level ${level}`).toBeCloseTo(1 - (level === 3 ? 0.4 : CONFIG.delugeSlow));
      expect(u.statuses.wet!.time).toBe(SPELLS.deluge.power![level - 1]);
    }
    expect(SPELLS.deluge.power![2]).toBe(10);
  });

  it('Ember Surge makes the tower ignore 3 armour while surging only at level 3', () => {
    for (const level of [2, 3]) {
      const g = field('surge', level);
      const sniper = g.addBuilding('bonetower', 2, 5, true);
      sniper.level = 3;
      sniper.branch = 0;
      const knight = hero(g, 12, 6, 'knight');
      const before = g.towerDamage(sniper, true, knight);
      expect(before - 1, 'hits hard enough that armour is not the floor').toBeGreaterThan(SPELLS.surge.level3.pierce!);
      expect(g.castSpell('surge', sniper.id)).toBe(true);
      expect(g.towerDamage(sniper, true, knight) - before, `level ${level}`).toBeCloseTo(level === 3 ? SPELLS.surge.level3.pierce! : 0);
    }
  });

  it('Upheaval stuns the heroes it throws as they land only at level 3, but not a hero immune to stuns', () => {
    for (const level of [2, 3]) {
      const g = field('upheaval', level);
      const knight = g.spawnUnit('knight', g.grid.idx(20, 4));
      const ram = g.spawnUnit('ram', g.grid.idx(20, 5));
      const x = knight.x;
      expect(cast(g, 'upheaval', 20, 4)).toBe(true);
      expect(knight.x, 'thrown').toBeGreaterThan(x);
      expect(knight.statuses.stun?.time ?? 0, `level ${level}`).toBe(level === 3 ? SPELLS.upheaval.level3.stun : 0);
      expect(hasStatus(ram, 'stun')).toBe(false);
    }
  });

  it('Heartfire leaves the ground in its radius burning for 4s only at level 3, setting heroes on foot alight but not flyers', () => {
    for (const level of [2, 3]) {
      const g = field('heartfire', level);
      const walker = hero(g, 12, 5);
      const flyer = hero(g, 12, 7, 'gryphon');
      expect(g.castSpell('heartfire', g.heart.id)).toBe(true);
      expect(g.burningGround.get(g.tileOf(walker)) ?? 0, `level ${level}`).toBe(level === 3 ? SPELLS.heartfire.level3.burningGround : 0);
      run(g, 0.1);
      expect(hasStatus(walker, 'fire'), `level ${level}`).toBe(level === 3);
      expect(hasStatus(flyer, 'fire')).toBe(false);
    }
  });

  it('names its twist in words from level 3 on, in the empower tooltip too', () => {
    for (const kind of SPELL_KINDS) {
      expect(spellText(kind, 2)).not.toContain(t().spellLevel3[kind]);
      expect(spellText(kind, 3)).toContain(t().spellLevel3[kind]);
    }
  });
});
