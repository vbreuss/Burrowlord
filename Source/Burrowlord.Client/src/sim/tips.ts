import { t } from '../i18n';
import { BUILDINGS, KEEPER_BUILDINGS } from './config';
import type { Game } from './game';
import type { BuildingKind, Tile } from './types';

/** A hint shown once, when `when` first holds; `building` makes it the introduction of that tower or trap. */
export interface Tip {
  id: string;
  building?: BuildingKind;
  when(g: Game): boolean;
  /** Where the camera should look, if anywhere in particular. */
  focus(g: Game): { x: number; y: number } | null;
}

/**
 * The spot closest to the Core where the defence could stand beside or on its terrain right now, its cost aside, or null: terrain only counts once
 * it is within reach of the player's power and building.
 */
export function terrainSpot(g: Game, kind: BuildingKind, terrain: Tile): { x: number; y: number } | null {
  const size = BUILDINGS[kind].size;
  const c = g.center(g.heart);
  const broke = t().problems.noResources;
  let best: { x: number; y: number } | null = null;
  let gap = Infinity;
  g.grid.tiles.forEach((tile, i) => {
    const tx = g.grid.x(i);
    const ty = g.grid.y(i);
    if (tile !== terrain || !g.suppliedAt({ x: tx, y: ty })) return;
    for (let y = ty - size; y <= ty + 1; y++)
      for (let x = tx - size; x <= tx + 1; x++) {
        const d = Math.hypot(x - c.x, y - c.y);
        if (d >= gap) continue;
        const problem = g.placementProblem(kind, x, y);
        if (problem === null || problem === broke) [best, gap] = [{ x: x + size / 2, y: y + size / 2 }, d];
      }
  });
  return best;
}

/**
 * Introduces a defence once it can be built: its era and research reached and, for one bound to terrain, a spot on or beside it within reach. Those of the first era
 * wait until the first wave is beaten, when the goals have taught the Bone Tower; a defence the player has built already needs no introduction.
 */
function introduction(kind: BuildingKind): Tip {
  const def = BUILDINGS[kind];
  const terrain = def.near ?? def.on;
  return {
    id: `building:${kind}`,
    building: kind,
    when: (g) =>
      g.era() >= def.era && (!def.requires || g.techs.has(def.requires)) && (def.era > 1 || (g.waves?.cleared(g) ?? 0) >= 1) && !g.buildings.some((b) => b.kind === kind) && (terrain === undefined || terrainSpot(g, kind, terrain) !== null),
    focus: (g) => (terrain === undefined ? null : terrainSpot(g, kind, terrain)),
  };
}

/** Towers first, then traps, then the Watch Post, each in build menu order. */
export const TIPS: Tip[] = (['attack', 'trap', 'watch'] as const).flatMap((what) => KEEPER_BUILDINGS.filter((k) => BUILDINGS[k][what])).map(introduction);

/** The first tip not yet seen whose moment has come, if any. */
export function nextTip(g: Game, seen: ReadonlySet<string>): Tip | undefined {
  return TIPS.find((tip) => !seen.has(tip.id) && tip.when(g));
}
