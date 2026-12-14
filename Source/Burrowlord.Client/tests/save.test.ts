import { describe, expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { restoreGame, SAVE_VERSION, serializeGame } from '../src/sim/save';
import { clearSave, deleteNamedSave, listSaves, loadNamedSave, loadSave, peekSave, SAVE_KEY, SAVES_KEY, snapshot as snapshotOf, writeNamedSave, writeSave, type SaveStorage } from '../src/save-slot';
import { STEP } from '../src/loop';
import { RICH, run } from './helpers';
import saveV1 from './fixtures/save-v1.json?raw';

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
    expect(writeSave(storage, game, null)).toBe(true);
    expect(peekSave(storage)).toEqual({ seed: 4242, wave: game.waves!.sent, difficulty: 'medium' });
    expect(snapshot(loadSave(storage)!.game)).toBe(snapshot(game));
  });

  it('keeps the moment the latest wave was sent with the autosave, so a reload can still save the start of that wave', () => {
    const storage = memoryStorage();
    const game = playedGame();
    const start = snapshotOf(game);
    run(game, 5);
    writeSave(storage, game, start);
    expect(loadSave(storage)!.waveStart).toEqual(start);
  });

  it('keeps the difficulty of a run, and reads a save from before there were difficulties as medium', () => {
    const storage = memoryStorage();
    const hard = Game.create(77, { difficulty: 'hard' });
    writeSave(storage, hard, null);
    expect(peekSave(storage)!.difficulty).toBe('hard');
    const restored = loadSave(storage)!.game;
    expect(restored.level()).toBe('hard');
    expect(restored.waves!.next).toEqual(hard.waves!.next);

    const stored = JSON.parse(storage.getItem(SAVE_KEY)!);
    delete stored.difficulty;
    delete stored.data.root.$o.difficulty;
    const waves = Object.values(stored.data.root.$o).find((v) => (v as { $c?: string }).$c === 'WaveDirector') as { $o: Record<string, unknown> };
    delete waves.$o.difficulty;
    storage.setItem(SAVE_KEY, JSON.stringify(stored));
    expect(peekSave(storage)!.difficulty).toBe('medium');
    const old = loadSave(storage)!.game;
    expect(old.level()).toBe('medium');
    expect(old.waves!.next).toEqual(Game.create(77).waves!.next);
  });

  it('keeps a save across builds, so a reload after restarting the dev server or deploying still offers the run', () => {
    const storage = memoryStorage();
    writeSave(storage, playedGame(), null);
    storage.setItem(SAVE_KEY, storage.getItem(SAVE_KEY)!.replace('{"version":1,', '{"version":1,"build":"mxmd4ak8",'));
    expect(peekSave(storage), 'a save written while saves were still stamped with a build ID').not.toBeNull();
    expect(loadSave(storage)!.waveStart, 'such a save has no wave start yet').toBeNull();
  });

  it('rejects and removes a save from a newer build, which this game code may not fit', () => {
    const storage = memoryStorage();
    writeSave(storage, playedGame(), null);
    storage.setItem(SAVE_KEY, storage.getItem(SAVE_KEY)!.replace(`{"version":${SAVE_VERSION},`, `{"version":${SAVE_VERSION + 1},`));
    expect(peekSave(storage)).toBeNull();
    expect(loadSave(storage)).toBeNull();
    expect(storage.items.has(SAVE_KEY), 'a stale save is thrown away').toBe(false);
  });

  it('rejects and removes a corrupt save instead of crashing', () => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, '{"version":1,"seed":1,"wave":1,"data":{"root":{"$r":7}}}');
    expect(loadSave(storage)).toBeNull();
    expect(storage.items.has(SAVE_KEY)).toBe(false);
  });

  it('keeps playing when storage is full', () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(writeSave(storage, playedGame(), null)).toBe(false);
  });

  it('clears the slot', () => {
    const storage = memoryStorage();
    writeSave(storage, playedGame(), null);
    clearSave(storage);
    expect(peekSave(storage)).toBeNull();
  });
});

