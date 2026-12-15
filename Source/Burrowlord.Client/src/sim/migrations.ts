import { BUILDINGS } from './config';
import type { BuildingKind } from './types';

/**
 * Upgrades for saves made by older builds, oldest first: `MIGRATIONS[i]` turns a game saved at version `i + 1` into one of
 * version `i + 2`, so appending one is all it takes to bump the save version. A save is the game's object graph as it was,
 * so a change to the shape of that state (a renamed or restructured field, a new one the game cannot do without) needs a
 * migration here. Each gets the restored game, whose classes are already the current ones but whose fields are still the
 * old ones. Never change or remove a migration that has shipped: saves out there still go through it.
 */
export const MIGRATIONS: ((game: Record<string, any>) => void)[] = [
  // 1 → 2: the keeper's own units walk through the keeper's standing towers.
  (game) => {
    const grid = game.grid;
    grid.ownPassable = new Uint8Array(grid.width * grid.height);
    for (const b of game.buildings) {
      if (b.faction !== 'keeper' || !BUILDINGS[b.kind as BuildingKind].garrison) continue;
      for (let y = b.y; y < b.y + b.size; y++) {
        for (let x = b.x; x < b.x + b.size; x++) {
          const i = y * grid.width + x;
          if (grid.occupant[i] === b.id && !grid.passable[i]) grid.ownPassable[i] = 1;
        }
      }
    }
  },
];
