import { describe, expect, it } from 'vitest';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import { Room } from '../src/sim/types';
import { makeGame, run, runUntil } from './helpers';

const DUNGEON = [
  '##########',
  '#cccLLL..#',
  '#cHcFFFcP#',
  '#cccXXX..#',
  '##########',
];

describe('portal spawning', () => {
  it('nothing arrives while the portal is not claimed', () => {
    const game = makeGame(DUNGEON.map((r) => r.replace('cP', '.P')));
    expect(game.isPortalActive()).toBe(false);
    run(game, 60);
    expect(game.creatures()).toHaveLength(0);
  });

  it('a creature arrives at the portal once it is claimed and a lair and hatchery exist', () => {
    const game = makeGame(DUNGEON);
    run(game, CONFIG.firstSpawnDelay + 0.1);
    const [c] = game.creatures();
    expect(c).toBeDefined();
    expect(game.tileOf(c)).toBe(game.portalIdx);
  });

  it('needs a hatchery', () => {
    const game = makeGame(DUNGEON.map((r) => r.replace(/F/g, 'c')));
    run(game, 60);
    expect(game.creatures()).toHaveLength(0);
  });

  it('never attracts more creatures than there are lair tiles', () => {
    const game = makeGame(DUNGEON);
    run(game, 200);
    expect(game.creatures()).toHaveLength(game.countRoom(Room.Lair));
  });

  it('only attracts shades when a training room exists', () => {
    const bigLair = ['##############', '#cccLLLLLLLL.#', '#cHcFFFccccP.#', '#cccXXXcccccc#', '##############'];
    const withTraining = makeGame(bigLair, { seed: 3 });
    run(withTraining, 300);
    expect(withTraining.creatures().some((c) => c.kind === 'shade')).toBe(true);

    const noTraining = makeGame(bigLair.map((r) => r.replace(/X/g, 'c')), { seed: 3 });
    run(noTraining, 300);
    expect(noTraining.creatures().length).toBeGreaterThan(0);
    expect(noTraining.creatures().every((c) => c.kind === 'gnasher')).toBe(true);
  });
});

describe('creature needs', () => {
  const spawn = (game: ReturnType<typeof makeGame>) => game.spawnUnit('gnasher', game.grid.idx(3, 2));

  it('each creature gets its own lair tile as bed and loses it when the lair is sold', () => {
    const game = makeGame(DUNGEON);
    const a = spawn(game);
    const b = spawn(game);
    game.step(0.05);
    expect(game.grid.rooms[a.bed]).toBe(Room.Lair);
    expect(game.grid.rooms[b.bed]).toBe(Room.Lair);
    expect(a.bed).not.toBe(b.bed);

    game.sellRoomRect(4, 1, 6, 1);
    game.step(0.05);
    expect(a.bed).toBe(-1);
    expect(b.bed).toBe(-1);
  });

  it('creatures without a bed grow unhappy', () => {
    const game = makeGame(DUNGEON.map((r) => r.replace(/L/g, 'c')));
    const c = spawn(game);
    run(game, 10);
    expect(c.happiness).toBeLessThan(CONFIG.startHappiness - 10);
  });

  it('an unhappy creature walks out through the portal', () => {
    const game = makeGame(DUNGEON.map((r) => r.replace(/L/g, 'c')));
    const c = spawn(game);
    c.happiness = 0.5;
    expect(runUntil(game, () => c.activity === 'leave', 5)).not.toBeNull();
    expect(runUntil(game, () => game.creatures().length === 0, 30)).not.toBeNull();
    expect(game.messages.some((m) => m.text.includes('abandoned'))).toBe(true);
  });

  it('hungry creatures eat at the hatchery', () => {
    const game = makeGame(DUNGEON);
    const c = spawn(game);
    c.hunger = CONFIG.hungerThreshold + 5;
    expect(runUntil(game, () => c.activity === 'eat' && c.path.length === 0, 10)).not.toBeNull();
    expect(game.grid.rooms[game.tileOf(c)]).toBe(Room.Hatchery);
    run(game, CONFIG.eatTime + 0.5);
    expect(c.hunger).toBeLessThan(10);
  });

  it('tired creatures sleep in their bed until rested', () => {
    const game = makeGame(DUNGEON);
    const c = spawn(game);
    c.energy = 5;
    expect(runUntil(game, () => c.activity === 'sleep' && c.path.length === 0, 10)).not.toBeNull();
    expect(game.tileOf(c)).toBe(c.bed);
    expect(runUntil(game, () => c.energy >= 100, 15)).not.toBeNull();
  });

  it('idle creatures train and level up', () => {
    const game = makeGame(DUNGEON);
    const c = spawn(game);
    expect(runUntil(game, () => c.level >= 2, 30)).not.toBeNull();
    expect(c.maxHp).toBe(UNIT_STATS.gnasher.hp + Math.round(UNIT_STATS.gnasher.hp * CONFIG.levelBonus));
    expect(c.damage).toBeCloseTo(UNIT_STATS.gnasher.damage * (1 + CONFIG.levelBonus));
  });
});

describe('payday', () => {
  it('pays each creature its wage times its level', () => {
    const game = makeGame(DUNGEON, { gold: 1000 });
    const c = game.spawnUnit('gnasher', game.grid.idx(3, 2));
    c.level = 2;
    game.paydayTimer = 0.01;
    game.step(0.05);
    expect(game.gold).toBe(1000 - 2 * UNIT_STATS.gnasher.wage);
    expect(game.paydayTimer).toBeGreaterThan(CONFIG.paydayInterval - 1);
  });

  it('unpaid creatures lose happiness', () => {
    const game = makeGame(DUNGEON, { gold: 0 });
    const c = game.spawnUnit('gnasher', game.grid.idx(3, 2));
    game.paydayTimer = 0.01;
    game.step(0.05);
    expect(c.happiness).toBeLessThan(CONFIG.startHappiness - CONFIG.unpaidPenalty + 1);
  });
});
