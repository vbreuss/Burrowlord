import { BUILDINGS, CONFIG } from '../sim/config';
import type { Game } from '../sim/game';
import { Tile, type Activity, type Unit } from '../sim/types';

const JOBS: Activity[] = ['dig', 'claim', 'build', 'farm', 'repair'];

export const ACTIVITY_ICON: Partial<Record<Activity, string>> = {
  dig: '⛏️',
  claim: '🚩',
  build: '🔨',
  farm: '🍄',
  repair: '🔧',
  deliver: '📦',
  idle: '💤',
};

/** True while a Digling stands at its job rather than walking there. */
export function isWorking(u: Unit): boolean {
  return u.kind === 'digling' && JOBS.includes(u.activity) && u.path.length === 0;
}

/** The point a Digling works on, to turn it that way and to place effects. */
export function workTarget(game: Game, u: Unit): { x: number; y: number } | null {
  const grid = game.grid;
  if (u.activity === 'dig' || u.activity === 'claim') return { x: grid.x(u.target), y: grid.y(u.target) };
  if (u.activity === 'build' || u.activity === 'farm') {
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
    case 'dig': {
      const t = game.grid.tiles[u.target];
      return done(t === Tile.Gold ? CONFIG.digWork.gold : t === Tile.Iron ? CONFIG.digWork.iron : CONFIG.digWork.rock);
    }
    case 'claim':
      return done(CONFIG.claimWork);
    case 'farm':
      return done(CONFIG.farmWork);
    case 'build': {
      const b = game.building(u.target);
      return b ? Math.min(1, b.progress / BUILDINGS[b.kind].buildTime) : null;
    }
    case 'repair': {
      const line = game.links.find((l) => l.id === u.target);
      return line ? line.hp / line.maxHp : null;
    }
  }
  return null;
}
