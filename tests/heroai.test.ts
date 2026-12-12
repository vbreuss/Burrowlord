import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii } from '../src/sim/map';
import { makeGame, run, runUntil } from './helpers';

const WORLD = [
  '########################',
  '#Hccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr.R......#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr....K...#',
  '#cccccrrrrrrrrr.C......#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '########################',
];

function world(): Game {
  const map = parseAscii(WORLD);
  map.towerSlots.push({ x: 20, y: 1 });
  return new Game(map, { diglings: 0 });
}

describe('hero commander', () => {
  it('earns income and trains heroes at its barracks over time', () => {
    const game = world();
    expect(game.commander).not.toBeNull();
    run(game, 60);
    expect(game.heroes().length).toBeGreaterThan(0);
    expect(game.heroes().every((h) => h.stance === 'guard')).toBe(true);
    expect(game.heroes().every((h) => h.kind === 'squire' || h.kind === 'archer')).toBe(true);
  });

  it('is capped by a hero population that grows with time', () => {
    const game = world();
    game.commander!.gold = 1e6;
    run(game, 30);
    const cap = game.commander!.popCap(game);
    expect(game.heroes().length).toBeLessThanOrEqual(cap);
    expect(cap).toBe(Math.floor(CONFIG.heroBasePop + CONFIG.heroPopGrowth * game.time));
  });

  it('raises watchtowers on free slots', () => {
    const game = world();
    game.commander!.gold = 1e6;
    run(game, CONFIG.heroTowerInterval + 1);
    const tower = game.buildings.find((b) => b.kind === 'tower');
    expect(tower).toBeDefined();
    expect(runUntil(game, () => tower!.built, 30)).not.toBeNull();
  });

  it('stays dormant on maps without a hero keep', () => {
    const game = makeGame(['#####', '#Hcc#', '#ccc#', '#ccc#', '#####']);
    expect(game.commander).toBeNull();
  });
});

describe('winning', () => {
  it('destroying the Hero Keep wins the game', () => {
    const game = world();
    game.damage(game.keep!, 1e6);
    game.step(0.05);
    expect(game.status).toBe('won');
    expect(game.resources.souls).toBeGreaterThan(0);
  });
});
