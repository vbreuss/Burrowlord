import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { restoreGame, serializeGame } from '../src/sim/save';
import { clearSave, loadSave, peekSave, SAVE_KEY, writeSave, type SaveStorage } from '../src/save-slot';
import { RICH, run } from './helpers';

/** A real generated map with digging, a manned tower, training and heroes on the way in. */
function playGame(): Game {
  const game = Game.create(4242, { objectives: true, resources: RICH });
  const heart = game.heart;
  game.markDigRect(heart.x - 12, heart.y - 12, heart.x + heart.size + 12, heart.y + heart.size + 12);
  game.queueUnit(heart.id, 'gnasher');
  run(game, 40);
  const spot = findTowerSpot(game);
  const tower = game.placeBuilding('bonetower', spot.x, spot.y)!;
  run(game, 40);
  const gnasher = game.units.find((u) => u.kind === 'gnasher');
  if (gnasher) game.orderGarrison([gnasher.id], tower.id);
  game.waves!.callEarly(game);
  run(game, 25);
  return game;
}

function findTowerSpot(game: Game): { x: number; y: number } {
  const c = game.center(game.heart);
  for (let r = 4; r < 30; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = Math.round(c.x) + dx;
        const y = Math.round(c.y) + dy;
        if (game.placementProblem('bonetower', x, y) === null) return { x, y };
      }
    }
  }
  throw new Error('No room for a tower');
}

const snapshot = (game: Game) => JSON.stringify(serializeGame(game));

let played: ReturnType<typeof serializeGame> | null = null;
/** Playing the opening takes a while, so it is played once and every test gets its own copy. */
function playedGame(): Game {
  played ??= serializeGame(playGame());
  return restoreGame(played);
}

function memoryStorage(): SaveStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
}

describe('saving a game', () => {
  it('a restored game plays on exactly like the original', () => {
    const original = playGame();
    expect(original.heroes().length, 'heroes must be on the map so their state is part of the save').toBeGreaterThan(0);
    const copy = restoreGame(JSON.parse(JSON.stringify(serializeGame(original))));
    expect(snapshot(copy), 'restoring alone must not change anything').toBe(snapshot(original));
    run(original, 60);
    run(copy, 60);
    expect(snapshot(copy), 'the same inputs from the same state must give the same game').toBe(snapshot(original));
  }, 30000);

  it('keeps shared objects shared, so the Core is still one of the buildings', () => {
    const copy = restoreGame(serializeGame(playedGame()));
    expect(copy.buildings).toContain(copy.heart);
    expect(copy.portal === null || copy.buildings.includes(copy.portal)).toBe(true);
  });

  it('keeps tower XP and which tower owns a hero’s status', () => {
    const game = playedGame();
    const tower = game.buildings.find((b) => b.kind === 'bonetower')!;
    const hero = game.heroes()[0];
    tower.xp = 12.5;
    hero.statuses.slow = { time: 3, stacks: 1, strength: 0.5, immune: 0, source: tower.id };
    const copy = restoreGame(JSON.parse(JSON.stringify(serializeGame(game))));
    expect(copy.building(tower.id)!.xp).toBe(12.5);
    expect(copy.towerRank(copy.building(tower.id)!)).toBe(game.towerRank(tower));
    expect(copy.units.find((u) => u.id === hero.id)!.statuses.slow!.source).toBe(tower.id);
  });

  it('drops pending render effects, so a restored game does not replay old explosions', () => {
    const game = playedGame();
    game.effects.push({ type: 'harvest', x: 1, y: 1 });
    expect(restoreGame(serializeGame(game)).effects).toHaveLength(0);
  });
});

describe('the save slot', () => {
  it('stores one run and gives back its seed, wave and game', () => {
    const storage = memoryStorage();
    const game = playedGame();
    expect(writeSave(storage, game, 'b1')).toBe(true);
    expect(peekSave(storage, 'b1')).toEqual({ seed: 4242, wave: game.waves!.sent, difficulty: 'medium' });
    expect(snapshot(loadSave(storage, 'b1')!)).toBe(snapshot(game));
  });

  it('keeps the difficulty of a run, and reads a save from before there were difficulties as medium', () => {
    const storage = memoryStorage();
    const hard = Game.create(77, { difficulty: 'hard' });
    writeSave(storage, hard, 'b1');
    expect(peekSave(storage, 'b1')!.difficulty).toBe('hard');
    const restored = loadSave(storage, 'b1')!;
    expect(restored.level()).toBe('hard');
    expect(restored.waves!.next).toEqual(hard.waves!.next);

    const stored = JSON.parse(storage.getItem(SAVE_KEY)!);
    delete stored.difficulty;
    delete stored.data.root.$o.difficulty;
    const waves = Object.values(stored.data.root.$o).find((v) => (v as { $c?: string }).$c === 'WaveDirector') as { $o: Record<string, unknown> };
    delete waves.$o.difficulty;
    storage.setItem(SAVE_KEY, JSON.stringify(stored));
    expect(peekSave(storage, 'b1')!.difficulty).toBe('medium');
    const old = loadSave(storage, 'b1')!;
    expect(old.level()).toBe('medium');
    expect(old.waves!.next).toEqual(Game.create(77).waves!.next);
  });

  it('rejects and removes a save from another build, whose game code may no longer fit it', () => {
    const storage = memoryStorage();
    writeSave(storage, playedGame(), 'old');
    expect(peekSave(storage, 'new')).toBeNull();
    expect(loadSave(storage, 'new')).toBeNull();
    expect(storage.items.has(SAVE_KEY), 'a stale save is thrown away').toBe(false);
  });

  it('rejects and removes a corrupt save instead of crashing', () => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, '{"version":1,"build":"b1","seed":1,"wave":1,"data":{"root":{"$r":7}}}');
    expect(loadSave(storage, 'b1')).toBeNull();
    expect(storage.items.has(SAVE_KEY)).toBe(false);
  });

  it('keeps playing when storage is full', () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(writeSave(storage, playedGame(), 'b1')).toBe(false);
  });

  it('clears the slot', () => {
    const storage = memoryStorage();
    writeSave(storage, playedGame(), 'b1');
    clearSave(storage);
    expect(peekSave(storage, 'b1')).toBeNull();
  });
});
