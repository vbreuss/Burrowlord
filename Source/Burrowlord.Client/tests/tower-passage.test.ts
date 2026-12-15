import { describe, expect, it } from 'vitest';
import type { Game } from '../src/sim/game';
import type { Building } from '../src/sim/types';
import { makeGame, RICH, run, runUntil } from './helpers';

const MAP = [
  '###################',
  '#Hcccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '#ccccccccccccccccc#',
  '###################',
];

/** A Bone Tower at (12, 6), within the Core's power, walled in on every side by eight more. */
function enclosed(): { g: Game; inner: Building } {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const [x, y] of [[10, 4], [12, 4], [14, 4], [10, 6], [14, 6], [10, 8], [12, 8], [14, 8]]) g.addBuilding('bonetower', x, y, true);
  return { g, inner: g.addBuilding('bonetower', 12, 6, true) };
}

describe('walking through towers', () => {
  it('lets only the keeper units walk over the keeper towers', () => {
    const { g } = enclosed();
    const tile = g.grid.idx(10, 6);
    expect(g.grid.isWalkable(tile)).toBe(false);
    expect(g.grid.isWalkable(tile, true)).toBe(true);
  });

  it('has a Digling mend a tower walled in by other towers', () => {
    const { g, inner } = enclosed();
    inner.hp = inner.maxHp / 2;
    g.spawnUnit('digling', g.grid.idx(22, 8));
    expect(runUntil(g, () => inner.hp >= inner.maxHp, 60)).not.toBeNull();
  });

  it('lets a creature man a tower walled in by other towers', () => {
    const { g, inner } = enclosed();
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(22, 8));
    expect(g.orderGarrison([gnasher.id], inner.id)).toBe(1);
    run(g, 15);
    expect(inner.garrison).toEqual([gnasher]);
  });

  it('leaves keeper units where they stand when a tower goes up over them', () => {
    const g = makeGame(MAP, { resources: RICH, heroAI: false });
    const digling = g.spawnUnit('digling', g.grid.idx(10, 6));
    g.addBuilding('bonetower', 10, 6, true);
    expect(g.tileOf(digling)).toBe(g.grid.idx(10, 6));
  });
});
