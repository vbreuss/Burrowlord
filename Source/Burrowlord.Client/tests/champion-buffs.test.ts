import { describe, expect, it } from 'vitest';
import { moveAlongPath } from '../src/sim/ai';
import { CHAMPIONS, CONFIG, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { hasStatus } from '../src/sim/status';
import type { ChampionBuff, ChampionId, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const OPEN = [
  '################',
  '#Hcccccccccccc.#',
  '#cccccccccccc..#',
  '#cccccccccccc..#',
  '#cccccccccccc..#',
  '################',
];

const game = () => makeGame(OPEN, { resources: RICH, heroAI: false });

/** Brings a hero of `wave` onto the map the way the wave director does. */
const join = (g: Game, kind: UnitKind, x: number, wave = 5, champion?: ChampionId): Unit => {
  const u = g.spawnUnit(kind, g.grid.idx(x, 4));
  u.wave = wave;
  u.champion = champion;
  g.joinWave(u);
  return u;
};

const champion = (g: Game, id: ChampionId, x = 20, wave = 5): Unit => join(g, CHAMPIONS[id].kind, x, wave, id);

const kill = (g: Game, u: Unit) => g.damage(u, u.hp * 10);

/** Tiles the unit covers in one second along an open row. */
const walk = (g: Game, u: Unit) => {
  u.x = 8;
  u.y = 2;
  u.path = [9, 10, 11, 12, 13, 14, 15, 16].map((x) => g.grid.idx(x, 2));
  moveAlongPath(g, u, 1);
  return u.x - 8;
};

const buffs = (u: Unit) => (['bulwark', 'mending', 'swift'] as ChampionBuff[]).filter((b) => hasStatus(u, b));

describe('champion wave buffs', () => {
  it('Sir Aldric gives every hero of his wave +3 armour while he lives, wherever they are', () => {
    const g = game();
    const before = join(g, 'squire', 4);
    const aldric = champion(g, 'aldric');
    const after = join(g, 'archer', 28);
    const stranger = join(g, 'squire', 6, 4);
    expect(g.armorOf(before), 'a hero sent out before him').toBe(UNIT_STATS.squire.armor + 3);
    expect(g.armorOf(after), 'a hero sent out after him').toBe(UNIT_STATS.archer.armor + 3);
    expect(g.armorOf(aldric)).toBe(UNIT_STATS.knight.armor + 3);
    expect(g.armorOf(stranger), 'another wave').toBe(UNIT_STATS.squire.armor);
    kill(g, aldric);
    expect(g.armorOf(before), 'gone the moment he falls').toBe(UNIT_STATS.squire.armor);
    expect(g.armorOf(after)).toBe(UNIT_STATS.archer.armor);
    expect(g.effects).toContainEqual({ type: 'buffBroken', champion: 'aldric', x: aldric.x, y: aldric.y });
  });

  it('Mother Elune makes every hero of her wave regenerate 1.5 % of its max HP a second while she lives', () => {
    const g = game();
    const elune = champion(g, 'elune');
    elune.rootTimer = elune.cooldown = 99;
    const squire = join(g, 'squire', 4);
    const stranger = join(g, 'squire', 6, 4);
    squire.hp = stranger.hp = squire.maxHp / 2;
    run(g, 1);
    expect(squire.hp).toBeCloseTo(squire.maxHp * (0.5 + 0.015));
    expect(stranger.hp, 'another wave').toBe(stranger.maxHp / 2);
    kill(g, elune);
    const hp = squire.hp;
    run(g, 1);
    expect(squire.hp, 'no more regeneration once she has fallen').toBe(hp);
  });

  it('Swift Kestrel makes her wave 40 % faster only while she lives', () => {
    const g = game();
    const plain = join(g, 'squire', 6, 4);
    const kestrel = champion(g, 'kestrel');
    const squire = join(g, 'squire', 4);
    expect(walk(g, squire)).toBeCloseTo(walk(g, plain) * 1.4);
    kill(g, kestrel);
    run(g, CONFIG.shakenTime + 0.1);
    expect(walk(g, squire), 'her speed does not outlive her').toBeCloseTo(walk(g, plain));
  });

  it('Shakes the wave of a fallen champion: 20 % slower for 5 s', () => {
    const g = game();
    const plain = join(g, 'squire', 6, 4);
    const aldric = champion(g, 'aldric');
    const squire = join(g, 'squire', 4);
    expect(walk(g, squire), 'not Shaken while he lives').toBeCloseTo(walk(g, plain));
    kill(g, aldric);
    expect(hasStatus(plain, 'shaken'), 'another wave keeps its nerve').toBe(false);
    expect(walk(g, squire)).toBeCloseTo(walk(g, plain) * 0.8);
    run(g, CONFIG.shakenTime - 0.2);
    expect(walk(g, squire)).toBeCloseTo(walk(g, plain) * 0.8);
    run(g, 0.3);
    expect(walk(g, squire), 'the shock has worn off').toBeCloseTo(walk(g, plain));
  });

  it('stacks all three buffs in the finale and takes each away with its own champion', () => {
    const g = game();
    const wave = CONFIG.waveCount;
    const aldric = champion(g, 'aldric', 20, wave);
    const elune = champion(g, 'elune', 22, wave);
    const kestrel = champion(g, 'kestrel', 24, wave);
    const squire = join(g, 'squire', 4, wave);
    expect(buffs(squire)).toEqual(['bulwark', 'mending', 'swift']);
    expect(buffs(aldric), 'the champions buff each other too').toEqual(['bulwark', 'mending', 'swift']);
    kill(g, elune);
    expect(buffs(squire)).toEqual(['bulwark', 'swift']);
    expect(buffs(kestrel)).toEqual(['bulwark', 'swift']);
    kill(g, kestrel);
    expect(buffs(squire)).toEqual(['bulwark']);
    kill(g, aldric);
    expect(buffs(squire)).toEqual([]);
    expect(g.effects.filter((e) => e.type === 'buffBroken').map((e) => e.type === 'buffBroken' && e.champion)).toEqual(['elune', 'kestrel', 'aldric']);
  });

  it('ends the buff of a champion that escapes with its loot, without Shaking the wave', () => {
    const g = game();
    const aldric = champion(g, 'aldric');
    const squire = join(g, 'squire', 4);
    g.escape(aldric);
    expect(g.armorOf(squire)).toBe(UNIT_STATS.squire.armor);
    expect(hasStatus(squire, 'shaken')).toBe(false);
  });

  it('keeps the bounty and the relic drop', () => {
    const g = game();
    const aldric = champion(g, 'aldric');
    kill(g, aldric);
    expect(g.resources.souls).toBe(RICH.souls + UNIT_STATS.knight.souls + CONFIG.championBounty);
    expect(g.relicDrops).toHaveLength(1);
  });
});
