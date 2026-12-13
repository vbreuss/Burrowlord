import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { Tile } from '../src/sim/types';
import { isWorking, workProgress, workTarget } from '../src/render/work';
import { IdleTracker } from '../src/ui/feed';
import { HOME, makeGame, RICH, run, runUntil } from './helpers';

describe('game effects', () => {
  it('reports broken walls and delivered loot as they happen', () => {
    const g = makeGame(HOME, { diglings: 1, resources: { ...RICH, stone: 0 } });
    g.markDigRect(18, 2, 18, 2);
    expect(runUntil(g, () => g.effects.some((e) => e.type === 'broke'), 30)).not.toBeNull();
    expect(g.effects.find((e) => e.type === 'broke')).toMatchObject({ tile: g.grid.idx(18, 2), was: Tile.Rock });
    expect(runUntil(g, () => g.effects.some((e) => e.type === 'deliver'), 30)).not.toBeNull();
    expect(g.effects.find((e) => e.type === 'deliver')).toMatchObject({ resource: 'stone', amount: CONFIG.digYield.rock });
  });

  it('reports fungus harvests', () => {
    const g = makeGame(HOME, { diglings: 1, resources: RICH });
    g.addBuilding('farm', 10, 2, true);
    expect(runUntil(g, () => g.effects.some((e) => e.type === 'harvest'), 30)).not.toBeNull();
  });

  it('reports picking up and dropping creatures', () => {
    const g = makeGame(HOME, { diglings: 1, resources: RICH });
    const u = g.units[0];
    g.pickUp(u.id);
    g.drop(g.grid.idx(10, 6));
    expect(g.effects.map((e) => e.type)).toEqual(['pickup', 'drop']);
  });

  it('reports who strikes whom, and whether from afar', () => {
    const g = makeGame(HOME, { diglings: 0, resources: RICH });
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(10, 4));
    const squire = g.spawnUnit('squire', g.grid.idx(12, 4));
    expect(runUntil(g, () => g.effects.some((e) => e.type === 'strike' && e.unit === gnasher.id), 5)).not.toBeNull();
    expect(g.effects.find((e) => e.type === 'strike' && e.unit === gnasher.id)).toMatchObject({ ranged: false, x: squire.x, y: squire.y });
    const warlock = g.spawnUnit('warlock', g.grid.idx(10, 6));
    expect(runUntil(g, () => g.effects.some((e) => e.type === 'strike' && e.unit === warlock.id), 5)).not.toBeNull();
    expect(g.effects.find((e) => e.type === 'strike' && e.unit === warlock.id)).toMatchObject({ ranged: true });
  });

  it('keeps only the latest effects when nobody drains them', () => {
    const g = makeGame(HOME, { diglings: 1, resources: RICH });
    const u = g.units[0];
    for (let k = 0; k < 250; k++) {
      g.pickUp(u.id);
      g.drop(g.grid.idx(10, 6));
    }
    expect(g.effects.length).toBeLessThanOrEqual(200);
  });
});

describe('digling work display', () => {
  it('knows when a Digling is at its job, what it works on and how far along it is', () => {
    const g = makeGame(HOME, { diglings: 1, resources: RICH });
    const u = g.units[0];
    g.markDigRect(18, 2, 18, 2);
    expect(runUntil(g, () => isWorking(u), 30)).not.toBeNull();
    expect(u.activity).toBe('dig');
    expect(workTarget(g, u)).toEqual({ x: 18, y: 2 });
    const early = workProgress(g, u)!;
    run(g, CONFIG.digWork.rock / 2);
    expect(workProgress(g, u)!).toBeGreaterThan(early);
    expect(workProgress(g, u)!).toBeLessThanOrEqual(1);
  });

  it('shows nothing while walking or idle', () => {
    const g = makeGame(HOME, { diglings: 1, resources: RICH });
    const u = g.units[0];
    expect(isWorking(u)).toBe(false);
    expect(workProgress(g, u)).toBeNull();
    expect(workTarget(g, u)).toBeNull();
  });

  it('faces the relay of a power line it repairs, and tracks the repair', () => {
    const g = makeGame(HOME, { diglings: 0, resources: RICH });
    const relay = g.addBuilding('relay', 14, 6, true);
    const line = g.links[0];
    g.damageLink(line, line.maxHp / 2);
    const u = g.spawnUnit('digling', g.tilesAround(relay)[0]);
    expect(runUntil(g, () => isWorking(u), 10)).not.toBeNull();
    expect(u.activity).toBe('repair');
    expect(workTarget(g, u)).toEqual(g.center(relay));
    expect(workProgress(g, u)).toBeCloseTo(line.hp / line.maxHp);
  });
});

describe('IdleTracker', () => {
  const digling = (id: number, activity: 'idle' | 'dig') => ({ id, kind: 'digling', dead: false, activity, path: [] }) as never;

  it('counts Diglings only after they have had nothing to do for a while', () => {
    const t = new IdleTracker();
    expect(t.update(0, [digling(1, 'idle'), digling(2, 'dig')], 3)).toEqual([]);
    expect(t.update(2, [digling(1, 'idle'), digling(2, 'idle')], 3)).toEqual([]);
    expect(t.update(3, [digling(1, 'idle'), digling(2, 'idle')], 3).map((u) => u.id)).toEqual([1]);
    expect(t.update(5, [digling(1, 'idle'), digling(2, 'idle')], 3).map((u) => u.id)).toEqual([1, 2]);
  });

  it('starts over when a Digling finds work, and after a restart', () => {
    const t = new IdleTracker();
    t.update(0, [digling(1, 'idle')], 3);
    t.update(1, [digling(1, 'dig')], 3);
    expect(t.update(3.5, [digling(1, 'idle')], 3)).toEqual([]);
    expect(t.update(1, [digling(1, 'idle')], 3)).toEqual([]);
  });
});
