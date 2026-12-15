import { Game, type GameOptions } from '../src/sim/game';
import { parseAscii, upscale } from '../src/sim/map';
import type { Building } from '../src/sim/types';

/** Plenty of everything so tests only run out of resources when they mean to. */
export const RICH = { gold: 10000, stone: 10000, iron: 10000, fungus: 10000, souls: 1000, crystal: 1000 };

/** Each character of the drawing becomes a 2x2 square of tiles, as on generated maps, so tile coordinates are twice the character's column and row. */
export function makeGame(rows: string[], options: GameOptions = {}): Game {
  return new Game(upscale(parseAscii(rows), 2), { diglings: 0, ...options });
}

/** A standing Dark Archive at the tile, upgraded to `level`, which opens research up to era `level + 1`. */
export function addArchive(game: Game, x: number, y: number, level = 3): Building {
  const b = game.addBuilding('archive', x, y, true);
  b.level = level;
  return b;
}

export function run(game: Game, seconds: number, dt = 0.05): void {
  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) game.step(dt);
}

/** Steps until the predicate holds; returns the simulated seconds it took, or null on timeout. */
export function runUntil(game: Game, predicate: () => boolean, maxSeconds: number, dt = 0.05): number | null {
  const steps = Math.round(maxSeconds / dt);
  for (let k = 0; k < steps; k++) {
    if (predicate()) return k * dt;
    game.step(dt);
  }
  return predicate() ? maxSeconds : null;
}

/** A small home with the heart in the top-left corner; rock, gold and iron to the east. */
export const HOME = [
  '############',
  '#Hcccccccrr#',
  '#ccccccccrr#',
  '#ccccccccgi#',
  '#cccccccc..#',
  '############',
];
