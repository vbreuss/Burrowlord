import { describe, expect, it } from 'vitest';
import { CONFIG, ROOM_COST } from '../src/sim/config';
import { Room } from '../src/sim/types';
import { makeGame } from './helpers';

const MAP = [
  '#######',
  '#cccc.#',
  '#cHccr#',
  '#######',
];

describe('rooms', () => {
  it('builds rooms only on unused claimed tiles and charges per tile', () => {
    const game = makeGame(MAP, { gold: 1000 });
    const built = game.buildRoomRect(1, 1, 5, 2, Room.Lair);
    expect(built).toBe(7);
    expect(game.gold).toBe(1000 - 7 * ROOM_COST[Room.Lair]);
    expect(game.grid.rooms[game.grid.idx(5, 1)]).toBe(Room.None);
    expect(game.grid.rooms[game.grid.idx(2, 2)]).toBe(Room.None);
    expect(game.countRoom(Room.Lair)).toBe(7);

    expect(game.buildRoomRect(1, 1, 5, 2, Room.Hatchery)).toBe(0);
    expect(game.countRoom(Room.Hatchery)).toBe(0);
  });

  it('stops building when gold runs out', () => {
    const game = makeGame(MAP, { gold: ROOM_COST[Room.Training] + 10 });
    expect(game.buildRoomRect(3, 1, 4, 2, Room.Training)).toBe(1);
    expect(game.gold).toBe(10);
    expect(game.messages.at(-1)?.text).toContain('Not enough gold');
  });

  it('selling refunds part of the cost and clears the room', () => {
    const game = makeGame(MAP, { gold: 1000 });
    game.buildRoomRect(3, 1, 4, 1, Room.Hatchery);
    const before = game.gold;
    const refund = game.sellRoomRect(3, 1, 4, 1);
    expect(refund).toBe(2 * ROOM_COST[Room.Hatchery] * CONFIG.sellRefund);
    expect(game.gold).toBe(before + refund);
    expect(game.countRoom(Room.Hatchery)).toBe(0);
  });
});

describe('gold storage', () => {
  it('treasury tiles raise the storage capacity', () => {
    const game = makeGame(MAP, { gold: 1000 });
    expect(game.storageCapacity()).toBe(CONFIG.heartStorage);
    game.buildRoomRect(3, 1, 4, 1, Room.Treasury);
    expect(game.storageCapacity()).toBe(CONFIG.heartStorage + 2 * CONFIG.treasuryTileStorage);
  });

  it('addGold stores only up to capacity', () => {
    const game = makeGame(MAP, { gold: CONFIG.heartStorage - 100 });
    expect(game.addGold(300)).toBe(100);
    expect(game.gold).toBe(CONFIG.heartStorage);
  });
});

describe('summoning diglings', () => {
  it('costs more for each digling owned and spawns next to the heart', () => {
    const game = makeGame(MAP, { gold: 1000 });
    expect(game.diglingCost()).toBe(CONFIG.diglingBaseCost);
    expect(game.summonDigling()).toBe(true);
    expect(game.gold).toBe(1000 - CONFIG.diglingBaseCost);
    expect(game.diglingCost()).toBe(CONFIG.diglingBaseCost + CONFIG.diglingCostStep);
    const d = game.units[0];
    expect(Math.abs(d.x - 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(d.y - 2)).toBeLessThanOrEqual(1);
  });

  it('fails without enough gold or at the digling limit', () => {
    const poor = makeGame(MAP, { gold: CONFIG.diglingBaseCost - 1 });
    expect(poor.summonDigling()).toBe(false);
    expect(poor.units).toHaveLength(0);

    const full = makeGame(MAP, { gold: 100000, diglings: CONFIG.maxDiglings });
    expect(full.summonDigling()).toBe(false);
    expect(full.diglingCount()).toBe(CONFIG.maxDiglings);
  });
});
