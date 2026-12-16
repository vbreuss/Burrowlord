import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { t } from '../src/i18n';
import { Tile } from '../src/sim/types';
import type { Game } from '../src/sim/game';
import { makeGame, RICH, run, runUntil } from './helpers';

const MAP = [
  '##############',
  '#Hccccccciirr#',
  '#ccccccccirrr#',
  '#ccccccccrrrr#',
  '#cccccccc....#',
  '#ccccccckkrrr#',
  '##############',
];

const count = (game: Game, tile: Tile) => game.grid.tiles.filter((x) => x === tile).length;

function eraGame(era: number, options = {}): Game {
  const game = makeGame(MAP, { resources: RICH, heroAI: false, ...options });
  if (era >= 2) game.techs.add('era2');
  if (era >= 3) game.techs.add('era3');
  return game;
}

describe('ore mines', () => {
  it('stand only near iron, or near crystal from the Inferno Core on, and from Era 2', () => {
    const noOre = t().problems.noOre(3, t().eras[3]);
    expect(eraGame(1).placementProblem('mine', 14, 2)).toBe(t().problems.requiresEra(t().eras[2]));
    const game = eraGame(2);
    expect(game.placementProblem('mine', 14, 2), 'iron within reach').toBeNull();
    expect(game.placementProblem('mine', 4, 10), 'no ore within reach').toBe(noOre);
    expect(game.placementProblem('mine', 12, 10), 'crystal waits for the Inferno Core').toBe(noOre);
    game.techs.add('era3');
    expect(game.placementProblem('mine', 12, 10)).toBeNull();
    expect(game.addBuilding('mine', 12, 10, true).ore).toBe('crystal');
  });

  it('draws iron out of the nearest vein, which turns back into rock instead of opening up', () => {
    const game = eraGame(2);
    const mine = game.addBuilding('mine', 14, 2, true);
    expect(mine.ore).toBe('iron');
    const [iron, rock, floor] = [count(game, Tile.Iron), count(game, Tile.Rock), count(game, Tile.Floor)];
    run(game, 60);
    expect(mine.stock).toBeCloseTo(CONFIG.mineGrowth.iron! * 60, 0);
    run(game, CONFIG.mineStock / CONFIG.mineGrowth.iron! - 60 + 1);
    expect(mine.stock, 'it stops once full').toBe(CONFIG.mineStock);
    const emptied = CONFIG.mineStock / CONFIG.digYield.iron;
    expect(count(game, Tile.Iron), 'each emptied tile gave what digging it would').toBe(iron - emptied);
    expect(count(game, Tile.Rock)).toBe(rock + emptied);
    expect(count(game, Tile.Floor), 'mining never opens a tunnel').toBe(floor);
  });

  it('has Diglings haul its ore home once it is full', () => {
    const game = eraGame(2, { diglings: 1, resources: { ...RICH, iron: 0 } });
    game.addBuilding('mine', 14, 2, true).stock = CONFIG.mineStock;
    expect(runUntil(game, () => game.resources.iron >= CONFIG.mineStock, 60)).not.toBeNull();
  });

  it('draws slower from a lode, but a lode never runs dry', () => {
    const game = eraGame(2);
    for (const i of game.grid.tilesInRect(18, 2, 21, 5)) if (game.grid.tiles[i] === Tile.Iron) game.grid.setTile(i, Tile.Rock);
    const lode = game.grid.idx(18, 2);
    game.grid.setTile(lode, Tile.IronLode);
    const mine = game.addBuilding('mine', 14, 2, true);
    expect(game.farmGrowth(mine)).toBe(CONFIG.mineLodeGrowth.iron);
    run(game, CONFIG.mineStock / CONFIG.mineLodeGrowth.iron! + 1);
    expect(mine.stock).toBe(CONFIG.mineStock);
    expect(game.grid.tiles[lode]).toBe(Tile.IronLode);
  });

  it('grows nothing once no ore is left in reach', () => {
    const game = eraGame(2);
    const mine = game.addBuilding('mine', 14, 2, true);
    for (const i of game.grid.tilesInRect(11, 0, 22, 8)) if (game.grid.tiles[i] === Tile.Iron) game.grid.setTile(i, Tile.Rock);
    expect(game.farmGrowth(mine)).toBe(0);
    run(game, 30);
    expect(mine.stock ?? 0).toBe(0);
  });

  it('grows half again as fast and holds half again as much once deepened', () => {
    const game = eraGame(3);
    const mine = game.addBuilding('mine', 14, 2, true);
    const before = [game.farmGrowth(mine), game.farmCap(mine)];
    mine.level = 2;
    expect([game.farmGrowth(mine), game.farmCap(mine)]).toEqual(before.map((v) => v * 1.5));
  });
});
