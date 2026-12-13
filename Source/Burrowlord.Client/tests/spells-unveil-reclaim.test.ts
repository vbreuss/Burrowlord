import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { CHAMPIONS, SPELLS } from '../src/sim/config';
import { waveWarnings } from '../src/sim/counters';
import type { Game } from '../src/sim/game';
import { applyStatus, hasStatus } from '../src/sim/status';
import type { ChampionId, SpellKind, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const FIELD = [
  '################',
  '#Hccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '################',
];

/** An era-2 Core with both new spells slotted and a full pool of mana. */
function field(): Game {
  const g = makeGame(FIELD, { heroAI: false, resources: RICH });
  g.techs.add('era2');
  expect(g.slotSpell(0, 'unveil')).toBe(true);
  expect(g.slotSpell(1, 'reclaim')).toBe(true);
  g.mana = g.manaCap();
  return g;
}

/** A hero held in place with HP to spare, standing on the tile at x/y. */
function hero(g: Game, kind: UnitKind, x: number, y: number, champion?: ChampionId): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  if (champion) {
    u.wave = 5;
    u.champion = champion;
    g.joinWave(u);
  }
  u.hp = u.maxHp = 1e5;
  applyStatus(u, 'root', 1000);
  return u;
}

/** A thief under a Shadow Queen's shroud, as one of her wave. */
function shrouded(g: Game, x: number, y: number): Unit {
  const u = hero(g, 'thief', x, y);
  applyStatus(u, 'shroud', 1000, CHAMPIONS.shadow.buff.strength);
  return u;
}

const cast = (g: Game, kind: SpellKind, x: number, y: number) => g.castSpell(kind, g.grid.idx(x, y));

describe('Unveil', () => {
  it('reveals a stealthed thief within its radius for its seconds, wherever it goes, and towers then shoot it', () => {
    const g = field();
    const tower = g.addBuilding('bonetower', 6, 6, true);
    const thief = shrouded(g, 16, 7);
    expect(g.distanceTo(thief, tower), 'beyond the shroud, within the tower range').toBeGreaterThan(CHAMPIONS.shadow.buff.strength);
    expect(g.distanceTo(thief, tower)).toBeLessThanOrEqual(g.towerRange(tower));
    run(g, 3);
    expect(thief.hp, 'stealthed: the tower cannot see it').toBe(1e5);

    expect(cast(g, 'unveil', 20, 7)).toBe(true);
    expect(g.effects).toContainEqual({ type: 'spell', spell: 'unveil', x: 20, y: 7 });
    expect(g.isStealthed(thief), 'still stealthed, but seen through').toBe(true);
    expect(g.canHit(tower, thief)).toBe(true);
    run(g, 3);
    expect(thief.hp, 'the tower shoots it').toBeLessThan(1e5);

    thief.x = 20;
    expect(g.canHit(tower, thief), 'it stays revealed when it walks on').toBe(true);
    thief.x = 16;
    run(g, SPELLS.unveil.power![0] - 3 - 0.1);
    expect(g.canHit(tower, thief), 'just before the time runs out').toBe(true);
    run(g, 0.2);
    expect(g.canHit(tower, thief), 'hidden again once it has run out').toBe(false);
  });

  it('reveals nothing outside its radius', () => {
    const g = field();
    const tower = g.addBuilding('bonetower', 6, 6, true);
    const outside = shrouded(g, 16, 7);
    const r = g.spellStat('unveil', 'radius');
    expect(cast(g, 'unveil', 16 + Math.ceil(r) + 1, 7)).toBe(true);
    expect(hasStatus(outside, 'unveiled')).toBe(false);
    expect(g.canHit(tower, outside)).toBe(false);
  });

  it('reveals Nyx, the Shadow Queen, who is stealthed even beside a tower', () => {
    const g = field();
    const tower = g.addBuilding('bonetower', 6, 6, true);
    const nyx = hero(g, CHAMPIONS.shadow.kind, 10, 7, 'shadow');
    run(g, 2);
    expect(g.canHit(tower, nyx)).toBe(false);
    expect(nyx.hp).toBe(1e5);
    expect(cast(g, 'unveil', 10, 7)).toBe(true);
    expect(g.canHit(tower, nyx)).toBe(true);
    run(g, 3);
    expect(nyx.hp).toBeLessThan(1e5);
  });

  it('must be cast on open ground', () => {
    const g = field();
    expect(g.castSpell('unveil', g.grid.idx(0, 0))).toBe(false);
    expect(g.messages.at(-1)!.text).toBe(t().problems.groundTarget(t().spells.unveil));
  });
});

