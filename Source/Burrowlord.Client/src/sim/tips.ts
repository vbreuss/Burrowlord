import { t } from '../i18n';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS } from './config';
import { commandReady } from './commands';
import type { Game } from './game';
import type { Building, BuildingKind, Tile } from './types';

export type NudgeId = 'shard' | 'thief' | 'unmanned' | 'unpowered' | 'popFull' | 'champion' | 'modifier' | 'relic' | 'empower' | 'grimoire' | 'spellSlot' | 'command';

/** A hint shown once, when `when` first holds; `building` makes it the introduction of that tower or trap, otherwise it is a nudge. */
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
      g.era() >= def.era && (!def.requires || g.techs.has(def.requires)) && (def.era > 1 || (g.waves?.cleared(g) ?? 0) >= 1) && g.waveSent(def.unlockWave ?? 0) && !g.buildings.some((b) => b.kind === kind) && (terrain === undefined || terrainSpot(g, kind, terrain) !== null),
    focus: (g) => (terrain === undefined ? null : terrainSpot(g, kind, terrain)),
  };
}

const at = (p: { x: number; y: number } | undefined) => (p ? { x: p.x, y: p.y } : null);
const marching = (g: Game) => g.heroes().some((h) => h.stance === 'aggressive');

/** Something happening now that the player should know how to answer, most urgent first. */
const NUDGES: Record<NudgeId, Pick<Tip, 'when' | 'focus'>> = {
  shard: { when: (g) => g.heroes().some((h) => h.shard), focus: (g) => at(g.heroes().find((h) => h.shard)) },
  thief: { when: (g) => g.heroes().some((h) => h.kind === 'thief'), focus: (g) => at(g.heroes().find((h) => h.kind === 'thief')) },
  unmanned: {
    when: (g) => marching(g) && g.unmannedMul() < 1 && g.buildings.some((b) => unmanned(g, b)),
    focus: (g) => {
      const b = g.buildings.find((x) => unmanned(g, x));
      return b ? g.center(b) : null;
    },
  },
  unpowered: {
    when: (g) => g.buildings.some((b) => unpowered(g, b)),
    focus: (g) => {
      const b = g.buildings.find((x) => unpowered(g, x));
      return b ? g.center(b) : null;
    },
  },
  popFull: { when: (g) => g.popUsed() >= g.popCap(), focus: (g) => g.center(g.heart) },
  champion: { when: (g) => (g.waves?.next.champions.length ?? 0) > 0, focus: () => null },
  modifier: { when: (g) => (g.waves?.next.modifiers.length ?? 0) > 0, focus: () => null },
  relic: { when: (g) => g.relics.length > 0, focus: (g) => g.center(g.heart) },
  empower: { when: (g) => g.resources.souls >= CONFIG.spellEmpowerCost[0] && Object.values(g.spellLevel).every((l) => l === 1), focus: () => null },
  grimoire: { when: (g) => g.spellsCast > 0 && g.knownSpells().some((k) => !g.loadout().includes(k)), focus: () => null },
  spellSlot: { when: (g) => g.loadout().includes(null), focus: () => null },
  command: {
    when: (g) => g.buildings.some((b) => commandReady(g, b)),
    focus: (g) => {
      const b = g.buildings.find((x) => commandReady(g, x));
      return b ? g.center(b) : null;
    },
  },
};

/** A finished tower creatures could man that stands empty, with no one on the way. */
function unmanned(g: Game, b: Building): boolean {
  return b.faction === 'keeper' && b.built && !b.dead && !b.ruined && !!BUILDINGS[b.kind].garrison && b.garrison.length === 0 && g.towerRoom(b) > 0;
}

function unpowered(g: Game, b: Building): boolean {
  return b.faction === 'keeper' && b.built && !b.dead && !g.isPowered(b);
}

/** The nudges first, then the defences: towers, traps, then the Watch Post, each in build menu order. */
export const TIPS: Tip[] = [
  ...(Object.keys(NUDGES) as NudgeId[]).map((id) => ({ id, ...NUDGES[id] })),
  ...(['attack', 'trap', 'watch'] as const).flatMap((what) => KEEPER_BUILDINGS.filter((k) => BUILDINGS[k][what])).map(introduction),
];

/** How many tips the player wants: all of them, only the introductions of new defences, or none. */
export type TipsMode = 'all' | 'new' | 'off';

/** The first tip not yet seen whose moment has come, if any; with `newOnly`, only the introduction of a defence. */
export function nextTip(g: Game, seen: ReadonlySet<string>, newOnly = false): Tip | undefined {
  return TIPS.find((tip) => !seen.has(tip.id) && (!newOnly || !!tip.building) && tip.when(g));
}
