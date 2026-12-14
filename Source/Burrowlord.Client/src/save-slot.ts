import type { Game } from './sim/game';
import type { Difficulty } from './sim/types';
import { restoreGame, SAVE_VERSION, serializeGame, type SaveData } from './sim/save';

/** The autosave, which the start screen offers to continue and which ends with its run. */
export const SAVE_KEY = 'burrowlord.save';
/** The index of the named saves; each save itself is stored under this key, a slash and its name. */
export const SAVES_KEY = 'burrowlord.saves';

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A game frozen at one moment, with what a list of saves shows about it. */
export interface Snapshot {
  seed: number;
  wave: number;
  difficulty: Difficulty;
  /** Game time of the moment, so the player can be told how far back a save goes. */
  time: number;
  data: SaveData;
}

export interface SaveInfo {
  name: string;
  seed: number;
  wave: number;
  difficulty: Difficulty;
  savedAt: number;
}

interface Stored {
  version: number;
  seed: number;
  wave: number;
  /** Missing from saves made before there were difficulties, which were all medium. */
  difficulty?: Difficulty;
  data: SaveData;
  /** The autosave's run as its latest wave was sent; missing from autosaves made before there were named saves. */
  waveStart?: Snapshot;
}

export function snapshot(game: Game): Snapshot {
  return { seed: game.seed, wave: game.waves?.sent ?? 0, difficulty: game.level(), time: game.time, data: serializeGame(game) };
}

/** Overwrites the autosave; false if the browser refused to store it, so the game just carries on unsaved. */
export function writeSave(storage: SaveStorage, game: Game, waveStart: Snapshot | null): boolean {
  const { seed, wave, difficulty, data } = snapshot(game);
  return put(storage, SAVE_KEY, { version: SAVE_VERSION, seed, wave, difficulty, data, waveStart: waveStart ?? undefined });
}

/** The saved run's map, wave and difficulty, without restoring it; null if there is none this version can load. */
export function peekSave(storage: SaveStorage): { seed: number; wave: number; difficulty: Difficulty } | null {
  const stored = read(storage, SAVE_KEY);
  return stored && { seed: stored.seed, wave: stored.wave, difficulty: stored.difficulty ?? 'medium' };
}

/** The autosaved game and the moment its latest wave was sent, or null; a save that cannot be restored is thrown away. */
export function loadSave(storage: SaveStorage): { game: Game; waveStart: Snapshot | null } | null {
  const stored = read(storage, SAVE_KEY);
  const game = stored && restore(storage, SAVE_KEY, stored.data);
  return game ? { game, waveStart: stored!.waveStart ?? null } : null;
}

export function clearSave(storage: SaveStorage): void {
  storage.removeItem(SAVE_KEY);
}

/** The named saves, newest first. */
export function listSaves(storage: SaveStorage): SaveInfo[] {
  try {
    const list = JSON.parse(storage.getItem(SAVES_KEY) ?? '[]') as SaveInfo[];
    return Array.isArray(list) ? list.sort((a, b) => b.savedAt - a.savedAt) : [];
  } catch {
    return [];
  }
}

/** Stores the snapshot under the name, replacing a save of that name; false if the browser refused it. */
export function writeNamedSave(storage: SaveStorage, name: string, snap: Snapshot, savedAt: number): boolean {
  const { seed, wave, difficulty, data } = snap;
  if (!put(storage, `${SAVES_KEY}/${name}`, { version: SAVE_VERSION, seed, wave, difficulty, data })) return false;
  const others = listSaves(storage).filter((s) => s.name !== name);
  if (put(storage, SAVES_KEY, [{ name, seed, wave, difficulty, savedAt }, ...others])) return true;
  storage.removeItem(`${SAVES_KEY}/${name}`);
  return false;
}

/** The named save's game, or null; a save that cannot be loaded is deleted. */
export function loadNamedSave(storage: SaveStorage, name: string): Game | null {
  const stored = read(storage, `${SAVES_KEY}/${name}`);
  const game = stored && restore(storage, `${SAVES_KEY}/${name}`, stored.data);
  if (!game) deleteNamedSave(storage, name);
  return game;
}

export function deleteNamedSave(storage: SaveStorage, name: string): void {
  storage.removeItem(`${SAVES_KEY}/${name}`);
  put(storage, SAVES_KEY, listSaves(storage).filter((s) => s.name !== name));
}

function put(storage: SaveStorage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn('Could not save the run', e);
    return false;
  }
}

function restore(storage: SaveStorage, key: string, data: SaveData): Game | null {
  try {
    return restoreGame(data);
  } catch (e) {
    console.warn('Discarding a save that cannot be restored', e);
    storage.removeItem(key);
    return null;
  }
}

function read(storage: SaveStorage, key: string): Stored | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as Stored;
    // A save from a newer build than this one, e.g. after a rollback, may hold anything.
    if (stored.version >= 1 && stored.version <= SAVE_VERSION && stored.data) return stored.version === SAVE_VERSION ? stored : upgrade(storage, key, stored);
  } catch {
    // An unreadable slot is treated like a stale one.
  }
  storage.removeItem(key);
  return null;
}

/** The save migrated to this build's version and stored again, so it is migrated only once; null if it cannot be. */
function upgrade(storage: SaveStorage, key: string, stored: Stored): Stored | null {
  const migrate = (data: SaveData) => serializeGame(restoreGame(data, stored.version));
  try {
    const waveStart = stored.waveStart && { ...stored.waveStart, data: migrate(stored.waveStart.data) };
    const upgraded = { ...stored, version: SAVE_VERSION, data: migrate(stored.data), waveStart };
    put(storage, key, upgraded);
    return upgraded;
  } catch (e) {
    console.warn('Discarding a save that cannot be migrated', e);
    storage.removeItem(key);
    return null;
  }
}
