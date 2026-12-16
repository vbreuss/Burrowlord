import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, UNIT_STATS } from '../src/sim/config';
import { heroTraits, towerCounters, unhurtKinds, warningText, waveWarnings } from '../src/sim/counters';
import { Game } from '../src/sim/game';
import { parseAscii, upscale } from '../src/sim/map';
import type { Building, ChampionId, UnitKind, WaveModifier } from '../src/sim/types';
import type { Wave } from '../src/sim/waves';
import { makeGame, RICH } from './helpers';

describe('hero traits', () => {
  it.each<[UnitKind, string[]]>([
    ['squire', ['armored']],
    ['archer', ['skirmisher']],
    ['priest', ['healer']],
    ['dwarf', ['armored', 'tunneller']],
    ['paladin', ['armored', 'warded']],
    ['knight', ['armored']],
    ['scout', ['fast', 'skirmisher']],
    ['gryphon', ['armored', 'flying']],
    ['ram', ['armored', 'siege']],
    ['thief', ['fast', 'thief']],
    ['wraith', ['ethereal']],
    ['spellbreaker', ['armored', 'spellproof']],
    ['disruptor', ['armored', 'jammer']],
    ['berserker', ['armored', 'regenerating']],
  ])('reads %s from its stats', (kind, traits) => {
    expect(heroTraits(kind)).toEqual(traits);
  });

  it('follows the stats rather than a fixed list', () => {
    const archer = UNIT_STATS.archer;
    const before = { ...archer };
    Object.assign(archer, { armor: 2, ward: 0.2, speed: CONFIG.fastSpeed + 1, digMul: 0.5 });
    try {
      expect(heroTraits('archer')).toEqual(['armored', 'warded', 'fast', 'tunneller', 'skirmisher']);
    } finally {
      Object.assign(archer, before);
      delete archer.ward;
      delete archer.digMul;
    }
  });
});

describe('tower counters', () => {
  it('derives strengths, weaknesses and blind spots from the attack', () => {
    expect(towerCounters(BUILDINGS.hextower.attack!)).toEqual({ strong: ['armored'], weak: ['warded'], cantHit: ['flying', 'spellproof'] });
    expect(towerCounters(BUILDINGS.bonetower.attack!)).toEqual({ strong: [], weak: [], cantHit: ['ethereal'] });
    expect(towerCounters(BUILDINGS.mortar.attack!), 'it outranges a Disruptor, and loose order blunts its shells').toEqual({ strong: ['jammer', 'groups'], weak: ['skirmisher'], cantHit: ['flying', 'ethereal'] });
    expect(towerCounters(BUILDINGS.magma.attack!).strong, 'fire stops regeneration, and its burn gets through to the ethereal').toEqual(['regenerating', 'jammer', 'groups']);
    expect(towerCounters(BUILDINGS.magma.attack!).cantHit).toEqual(['flying']);
    expect(towerCounters({ ...BUILDINGS.totem.attack!, silence: true }).strong, 'fear turns a whole column and costs fast heroes the most ground').toEqual(['groups', 'fast', 'healer']);
    expect(towerCounters({ ...BUILDINGS.hextower.attack!, ...BUILDINGS.hextower.branches![0].attack }).strong, 'the Curse Spire marks instead of slowing').toEqual(['armored']);
    expect(towerCounters({ ...BUILDINGS.prism.attack!, chain: 0 }).strong, 'a branch that drops the chain no longer counters groups').toEqual(['jammer', 'armored']);
  });

  it('follows the tower as it stands, relic included', () => {
    const g = makeGame(['#####', '#Hcc#', '#ccc#', '#####'], { resources: RICH, heroAI: false });
    const hex = g.addBuilding('hextower', 4, 2, true);
    expect(towerCounters(g.towerAttack(hex)!).cantHit).toEqual(['flying', 'spellproof']);
    hex.relic = 'skyhook';
    expect(towerCounters(g.towerAttack(hex)!).cantHit).toEqual(['spellproof']);
  });
});

describe('champion and flyers target modes', () => {
  function duel(mode: Building['target'], nearKind: UnitKind, farKind: UnitKind) {
    const g = makeGame(['############', '#Hccccccccc#', '#cccccccccc#', '#cccccccccc#', '############'], { resources: RICH, heroAI: false });
    const tower = g.addBuilding('bonetower', 8, 4, true);
    tower.target = mode;
    const near = g.spawnUnit(nearKind, g.grid.idx(11, 4));
    const far = g.spawnUnit(farKind, g.grid.idx(15, 4));
    const fire = () => {
      tower.cooldown = 0;
      updateTower(g, tower, 0);
    };
    return { near, far, fire };
  }

  it('shoots a champion before a hero with more hp left', () => {
    const { near, far, fire } = duel('champion', 'squire', 'squire');
    far.champion = 'aldric';
    far.hp = 50;
    fire();
    expect(far.hp).toBeLessThan(50);
    expect(near.hp).toBe(near.maxHp);
  });

  it('falls back to the strongest hero when no champion is in range', () => {
    const { near, far, fire } = duel('champion', 'squire', 'squire');
    near.hp = 50;
    fire();
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(near.hp).toBe(50);
  });

  it('shoots a flyer before a closer hero on foot', () => {
    const { near, far, fire } = duel('flyers', 'squire', 'gryphon');
    fire();
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(near.hp).toBe(near.maxHp);
  });

  it('falls back to the nearest hero when no flyer is in range', () => {
    const { near, far, fire } = duel('flyers', 'squire', 'squire');
    far.hp = 10;
    fire();
    expect(near.hp).toBeLessThan(near.maxHp);
    expect(far.hp).toBe(10);
  });
});

