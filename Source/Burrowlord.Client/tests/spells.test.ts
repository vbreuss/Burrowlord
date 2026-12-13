import { describe, expect, it } from 'vitest';
import { CONFIG, SPELLS } from '../src/sim/config';
import { Tile } from '../src/sim/types';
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
  it('strikes a hero for heavy damage, costs mana and goes on cooldown', () => {
    const game = field();
    const hero = game.spawnUnit('paladin', game.grid.idx(20, 6));
    expect(game.castSpell('bolt', hero.id)).toBe(true);
    expect(hero.maxHp - hero.hp, 'magic damage, so only ward softens it').toBe(game.mitigate(hero, SPELLS.bolt.power![0], true));
    expect(game.mana).toBe(CONFIG.manaMax - SPELLS.bolt.mana[0]);
    expect(game.castSpell('bolt', hero.id), 'a spell on cooldown cannot be cast again').toBe(false);
    run(game, SPELLS.bolt.cooldown[0] + 0.1);
    expect(game.castSpell('bolt', hero.id)).toBe(true);
  });

  it('refuses keeper creatures and an empty mana pool', () => {
    const game = field();
    const gnasher = game.spawnUnit('gnasher', game.grid.idx(12, 6));
    expect(game.castSpell('bolt', gnasher.id)).toBe(false);
    const poor = field(SPELLS.bolt.mana[0] - 1);
    const hero = poor.spawnUnit('squire', poor.grid.idx(20, 6));
    expect(poor.castSpell('bolt', hero.id)).toBe(false);
    expect(poor.messages.at(-1)!.text).toContain('mana');
  });
});

describe('Cave-in', () => {
  it('buries open floor, crushes heroes under it and shoves survivors and creatures aside', () => {
    const game = field();
    const center = game.grid.idx(20, 6);
    const paladin = game.spawnUnit('paladin', center);
    const squire = game.spawnUnit('squire', game.grid.idx(22, 6));
    const gnasher = game.spawnUnit('gnasher', game.grid.idx(20, 4));
    expect(game.castSpell('cavein', center)).toBe(true);
    for (const i of [center, game.grid.idx(22, 6), game.grid.idx(18, 6), game.grid.idx(20, 4), game.grid.idx(20, 8)]) expect(game.grid.tiles[i]).toBe(Tile.Rock);
    expect(game.grid.tiles[game.grid.idx(22, 8)], 'level 1 only buries a plus shape').toBe(Tile.Floor);
    expect(squire.dead, 'a squire cannot survive being crushed').toBe(true);
    expect(paladin.maxHp - paladin.hp).toBe(SPELLS.cavein.power![0]);
    for (const u of [paladin, gnasher]) expect(game.grid.isWalkable(game.tileOf(u)), 'survivors end up on open ground').toBe(true);
    expect(gnasher.hp, 'your own creatures are moved, not hurt').toBe(gnasher.maxHp);
  });

  it('refuses earth and buildings', () => {
    const game = field();
    expect(game.castSpell('cavein', game.grid.idx(0, 6))).toBe(false);
    expect(game.castSpell('cavein', game.grid.idx(game.heart.x + 2, game.heart.y + 2))).toBe(false);
    expect(game.mana).toBe(CONFIG.manaMax);
  });
});

describe('Call to Arms', () => {
  it('sends every fighter in the field to the spot, but not Diglings', () => {
    const game = field();
    const fighters = [game.spawnUnit('gnasher', game.grid.idx(10, 4)), game.spawnUnit('gnasher', game.grid.idx(12, 8))];
    const digling = game.spawnUnit('digling', game.grid.idx(10, 8));
    const spot = game.grid.idx(24, 6);
    expect(game.castSpell('call', spot)).toBe(true);
    run(game, 8);
    for (const f of fighters) expect(game.grid.idx(Math.round(f.x), Math.round(f.y))).toBe(spot);
    expect(digling.anchor).not.toBe(spot);
  });

  it('needs fighters to call', () => {
    const game = field();
    expect(game.castSpell('call', game.grid.idx(16, 6))).toBe(false);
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
    expect(game.caveInTiles(game.grid.idx(16, 6))).toHaveLength(41);
  });
});
