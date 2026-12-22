import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { CHAMPION_ORDER, CHAMPIONS, CONFIG, DIFFICULTY, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii, upscale } from '../src/sim/map';
import { restoreGame, serializeGame } from '../src/sim/save';
import { hasStatus, statusStrength } from '../src/sim/status';
import { DIFFICULTIES, type Difficulty, type UnitKind } from '../src/sim/types';
import { heroesSent, ROSTER, waveFor } from '../src/sim/waves';
import { RICH, run, runUntil } from './helpers';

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

const world = () => new Game(upscale(parseAscii(WORLD), 2), { diglings: 0 });

/** A wave's total HP, champions included, each hero's weighed up by its armour against a `waveArmorHit` blow, plus what Shielded absorbs. */
function effectiveHp(n: number, difficulty: Difficulty = 'medium'): number {
  const wave = waveFor(n, difficulty);
  const armor = (wave.modifiers.includes('armored') ? CONFIG.armoredArmor : 0) + (wave.champions.includes('aldric') ? CHAMPIONS.aldric.buff.strength : 0);
  const one = (kind: UnitKind, hpMul: number) =>
    (Math.round(UNIT_STATS[kind].hp * hpMul) * CONFIG.waveArmorHit) / Math.max(CONFIG.waveArmorHit / CONFIG.waveArmorMaxMul, CONFIG.waveArmorHit - UNIT_STATS[kind].armor - armor) + (wave.modifiers.includes('shielded') ? CONFIG.shieldedAbsorb : 0);
  const escort = wave.groups.reduce((s, g) => s + g.count * one(g.kind, wave.hpMul), 0);
  return escort + wave.champions.reduce((s, c) => s + one(CHAMPIONS[c].kind, wave.hpMul * CONFIG.championHpMul), 0);
}

