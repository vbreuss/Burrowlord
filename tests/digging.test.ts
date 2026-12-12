import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { makeGame, run, runUntil } from './helpers';

const CORRIDOR = [
  '#######',
  '#cccrr#',
  '#cHcrr#',
  '#######',
];

describe('digging', () => {
  it('a digling digs out a marked rock tile and then claims it', () => {
    const game = makeGame(CORRIDOR, { diglings: 1 });
    const target = game.grid.idx(4, 2);
    game.markDigRect(4, 2, 4, 2);

    expect(runUntil(game, () => game.grid.tiles[target] !== Tile.Rock, 10)).not.toBeNull();
    expect(game.grid.tiles[target]).toBe(Tile.Floor);
    expect(game.grid.marked[target]).toBe(0);

    expect(runUntil(game, () => game.grid.tiles[target] === Tile.Claimed, 10)).not.toBeNull();
    expect(game.grid.tiles[game.grid.idx(5, 2)]).toBe(Tile.Rock);
  });

  it('digging gold yields gold that is carried to the heart', () => {
    const game = makeGame(['#######', '#cccrr#', '#cHcgr#', '#######'], { diglings: 1, gold: 0 });
    game.markDigRect(4, 2, 4, 2);
    run(game, 15);
    expect(game.grid.tiles[game.grid.idx(4, 2)]).not.toBe(Tile.Gold);
    expect(game.gold).toBe(CONFIG.goldPerTile);
    expect(game.units[0].carrying).toBe(0);
  });

  it('gold beyond storage capacity is lost and the player is warned', () => {
    const game = makeGame(['#######', '#cccrr#', '#cHcgr#', '#######'], { diglings: 1 });
    game.gold = game.storageCapacity();
    game.markDigRect(4, 2, 4, 2);
    run(game, 15);
    expect(game.gold).toBe(game.storageCapacity());
    expect(game.units[0].carrying).toBe(0);
    expect(game.messages.some((m) => m.text.includes('treasury is full'))).toBe(true);
  });

  it('does not dig marked tiles that cannot be reached', () => {
    const game = makeGame(['#########', '#cccr#rr#', '#cHcr#rr#', '#########'], { diglings: 1 });
    game.grid.setMarked(game.grid.idx(7, 1), true);
    run(game, 10);
    expect(game.grid.tiles[game.grid.idx(7, 1)]).toBe(Tile.Rock);
    expect(game.units[0].activity).toBe('idle');
  });

  it('two diglings never take the same dig job', () => {
    const game = makeGame(CORRIDOR, { diglings: 2 });
    game.markDigRect(4, 1, 4, 2);
    game.step(0.05);
    const [a, b] = game.units;
    expect(a.activity).toBe('dig');
    expect(b.activity).toBe('dig');
    expect(a.target).not.toBe(b.target);
  });

  it('a digling abandons its job when the tile is unmarked', () => {
    const game = makeGame(CORRIDOR, { diglings: 1 });
    game.markDigRect(5, 2, 5, 2);
    game.markDigRect(4, 2, 4, 2);
    run(game, 0.5);
    expect(game.units[0].activity).toBe('dig');
    game.markDigRect(4, 2, 5, 2);
    run(game, 10);
    expect(game.grid.tiles[game.grid.idx(4, 2)]).toBe(Tile.Rock);
    expect(game.units[0].activity).toBe('idle');
  });
});

describe('markDigRect', () => {
  it('marks only diggable tiles and toggles off when starting on a marked tile', () => {
    const game = makeGame(['#######', '#cccrg#', '#cHcrr#', '#######']);
    game.markDigRect(0, 0, 6, 3);
    const marked = Array.from(game.grid.marked).reduce((s, v) => s + v, 0);
    expect(marked).toBe(4);
    expect(game.grid.marked[game.grid.idx(1, 1)]).toBe(0);

    game.markDigRect(4, 1, 6, 3);
    expect(Array.from(game.grid.marked).every((v) => v === 0)).toBe(true);
  });
});

describe('claiming', () => {
  it('diglings spread claimed territory over connected dug floor', () => {
    const game = makeGame(['#########', '#ccc....#', '#cHc....#', '#########'], { diglings: 2 });
    run(game, 30);
    for (let x = 4; x <= 7; x++) {
      expect(game.grid.tiles[game.grid.idx(x, 1)]).toBe(Tile.Claimed);
      expect(game.grid.tiles[game.grid.idx(x, 2)]).toBe(Tile.Claimed);
    }
  });

  it('only floor touching claimed ground or the heart is claimable', () => {
    const game = makeGame(['########', '#ccc.r.#', '#cHcrrr#', '########']);
    expect(game.isClaimable(game.grid.idx(4, 1))).toBe(true);
    expect(game.isClaimable(game.grid.idx(6, 1))).toBe(false);
    expect(game.isClaimable(game.grid.idx(3, 1))).toBe(false);
  });
});

describe('storage', () => {
  it('treasury tiles and tiles next to the heart accept gold', () => {
    const game = makeGame(['#######', '#cccTc#', '#cHccc#', '#######']);
    expect(game.isStorage(game.grid.idx(4, 1))).toBe(true);
    expect(game.isStorage(game.grid.idx(3, 2))).toBe(true);
    expect(game.isStorage(game.grid.idx(5, 2))).toBe(false);
  });
});
