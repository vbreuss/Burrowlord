import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { makeGame, RICH, run, runUntil } from './helpers';

const OPEN = [
  '################',
  '#Hcccccccccccc.#',
  '#cccccccccccc..#',
  '#cccccccccccc..#',
  '#cccccccccccc..#',
  '################',
];

const game = () => makeGame(OPEN, { resources: RICH, heroAI: false });

describe('damage types', () => {
  it('lets armor soak physical damage and ward soak magic damage', () => {
    const g = game();
    const knight = g.spawnUnit('knight', g.grid.idx(10, 2));
    const paladin = g.spawnUnit('paladin', g.grid.idx(11, 2));
    expect(g.mitigate(knight, 20, false)).toBe(20 - 7);
    expect(g.mitigate(knight, 20, true)).toBe(20);
    expect(g.mitigate(paladin, 20, true)).toBe(10);
  });

  it('gives Warlocks magic bolts', () => {
    const g = game();
    const warlock = g.spawnUnit('warlock', g.grid.idx(5, 2));
    const knight = g.spawnUnit('knight', g.grid.idx(7, 2));
    g.hit(warlock, knight);
    expect(knight.maxHp - knight.hp).toBe(g.damageOf(warlock));
  });
});

describe('flying heroes', () => {
  it('fly straight over earth and lava to the Heart without tunnelling', () => {
    const g = makeGame(['############', '#Hccrrlrr..#', '#cccrrlrr..#', '#cccrrlrr..#', '############'], { heroAI: false });
    const gryphon = g.spawnUnit('gryphon', g.grid.idx(10, 2));
    gryphon.stance = 'aggressive';
    expect(runUntil(g, () => g.heart.hp < g.heart.maxHp, 30)).not.toBeNull();
    expect(g.grid.tiles[g.grid.idx(4, 2)]).toBe(Tile.Rock);
    expect(gryphon.hp).toBe(gryphon.maxHp);
  });

  it('can only be hit by ranged creatures and anti-air towers, and never trigger traps', () => {
    const g = game();
    const gryphon = g.spawnUnit('gryphon', g.grid.idx(10, 2));
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(9, 2));
    const warlock = g.spawnUnit('warlock', g.grid.idx(8, 2));
    const tower = g.addBuilding('bonetower', 8, 4, true);
    expect(g.canHit(gnasher, gryphon)).toBe(false);
    expect(g.canHit(warlock, gryphon)).toBe(true);
    expect(g.canHit(tower, gryphon)).toBe(true);

    const spikes = g.addBuilding('spikes', 12, 3, true);
    gryphon.x = 12;
    gryphon.y = 3;
    gnasher.dead = warlock.dead = true;
    g.buildings.splice(g.buildings.indexOf(tower), 1);
    const hp = gryphon.hp;
    g.step(0.05);
    expect(gryphon.hp).toBe(hp);
    expect(spikes.cooldown).toBe(0);
  });
});

describe('siege engines', () => {
  it('ignore creatures and batter buildings', () => {
    const g = game();
    const ram = g.spawnUnit('ram', g.grid.idx(10, 2));
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(9, 2));
    expect(g.canHit(ram, gnasher)).toBe(false);
    expect(g.canHit(ram, g.addBuilding('bonetower', 8, 3, true))).toBe(true);
  });
});

describe('Ember Core breach', () => {
  it('lets each hero strike the Core once for its breach damage, then vanish without souls', () => {
    const g = game();
    const souls = g.resources.souls;
    const knight = g.spawnUnit('knight', g.grid.idx(5, 3));
    knight.stance = 'aggressive';
    expect(g.canHit(knight, g.heart)).toBe(false);
    runUntil(g, () => knight.dead, 30);
    expect(knight.dead).toBe(true);
    expect(g.heart.hp).toBe(100 - 10);
    expect(g.resources.souls).toBe(souls);
    run(g, 30);
    expect(g.heart.hp).toBe(90);
  });

  it('loses the game once enough heroes break through', () => {
    const g = game();
    for (let i = 0; i < 4; i++) g.spawnUnit('ram', g.grid.idx(4 + i, 3)).stance = 'aggressive';
    runUntil(g, () => g.status === 'lost', 30);
    expect(g.status).toBe('lost');
  });
});

describe('tower repair', () => {
  it('has Diglings mend damaged towers, but only while no hero is near', () => {
    const g = game();
    const tower = g.addBuilding('bonetower', 8, 2, true);
    tower.hp = tower.maxHp / 2;
    g.spawnUnit('digling', g.grid.idx(4, 3));

    const hero = g.spawnUnit('scout', g.grid.idx(13, 2));
    hero.stance = 'guard';
    hero.anchor = g.grid.idx(13, 2);
    expect(g.distanceTo(hero, tower)).toBeLessThanOrEqual(CONFIG.towerRepairSafeRange);
    run(g, 3);
    expect(tower.hp).toBe(tower.maxHp / 2);

    hero.dead = true;
    expect(runUntil(g, () => tower.hp >= tower.maxHp, CONFIG.towerRepairTime + 10)).not.toBeNull();
  });
});