describe('wave plan', () => {
  it('is fixed in advance and grows with every wave', () => {
    expect(waveFor(4)).toEqual(waveFor(4));
    const size = (n: number) => waveFor(n).groups.reduce((s, g) => s + g.count, 0);
    expect(size(10)).toBeGreaterThan(size(1));
    expect(waveFor(10).hpMul).toBeGreaterThan(waveFor(1).hpMul);
  });

  it('introduces each new hero type as the theme of its own wave', () => {
    expect(waveFor(1).groups.map((g) => g.kind)).toEqual(['squire']);
    expect(waveFor(3).groups[0].kind).toBe('archer');
    expect(waveFor(11).groups[0].kind).toBe('knight');
    expect(waveFor(14).groups[0].kind).toBe('gryphon');
    expect(waveFor(17).groups[0].kind).toBe('ram');
    for (let n = 1; n <= 16; n++) expect(waveFor(n).groups.some((g) => g.kind === 'ram')).toBe(false);
  });

  it('never brings a new hero type on a champion wave', () => {
    for (const r of ROSTER) expect(r.from % CONFIG.championEvery, r.kind).not.toBe(0);
  });

  it('rotates its theme through every unlocked hero but the Squire, so no later wave is a squire flood', () => {
    const themes = new Set<string>();
    for (let n = 16; n <= 45; n++) {
      const theme = waveFor(n).groups[0].kind;
      expect(theme).not.toBe('squire');
      themes.add(theme);
    }
    expect(themes.size).toBe(ROSTER.length - 1);
  });

  it('makes every wave harder than the one before, with no end', () => {
    for (let n = 2; n <= 100; n++) {
      expect(effectiveHp(n), `wave ${n}`).toBeGreaterThan(effectiveHp(n - 1));
      expect(waveFor(n).hpMul, `wave ${n}: every hero is tougher too`).toBeGreaterThan(waveFor(n - 1).hpMul);
    }
  });

  it('climbs smoothly past the opening: no wave is more than 40% harder than the one before', () => {
    for (let n = CONFIG.openingEnd; n <= 100; n++) expect(effectiveHp(n) / effectiveHp(n - 1), `wave ${n}`).toBeLessThanOrEqual(1.4);
  });

  it('opens with a lone, weakened Squire, so one Bone Tower holds wave 1, and brings the first champion where the opening ends', () => {
    expect(waveFor(1).groups).toEqual([{ kind: 'squire', count: 1 }]);
    expect(waveFor(1).hpMul).toBeLessThan(0.5);
    for (let n = 1; n < CONFIG.championsFrom; n++) expect(waveFor(n).champions, `wave ${n}`).toEqual([]);
    expect(CONFIG.championsFrom).toBe(CONFIG.openingEnd);
    expect(effectiveHp(CONFIG.championsFrom), 'the first champion wave is no harder than the waves around it').toBeLessThan(effectiveHp(CONFIG.championsFrom + 1));
  });

  it('keeps climbing faster in the long run, so any defence is overrun in the end', () => {
    expect(effectiveHp(60) - effectiveHp(50)).toBeGreaterThan(effectiveHp(50) - effectiveHp(40));
    expect(effectiveHp(100) / effectiveHp(90)).toBeGreaterThan(1.5);
  });

  it('never lets one kind of hero besides the squires make up half a wave', () => {
    for (let n = 2; n <= 40; n++) {
      const heroes = waveFor(n).groups.filter((g) => g.kind !== 'thief');
      const total = heroes.reduce((s, g) => s + g.count, 0);
      for (const g of heroes) if (g.kind !== 'squire') expect(g.count / total, `wave ${n}: ${g.kind}`).toBeLessThan(0.5);
    }
  });

  it('sends more than a handful of heroes with every champion, however thick its armour', () => {
    for (let n = CONFIG.championsFrom; n <= 45; n += CONFIG.championEvery) {
      const escort = waveFor(n).groups.filter((g) => g.kind !== 'thief').reduce((s, g) => s + g.count, 0);
      expect(escort, `wave ${n}`).toBeGreaterThanOrEqual(5);
    }
  });

  it('never sends flyers that could tear out half the Core in the first 30 waves, since early towers barely reach the air', () => {
    for (let n = 1; n <= 30; n++) {
      const flyerBreach = waveFor(n).groups.filter((g) => UNIT_STATS[g.kind].flying).reduce((s, g) => s + g.count * (UNIT_STATS[g.kind].breach ?? 0), 0);
      expect(flyerBreach, `wave ${n}`).toBeLessThan(50);
    }
  });
});

