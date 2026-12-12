import { describe, expect, it } from 'vitest';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii } from '../src/sim/map';
import { waveBudget, waveFor } from '../src/sim/waves';
import { run, runUntil } from './helpers';

const WORLD = [
  '########################',
  '#Hccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr.G......#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '########################',
];

const world = () => new Game(parseAscii(WORLD), { diglings: 0 });

describe('wave plan', () => {
  it('is fixed in advance and grows with every wave', () => {
    expect(waveFor(4)).toEqual(waveFor(4));
    const size = (n: number) => waveFor(n).groups.reduce((s, g) => s + g.count, 0);
    expect(size(10)).toBeGreaterThan(size(1));
    expect(waveFor(10).hpMul).toBeGreaterThan(waveFor(1).hpMul);
  });

  it('introduces each new hero type as the theme of its own wave', () => {
    expect(waveFor(1).groups.map((g) => g.kind)).toEqual(['squire']);
    expect(waveFor(5).groups[0].kind).toBe('knight');
    expect(waveFor(7).groups[0].kind).toBe('gryphon');
    expect(waveFor(10).groups[0].kind).toBe('ram');
    for (let n = 1; n <= 9; n++) expect(waveFor(n).groups.some((g) => g.kind === 'ram')).toBe(false);
  });

  it('rotates its theme through every unlocked hero but the Squire, so no later wave is a squire flood', () => {
    const themes = new Set<string>();
    for (let n = 11; n <= 30; n++) {
      const theme = waveFor(n).groups[0].kind;
      expect(theme).not.toBe('squire');
      themes.add(theme);
    }
    expect(themes.size).toBe(8);
  });

  it('grows faster once the endless waves begin', () => {
    const last = CONFIG.waveCount;
    expect(waveFor(last + 2).hpMul - waveFor(last + 1).hpMul).toBeGreaterThan(waveFor(last).hpMul - waveFor(last - 1).hpMul);
    expect(waveBudget(last + 1) - waveBudget(last)).toBeGreaterThan(waveBudget(last) - waveBudget(last - 1));
  });
});

describe('wave director', () => {
  it('previews the next wave, then sends exactly that from the start of the raid route', () => {
    const g = world();
    const w = g.waves!;
    const plan = w.next;
    const start = g.raidRoute()[0];
    w.nextAt = 1;
    run(g, 1 + CONFIG.waveSpawnInterval * 10);
    expect(w.sent).toBe(1);
    const raiders = g.heroes().filter((h) => h.stance === 'aggressive');
    for (const group of plan.groups) expect(raiders.filter((h) => h.kind === group.kind).length).toBe(group.count);
    expect(raiders.every((h) => h.maxHp === Math.round(UNIT_STATS[h.kind].hp * plan.hpMul))).toBe(true);
    expect(g.messages.some((m) => m.text.includes('Wave 1'))).toBe(true);
    expect(w.next.number).toBe(2);
    expect(w.nextAt).toBeCloseTo(1 + CONFIG.waveInterval, 0);
    expect(start).toBeDefined();
  });

  it('counts a wave as cleared only once every one of its heroes is gone, and keeps each hero at its own wave strength', () => {
    const g = world();
    const w = g.waves!;
    w.nextAt = 0;
    g.step(0.05);
    w.nextAt = g.time;
    g.step(0.05);
    expect(w.sent).toBe(2);
    run(g, CONFIG.waveSpawnInterval * 40);
    const first = g.heroes().sort((a, b) => a.id - b.id)[0];
    expect(first.maxHp).toBe(Math.round(UNIT_STATS[first.kind].hp * waveFor(1).hpMul));
    expect(w.cleared(g), 'both waves still march').toBe(0);
    for (const h of g.heroes()) if (h !== first) h.dead = true;
    expect(w.cleared(g), 'wave 2 is beaten while a hero of wave 1 lives').toBe(1);
    first.dead = true;
    expect(w.cleared(g)).toBe(2);
  });

  it('marches the wave to the Heart', () => {
    const g = world();
    g.waves!.nextAt = 1;
    expect(runUntil(g, () => g.heart.hp < g.heart.maxHp, 200)).not.toBeNull();
  });
});

describe('victory and endless mode', () => {
  it('wins once the last regular wave is beaten, then offers endless, ever harder waves', () => {
    const g = world();
    const waves = g.waves!;
    waves.sent = CONFIG.waveCount - 1;
    waves.nextAt = 0;
    g.step(0.05);
    expect(waves.sent).toBe(CONFIG.waveCount);
    expect(g.status).toBe('playing');
    for (const h of g.heroes()) h.dead = true;
    runUntil(g, () => g.status !== 'playing', 30);
    for (const h of g.heroes()) h.dead = true;
    runUntil(g, () => g.status !== 'playing', 30);
    expect(g.status).toBe('won');
    expect(g.score()).toBe(CONFIG.waveCount * 100 + g.heart.hp);

    g.continueEndless();
    expect(g.status).toBe('playing');
    expect(waves.nextAt, 'the player gets a breather before the first endless wave').toBeGreaterThanOrEqual(g.time + CONFIG.waveInterval);
    waves.nextAt = g.time;
    g.step(0.05);
    expect(waves.sent).toBe(CONFIG.waveCount + 1);
    expect(waveFor(CONFIG.waveCount + 1).hpMul).toBeGreaterThan(waveFor(CONFIG.waveCount).hpMul);
    for (let k = 0; k < 40; k++) {
      for (const h of g.heroes()) h.dead = true;
      g.step(0.5);
    }
    expect(g.status, 'endless never ends in victory').toBe('playing');
  });

  it('lets the player quit, ending the run with the score reached so far', () => {
    const g = world();
    g.waves!.sent = 3;
    const score = g.score();
    g.abandon();
    expect(g.status).toBe('lost');
    expect(g.abandoned).toBe(true);
    expect(g.score()).toBe(score);
    g.step(1);
    expect(g.time, 'a finished run stands still').toBe(0);
  });

  it('stops sending waves after the last one unless the player continues', () => {
    const g = world();
    g.waves!.sent = CONFIG.waveCount;
    g.waves!.nextAt = 0;
    g.spawnUnit('squire', g.grid.idx(20, 6)).stance = 'aggressive';
    g.step(0.05);
    expect(g.waves!.sent).toBe(CONFIG.waveCount);
  });
});

describe('map seed', () => {
  it('is kept on the game and always builds the same map', () => {
    const a = Game.create(123456);
    expect(a.seed).toBe(123456);
    expect(Array.from(a.grid.tiles)).toEqual(Array.from(Game.create(123456).grid.tiles));
  });
});