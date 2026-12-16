import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus } from '../src/sim/status';
import type { GameEffect } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const DUNGEON = [
  '######################',
  '#Hcccccccccccccc.G...#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccccccc#',
  '#cccccccccccccccccccc#',
  '######################',
];

const game = () => makeGame(DUNGEON, { resources: RICH });
const quiet = () => makeGame(DUNGEON, { resources: RICH, heroAI: false });
const effects = (g: Game, type: GameEffect['type']) => g.effects.filter((e) => e.type === type);
/** Sends the next wave and kills it on the spot, as a wave the towers wipe out. */
const clearWave = (g: Game, escaped = false) => {
  const next = g.waves!.next;
  g.waves!.callEarly(g);
  run(g, CONFIG.waveSpawnInterval * (next.groups.reduce((s, x) => s + x.count, 0) + next.champions.length + 1));
  const n = g.waves!.sent;
  if (escaped) g.waves!.flaw(n);
  for (const h of g.heroes()) if (h.wave === n) g.damage(h, Infinity);
  run(g, 0.1);
};

describe('a faster opening', () => {
  it('sends the first wave after two and a half minutes', () => {
    expect(CONFIG.waveFirst).toBe(150);
    expect(game().waves!.nextAt).toBe(150);
  });

  it('pays for the seconds skipped when the first wave is called early', () => {
    const g = game();
    run(g, 10);
    expect(g.waves!.callBonus(g)).toBe(Math.floor((CONFIG.waveFirst - 10) * CONFIG.callEarlyGoldPerSecond));
    const gold = g.resources.gold;
    const bonus = g.waves!.callBonus(g);
    g.waves!.callEarly(g);
    expect(g.resources.gold).toBe(gold + bonus);
  });

  it('pays at most a full break for the wait, even in the step a wave is cleared', () => {
    const g = game();
    g.waves!.callEarly(g);
    run(g, CONFIG.waveSpawnInterval * 10);
    for (const h of g.heroes()) h.dead = true;
    expect(g.waves!.resting(g)).toBe(true);
    expect(g.waves!.callBonus(g)).toBeLessThanOrEqual(Math.floor(CONFIG.waveBreak * CONFIG.callEarlyGoldPerSecond * (1 + CONFIG.streakCallShare * g.waves!.streak)));
  });

  it('pays nothing for the wait while a wave still marches, so calls cannot be stacked for gold', () => {
    const g = game();
    g.waves!.callEarly(g);
    expect(g.waves!.resting(g)).toBe(false);
    expect(g.waves!.callBonus(g)).toBe(0);
  });
});

describe('perfect waves', () => {
  it('pay more for every wave of an unbroken streak, and a lost shard breaks it', () => {
    const g = game();
    const before = g.earned.gold;
    clearWave(g);
    expect(g.waves!.streak).toBe(1);
    clearWave(g);
    expect(g.waves!.streak).toBe(2);
    const perfect = effects(g, 'waveCleared').filter((e) => e.type === 'waveCleared' && e.perfect);
    expect(perfect.map((e) => (e.type === 'waveCleared' ? e.perfect!.gold : 0))).toEqual([CONFIG.perfectWaveGold, 2 * CONFIG.perfectWaveGold]);
    expect(g.messages.some((m) => m.text === t().log.perfectWave(2, 2, 2 * CONFIG.perfectWaveGold))).toBe(true);
    expect(g.earned.gold - before).toBeGreaterThanOrEqual(3 * CONFIG.perfectWaveGold);
    clearWave(g, true);
    expect(g.waves!.streak, 'a shard got away').toBe(0);
  });

  it('marks a wave flawed when a shard escapes through the portal', () => {
    const g = game();
    g.waves!.callEarly(g);
    run(g, CONFIG.waveSpawnInterval * 10);
    const hero = g.heroes()[0];
    hero.shard = 5;
    g.escape(hero);
    for (const h of g.heroes()) g.damage(h, Infinity);
    run(g, 0.1);
    expect(g.waves!.streak).toBe(0);
  });

  it('raise what calling a wave early pays', () => {
    const g = game();
    clearWave(g);
    clearWave(g);
    const streak = g.waves!.streak;
    const left = g.waves!.nextAt - g.time;
    expect(g.waves!.callBonus(g)).toBe(Math.floor(left * CONFIG.callEarlyGoldPerSecond * (1 + CONFIG.streakCallShare * streak)));
  });
});

describe('visible moments', () => {
  it('marks the hits that land the combo bonus', () => {
    const g = quiet();
    const a = g.addBuilding('bonetower', 12, 2, true);
    const other = g.addBuilding('bonetower', 12, 6, true);
    const hero = g.spawnUnit('squire', g.grid.idx(20, 2));
    g.hit(a, hero);
    applyStatus(hero, 'slow', 5);
    g.claim(hero, 'slow', other.id);
    g.hit(a, hero);
    expect(effects(g, 'hit').map((e) => (e.type === 'hit' ? !!e.combo : null))).toEqual([false, true]);
  });

  it('throws up a relic where a champion falls, and calls it out', () => {
    const g = quiet();
    const champion = g.spawnUnit('knight', g.grid.idx(20, 4));
    champion.champion = 'aldric';
    g.damage(champion, Infinity);
    expect(effects(g, 'relicDropped')).toHaveLength(1);
    expect(g.messages.some((m) => m.level === 'critical' && m.text.includes(t().relics[g.relicDrops[0].kind].name))).toBe(true);
  });

  it('shows the towers a Disruptor silenced breaking free when it dies, and logs its death like any hero', () => {
    const g = quiet();
    const disruptor = g.spawnUnit('disruptor', g.grid.idx(20, 4));
    g.damage(disruptor, Infinity);
    expect(effects(g, 'jamBroken')).toEqual([{ type: 'jamBroken', x: disruptor.x, y: disruptor.y, radius: UNIT_STATS.disruptor.jam }]);
    expect(g.messages.filter((m) => m.text === t().log.heroSlain(t().units.disruptor.name))).toHaveLength(1);
  });

  it('logs a fallen champion once, not also as a slain hero', () => {
    const g = quiet();
    const champion = g.spawnUnit('knight', g.grid.idx(20, 4));
    champion.champion = 'aldric';
    g.damage(champion, Infinity);
    const slain = t().log.heroSlain('§').split('§');
    expect(g.messages.filter((m) => m.text.startsWith(slain[0]) && m.text.endsWith(slain[1]))).toHaveLength(0);
    expect(g.messages.filter((m) => m.text === t().log.championFallen(t().champions.aldric.name, CONFIG.championBounty))).toHaveLength(1);
  });

  it('does not mark a burn tick as a combo', () => {
    const g = quiet();
    const other = g.addBuilding('bonetower', 12, 6, true);
    const hero = g.spawnUnit('squire', g.grid.idx(20, 2));
    applyStatus(hero, 'slow', 5);
    g.claim(hero, 'slow', other.id);
    g.land(hero, 10, 10, false, 1, 'fire', g.addBuilding('bonetower', 12, 2, true));
    expect(effects(g, 'hit').map((e) => (e.type === 'hit' ? e.combo : null))).toEqual([false]);
  });
});