describe('difficulty', () => {
  it('keeps the curve smooth and every wave harder than the last on every level', () => {
    for (const d of DIFFICULTIES)
      for (let n = 2; n <= 80; n++) {
        expect(effectiveHp(n, d), `${d}, wave ${n}`).toBeGreaterThan(effectiveHp(n - 1, d));
        if (n >= CONFIG.openingEnd) expect(effectiveHp(n, d) / effectiveHp(n - 1, d), `${d}, wave ${n}`).toBeLessThanOrEqual(1.4);
      }
  });

  it('brings the same heroes on every level, only with less or more HP', () => {
    for (let n = 1; n <= 80; n++) {
      const medium = waveFor(n);
      for (const d of DIFFICULTIES) {
        const wave = waveFor(n, d);
        expect({ ...wave, hpMul: 0 }, `${d}, wave ${n}`).toEqual({ ...medium, hpMul: 0 });
        expect(wave.hpMul).toBeCloseTo(medium.hpMul * DIFFICULTY[d].heroHp);
      }
    }
  });

  it('makes every wave weaker on Easy and stronger on Hard than on Medium', () => {
    for (let n = 1; n <= 80; n++) {
      expect(effectiveHp(n, 'easy'), `wave ${n}`).toBeLessThan(effectiveHp(n, 'medium'));
      expect(effectiveHp(n, 'hard'), `wave ${n}`).toBeGreaterThan(effectiveHp(n, 'medium'));
    }
  });

  it('scales the resources a run starts with, unless they are given', () => {
    for (const d of DIFFICULTIES) {
      const g = new Game(upscale(parseAscii(WORLD), 2), { diglings: 0, difficulty: d });
      expect(g.resources.gold, d).toBe(Math.round(CONFIG.startResources.gold * DIFFICULTY[d].resources));
    }
    expect(DIFFICULTY.easy.resources).toBeGreaterThan(1);
    expect(DIFFICULTY.hard.resources).toBeLessThan(1);
    expect(new Game(upscale(parseAscii(WORLD), 2), { diglings: 0, difficulty: 'hard', resources: { gold: 999 } }).resources.gold).toBe(999);
  });

  it('gives the Ember Core more HP on Easy and less on Hard, and keeps it through save and load', () => {
    const core = (d: Difficulty) => new Game(upscale(parseAscii(WORLD), 2), { diglings: 0, difficulty: d }).heart;
    expect(core('easy')).toMatchObject({ hp: DIFFICULTY.easy.coreHp, maxHp: DIFFICULTY.easy.coreHp });
    expect(core('medium')).toMatchObject({ hp: 100, maxHp: 100 });
    expect(DIFFICULTY.easy.coreHp).toBeGreaterThan(DIFFICULTY.medium.coreHp);
    expect(core('hard')).toMatchObject({ hp: DIFFICULTY.hard.coreHp, maxHp: DIFFICULTY.hard.coreHp });
    expect(DIFFICULTY.hard.coreHp).toBeLessThan(DIFFICULTY.medium.coreHp);
    const g = new Game(upscale(parseAscii(WORLD), 2), { diglings: 0, difficulty: 'easy' });
    g.heart.hp = 120;
    expect(restoreGame(JSON.parse(JSON.stringify(serializeGame(g)))).heart).toMatchObject({ hp: 120, maxHp: DIFFICULTY.easy.coreHp });
  });

  it('lets heroes come to hit harder more slowly on Easy and sooner on Hard', () => {
    const hit = (d: Difficulty) => {
      const g = new Game(upscale(parseAscii(WORLD), 2), { diglings: 0, difficulty: d });
      g.time = 1200;
      return g.damageOf(g.spawnUnit('squire', g.grid.idx(40, 12)));
    };
    expect(hit('easy')).toBeLessThan(hit('medium'));
    expect(hit('hard')).toBeGreaterThan(hit('medium'));
    expect(hit('medium')).toBe(UNIT_STATS.squire.damage + Math.floor(1200 * CONFIG.heroDamageGrowth));
  });

  it('sends exactly the previewed wave of its own level', () => {
    const g = new Game(upscale(parseAscii(WORLD), 2), { diglings: 0, difficulty: 'hard' });
    const w = g.waves!;
    expect(w.next).toEqual(waveFor(1, 'hard'));
    w.nextAt = 0;
    run(g, CONFIG.waveSpawnInterval * 20);
    const raiders = g.heroes().filter((h) => h.stance === 'aggressive');
    for (const group of waveFor(1, 'hard').groups) expect(raiders.filter((h) => h.kind === group.kind).length).toBe(group.count);
    expect(raiders.every((h) => h.maxHp === Math.round(UNIT_STATS[h.kind].hp * waveFor(1, 'hard').hpMul))).toBe(true);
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
    expect(w.nextAt, 'while the wave marches only the longest wait is set').toBeCloseTo(1 + CONFIG.waveMaxInterval, 0);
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

describe('no last wave', () => {
  it('keeps sending ever harder waves and never ends in victory', () => {
    const g = world();
    const waves = g.waves!;
    waves.sent = 24;
    waves.nextAt = 0;
    runUntil(g, () => {
      for (const h of g.heroes()) h.dead = true;
      return waves.sent >= 30;
    }, 30 * CONFIG.waveMaxInterval);
    expect(waves.sent).toBe(30);
    expect(waves.cleared(g)).toBeGreaterThanOrEqual(29);
    expect(g.status).toBe('playing');
    expect(g.score()).toBe(waves.cleared(g) * 100 + g.heart.hp);
  });

  it('lets the player call any wave early, however far the run has come', () => {
    const g = world();
    g.waves!.sent = 60;
    expect(g.waves!.callEarly(g)).toBe(true);
    expect(g.waves!.sent).toBe(61);
  });

  it('plays on from a save made while waves still had an end, endless or not', () => {
    for (const endless of [false, true]) {
      const g = world();
      g.waves!.sent = 26;
      const data = serializeGame(g);
      (data.root as { $o: Record<string, unknown> }).$o.endless = endless;
      const copy = restoreGame(JSON.parse(JSON.stringify(data)));
      copy.waves!.nextAt = copy.time;
      copy.step(0.05);
      expect(copy.waves!.sent).toBe(27);
      expect(copy.status).toBe('playing');
    }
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
});

describe('map seed', () => {
  it('is kept on the game and always builds the same map', () => {
    const a = Game.create(123456);
    expect(a.seed).toBe(123456);
    expect(Array.from(a.grid.tiles)).toEqual(Array.from(Game.create(123456).grid.tiles));
  });
});
/** Sends the first wave and waits until all of it has come through the portal. */
function launchFirst(g: Game): void {
  const w = g.waves!;
  w.nextAt = 0;
  g.step(0.05);
  run(g, CONFIG.waveSpawnInterval * (waveFor(1).groups.reduce((s, x) => s + x.count, 0) + 2));
}

/** Replaces the marching heroes with one of the same wave that stands still, so it neither dies nor reaches the Core. */
function leaveOneStraggler(g: Game) {
  for (const h of g.heroes()) h.dead = true;
  const straggler = g.spawnUnit('squire', g.grid.idx(40, 12));
  straggler.wave = g.waves!.sent;
  return straggler;
}

describe('wave pacing', () => {
  it('holds the next wave while the current one still lives, then sends it a short break after the last hero escapes', () => {
    const g = world();
    const w = g.waves!;
    launchFirst(g);
    const straggler = leaveOneStraggler(g);
    run(g, 30);
    expect(w.sent, 'a hero of wave 1 still lives').toBe(1);
    g.escape(straggler);
    run(g, CONFIG.waveBreak - 0.2);
    expect(w.sent, 'the break is not over yet').toBe(1);
    run(g, 0.3);
    expect(w.sent).toBe(2);
  });

  it('sends the next wave once the longest wait is up, even if a hero of the current one lives', () => {
    const g = world();
    const w = g.waves!;
    launchFirst(g);
    const launchedAt = g.time - CONFIG.waveSpawnInterval * (waveFor(1).groups.reduce((s, x) => s + x.count, 0) + 2);
    leaveOneStraggler(g);
    runUntil(g, () => w.sent === 2, CONFIG.waveMaxInterval + 5);
    expect(w.sent).toBe(2);
    expect(g.time - launchedAt).toBeCloseTo(CONFIG.waveMaxInterval, 0);
  });

  it('remembers when the wave was sent and when it was cleared, and forgets the clearing with the next wave', () => {
    const g = world();
    const w = g.waves!;
    launchFirst(g);
    expect(w.launchedAt, 'the first wave leaves right away').toBeCloseTo(0, 0);
    expect(w.clearedAt, 'the wave still marches').toBeUndefined();
    const straggler = leaveOneStraggler(g);
    run(g, 10);
    g.escape(straggler);
    g.step(0.05);
    const clearedAt = g.time;
    run(g, 5);
    expect(w.clearedAt, 'the break began when the last hero left').toBeCloseTo(clearedAt, 1);
    runUntil(g, () => w.sent === 2, CONFIG.waveBreak + 5);
    expect(w.launchedAt).toBeCloseTo(g.time, 1);
    expect(w.clearedAt, 'the new wave marches again').toBeUndefined();
  });
});

describe('calling a wave early', () => {
  it('pays for every live hero of the latest wave, and nothing more for calling again straight away', () => {
    const g = world();
    const w = g.waves!;
    launchFirst(g);
    const alive = g.heroes().filter((h) => h.wave === 1).length;
    expect(alive).toBeGreaterThan(0);
    const gold = g.resources.gold;
    expect(w.callBonus(g)).toBe(alive * CONFIG.callEarlyGoldPerHero);
    expect(w.callEarly(g)).toBe(true);
    expect(w.sent).toBe(2);
    expect(g.resources.gold).toBe(gold + alive * CONFIG.callEarlyGoldPerHero);
    expect(w.callBonus(g), 'no hero of wave 2 has come through the portal yet').toBe(0);
    expect(w.callEarly(g)).toBe(true);
    expect(w.sent).toBe(3);
    expect(g.resources.gold).toBe(gold + alive * CONFIG.callEarlyGoldPerHero);
  });

  it('pays for the seconds of the break it skips, and still sends the next one at once', () => {
    const g = world();
    const w = g.waves!;
    launchFirst(g);
    for (const h of g.heroes()) h.dead = true;
    g.step(0.05);
    expect(w.nextAt, 'the break has begun').toBeCloseTo(g.time + CONFIG.waveBreak, 0);
    w.streak = 0;
    const gold = g.resources.gold;
    const bonus = Math.floor((w.nextAt - g.time) * CONFIG.callEarlyGoldPerSecond);
    expect(w.callBonus(g)).toBe(bonus);
    expect(w.callEarly(g)).toBe(true);
    expect(w.sent).toBe(2);
    expect(g.resources.gold).toBe(gold + bonus);
  });
});

describe('champion waves', () => {
  const launch = (n: number) => {
    const g = world();
    const w = g.waves!;
    w.sent = n - 1;
    const plan = w.next;
    w.callEarly(g);
    runUntil(g, () => {
      for (const h of g.heroes()) h.rootTimer = 1;
      return false;
    }, CONFIG.waveSpawnInterval * (plan.groups.reduce((s, x) => s + x.count, 0) + plan.champions.length + 2));
    return { g, plan, heroes: g.heroes().filter((h) => h.stance === 'aggressive') };
  };

  it('counts every hero sent so far, champions included', () => {
    const { heroes } = launch(CONFIG.championsFrom);
    expect(heroesSent(0)).toBe(0);
    expect(heroesSent(CONFIG.championsFrom) - heroesSent(CONFIG.championsFrom - 1), 'the end screen scales heroes slain against this').toBe(heroes.length);
  });

  it('puts named champions into every fifth wave from wave 10, one at first and one more every 25 waves, in rotation', () => {
    expect(waveFor(5).champions).toEqual([]);
    expect([10, 15, 20, 25, 30, 35].map((n) => waveFor(n).champions)).toEqual([['elune'], ['stormcaller'], ['kestrel'], ['warden'], ['aldric', 'beastmaster'], ['shadow', 'elune']]);
    for (let n = 1; n <= 200; n++) {
      const champions = waveFor(n).champions;
      const count = n < CONFIG.championsFrom || n % CONFIG.championEvery ? 0 : Math.min(CHAMPION_ORDER.length, 1 + Math.floor((n - CONFIG.openingShift) / CONFIG.championMoreEvery));
      expect(champions, `wave ${n}`).toHaveLength(count);
      expect(new Set(champions).size, `wave ${n} never brings the same champion twice`).toBe(champions.length);
    }
  });

  it('goes through the champions in turn, starting over after the last', () => {
    const led = Array.from({ length: 100 }, (_, k) => waveFor(k + 1).champions).flat();
    expect(led).toEqual(led.map((_, k) => CHAMPION_ORDER[k % CHAMPION_ORDER.length]));
  });

  it('sends every champion of a wave, each much tougher than its kind, together in the middle of the wave', () => {
    const { plan, heroes } = launch(55);
    expect(plan.champions).toHaveLength(3);
    const champs = heroes.filter((h) => h.champion);
    expect(champs.map((h) => h.champion).sort()).toEqual([...plan.champions].sort());
    for (const c of champs) expect(c.maxHp).toBe(Math.round(UNIT_STATS[CHAMPIONS[c.champion!].kind].hp * plan.hpMul * CONFIG.championHpMul));
    for (const group of plan.groups.filter((g) => g.kind !== 'thief' && g.kind !== 'pillager')) expect(heroes.filter((h) => !h.champion && h.kind === group.kind).length, 'thieves and Pillagers slip off to their prey at once').toBe(group.count);
    const first = Math.min(...heroes.map((h) => h.id));
    const middle = first + Math.floor(plan.groups.reduce((s, x) => s + x.count, 0) / 2);
    expect([...champs].sort((a, b) => a.id - b.id).map((h) => [h.id, h.champion])).toEqual(plan.champions.map((c, k) => [middle + k, c]));
  }, 20000);

  it('spawns the champion on top of the previewed wave, with three times the HP of its kind', () => {
    const { plan, heroes } = launch(CONFIG.championsFrom);
    const champs = heroes.filter((h) => h.champion);
    expect(champs).toHaveLength(1);
    expect(champs[0].champion, 'the first champion is not Sir Aldric, whose armour an early defence can hardly scratch').toBe('elune');
    expect(champs[0].maxHp).toBe(Math.round(UNIT_STATS.priest.hp * plan.hpMul * 3));
    for (const group of plan.groups) expect(heroes.filter((h) => !h.champion && h.kind === group.kind).length).toBe(group.count);
  });

  it('sends the champion out in the middle of its wave, not at its head', () => {
    const { heroes } = launch(CONFIG.championsFrom);
    const order = [...heroes].sort((a, b) => a.id - b.id);
    expect(order.findIndex((h) => h.champion)).toBe(Math.floor((heroes.length - 1) / 2));
  });

  it('Sir Aldric hits buildings twice as hard as a plain knight', () => {
    const g = world();
    const tower = g.addBuilding('storage', 4, 10, true);
    const plain = g.spawnUnit('knight', g.grid.idx(8, 10));
    const aldric = g.spawnUnit('knight', g.grid.idx(8, 12));
    aldric.champion = 'aldric';
    const hp = tower.hp;
    g.hit(plain, tower);
    const once = hp - tower.hp;
    g.hit(aldric, tower);
    expect(hp - tower.hp).toBeCloseTo(once * 3);
  });

  it('Mother Elune fully heals the heroes around her once, when she drops to half health', () => {
    const g = world();
    const elune = g.spawnUnit('priest', g.grid.idx(36, 8));
    elune.champion = 'elune';
    elune.maxHp = elune.hp = 400;
    const squire = g.spawnUnit('squire', g.grid.idx(38, 8));
    squire.hp = 10;
    g.damage(elune, 100);
    expect(squire.hp, 'still above half health').toBe(10);
    g.damage(elune, 150);
    expect(squire.hp).toBe(squire.maxHp);
    expect(elune.hp).toBe(elune.maxHp);
    squire.hp = 10;
    g.damage(elune, 250);
    expect(squire.hp, 'only once per life').toBe(10);
  });

  it('Swift Kestrel speeds up her whole wave, the heroes sent out before her too', () => {
    const { heroes } = launch(20);
    expect(heroes.length).toBeGreaterThan(1);
    expect(heroes.every((h) => statusStrength(h, 'swift') === CHAMPIONS.kestrel.buff.strength)).toBe(true);
  });

  it('hands each wave only the buffs of its own champions', () => {
    const { heroes } = launch(CONFIG.championsFrom);
    expect(heroes.every((h) => hasStatus(h, 'mending') && !hasStatus(h, 'bulwark') && !hasStatus(h, 'swift'))).toBe(true);
  });

  it('pays a big bounty of souls when a champion falls', () => {
    const g = world();
    const aldric = g.spawnUnit('knight', g.grid.idx(36, 8));
    aldric.champion = 'aldric';
    g.damage(aldric, aldric.hp);
    expect(g.resources.souls).toBe(UNIT_STATS.knight.souls + CONFIG.championBounty);
    expect(g.messages.some((m) => m.text.includes(t().champions.aldric.name))).toBe(true);
  });
});

describe('wave modifiers', () => {
  it('begin at wave 15 with one, and add one more every 6 waves, so a 30-wave run sees at most three', () => {
    for (let n = 1; n < CONFIG.modifiersFrom; n++) expect(waveFor(n).modifiers, `wave ${n}`).toEqual([]);
    for (let n = CONFIG.modifiersFrom; n <= 20; n++) expect(waveFor(n).modifiers, `wave ${n}`).toHaveLength(1);
    expect(waveFor(21).modifiers).toHaveLength(2);
    expect(waveFor(26).modifiers).toHaveLength(2);
    expect(waveFor(27).modifiers).toHaveLength(3);
    expect(waveFor(30).modifiers).toHaveLength(3);
  });

  it('are the same every time a wave is asked for', () => {
    for (let n = 1; n <= 60; n++) expect(waveFor(n), `wave ${n}`).toEqual(waveFor(n));
  });

  it('never repeat within a wave, and a lone modifier never comes twice in a row', () => {
    for (let n = CONFIG.modifiersFrom; n <= 60; n++) {
      const mods = waveFor(n).modifiers;
      expect(new Set(mods).size, `wave ${n}`).toBe(mods.length);
      const before = waveFor(n - 1).modifiers;
      if (mods.length === 1 && before.length === 1) expect(mods[0], `waves ${n - 1} and ${n}`).not.toBe(before[0]);
    }
  });

  it('go onto every hero of the wave, its champion too, and are announced when it launches', () => {
    const g = world();
    const w = g.waves!;
    w.sent = 14;
    const plan = w.next;
    expect(plan.champions).toHaveLength(1);
    expect(plan.modifiers).toHaveLength(1);
    w.callEarly(g);
    run(g, CONFIG.waveSpawnInterval * (plan.groups.reduce((s, x) => s + x.count, 0) + 3));
    const heroes = g.heroes().filter((h) => h.wave === 15);
    expect(heroes.some((h) => h.champion)).toBe(true);
    for (const h of heroes) expect(h.modifiers).toEqual(plan.modifiers);
    expect(g.messages.some((m) => m.text.includes(t().modifiers[plan.modifiers[0]].name.toLowerCase()))).toBe(true);
  });
});

describe('the opening', () => {
  /** Builds Bone Towers 2 to 4 tiles off the road near where the tower goal points, sends wave `n` and tells whether it fell without a Core shard getting away. */
  function holds(seed: number, n: number, towers: number): boolean {
    const g = Game.create(seed, { resources: RICH });
    const route = g.raidRoute();
    const goal = route[route.length - 16];
    const offRoad = (x: number, y: number) => Math.min(...route.map((i) => Math.hypot(g.grid.x(i) - x - 0.5, g.grid.y(i) - y - 0.5)));
    const spots: { x: number; y: number }[] = [];
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) spots.push({ x: g.grid.x(goal) + dx, y: g.grid.y(goal) + dy });
    spots.sort((a, b) => Math.hypot(a.x - g.grid.x(goal), a.y - g.grid.y(goal)) - Math.hypot(b.x - g.grid.x(goal), b.y - g.grid.y(goal)));
    let built = 0;
    for (const s of spots) {
      if (built === towers) break;
      if (g.placementProblem('bonetower', s.x, s.y) !== null || offRoad(s.x, s.y) < 2 || offRoad(s.x, s.y) > 4) continue;
      g.addBuilding('bonetower', s.x, s.y, true);
      built++;
    }
    g.waves!.sent = n - 1;
    g.waves!.callEarly(g);
    return runUntil(g, () => g.waves!.cleared(g) === n, CONFIG.waveMaxInterval - 5) !== null && g.stats.escapes.length === 0;
  }

  it('is held by one Bone Tower beside the road on wave 1 and by two on wave 2, on every map', () => {
    for (let seed = 1; seed <= 6; seed++) {
      expect(holds(seed, 1, 1), `map ${seed}, wave 1, one tower`).toBe(true);
      expect(holds(seed, 2, 2), `map ${seed}, wave 2, two towers`).toBe(true);
    }
  }, 60000);
});
