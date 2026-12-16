import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import { heroTraits, towerCounters } from '../src/sim/counters';
import { Tile } from '../src/sim/types';
import { waveFor } from '../src/sim/waves';
import { makeGame, RICH, run, runUntil } from './helpers';

const RAID = [
  '######################',
  '#Hcccccccccccccc.G...#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '######################',
];

const game = () => makeGame(RAID, { resources: RICH, heroAI: false });

describe('Burrower', () => {
  it('comes up out of the ground near the Ember Core, untouched by towers on the way', () => {
    const g = game();
    const burrower = g.spawnUnit('burrower', g.grid.idx(36, 4));
    burrower.stance = 'aggressive';
    burrower.anchor = -1;
    expect(burrower.burrowed).toBe(true);
    const bone = g.addBuilding('bonetower', 24, 2, true);
    expect(g.canHit(bone, burrower)).toBe(false);
    expect(runUntil(g, () => !burrower.burrowed, 60)).not.toBeNull();
    expect(g.distanceTo(burrower, g.heart)).toBeLessThanOrEqual(CONFIG.burrowSurfaceRange);
    expect(g.distanceTo(burrower, g.heart), 'it surfaces well before the Core').toBeGreaterThan(CONFIG.breachReach);
    expect(g.canHit(bone, burrower)).toBe(true);
  });

  it('passes under a wall without breaking it, and comes up on open ground', () => {
    const g = game();
    for (let y = 2; y <= 9; y++) g.grid.setTile(g.grid.idx(26, y), Tile.Rock);
    const burrower = g.spawnUnit('burrower', g.grid.idx(36, 4));
    burrower.stance = 'aggressive';
    burrower.anchor = -1;
    expect(runUntil(g, () => !burrower.burrowed, 60)).not.toBeNull();
    for (let y = 2; y <= 9; y++) expect(g.grid.tiles[g.grid.idx(26, y)], `wall at y ${y}`).toBe(Tile.Rock);
    expect(g.grid.isWalkable(g.tileOf(burrower))).toBe(true);
  });

  it('is reached and shaken up by a Quake Drum pulse', () => {
    const g = game();
    const burrower = g.spawnUnit('burrower', g.grid.idx(30, 4));
    burrower.rootTimer = 99;
    const drum = g.addBuilding('drum', 28, 6, true);
    expect(BUILDINGS.drum.attack!.seismic).toBe(true);
    expect(g.canHit(drum, burrower)).toBe(true);
    updateTower(g, drum, 0.05);
    expect(burrower.hp).toBeLessThan(burrower.maxHp);
    expect(burrower.burrowed).toBe(false);
  });

  it('springs traps underground', () => {
    const g = game();
    const burrower = g.spawnUnit('burrower', g.grid.idx(22, 4));
    burrower.rootTimer = 99;
    g.addBuilding('relay', 16, 6, true);
    const spikes = g.addBuilding('spikes', 22, 4, true);
    run(g, 0.05);
    expect(g.isPowered(spikes)).toBe(true);
    run(g, 0.5);
    expect(burrower.hp).toBeLessThan(burrower.maxHp);
    expect(burrower.burrowed, 'a trap does not dig it up').toBe(true);
  });

  it('never fights while underground', () => {
    const g = game();
    const burrower = g.spawnUnit('burrower', g.grid.idx(36, 4));
    burrower.stance = 'aggressive';
    burrower.anchor = -1;
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(35, 4));
    gnasher.rootTimer = 99;
    run(g, 3);
    expect(gnasher.hp).toBe(gnasher.maxHp);
    expect(g.canHit(gnasher, burrower)).toBe(false);
  });

  it('debuts on wave 16 beside the Salamander Knight, and the codex shows the Quake Drum as its answer', () => {
    expect(waveFor(16).groups.slice(0, 2).map((x) => x.kind)).toEqual(['salamander', 'burrower']);
    expect(heroTraits('burrower')).toContain('burrowing');
    expect(towerCounters(BUILDINGS.drum.attack!).strong).toContain('burrowing');
    expect(towerCounters(BUILDINGS.bonetower.attack!).strong).not.toContain('burrowing');
  });
});
