import { describe, expect, it, vi } from 'vitest';
import { Game } from '../src/sim/game';
import { SAVE_VERSION } from '../src/sim/save';
import { listSaves, loadNamedSave, loadSave, peekSave, SAVE_KEY, SAVES_KEY, snapshot, writeNamedSave, writeSave, type SaveStorage } from '../src/save-slot';

// One migration, as if the game had since renamed `mana` to `essence`, which it reads back as `mana` to keep these tests runnable.
vi.mock('../src/sim/migrations', () => ({
  MIGRATIONS: [
    (game: Record<string, unknown>) => {
      game.mana = (game.essence as number) * 2;
      delete game.essence;
    },
  ],
}));

function memoryStorage(): SaveStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
}

/** Rewrites a save of the current version as version 1 would have stored it, with `essence` at half of `mana`. */
function asVersion1(json: string): string {
  const stored = JSON.parse(json);
  stored.version = 1;
  for (const data of [stored.data, stored.waveStart?.data].filter(Boolean)) {
    const fields = data.root.$o;
    fields.essence = fields.mana / 2;
    delete fields.mana;
  }
  return JSON.stringify(stored);
}

describe('migrating a save', () => {
  it('counts each migration as a save version', () => {
    expect(SAVE_VERSION).toBe(2);
  });

  it('upgrades an older autosave and its wave start once, and stores the result', () => {
    const storage = memoryStorage();
    const game = Game.create(4242);
    game.mana = 40;
    const start = snapshot(game);
    game.mana = 60;
    writeSave(storage, game, start);
    storage.setItem(SAVE_KEY, asVersion1(storage.getItem(SAVE_KEY)!));

    expect(peekSave(storage)).toEqual({ seed: 4242, wave: 0, difficulty: 'medium' });
    expect(JSON.parse(storage.getItem(SAVE_KEY)!).version, 'the migrated save replaces the old one').toBe(SAVE_VERSION);
    const loaded = loadSave(storage)!;
    expect(loaded.game.mana).toBe(60);
    expect(loaded.game).not.toHaveProperty('essence');
    expect(loaded.waveStart!.data.root).not.toHaveProperty('$o.essence');
  });

  it('upgrades an older named save', () => {
    const storage = memoryStorage();
    const game = Game.create(4242);
    game.mana = 30;
    writeNamedSave(storage, 'Old', snapshot(game), 1000);
    storage.setItem(`${SAVES_KEY}/Old`, asVersion1(storage.getItem(`${SAVES_KEY}/Old`)!));
    expect(loadNamedSave(storage, 'Old')!.mana).toBe(30);
    expect(listSaves(storage).map((s) => s.name)).toEqual(['Old']);
  });

  it('throws away an older save that cannot be restored', () => {
    const storage = memoryStorage();
    writeNamedSave(storage, 'Broken', snapshot(Game.create(4242)), 1000);
    const stored = JSON.parse(asVersion1(storage.getItem(`${SAVES_KEY}/Broken`)!));
    stored.data.root = { $r: 7 };
    storage.setItem(`${SAVES_KEY}/Broken`, JSON.stringify(stored));
    expect(loadNamedSave(storage, 'Broken')).toBeNull();
    expect(listSaves(storage)).toEqual([]);
  });
});
