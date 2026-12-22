import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus, ignite } from '../src/sim/status';
import type { UnitKind } from '../src/sim/types';
import { ROSTER, waveFor } from '../src/sim/waves';
import { shotSteps } from '../src/ui/codex';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '##############',
  '#Hcccccccccc.#',
  '#ccccccccccc.#',
  '#ccccccccccc.#',
  '##############',
];

const game = () => makeGame(MAP, { resources: RICH, heroAI: false });
const hero = (g: Game, kind: UnitKind, x = 18, y = 4) => {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.rootTimer = 99;
  return u;
};

describe('Wraith', () => {
  it('lets physical hits pass through, but not magic, fire or poison', () => {
    const g = game();
    const wraith = hero(g, 'wraith');
    expect(g.mitigate(wraith, 50, false)).toBe(0);
    expect(g.mitigate(wraith, 50, true)).toBe(50);
    const bone = g.addBuilding('bonetower', 12, 4, true);
    const hex = g.addBuilding('hextower', 12, 8, true);
    expect(g.canHit(bone, wraith), 'a Bone Tower does not waste shots on it').toBe(false);
    expect(g.canHit(hex, wraith)).toBe(true);
  });

  it('burns', () => {
    const g = game();
    const wraith = hero(g, 'wraith');
    ignite(wraith);
    run(g, 1.1);
    expect(wraith.hp).toBeLessThan(wraith.maxHp);
  });

  it('is not hurt by a Spike Trap', () => {
    const g = game();
    const wraith = hero(g, 'wraith', 14, 4);
    const squire = hero(g, 'squire', 16, 4);
    const spikes = g.addBuilding('spikes', 14, 4, true);
    g.addBuilding('spikes', 16, 4, true);
    run(g, 0.5);
    expect(squire.hp, 'the trap works').toBeLessThan(squire.maxHp);
    expect(wraith.hp).toBe(wraith.maxHp);
    expect(spikes.revealed, 'it does not go off for nothing, so the heroes behind still meet it armed').toBeFalsy();
  });
});

describe('Pitfall', () => {
  it('lets a Wraith drift over it, however tough the Wraith', () => {
    const g = game();
    const wraith = hero(g, 'wraith', 14, 4);
    wraith.maxHp = wraith.hp = 1000;
    const pit = g.addBuilding('pitfall', 14, 4, true);
    run(g, 0.5);
    expect(wraith.hp).toBe(wraith.maxHp);
    expect(pit.sprung).toBeFalsy();
  });
});

describe('Spellbreaker', () => {
  it('shrugs off magic but not physical hits', () => {
    const g = game();
    const breaker = hero(g, 'spellbreaker');
    expect(g.mitigate(breaker, 50, true)).toBe(0);
    expect(g.mitigate(breaker, 50, false)).toBe(50 - UNIT_STATS.spellbreaker.armor);
    const hex = g.addBuilding('hextower', 12, 4, true);
    const bone = g.addBuilding('bonetower', 12, 8, true);
    expect(g.canHit(hex, breaker)).toBe(false);
    expect(g.canHit(bone, breaker)).toBe(true);
    const warlock = g.spawnUnit('warlock', g.grid.idx(10, 6));
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(10, 6));
    expect(g.canHit(warlock, breaker), 'a Warlock leaves it alone').toBe(false);
    expect(g.canHit(gnasher, breaker)).toBe(true);
  });
});

describe('loose order', () => {
  it('halves what Archers and Scouts take from area attacks, but not from single shots', () => {
    const g = game();
    const archer = hero(g, 'archer');
    const priest = hero(g, 'priest', 20, 4);
    expect([UNIT_STATS.archer.armor, UNIT_STATS.priest.armor]).toEqual([0, 0]);
    const mortar = g.addBuilding('mortar', 8, 2, true);
    const bone = g.addBuilding('bonetower', 12, 4, true);
    expect(g.towerDamage(mortar, true, archer)).toBeCloseTo(g.towerDamage(mortar, true, priest) * (1 - UNIT_STATS.archer.skirmish!));
    expect(g.towerDamage(bone, true, archer)).toBeCloseTo(g.towerDamage(bone, true, priest));
    expect(UNIT_STATS.scout.skirmish).toBe(UNIT_STATS.archer.skirmish);
  });
});

