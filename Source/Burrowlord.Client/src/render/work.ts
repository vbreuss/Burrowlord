import { BUILDINGS, CONFIG, digWorkFor } from '../sim/config';
import type { Game } from '../sim/game';
import type { Activity, Tile, Unit } from '../sim/types';
import type { IconName } from '../ui/icons';

const JOBS: Activity[] = ['dig', 'build', 'farm', 'repair', 'fill', 'fortify', 'mend'];

export const ACTIVITY_ICON: Partial<Record<Activity, IconName>> = {
  dig: 'digling',
  build: 'build',
  farm: 'fungus',
  repair: 'repair',
  mend: 'repair',
  fill: 'wall',
  fortify: 'shield',
  flee: 'flee',
  deliver: 'storage',
  idle: 'idle',
};

/** True while a Digling stands at its job rather than walking there. */
export function isWorking(u: Unit): boolean {
  return u.kind === 'digling' && JOBS.includes(u.activity) && u.path.length === 0;
}

/** The point a Digling works on, to turn it that way and to place effects. */
export function workTarget(game: Game, u: Unit): { x: number; y: number } | null {
  const grid = game.grid;
  if (u.activity === 'dig' || u.activity === 'fill' || u.activity === 'fortify') return { x: grid.x(u.target), y: grid.y(u.target) };
  if (u.activity === 'build' || u.activity === 'farm' || u.activity === 'mend') {
    const b = game.building(u.target);
    return b ? game.nearestPoint(u, b) : null;
  }
  if (u.activity === 'repair') {
    const line = game.links.find((l) => l.id === u.target);
    const nodes = line ? [line.a, line.b].map((id) => game.building(id)).filter((n) => n && n.kind !== 'heart') : [];
    const near = nodes.sort((a, b) => game.distanceTo(u, a!) - game.distanceTo(u, b!))[0];
    return near ? game.center(near) : null;
  }
  return null;
}

/** How far along the current job is, from 0 to 1, or null when the Digling is not at work. */
export function workProgress(game: Game, u: Unit): number | null {
  if (!isWorking(u)) return null;
  const done = (total: number) => Math.min(1, Math.max(0, 1 - u.timer / total));
  switch (u.activity) {
    case 'dig':
      return done(digWorkFor(game.grid.tiles[u.target] as Tile));
    case 'fill':
      return done(CONFIG.fillWork);
    case 'fortify':
      return done(CONFIG.fortifyWork);
    case 'farm': {
      const b = game.building(u.target);
      return b ? done(game.farmWork(b)) : null;
    }
    case 'build': {
      const b = game.building(u.target);
      return b ? Math.min(1, b.progress / BUILDINGS[b.kind].buildTime) : null;
    }
    case 'mend': {
      const b = game.building(u.target);
      return b ? b.hp / b.maxHp : null;
    }
    case 'repair': {
      const line = game.links.find((l) => l.id === u.target);
      return line ? line.hp / line.maxHp : null;
    }
  }
  return null;
}
