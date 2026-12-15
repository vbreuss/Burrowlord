import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { CONFIG, SPELL_KINDS, SPELLS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { restoreGame, serializeGame } from '../src/sim/save';
import { makeGame, RICH, run, runUntil } from './helpers';

const FIELD = [
  '################',
  '#Hccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '#cccccccccccccc#',
  '################',
];

function field(): Game {
  const game = makeGame(FIELD, { heroAI: false, resources: RICH });
  game.mana = CONFIG.manaMax;
  return game;
}

/** Grows the Core one era through its own research, as in play. */
function growCore(game: Game): void {
  const era = game.era();
  expect(game.queueTech(game.heart.id, game.nextEra()!)).toBe(true);
  expect(runUntil(game, () => game.era() > era, 120)).not.toBeNull();
}

describe('spell slots', () => {
  it('start with the Soul Snare slotted and the Ember Bolt and the Cave-in known beside it', () => {
    const game = field();
    expect(game.loadout()).toEqual(['snare']);
    expect(game.knownSpells()).toEqual(['bolt', 'cavein', 'snare']);
    expect(SPELL_KINDS.filter((k) => SPELLS[k].era === 1), 'the later spells come with later eras').toEqual(['bolt', 'cavein', 'snare']);
  });

  it('grow with the era: one, two, three, then four, each new slot opening empty and announced', () => {
    const game = field();
    const counts = [game.spellSlotCount()];
    for (let k = 0; k < 3; k++) {
      growCore(game);
      if (game.spellSlotCount() > counts.at(-1)!) expect(game.loadout().at(-1), 'the new slot').toBeNull();
      counts.push(game.spellSlotCount());
    }
    expect(counts).toEqual([1, 2, 3, 4]);
    expect(game.loadout()).toEqual(['snare', null, null, null]);
    const announced = game.messages.filter((m) => m.text === t().log.spellSlotOpened);
    expect(announced, 'every new era says so').toHaveLength(3);
    expect(announced.every((m) => m.level === 'info')).toBe(true);
  });

  it('only cast what is slotted, and say why not', () => {
    const game = field();
    const center = game.grid.idx(20, 6);
    expect(game.castSpell('cavein', center)).toBe(false);
    expect(game.messages.at(-1)!.text).toBe(t().problems.spellNotSlotted(t().spells.cavein));
    expect(game.mana, 'a refused spell costs nothing').toBe(CONFIG.manaMax);
    expect(game.slotSpell(0, 'cavein')).toBe(true);
    expect(game.castSpell('cavein', center)).toBe(true);
    expect(game.castSpell('snare', game.grid.idx(26, 6)), 'the Snare left its slot').toBe(false);
  });
});

describe('swapping', () => {
  /** A second-era Core, for two slots to trade between. */
  function twoSlots(): Game {
    const game = field();
    game.techs.add('era2');
    return game;
  }

  it('puts a known spell into a slot, and moves a slotted one by trading places', () => {
    const game = twoSlots();
    expect(game.slotSpell(1, 'cavein')).toBe(true);
    expect(game.loadout()).toEqual(['snare', 'cavein']);
    expect(game.slotSpell(0, 'cavein')).toBe(true);
    expect(game.loadout(), 'the Cave-in moved and the Snare took its old slot').toEqual(['cavein', 'snare']);
    expect(game.slotSpell(0, 'cavein'), 'a spell already in the slot stays').toBe(true);
    expect(game.loadout()).toEqual(['cavein', 'snare']);
  });

  it('works during a wave as in a break', () => {
    const game = field();
    game.spawnUnit('squire', game.grid.idx(26, 6)).stance = 'aggressive';
    expect(game.slotSpell(0, 'cavein')).toBe(true);
  });

  it('keeps a spell on cooldown locked in its slot until it is ready', () => {
    const game = twoSlots();
    expect(game.castSpell('snare', game.grid.idx(20, 6))).toBe(true);
    expect(game.spellLocked('snare')).toBe(true);
    expect(game.slotSpell(0, 'cavein'), 'the Snare cannot be swapped out').toBe(false);
    expect(game.messages.at(-1)!.text).toBe(t().problems.spellLocked(t().spells.snare));
    expect(game.slotSpell(1, 'snare'), 'nor moved to another slot').toBe(false);
    expect(game.loadout()).toEqual(['snare', null]);
    expect(game.slotSpell(1, 'cavein'), 'the other slot is free to change').toBe(true);
    run(game, SPELLS.snare.cooldown[0] + 0.1);
    expect(game.spellLocked('snare')).toBe(false);
    expect(game.slotSpell(0, 'bolt')).toBe(true);
    expect(game.loadout()).toEqual(['bolt', 'cavein']);
  });
});

describe('empowering', () => {
  it('raises a spell that is not slotted, and its level stays with it once slotted', () => {
    const game = field();
    expect(game.empowerSpell('cavein')).toBe(true);
    expect(game.spellLevel.cavein).toBe(2);
    game.slotSpell(0, 'cavein');
    expect(game.spellStat('cavein', 'power')).toBe(SPELLS.cavein.power![1]);
  });
});

describe('mana cap', () => {
  it('grows by 25 with each era, without filling the pool', () => {
    const game = field();
    expect(game.manaCap()).toBe(100);
    for (const cap of [125, 150, 175]) {
      game.mana = 0;
      growCore(game);
      expect(game.manaCap()).toBe(cap);
      expect(game.mana, 'only the usual regeneration came in').toBeLessThan(cap - CONFIG.manaMaxPerEra);
    }
    run(game, 200);
    expect(game.mana).toBe(175);
  });
});

describe('saving', () => {
  it('keeps the loadout', () => {
    const game = field();
    game.techs.add('era2');
    game.techs.add('era3');
    game.slotSpell(0, 'cavein');
    game.slotSpell(1, 'snare');
    game.slotSpell(2, 'bolt');
    const loaded = restoreGame(JSON.parse(JSON.stringify(serializeGame(game))));
    expect(loaded.loadout()).toEqual(['cavein', 'snare', 'bolt']);
  });
});
