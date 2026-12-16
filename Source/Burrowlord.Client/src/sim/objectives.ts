import type { Game } from './game';
import type { Building, BuildingKind, Resource } from './types';

export type ObjectiveId = 'dig' | 'tower' | 'burrow' | 'gnasher' | 'spell' | 'wave' | 'economy' | 'brazier' | 'hextower' | 'call' | 'era';

export interface Objective {
  id: ObjectiveId;
  reward: { resource: Resource; amount: number };
  done(g: Game): boolean;
  /** Where the camera should look to work on this goal, if anywhere in particular. */
  focus(g: Game): { x: number; y: number } | null;
  /** The building the goal asks for, which may still wait for its wave. */
  needs?: BuildingKind;
}

export const DIG_GOAL = 50;
/** How close to the heroes' road a Bone Tower must stand to count as guarding it. */
const ROAD_REACH = 6;

/** A Gnasher of the keeper's out on the map or in hand, not yet in a tower. */
export const hasGnasher = (g: Game) => [...g.units, ...g.hand].some((u) => u.kind === 'gnasher' && !u.dead);
const finished = (g: Game, kind: string) => g.buildings.filter((b) => b.kind === kind && b.built && !b.dead);
const besideRoad = (g: Game, b: Building) => g.raidRoute().some((i) => g.distanceTo({ x: g.grid.x(i), y: g.grid.y(i) }, b) <= ROAD_REACH);

/** A road tile a few steps short of the Core: close enough to defend, far enough to leave room. */
function roadSpot(g: Game): { x: number; y: number } | null {
  const route = g.raidRoute();
  if (route.length === 0) return null;
  const i = route[Math.max(0, route.length - 16)];
  return { x: g.grid.x(i), y: g.grid.y(i) };
}

/**
 * The first-session goals, taught in order; each pays a small reward. In the first era a tower needs no crew, so the first tower comes
 * straight after the Burrow; the spell comes once the first wave is beaten, when the road may be empty. Then the economy, calling a wave early,
 * which also brings the buildings later waves unlock sooner, power reaching further, a second kind of tower, and a Gnasher in a tower just before
 * the next era makes crews matter.
 */
export const OBJECTIVES: Objective[] = [
  {
    id: 'dig',
    reward: { resource: 'stone', amount: 50 },
    done: (g) => g.tilesDug >= DIG_GOAL,
    focus: (g) => g.center(g.heart),
  },
  {
    id: 'burrow',
    reward: { resource: 'gold', amount: 30 },
    done: (g) => finished(g, 'burrow').length > 0,
    focus: (g) => g.center(g.heart),
  },
  {
    id: 'tower',
    reward: { resource: 'gold', amount: 50 },
    done: (g) => {
      return finished(g, 'bonetower').some((b) => besideRoad(g, b));
    },
    focus: roadSpot,
  },
  {
    id: 'wave',
    reward: { resource: 'gold', amount: 60 },
    done: (g) => (g.waves?.cleared(g) ?? 0) >= 1,
    focus: roadSpot,
  },
  {
    id: 'spell',
    reward: { resource: 'souls', amount: 30 },
    done: (g) => g.spellsCast > 0,
    focus: roadSpot,
  },
  {
    id: 'economy',
    reward: { resource: 'gold', amount: 60 },
    needs: 'quarry',
    done: (g) => finished(g, 'farm').length > 0 && finished(g, 'quarry').length > 0,
    focus: (g) => g.center(g.heart),
  },
  {
    id: 'call',
    reward: { resource: 'fungus', amount: 60 },
    done: (g) => (g.waves?.called ?? 0) > 0,
    focus: roadSpot,
  },
  {
    id: 'brazier',
    reward: { resource: 'stone', amount: 60 },
    needs: 'relay',
    done: (g) => finished(g, 'relay').length > 0,
    focus: (g) => g.center(g.heart),
  },
  {
    id: 'hextower',
    reward: { resource: 'gold', amount: 80 },
    needs: 'hextower',
    done: (g) => finished(g, 'hextower').some((b) => besideRoad(g, b)),
    focus: roadSpot,
  },
  {
    id: 'gnasher',
    reward: { resource: 'fungus', amount: 40 },
    done: (g) => g.buildings.some((b) => b.faction === 'keeper' && b.garrison.some((u) => u.kind === 'gnasher')),
    focus: (g) => {
      const tower = g.buildings.find((b) => b.faction === 'keeper' && b.built && !b.dead && b.garrison.length < g.crewSlots(b));
      return hasGnasher(g) && tower ? g.center(tower) : g.center(g.heart);
    },
  },
  {
    id: 'era',
    reward: { resource: 'souls', amount: 50 },
    done: (g) => g.era() >= 2,
    focus: (g) => g.center(g.heart),
  },
];

export type ChapterId = 'dig' | 'road' | 'spread' | 'rise';

/** The goals as the player sees them: one chapter at a time, its steps in the order of `OBJECTIVES`. */
export const CHAPTERS: { id: ChapterId; steps: ObjectiveId[] }[] = [
  { id: 'dig', steps: ['dig', 'burrow'] },
  { id: 'road', steps: ['tower', 'wave', 'spell'] },
  { id: 'spread', steps: ['economy', 'call', 'brazier'] },
  { id: 'rise', steps: ['hextower', 'gnasher', 'era'] },
];

/** The chapter the goal at `objective` (an index into `OBJECTIVES`) belongs to. */
export function chapterOf(objective: number): number {
  return CHAPTERS.findIndex((c) => c.steps.includes(OBJECTIVES[objective]?.id));
}
