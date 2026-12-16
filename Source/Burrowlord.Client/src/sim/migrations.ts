import { BUILDINGS, TECHS } from './config';
import type { BuildingKind, TechId } from './types';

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
  // 2 → 3: the Forge and the Bone Sanctum are gone and the Archive researches what they did, so each one is taken down and
  // refunded with whatever research it had queued. Their costs are written out here because the buildings no longer exist.
  (game) => {
    const costs: Record<string, Record<string, number>> = { forge: { stone: 120, iron: 50 }, sanctum: { stone: 120, gold: 60, iron: 40 } };
    for (const b of game.buildings.filter((b: { kind: string }) => costs[b.kind])) {
      game.refund(costs[b.kind]);
      for (const q of b.queue) if (q.type === 'tech') game.refund(TECHS[q.tech as TechId].cost);
      game.removeBuilding(b);
    }
  },
  // 3 → 4: ruined towers and Archives mend themselves instead of Diglings rebuilding them for a fee.
  (game) => {
    delete game.rebuildWarnedAt;
    for (const b of game.buildings) delete b.rebuildPaid;
  },
  // 4 → 5: the Gnasher goal moved from third to second to last and calling a wave early before the Brazier. A goal between them moves back one;
  // one from the Brazier to the call goes back to the call, and the goals already met after it are passed again at once.
  (game) => {
    if (game.objective >= 3 && game.objective <= 6) game.objective--;
    else if (game.objective >= 7 && game.objective <= 9) game.objective = 6;
  },
  // 5 → 6: waves keep a perfect streak and the waves a Core shard got away from.
  (game) => {
    if (!game.waves) return;
    game.waves.streak = 0;
    game.waves.flawed = [];
  },
];
