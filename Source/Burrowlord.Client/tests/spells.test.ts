import { describe, expect, it } from 'vitest';
import { CONFIG, SPELLS, UNIT_STATS } from '../src/sim/config';
import { moveAlongPath } from '../src/sim/ai';
import type { Game } from '../src/sim/game';
import { Tile, type UnitKind } from '../src/sim/types';
import { makeGame, run } from './helpers';

const FIELD = [
  '################',
  '#Hccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '################',
];

function field(mana: number = CONFIG.manaMax) {
  const game = makeGame(FIELD, { heroAI: false });
  game.mana = mana;
  return game;
}

describe('mana', () => {
  it('the Ember Core makes mana up to a cap', () => {
    const game = field(0);
    run(game, 10);
    expect(game.mana).toBeCloseTo(10 * CONFIG.manaRegen, 0);
    run(game, 200);
    expect(game.mana).toBe(CONFIG.manaMax);
  });
});

describe('Ember Bolt', () => {
  /** The Bolt is known but not slotted when a run starts. */
  function slotted(mana: number = CONFIG.manaMax) {
    const game = field(mana);
    game.slotSpell(0, 'bolt');
    return game;
  }

  it('strikes a hero for heavy damage, costs mana and goes on cooldown', () => {
    const game = slotted();
    const hero = game.spawnUnit('paladin', game.grid.idx(20, 6));
    expect(game.castSpell('bolt', hero.id)).toBe(true);
    expect(hero.maxHp - hero.hp, 'magic damage, so only ward softens it').toBe(game.mitigate(hero, SPELLS.bolt.power![0], true));
    expect(game.mana).toBe(CONFIG.manaMax - SPELLS.bolt.mana[0]);
    expect(game.castSpell('bolt', hero.id), 'a spell on cooldown cannot be cast again').toBe(false);
    run(game, SPELLS.bolt.cooldown[0] + 0.1);
    expect(game.castSpell('bolt', hero.id)).toBe(true);
  });

  it('refuses keeper creatures and an empty mana pool', () => {
    const game = slotted();
    const gnasher = game.spawnUnit('gnasher', game.grid.idx(12, 6));
    expect(game.castSpell('bolt', gnasher.id)).toBe(false);
    const poor = slotted(SPELLS.bolt.mana[0] - 1);
    const hero = poor.spawnUnit('squire', poor.grid.idx(20, 6));
    expect(poor.castSpell('bolt', hero.id)).toBe(false);
    expect(poor.messages.at(-1)!.text).toContain('mana');
  });
});

describe('Cave-in', () => {
  /** The Cave-in is known but not slotted when a run starts. */
  function slotted() {
    const game = field();
    game.slotSpell(0, 'cavein');
    return game;
  }

  it('buries open floor, crushes heroes under it and shoves survivors and creatures aside', () => {
    const game = slotted();
    const center = game.grid.idx(20, 6);
    const paladin = game.spawnUnit('paladin', center);
    const squire = game.spawnUnit('squire', game.grid.idx(22, 6));
    const gnasher = game.spawnUnit('gnasher', game.grid.idx(20, 4));
    expect(game.castSpell('cavein', center)).toBe(true);
    for (const i of [center, game.grid.idx(22, 6), game.grid.idx(18, 6), game.grid.idx(20, 4), game.grid.idx(20, 8)]) expect(game.grid.tiles[i]).toBe(Tile.Rock);
    expect(game.grid.tiles[game.grid.idx(22, 8)], 'level 1 only buries a plus shape').toBe(Tile.Floor);
    for (const u of [squire, paladin]) expect(u.maxHp - u.hp, `${u.kind}: armour soaks some of the crush`).toBe(SPELLS.cavein.power![0] - UNIT_STATS[u.kind].armor);
    for (const u of [squire, paladin, gnasher]) expect(game.grid.isWalkable(game.tileOf(u)), 'survivors end up on open ground').toBe(true);
    expect(gnasher.hp, 'your own creatures are moved, not hurt').toBe(gnasher.maxHp);
  });

  it('refuses earth and buildings', () => {
    const game = slotted();
    expect(game.castSpell('cavein', game.grid.idx(0, 6))).toBe(false);
    expect(game.castSpell('cavein', game.grid.idx(game.heart.x + 2, game.heart.y + 2))).toBe(false);
    expect(game.mana).toBe(CONFIG.manaMax);
  });
});