describe('a save from an older build', () => {
  it('still loads and plays on, so a change to the shape of the game needs a migration in migrations.ts', () => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, saveV1);
    const loaded = loadSave(storage)!;
    expect(loaded, 'the version 1 save must load').not.toBeNull();
    const current = playedGame();
    const fields = (o: object) => Object.keys(o).sort();
    for (const [old, now] of [[loaded.game, current], [loaded.game.grid, current.grid], [loaded.game.waves!, current.waves!]] as const) {
      expect(fields(old), `the migrated ${now.constructor.name} must have the fields of a current one`).toEqual(fields(now));
    }
    expect(restoreGame(loaded.waveStart!.data).waves!.sent).toBe(loaded.waveStart!.wave);
    run(loaded.game, 20);
  }, 30000);
});

describe('named saves', () => {
  it('lists every save newest first and loads each back as it was', () => {
    const storage = memoryStorage();
    const early = playedGame();
    const late = playedGame();
    run(late, 5);
    expect(writeNamedSave(storage, 'Wall maze try', snapshotOf(early), 1000)).toBe(true);
    expect(writeNamedSave(storage, 'Before the Paladins', snapshotOf(late), 2000)).toBe(true);
    expect(listSaves(storage).map((s) => s.name)).toEqual(['Before the Paladins', 'Wall maze try']);
    expect(listSaves(storage)[0]).toEqual({ name: 'Before the Paladins', seed: 4242, wave: late.waves!.sent, difficulty: 'medium', savedAt: 2000 });
    expect(snapshot(loadNamedSave(storage, 'Wall maze try')!)).toBe(snapshot(early));
    expect(snapshot(loadNamedSave(storage, 'Before the Paladins')!)).toBe(snapshot(late));
  });

  it('replaces a save of the same name instead of listing it twice', () => {
    const storage = memoryStorage();
    const first = playedGame();
    const second = playedGame();
    run(second, 5);
    writeNamedSave(storage, 'Try', snapshotOf(first), 1000);
    writeNamedSave(storage, 'Try', snapshotOf(second), 2000);
    expect(listSaves(storage).map((s) => s.savedAt)).toEqual([2000]);
    expect(snapshot(loadNamedSave(storage, 'Try')!)).toBe(snapshot(second));
  });

  it('are untouched by the autosave and by the end of a run', () => {
    const storage = memoryStorage();
    const checkpoint = playedGame();
    writeNamedSave(storage, 'Checkpoint', snapshotOf(checkpoint), 1000);
    writeSave(storage, playedGame(), null);
    clearSave(storage);
    expect(snapshot(loadNamedSave(storage, 'Checkpoint')!)).toBe(snapshot(checkpoint));
  });

  it('deletes a save and its entry', () => {
    const storage = memoryStorage();
    writeNamedSave(storage, 'Gone', snapshotOf(playedGame()), 1000);
    deleteNamedSave(storage, 'Gone');
    expect(listSaves(storage)).toEqual([]);
    expect(storage.items.has(`${SAVES_KEY}/Gone`)).toBe(false);
  });

  it('drops a save that cannot be loaded from the list', () => {
    const storage = memoryStorage();
    writeNamedSave(storage, 'Broken', snapshotOf(playedGame()), 1000);
    storage.setItem(`${SAVES_KEY}/Broken`, '{"version":1,"seed":1,"wave":1,"data":{"root":{"$r":7}}}');
    expect(loadNamedSave(storage, 'Broken')).toBeNull();
    expect(listSaves(storage)).toEqual([]);
  });

  it('lists nothing new when the browser refuses to store a save', () => {
    const storage = memoryStorage();
    const setItem = storage.setItem;
    storage.setItem = (k, v) => {
      if (k !== SAVES_KEY) throw new Error('QuotaExceededError');
      setItem(k, v);
    };
    expect(writeNamedSave(storage, 'Too big', snapshotOf(playedGame()), 1000)).toBe(false);
    expect(listSaves(storage)).toEqual([]);
  });
});

describe('the moment a wave is sent', () => {
  it('has none of that wave\'s heroes on the map yet, so a save of it starts the wave afresh', () => {
    const game = Game.create(4242, { objectives: true });
    // Stepping through the whole countdown to wave 1 takes close to the 5 s test timeout on a slow runner.
    game.waves!.nextAt = game.time + 10 * STEP;
    while (game.waves!.sent === 0) game.step(STEP);
    expect(game.heroes().filter((h) => h.wave === 1), 'the step that sends wave 1 must not also bring out its first hero').toHaveLength(0);
    game.step(STEP);
    expect(game.heroes().filter((h) => h.wave === 1), 'the first hero comes out on the very next step').toHaveLength(1);
  });
});
