import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { makeGame, run, runUntil } from './helpers';

const INVASION = [
  '############',
  '#cccrrrr..E#',
  '#cHcrrrr...#',
  '#cccrrrr...#',
  '############',
];

const ARENA = [
  '##########',
  '#cHcccccc#',
  '#cccccccc#',
  '##########',
];

describe('hero waves', () => {
  it('spawns each wave at the hero gate when its time comes', () => {
    const game = makeGame(INVASION, { waves: [{ at: 1, squire: 2, paladin: 1 }, { at: 100, squire: 1, paladin: 0 }] });
    run(game, 0.9);
    expect(game.heroes()).toHaveLength(0);
    run(game, 0.2);
    expect(game.heroes().map((h) => h.kind).sort()).toEqual(['paladin', 'squire', 'squire']);
    expect(game.heroes().every((h) => game.tileOf(h) === game.gateIdx)).toBe(true);
    expect(game.waveIndex).toBe(1);
    expect(game.nextWaveIn()).toBeCloseTo(99, 0);
  });

  it('heroes tunnel through rock to the heart and damage it', () => {
    const game = makeGame(INVASION, { waves: [{ at: 0, squire: 1, paladin: 0 }] });
    expect(runUntil(game, () => game.heartHp < CONFIG.heartHp, 90)).not.toBeNull();
    const dug = game.grid.tilesInRect(4, 1, 7, 3).filter((i) => game.grid.tiles[i] === Tile.Floor);
    expect(dug.length).toBeGreaterThanOrEqual(4);
  });

  it('the game is lost when the heart is destroyed', () => {
    const game = makeGame(ARENA, { waves: [{ at: 0, squire: 0, paladin: 0 }] });
    game.spawnUnit('squire', game.grid.idx(3, 1));
    game.heartHp = 5;
    expect(runUntil(game, () => game.status === 'lost', 5)).not.toBeNull();
    const t = game.time;
    run(game, 1);
    expect(game.time).toBe(t);
  });

  it('the game is won once every wave has been defeated', () => {
    const game = makeGame(INVASION, { waves: [{ at: 0, squire: 1, paladin: 0 }] });
    game.step(0.05);
    expect(game.status).toBe('playing');
    game.damageUnit(game.heroes()[0], 10000);
    game.step(0.05);
    expect(game.status).toBe('won');
  });
});

describe('combat', () => {
  it('creatures attack nearby heroes and kill them', () => {
    const game = makeGame(ARENA);
    const gnasher = game.spawnUnit('gnasher', game.grid.idx(5, 1));
    game.spawnUnit('squire', game.grid.idx(8, 2));
    expect(runUntil(game, () => game.heroes().length === 0, 30)).not.toBeNull();
    expect(gnasher.dead).toBe(false);
    expect(gnasher.hp).toBeLessThan(gnasher.maxHp);
    expect(game.messages.some((m) => m.text.includes('slain'))).toBe(true);
  });

  it('heroes attack diglings', () => {
    const game = makeGame(ARENA);
    const digling = game.spawnUnit('digling', game.grid.idx(5, 1));
    game.spawnUnit('squire', game.grid.idx(7, 1));
    expect(runUntil(game, () => digling.dead, 15)).not.toBeNull();
    expect(game.units).not.toContain(digling);
  });
});
