import type { Game } from './sim/game';
import type { Difficulty } from './sim/types';
import { restoreGame, serializeGame, type SaveData } from './sim/save';

export const SAVE_KEY = 'burrowlord.save';
/** Bump when the save format itself changes; a new build invalidates saves anyway, since its game code may not fit them. */
const SAVE_VERSION = 1;

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface Stored {
  version: number;
  build: string;
  seed: number;
  wave: number;
  /** Missing from saves made before there were difficulties, which were all medium. */
  difficulty?: Difficulty;
  data: SaveData;
}

/** Overwrites the one save slot; false if the browser refused to store it, so the game just carries on unsaved. */
export function writeSave(storage: SaveStorage, game: Game, build: string): boolean {
  const stored: Stored = { version: SAVE_VERSION, build, seed: game.seed, wave: game.waves?.sent ?? 0, difficulty: game.level(), data: serializeGame(game) };
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(stored));
    return true;
  } catch (e) {
    console.warn('Could not save the run', e);
    return false;
  }
}

/** The saved run's map, wave and difficulty, without restoring it; null if there is none this build can load. */
export function peekSave(storage: SaveStorage, build: string): { seed: number; wave: number; difficulty: Difficulty } | null {
  const stored = read(storage, build);
  return stored && { seed: stored.seed, wave: stored.wave, difficulty: stored.difficulty ?? 'medium' };
}

/** The saved game, or null; a save that cannot be restored is thrown away. */
export function loadSave(storage: SaveStorage, build: string): Game | null {
  const stored = read(storage, build);
  if (!stored) return null;
  try {
    return restoreGame(stored.data);
  } catch (e) {
    console.warn('Discarding a save that cannot be restored', e);
    clearSave(storage);
    return null;
  }
}

export function clearSave(storage: SaveStorage): void {
  storage.removeItem(SAVE_KEY);
}

function read(storage: SaveStorage, build: string): Stored | null {
  const raw = storage.getItem(SAVE_KEY);
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as Stored;
    if (stored.version === SAVE_VERSION && stored.build === build && stored.data) return stored;
  } catch {
    // An unreadable slot is treated like a stale one.
  }
  clearSave(storage);
  return null;
}