describe('Reclaim', () => {
  it('sends every dropped shard within its radius straight home, and leaves the ones beyond it', () => {
    const g = field();
    g.shards.push({ id: 1, x: 18, y: 7, amount: 10, path: [], pathVersion: -1 }, { id: 2, x: 22, y: 9, amount: 15, path: [], pathVersion: -1 }, { id: 3, x: 29, y: 2, amount: 20, path: [], pathVersion: -1 });
    expect(cast(g, 'reclaim', 20, 8)).toBe(true);
    expect(g.shards.map((s) => s.id), 'the far one keeps drifting').toEqual([3]);
    expect(g.stats.shardsRecovered).toBe(2);
    expect(g.shardsAtLarge()).toEqual({ count: 1, amount: 20 });
    expect(g.heart.hp, 'shards coming home cost the Core nothing').toBe(g.heart.maxHp);
  });

  it('stuns a shard carrier and makes it drop the shard, which goes home with the rest', () => {
    const g = field();
    const carrier = hero(g, 'knight', 18, 7);
    carrier.shard = 10;
    const bystander = hero(g, 'squire', 20, 7);
    expect(cast(g, 'reclaim', 20, 7)).toBe(true);
    expect(carrier.shard).toBe(0);
    expect(hasStatus(carrier, 'stun')).toBe(true);
    expect(g.shards, 'reclaimed at once rather than left to drift').toHaveLength(0);
    expect(g.shardsAtLarge().amount).toBe(0);
    expect(hasStatus(bystander, 'stun'), 'a hero carrying nothing is left alone').toBe(false);
  });

  it('stuns a thief and puts its loot straight back into your stores', () => {
    const g = field();
    const gold = g.resources.gold;
    const thief = hero(g, 'thief', 20, 7);
    thief.cargo.gold = 60;
    expect(cast(g, 'reclaim', 22, 7)).toBe(true);
    expect(thief.cargo.gold).toBe(0);
    expect(g.resources.gold).toBe(gold + 60);
    expect(hasStatus(thief, 'stun')).toBe(true);
  });

  it.each<[UnitKind]>([['ram'], ['golem']])('cannot stun a %s, but it still drops its shard', (kind) => {
    const g = field();
    const siege = hero(g, kind, 20, 7);
    siege.shard = 25;
    expect(cast(g, 'reclaim', 20, 7)).toBe(true);
    expect(siege.shard).toBe(0);
    expect(hasStatus(siege, 'stun')).toBe(false);
    expect(g.shardsAtLarge().amount).toBe(0);
  });

  it('leaves carriers outside its radius alone', () => {
    const g = field();
    const carrier = hero(g, 'knight', 20, 7);
    carrier.shard = 10;
    expect(cast(g, 'reclaim', 20 - Math.ceil(g.spellStat('reclaim', 'radius')) - 1, 7)).toBe(true);
    expect(carrier.shard).toBe(10);
    expect(hasStatus(carrier, 'stun')).toBe(false);
  });
});

describe('Unveil and Reclaim in the grimoire', () => {
  it.each<[SpellKind]>([['unveil'], ['reclaim']])('%s is known from the second era only', (kind) => {
    const g = makeGame(FIELD, { heroAI: false, resources: RICH });
    expect(SPELLS[kind].era).toBe(2);
    expect(g.knownSpells()).not.toContain(kind);
    expect(g.slotSpell(1, kind)).toBe(false);
    expect(g.messages.at(-1)!.text).toBe(t().problems.spellUnknown(t().spells[kind]));
    g.techs.add('era2');
    expect(g.knownSpells()).toContain(kind);
    expect(g.slotSpell(1, kind)).toBe(true);
  });

  it('empowered Unveil costs less, cools down sooner, reaches further and lasts longer', () => {
    const g = field();
    expect(g.empowerSpell('unveil')).toBe(true);
    expect(g.empowerSpell('unveil')).toBe(true);
    expect(g.spellLevel.unveil).toBe(3);
    const thief = shrouded(g, 10, 7);
    const mana = g.mana;
    expect(cast(g, 'unveil', 19, 7), 'nine tiles off: beyond level 1, within level 3').toBe(true);
    expect(Math.hypot(thief.x - 19, thief.y - 7)).toBeGreaterThan(SPELLS.unveil.radius![0]);
    expect(mana - g.mana).toBe(10);
    expect(g.spellCooldown.unveil).toBe(15);
    expect(thief.statuses.unveiled?.time).toBe(22);
  });

  it('empowered Reclaim costs less, cools down sooner, reaches further and stuns longer', () => {
    const g = field();
    expect(g.empowerSpell('reclaim')).toBe(true);
    expect(g.empowerSpell('reclaim')).toBe(true);
    const carrier = hero(g, 'knight', 12, 7);
    carrier.shard = 10;
    const mana = g.mana;
    expect(cast(g, 'reclaim', 19, 7), 'seven tiles off: beyond level 1, within level 3').toBe(true);
    expect(Math.hypot(carrier.x - 19, carrier.y - 7)).toBeGreaterThan(SPELLS.reclaim.radius![0]);
    expect(mana - g.mana).toBe(24);
    expect(g.spellCooldown.reclaim).toBe(24);
    expect(carrier.shard).toBe(0);
    expect(carrier.statuses.stun?.time).toBe(2);
  });

  it('lets a slotted Unveil answer the Shadow Queen warning', () => {
    const g = makeGame(['################', '#Hcccccccccccc.#', '#ccccccccccccG.#', '#cccccccccccc..#', '################'], { heroAI: false, resources: RICH });
    const wave = { number: 1, groups: [{ kind: 'squire' as const, count: 1 }], hpMul: 1, champions: ['shadow' as const], modifiers: [] };
    expect(waveWarnings(g, wave)).toContain('stealthUnrevealed');
    g.techs.add('era2');
    expect(waveWarnings(g, wave), 'known is not enough').toContain('stealthUnrevealed');
    expect(g.slotSpell(1, 'unveil')).toBe(true);
    expect(waveWarnings(g, wave)).not.toContain('stealthUnrevealed');
  });
});
