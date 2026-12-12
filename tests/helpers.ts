import { Game, type GameOptions } from '../src/sim/game';
import { parseAscii } from '../src/sim/map';

export function makeGame(rows: string[], options: GameOptions = {}): Game {
  return new Game(parseAscii(rows), { diglings: 0, waves: [], ...options });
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