describe('Soul Snare', () => {
  function marcher(game: Game, kind: UnitKind, x: number, y: number) {
    const u = game.spawnUnit(kind, game.grid.idx(x, y));
    u.stance = 'aggressive';
    return u;
  }

  it('holds every hero in reach in place, flyers and champions too, until it wears off', () => {
    const game = field();
    const center = game.grid.idx(20, 6);
    const squire = marcher(game, 'squire', 20, 6);
    const gryphon = marcher(game, 'gryphon', 21, 7);
    const champion = marcher(game, 'knight', 19, 5);
    champion.champion = 'aldric';
    const outside = marcher(game, 'squire', 26, 6);
    const caught = [squire, gryphon, champion];
    const start = caught.map((u) => ({ x: u.x, y: u.y }));
    expect(game.castSpell('snare', center)).toBe(true);
    expect(game.mana).toBe(CONFIG.manaMax - SPELLS.snare.mana[0]);
    expect(game.spellCooldown.snare).toBe(SPELLS.snare.cooldown[0]);
    expect(outside.rootTimer, 'heroes beyond the radius go free').toBe(0);
    run(game, SPELLS.snare.power![0] - 0.2);
    caught.forEach((u, k) => {
      expect(u.x, `${u.kind} must not drift while snared`).toBe(start[k].x);
      expect(u.y).toBe(start[k].y);
    });
    expect(outside.x, 'an unsnared hero keeps marching').toBeLessThan(26);
    run(game, 1.5);
    expect(caught.every((u) => u.rootTimer === 0)).toBe(true);
    expect(squire.x, 'a freed hero marches on').toBeLessThan(start[0].x);
  });

  it('lets snared heroes keep striking what is already in reach', () => {
    const game = field();
    const squire = marcher(game, 'squire', 20, 6);
    const gnasher = game.spawnUnit('gnasher', game.grid.idx(21, 6));
    gnasher.stance = 'guard';
    gnasher.anchor = game.grid.idx(21, 6);
    expect(game.castSpell('snare', game.grid.idx(20, 6))).toBe(true);
    expect(gnasher.rootTimer, 'your own creatures are never snared').toBe(0);
    run(game, 2);
    expect(gnasher.hp).toBeLessThan(gnasher.maxHp);
    expect(game.tileOf(squire)).toBe(game.grid.idx(20, 6));
  });

  it('does not walk a snared hero along its path or jump it to the next tile', () => {
    const game = field();
    const u = game.spawnUnit('squire', game.grid.idx(8, 2));
    u.rootTimer = 1;
    u.path = [9, 10, 11].map((x) => game.grid.idx(x, 2));
    moveAlongPath(game, u, 1);
    expect(u.x).toBe(8);
    expect(u.path).toHaveLength(3);
  });

  it('never shortens a longer root already holding a hero', () => {
    const game = field();
    const squire = game.spawnUnit('squire', game.grid.idx(20, 6));
    game.spellLevel.snare = 3;
    expect(game.castSpell('snare', game.grid.idx(20, 6))).toBe(true);
    game.spellLevel.snare = 1;
    game.spellCooldown.snare = 0;
    expect(game.castSpell('snare', game.grid.idx(20, 6))).toBe(true);
    expect(squire.rootTimer).toBe(SPELLS.snare.power![2]);
  });

  it('can be laid on an empty route ahead of the heroes, but needs open ground', () => {
    const game = field();
    expect(game.castSpell('snare', game.grid.idx(0, 6))).toBe(false);
    expect(game.castSpell('snare', -1)).toBe(false);
    expect(game.mana).toBe(CONFIG.manaMax);
    expect(game.castSpell('snare', game.grid.idx(16, 6))).toBe(true);
  });
});

describe('empowering', () => {
  it('spends souls to raise a spell, up to level 3', () => {
    const game = makeGame(FIELD, { heroAI: false, resources: { souls: 50 } });
    expect(game.empowerSpell('bolt')).toBe(true);
    expect(game.resources.souls).toBe(50 - CONFIG.spellEmpowerCost[0]);
    expect(game.spellStat('bolt', 'power')).toBe(SPELLS.bolt.power![1]);
    expect(game.empowerSpell('bolt'), 'level 3 costs more souls than are left').toBe(false);
    game.resources.souls = 1000;
    expect(game.empowerSpell('bolt')).toBe(true);
    expect(game.empowerSpell('bolt')).toBe(false);
    expect(game.spellLevel.bolt).toBe(3);
  });

  it('a level-3 Cave-in buries a wider area', () => {
    const game = field();
    game.spellLevel.cavein = 3;
    expect(game.caveInTiles(game.grid.idx(16, 6))).toHaveLength(25);
  });
});
