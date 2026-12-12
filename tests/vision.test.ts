import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { HEART_POS, PORTAL_POS } from '../src/sim/map';
import { Tile } from '../src/sim/types';
import { makeGame, runUntil } from './helpers';

const TUNNEL = [
  '##############',
  '#cccrrrrrrrrr#',
  '#cHcrrrrrr..E#',
  '#cccrrrrrrrrr#',
  '##############',
];

describe('fog of war', () => {
  it('reveals tiles within vision range of floor connected to the heart', () => {
    const game = makeGame(TUNNEL);
    const edge = 3 + CONFIG.visionRadius;
    expect(game.revealed[game.grid.idx(edge, 2)]).toBe(1);
    expect(game.revealed[game.grid.idx(edge + 1, 2)]).toBe(0);
  });

  it('keeps disconnected caves such as the hero gate hidden', () => {
    const game = makeGame(TUNNEL);
    expect(game.revealed[game.gateIdx]).toBe(0);
    expect(game.revealed[game.grid.idx(10, 2)]).toBe(0);
  });

  it('digging pushes the revealed area outward and it stays revealed', () => {
    const game = makeGame(TUNNEL, { diglings: 1 });
    const beyond = game.grid.idx(6, 2);
    expect(game.revealed[beyond]).toBe(0);
    game.markDigRect(4, 2, 4, 2);
    expect(runUntil(game, () => game.grid.tiles[game.grid.idx(4, 2)] !== Tile.Rock, 10)).not.toBeNull();
    game.step(0.05);
    expect(game.revealed[beyond]).toBe(1);
  });

  it('bumps the vision version only when something new is revealed', () => {
    const game = makeGame(TUNNEL);
    const before = game.visionVersion;
    game.grid.setMarked(game.grid.idx(4, 2), true);
    game.step(0.05);
    expect(game.visionVersion).toBe(before);
    game.digOut(game.grid.idx(4, 2));
    game.step(0.05);
    expect(game.visionVersion).toBe(before + 1);
  });

  it('unexplored tiles can be marked, whatever they hide', () => {
    const game = makeGame(TUNNEL);
    game.markDigRect(4, 2, 12, 2);
    for (let x = 4; x <= 12; x++) expect(game.grid.marked[game.grid.idx(x, 2)], `x=${x}`).toBe(1);
  });

  it('explored tiles that cannot be dug are never marked', () => {
    const game = makeGame(TUNNEL);
    game.markDigRect(3, 2, 3, 2);
    expect(game.grid.marked[game.grid.idx(3, 2)]).toBe(0);
  });

  it('diglings dig a marked tunnel into the fog; marks on undiggable tiles vanish when revealed', () => {
    const game = makeGame(TUNNEL, { diglings: 2 });
    game.markDigRect(4, 2, 10, 2);
    expect(game.grid.marked[game.grid.idx(10, 2)]).toBe(1);
    expect(runUntil(game, () => game.grid.isWalkable(game.grid.idx(9, 2)), 90)).not.toBeNull();
    game.step(0.05);
    expect(game.revealed[game.gateIdx]).toBe(1);
    expect(game.grid.marked[game.grid.idx(10, 2)]).toBe(0);
    for (let x = 4; x <= 9; x++) expect(game.grid.isWalkable(game.grid.idx(x, 2)), `x=${x}`).toBe(true);
  });

  it('the portal and its surroundings are known from the start', () => {
    const game = makeGame(['#########', '#cHcrrrr#', '#cccrrPr#', '#########']);
    for (const i of game.grid.tilesInRect(5, 1, 7, 3)) expect(game.revealed[i]).toBe(1);
  });
});

describe('generated map layout', () => {
  it('places the portal close to the heart, but outside the starting area', () => {
    const distance = Math.abs(PORTAL_POS.x - HEART_POS.x) + Math.abs(PORTAL_POS.y - HEART_POS.y);
    expect(distance).toBeLessThanOrEqual(10);
    const game = Game.create(1);
    expect(game.isPortalActive()).toBe(false);
    expect(game.revealed[game.portalIdx]).toBe(1);
  });
});