describe('wave warnings', () => {
  /** The road runs along the top rows from the portal to the Heart; the bottom rows lie far from it. */
  const WORLD = [
    '########################',
    '#Hccccrrrrrrrrr........#',
    '#cccccrrrrrrrrr.G......#',
    '#cccccrrrrrrrrr........#',
    '#cccccrrrrrrrrr........#',
    '#cccccrrrrrrrrr........#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '#rrrrrrrrrrrrrrrrrrrrrr#',
    '########################',
  ];
  const world = () => new Game(upscale(parseAscii(WORLD), 2), { diglings: 0, resources: RICH, heroAI: false });
  const wave = (kinds: UnitKind[], modifiers: WaveModifier[] = [], champions: ChampionId[] = []): Wave => ({ number: 1, groups: kinds.map((kind) => ({ kind, count: 1 })), hpMul: 1, champions, modifiers });
  const onRoad = (g: Game, k: number) => {
    const i = g.raidRoute()[k];
    return { x: g.grid.x(i), y: g.grid.y(i) };
  };
  const gap = (g: Game, b: Building) => Math.min(...g.raidRoute().map((i) => g.distanceTo({ x: g.grid.x(i), y: g.grid.y(i) }, b)));

  it('warns of flyers when no anti-air tower reaches the road', () => {
    const g = world();
    expect(waveWarnings(g, wave(['gryphon']))).toEqual(['flyersUnguarded']);
    expect(waveWarnings(g, wave(['squire'])), 'no flyers, nothing to cover').toEqual(['unhurt']);
    const hex = g.addBuilding('hextower', 20, 8, true);
    expect(gap(g, hex)).toBeLessThanOrEqual(g.towerRange(hex));
    expect(waveWarnings(g, wave(['gryphon'])), 'a hex on the road cannot hit flyers').toEqual(['flyersUnguarded']);
    const far = g.addBuilding('bonetower', 20, 28, true);
    expect(gap(g, far)).toBeGreaterThan(g.towerRange(far));
    expect(waveWarnings(g, wave(['gryphon'])), 'anti-air out of reach of the road does not count').toEqual(['flyersUnguarded']);
    const near = g.addBuilding('bonetower', 24, 8, true);
    expect(gap(g, near)).toBeLessThanOrEqual(g.towerRange(near));
    expect(waveWarnings(g, wave(['gryphon']))).toEqual([]);
  });

  it('warns that slows are wasted on an Unslowable wave only when the player has slows', () => {
    const g = world();
    g.addBuilding('bonetower', 20, 8, true);
    expect(waveWarnings(g, wave(['squire'], ['unslowable'])), 'a plain tower does not slow').toEqual([]);
    const tar = g.addBuilding('tar', 20, 20, true);
    expect(waveWarnings(g, wave(['squire'], ['unslowable']))).toEqual(['slowsWasted']);
    expect(waveWarnings(g, wave(['squire'], ['hasted'])), 'slows work on other waves').toEqual([]);
    tar.dead = true;
    const hex = g.addBuilding('hextower', 24, 20, true);
    expect(waveWarnings(g, wave(['squire'], ['unslowable']))).toEqual([]);
    hex.level = 2;
    hex.branch = 0;
    expect(waveWarnings(g, wave(['squire'], ['unslowable'])), 'the Curse Spire marks instead of slowing').toEqual([]);
    g.addBuilding('totem', 28, 20, true);
    expect(waveWarnings(g, wave(['squire'], ['unslowable'])), 'the Gloom Totem fears instead of slowing').toEqual([]);
  });

  it('warns when nothing the player has can hurt the heroes on foot', () => {
    const g = world();
    expect(unhurtKinds(g, wave(['squire', 'gryphon'])), 'flyers have their own warning').toEqual(['squire']);
    expect(warningText(g, wave(['squire', 'archer']), 'unhurt')).toContain('Squire, Archer');
    const far = g.addBuilding('bonetower', 20, 28, true);
    expect(gap(g, far)).toBeGreaterThan(g.towerRange(far));
    expect(waveWarnings(g, wave(['squire'])), 'a tower out of reach of the road does not count').toEqual(['unhurt']);
    const totem = g.addBuilding('totem', 24, 8, true);
    expect(gap(g, totem)).toBeLessThanOrEqual(g.towerRange(totem));
    expect(waveWarnings(g, wave(['squire'])), 'the Gloom Totem only frightens').toEqual(['unhurt']);
    g.addBuilding('bonetower', 20, 8, true);
    expect(waveWarnings(g, wave(['squire']))).toEqual([]);
  });

  it('knows that physical hits pass through a Wraith and magic does nothing to a Spellbreaker', () => {
    const g = world();
    g.addBuilding('bonetower', 20, 8, true);
    expect(unhurtKinds(g, wave(['squire', 'wraith', 'spellbreaker']))).toEqual(['wraith']);
    g.addBuilding('hextower', 24, 8, true);
    expect(unhurtKinds(g, wave(['squire', 'wraith', 'spellbreaker']))).toEqual([]);
  });

  it('knows a Burrower comes up only near the Core, where a tower far down the road cannot reach it', () => {
    const g = world();
    const far = g.addBuilding('bonetower', 40, 8, true);
    expect(gap(g, far)).toBeLessThanOrEqual(g.towerRange(far));
    expect(unhurtKinds(g, wave(['squire', 'burrower']))).toEqual(['burrower']);
    const drum = g.addBuilding('drum', 36, 8, true);
    expect(gap(g, drum)).toBeLessThanOrEqual(g.towerRange(drum));
    expect(unhurtKinds(g, wave(['squire', 'burrower']))).toEqual([]);
  });

  it('counts a creature only against heroes its hits get through to', () => {
    const g = world();
    g.spawnUnit('gnasher', g.grid.idx(4, 4));
    expect(unhurtKinds(g, wave(['squire', 'wraith', 'spellbreaker']))).toEqual(['wraith']);
    g.spawnUnit('warlock', g.grid.idx(4, 4));
    expect(unhurtKinds(g, wave(['squire', 'wraith', 'spellbreaker']))).toEqual([]);
  });

  it('counts fighting creatures, but not diglings, as able to hurt heroes', () => {
    const g = world();
    g.spawnUnit('digling', g.grid.idx(4, 4));
    expect(unhurtKinds(g, wave(['squire']))).toEqual(['squire']);
    g.spawnUnit('gnasher', g.grid.idx(4, 4));
    expect(unhurtKinds(g, wave(['squire']))).toEqual([]);
  });

  it('knows that fire and poison do nothing to heroes immune to them, through their champion too', () => {
    const g = world();
    const p = onRoad(g, 12);
    g.addBuilding('vent', p.x, p.y, true);
    expect(unhurtKinds(g, wave(['squire', 'dwarf'])), 'a Fire Vent burns squires, but dwarves shrug off fire').toEqual(['dwarf']);
    expect(unhurtKinds(g, wave(['squire'], [], ['warden'])), 'the Warden makes his whole wave immune to fire').toEqual(['squire', 'paladin']);
    const q = onRoad(g, 20);
    g.addBuilding('spikes', q.x, q.y, true);
    expect(unhurtKinds(g, wave(['squire', 'dwarf'], [], ['warden']))).toEqual([]);
  });

  it('warns of the Shadow Queen until a Watch Post or a revealing tower reaches her road', () => {
    const g = world();
    g.addBuilding('bonetower', 20, 8, true);
    expect(waveWarnings(g, wave(['squire'], [], ['shadow']))).toEqual(['stealthUnrevealed']);
    expect(waveWarnings(g, wave(['squire'], [], ['elune'])), 'other champions hide nothing').toEqual([]);
    const far = g.addBuilding('watch', 20, 28, true);
    expect(gap(g, far)).toBeGreaterThan(BUILDINGS.watch.watch!.reveal);
    expect(waveWarnings(g, wave(['squire'], [], ['shadow']))).toEqual(['stealthUnrevealed']);
    g.addBuilding('watch', 28, 8, true);
    expect(waveWarnings(g, wave(['squire'], [], ['shadow']))).toEqual([]);
  });

  it('announces the warnings for the next wave in the log as soon as a wave sets off, while there is still time to act', () => {
    const withWaves = () => new Game(upscale(parseAscii(WORLD), 2), { diglings: 0, resources: RICH });
    const g = withWaves();
    g.waves!.callEarly(g);
    expect(g.messages.some((m) => m.level === 'critical' && m.text.startsWith('Wave 2:') && m.text.includes('Nothing you have can hurt'))).toBe(true);
    const h = withWaves();
    h.addBuilding('bonetower', 20, 8, true);
    h.waves!.callEarly(h);
    expect(h.messages.some((m) => m.text.startsWith('Wave 2:')), 'nothing to warn of').toBe(false);
  });
});