describe('Disruptor', () => {
  it('keeps every tower within its reach from firing while it lives', () => {
    const g = game();
    const near = g.addBuilding('bonetower', 12, 4, true);
    const far = g.addBuilding('bonetower', 8, 2, true);
    const disruptor = hero(g, 'disruptor', 15, 4);
    hero(g, 'squire', 11, 6);
    expect(g.distanceTo(disruptor, near)).toBeLessThanOrEqual(UNIT_STATS.disruptor.jam!);
    expect(g.distanceTo(disruptor, far)).toBeGreaterThan(UNIT_STATS.disruptor.jam!);
    expect(g.jammed(near)).toBe(true);
    expect(g.jammed(far)).toBe(false);
    updateTower(g, near, 0.05);
    expect(near.cooldown, 'the jammed tower holds its fire').toBe(0);
    updateTower(g, far, 0.05);
    expect(far.cooldown, 'the tower out of its reach fires').toBeGreaterThan(0);
    g.damage(disruptor, Infinity);
    expect(g.jammed(near)).toBe(false);
  });
});

describe('Berserker', () => {
  it('heals fast unless it is burning or poisoned', () => {
    const g = game();
    const berserker = hero(g, 'berserker', 24, 4);
    berserker.stance = 'guard';
    berserker.anchor = g.grid.idx(24, 4);
    berserker.hp = berserker.maxHp / 2;
    run(g, 1);
    expect(berserker.hp).toBeCloseTo(berserker.maxHp * (0.5 + UNIT_STATS.berserker.regen!), 0);
    const poisoned = berserker.hp;
    applyStatus(berserker, 'poison', 5);
    run(g, 1);
    expect(berserker.hp, 'poison stops it').toBeLessThanOrEqual(poisoned);
  });
});

describe('waves of mixed heroes', () => {
  it('brings a second theme from wave 13 on, a debut beside the first or its counterpart', () => {
    for (let n = 1; n < CONFIG.secondThemeFrom; n++) expect(waveFor(n).groups.filter((g) => g.kind !== 'squire' && g.kind !== 'archer').length, `wave ${n}`).toBeLessThanOrEqual(1);
    expect(waveFor(14).groups.slice(0, 2).map((g) => g.kind)).toEqual(['gryphon', 'wraith']);
    expect(waveFor(16).groups.slice(0, 2).map((g) => g.kind)).toEqual(['paladin', 'spellbreaker']);
    for (let n = CONFIG.secondThemeFrom; n <= 30; n++) {
      if (n % CONFIG.championEvery === 0) continue;
      const groups = waveFor(n).groups;
      const special = groups.map((g) => g.kind).filter((k) => !['squire', 'archer', 'thief', 'pillager'].includes(k));
      expect(special.length + (groups[0].kind === 'archer' ? 1 : 0), `wave ${n}: ${special}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('leaves squires short of half of a wave once there is a second theme', () => {
    for (let n = CONFIG.secondThemeFrom; n <= 30; n++) {
      const groups = waveFor(n).groups;
      const hp = (kinds: (k: UnitKind) => boolean) => groups.filter((g) => kinds(g.kind)).reduce((s, g) => s + g.count * UNIT_STATS[g.kind].hp, 0);
      expect(hp((k) => k === 'squire') / hp(() => true), `wave ${n}`).toBeLessThan(0.5);
    }
  });

  it('debuts the new kinds spread from wave 14 to 24, on waves that never bring a champion', () => {
    for (const kind of ['spellbreaker', 'berserker', 'wraith', 'disruptor', 'burrower'] as UnitKind[]) {
      const from = ROSTER.find((r) => r.kind === kind)!.from;
      expect(from, kind).toBeGreaterThanOrEqual(14);
      expect(from, kind).toBeLessThanOrEqual(24);
      expect(from % CONFIG.championEvery, kind).not.toBe(0);
    }
  });
});

describe('codex damage steps', () => {
  it('counts no shots for a tower whose hits pass through the hero', () => {
    const steps = shotSteps('magma', 'wraith');
    expect(steps.at(-2)!.manned).toBe('—');
    expect(steps.at(-1)!.manned).toBe('—');
    expect(shotSteps('magma', 'squire').at(-2)!.manned).not.toBe('—');
  });
});
