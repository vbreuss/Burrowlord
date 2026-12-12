import type { Game } from './game';
import type { Resource } from './types';

export interface Objective {
  text: string;
  reward: { resource: Resource; amount: number };
  done(g: Game): boolean;
  /** Where the camera should look to work on this goal, if anywhere in particular. */
  focus(g: Game): { x: number; y: number } | null;
}

export const DIG_GOAL = 12;
/** How close to the heroes' road a Bone Tower must stand to count as guarding it. */
const ROAD_REACH = 3;

const finished = (g: Game, kind: string) => g.buildings.filter((b) => b.kind === kind && b.built && !b.dead);

/** A road tile a few steps short of the Core: close enough to defend, far enough to leave room. */
function roadSpot(g: Game): { x: number; y: number } | null {
  const route = g.raidRoute();
  if (route.length === 0) return null;
  const i = route[Math.max(0, route.length - 8)];
  return { x: g.grid.x(i), y: g.grid.y(i) };
}

/** The first-session goals, taught in order; each pays a small reward. */
export const OBJECTIVES: Objective[] = [
  {
    text: `Dig out ${DIG_GOAL} earth tiles near your Core`,
    reward: { resource: 'stone', amount: 50 },
    done: (g) => g.tilesDug >= DIG_GOAL,
    focus: (g) => g.center(g.heart),
  },
  {
    text: 'Build a Bone Tower beside the red road',
    reward: { resource: 'gold', amount: 50 },
    done: (g) => {
      const towers = finished(g, 'bonetower');
      if (towers.length === 0) return false;
      const road = g.raidRoute().map((i) => ({ x: g.grid.x(i), y: g.grid.y(i) }));
      return towers.some((b) => road.some((p) => g.distanceTo(p, b) <= ROAD_REACH));
    },
    focus: roadSpot,
  },
  {
    text: 'Build a Burrow for gold and housing',
    reward: { resource: 'gold', amount: 30 },
    done: (g) => finished(g, 'burrow').length > 0,
    focus: (g) => g.center(g.heart),
  },
  {
    text: 'Train a Gnasher in a War Pit',
    reward: { resource: 'fungus', amount: 40 },
    done: (g) => [...g.units, ...g.hand, ...g.buildings.flatMap((b) => b.garrison)].some((u) => u.kind === 'gnasher' && !u.dead),
    focus: (g) => {
      const pit = finished(g, 'warpit')[0];
      return pit ? g.center(pit) : g.center(g.heart);
    },
  },
  {
    text: 'Cast a spell: keys 4, 5 and 6',
    reward: { resource: 'souls', amount: 30 },
    done: (g) => g.spellsCast > 0,
    focus: roadSpot,
  },
  {
    text: 'Survive the first wave',
    reward: { resource: 'gold', amount: 60 },
    done: (g) => (g.waves?.cleared(g) ?? 0) >= 1,
    focus: roadSpot,
  },
];
