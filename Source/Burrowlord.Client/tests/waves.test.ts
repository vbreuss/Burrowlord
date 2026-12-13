import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { CHAMPION_ORDER, CHAMPIONS, CONFIG, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii, upscale } from '../src/sim/map';
import { hasStatus, statusStrength } from '../src/sim/status';
import { heroesSent, ROSTER, waveBudget, waveFor } from '../src/sim/waves';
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

const world = () => new Game(upscale(parseAscii(WORLD), 2), { diglings: 0 });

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
    expect(themes.size).toBe(ROSTER.length - 1);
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

describe('victory and endless mode', () => {
  it('wins once the last regular wave is beaten, then offers endless, ever harder waves', () => {
    const g = world();
    const waves = g.waves!;
    waves.sent = CONFIG.waveCount - 1;
    waves.nextAt = 0;
    g.step(0.05);
    expect(waves.sent).toBe(CONFIG.waveCount);
    expect(g.status).toBe('playing');
    runUntil(g, () => {
      for (const h of g.heroes()) h.dead = true;
      return g.status !== 'playing';
    }, 60);
    expect(g.status, 'every hero of the finale is slain as it comes through the portal').toBe('won');
    expect(g.score()).toBe(CONFIG.waveCount * 100 + g.heart.hp);

    g.continueEndless();
    expect(g.status).toBe('playing');
    expect(waves.nextAt, 'the player gets a breather before the first endless wave').toBeGreaterThanOrEqual(g.time + CONFIG.waveBreak);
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
    g.spawnUnit('squire', g.grid.idx(40, 12)).stance = 'aggressive';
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

  it('pays nothing during the break between waves but still sends the next one at once', () => {
    const g = world();
    const w = g.waves!;
    launchFirst(g);
    for (const h of g.heroes()) h.dead = true;
    g.step(0.05);
    expect(w.nextAt, 'the break has begun').toBeCloseTo(g.time + CONFIG.waveBreak, 0);
    const gold = g.resources.gold;
    expect(w.callBonus(g)).toBe(0);
    expect(w.callEarly(g)).toBe(true);
    expect(w.sent).toBe(2);
    expect(g.resources.gold).toBe(gold);
  });

  it('cannot call past the last regular wave', () => {
    const g = world();
    g.waves!.sent = CONFIG.waveCount;
    expect(g.waves!.callEarly(g)).toBe(false);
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
    const { heroes } = launch(5);
    expect(heroesSent(0)).toBe(0);
    expect(heroesSent(5) - heroesSent(4), 'the end screen scales heroes slain against this').toBe(heroes.length);
  });

  it('puts named champions into every fifth wave, one at first and two from wave 10, in rotation', () => {
    expect(waveFor(4).champions).toEqual([]);
    expect([5, 10, 15, 20].map((n) => waveFor(n).champions)).toEqual([['aldric'], ['elune', 'stormcaller'], ['kestrel', 'warden'], ['beastmaster', 'shadow']]);
  });

  it('lets every champion lead a wave before the finale', () => {
    const before = Array.from({ length: CONFIG.waveCount - 1 }, (_, k) => waveFor(k + 1).champions).flat();
    expect([...before].sort(), 'each of them exactly once').toEqual([...CHAMPION_ORDER].sort());
  });

  it('goes on through the rotation one at a time in the endless waves, starting over after the last champion', () => {
    const endless = [30, 35, 40, 45, 50, 55, 60, 65].map((n) => waveFor(n).champions);
    expect(endless).toEqual([...CHAMPION_ORDER, CHAMPION_ORDER[0]].map((c) => [c]));
  });

  it('makes the last regular wave a fixed finale led by all three champions, escorted by one of every hero even past its budget', () => {
    const finale = waveFor(CONFIG.waveCount);
    expect(finale.finale).toBe(true);
    expect([...finale.champions].sort()).toEqual(['aldric', 'elune', 'kestrel']);
    const oneOfEach = ROSTER.reduce((s, r) => s + r.cost, 0) + finale.champions.length * CONFIG.championBudgetCost;
    expect(oneOfEach, 'the roster has outgrown the finale budget').toBeGreaterThan(waveBudget(CONFIG.waveCount));
    expect(finale.groups.map((g) => g.kind).sort(), 'every hero unlocked by then comes').toEqual(ROSTER.map((r) => r.kind).sort());
    expect(finale.groups.every((g) => g.count === 1), 'nothing past one of each is added, and no count goes below one').toBe(true);
    expect(waveFor(CONFIG.waveCount - 1).finale).toBeFalsy();
  });

  it('splits whatever budget is left after one of each evenly across the finale escort, the change going to squires', () => {
    const roster = ROSTER.splice(0);
    try {
      ROSTER.push({ kind: 'squire', cost: 1, from: 1 }, { kind: 'knight', cost: 3, from: 1 });
      const finale = waveFor(CONFIG.waveCount);
      const rest = waveBudget(CONFIG.waveCount) - finale.champions.length * CONFIG.championBudgetCost - 4;
      const knights = 1 + Math.floor(rest / 2 / 3);
      expect(finale.groups).toEqual([
        { kind: 'knight', count: knights },
        { kind: 'squire', count: 1 + Math.floor(rest - (knights - 1) * 3) },
      ]);
    } finally {
      ROSTER.splice(0, ROSTER.length, ...roster);
    }
  });

  it('keeps the plain rotation, at most one champion a wave, once the endless waves begin', () => {
    for (let n = CONFIG.waveCount + 1; n <= CONFIG.waveCount + 30; n++) {
      const wave = waveFor(n);
      expect(wave.finale).toBeFalsy();
      expect(wave.champions.length).toBeLessThanOrEqual(1);
      expect(wave.champions.length).toBe(n % CONFIG.championEvery === 0 ? 1 : 0);
    }
  });

  it('sends all three champions of the finale, each much tougher than its kind', () => {
    const { plan, heroes } = launch(CONFIG.waveCount);
    const champs = heroes.filter((h) => h.champion);
    expect(champs.map((h) => h.champion).sort()).toEqual(['aldric', 'elune', 'kestrel']);
    for (const c of champs) expect(c.maxHp).toBe(Math.round(UNIT_STATS[CHAMPIONS[c.champion!].kind].hp * plan.hpMul * CONFIG.championHpMul));
    for (const group of plan.groups) expect(heroes.filter((h) => !h.champion && h.kind === group.kind).length).toBe(group.count);
  });

  it('spawns the champion on top of the previewed wave, with three times the HP of its kind', () => {
    const { plan, heroes } = launch(5);
    const champs = heroes.filter((h) => h.champion);
    expect(champs).toHaveLength(1);
    expect(champs[0].kind).toBe(CHAMPIONS.aldric.kind);
    expect(champs[0].maxHp, 'the wave buff makes up for the old ×4').toBe(Math.round(UNIT_STATS.knight.hp * plan.hpMul * 3));
    for (const group of plan.groups) expect(heroes.filter((h) => !h.champion && h.kind === group.kind).length).toBe(group.count);
  });

  it('sends the champion out in the middle of its wave, not at its head', () => {
    const { heroes } = launch(5);
    const order = [...heroes].sort((a, b) => a.id - b.id);
    expect(order.findIndex((h) => h.champion)).toBe(Math.floor((heroes.length - 1) / 2));
  });

  it('sends the three champions of the finale together in the middle of their wave', () => {
    const { heroes } = launch(CONFIG.waveCount);
    const order = [...heroes].sort((a, b) => a.id - b.id);
    const escort = heroes.length - 3;
    expect(order.slice(Math.floor(escort / 2), Math.floor(escort / 2) + 3).map((h) => h.champion)).toEqual(['aldric', 'elune', 'kestrel']);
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
    const { heroes } = launch(15);
    expect(heroes.length).toBeGreaterThan(1);
    expect(heroes.every((h) => statusStrength(h, 'swift') === CHAMPIONS.kestrel.buff.strength)).toBe(true);
  });

  it('hands each wave only the buffs of its own champions', () => {
    const { heroes } = launch(5);
    expect(heroes.every((h) => hasStatus(h, 'bulwark') && !hasStatus(h, 'mending') && !hasStatus(h, 'swift'))).toBe(true);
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
  it('begin at wave 12 with one, and add one more every five endless waves', () => {
    for (let n = 1; n < CONFIG.modifiersFrom; n++) expect(waveFor(n).modifiers, `wave ${n}`).toEqual([]);
    for (let n = CONFIG.modifiersFrom; n <= CONFIG.waveCount; n++) expect(waveFor(n).modifiers, `wave ${n}`).toHaveLength(1);
    expect(waveFor(29).modifiers).toHaveLength(1);
    expect(waveFor(30).modifiers).toHaveLength(2);
    expect(waveFor(35).modifiers).toHaveLength(3);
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
    expect(plan.champions).toHaveLength(2);
    expect(plan.modifiers).toHaveLength(1);
    w.callEarly(g);
    run(g, CONFIG.waveSpawnInterval * (plan.groups.reduce((s, x) => s + x.count, 0) + 3));
    const heroes = g.heroes().filter((h) => h.wave === 15);
    expect(heroes.some((h) => h.champion)).toBe(true);
    for (const h of heroes) expect(h.modifiers).toEqual(plan.modifiers);
    expect(g.messages.some((m) => m.text.includes(t().modifiers[plan.modifiers[0]].name.toLowerCase()))).toBe(true);
  });
});
