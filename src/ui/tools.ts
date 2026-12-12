import { BUILDINGS } from '../sim/config';
import type { Game } from '../sim/game';
import { isBuilding, type Building, type BuildingKind, type Entity, type TechId, type Unit, type UnitKind } from '../sim/types';

export type Tool = 'dig' | 'command' | 'banner' | 'demolish';

export const TOOLS: Tool[] = ['dig', 'command', 'banner', 'demolish'];

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Top-left tile of a building so that it is centred on the hovered tile. */
export function placementOrigin(x: number, y: number, size: number): { x: number; y: number } {
  const half = Math.floor((size - 1) / 2);
  return { x: x - half, y: y - half };
}

/** Footprint rectangle of a building centred on the hovered tile. */
export function placementRect(game: Game, kind: BuildingKind, tile: number): Rect {
  const size = BUILDINGS[kind].size;
  const o = placementOrigin(game.grid.x(tile), game.grid.y(tile), size);
  return { x0: o.x, y0: o.y, x1: o.x + size - 1, y1: o.y + size - 1 };
}

export function tryPlace(game: Game, kind: BuildingKind, tile: number): boolean {
  const r = placementRect(game, kind, tile);
  return game.placeBuilding(kind, r.x0, r.y0) !== null;
}

/** Applies a dragged or clicked tool to a rectangle. */
export function applyTool(game: Game, tool: Tool, { x0, y0, x1, y1 }: Rect): void {
  const tile = game.grid.idx(x1, y1);
  if (tool === 'dig') game.markDigRect(x0, y0, x1, y1);
  else if (tool === 'banner') {
    if (game.banner === tile) game.removeBanner();
    else game.placeBanner(tile);
  } else if (tool === 'demolish') {
    const b = game.buildingAt(tile);
    if (b) game.demolish(b.id);
  }
}

/** Ids of own creatures standing inside the tile rectangle. */
export function selectInRect(game: Game, { x0, y0, x1, y1 }: Rect): number[] {
  const [minX, maxX] = [Math.min(x0, x1) - 0.5, Math.max(x0, x1) + 0.5];
  const [minY, maxY] = [Math.min(y0, y1) - 0.5, Math.max(y0, y1) + 0.5];
  return game
    .commandable(game.units.map((u) => u.id))
    .filter((u) => u.x >= minX && u.x <= maxX && u.y >= minY && u.y <= maxY)
    .map((u) => u.id);
}

/** Right-click order for the selection: attack a hero or hero building, garrison an own tower, otherwise move to and guard the tile. */
export function commandAt(game: Game, ids: number[], tile: number, target: Entity | null): number {
  if (target && target.faction === 'hero') return game.orderAttack(ids, target.id);
  if (target && isBuilding(target) && BUILDINGS[target.kind].garrison) return game.orderGarrison(ids, target.id);
  return tile >= 0 ? game.orderMove(ids, tile) : 0;
}

export type BuildingAction = { type: 'unit'; unit: UnitKind } | { type: 'tech'; tech: TechId } | { type: 'upgrade' };

/** A building's train, research and upgrade slots in a fixed order, so each keeps its hotkey once done. */
export function buildingActions(b: Building): BuildingAction[] {
  if (b.faction !== 'keeper') return [];
  const def = BUILDINGS[b.kind];
  return [
    ...(def.trains ?? []).map((unit) => ({ type: 'unit' as const, unit })),
    ...(def.researches ?? []).map((tech) => ({ type: 'tech' as const, tech })),
    ...(def.upgrade ? [{ type: 'upgrade' as const }] : []),
  ];
}

export function runAction(game: Game, b: Building, action: BuildingAction): boolean {
  if (action.type === 'unit') return game.queueUnit(b.id, action.unit);
  if (action.type === 'tech') return game.queueTech(b.id, action.tech);
  return game.queueUpgrade(b.id);
}

export interface RangeMark {
  x: number;
  y: number;
  r: number;
  color: number;
}

export const RANGE_COLORS = { keeper: 0xc080ff, hero: 0xff4433 } as const;

/** Attack ranges to draw: the tower being placed, plus any hovered or selected tower (with its current bonuses). */
export function towerRanges(
  game: Game,
  state: { placing: BuildingKind | null; tile: number; hovered: Building | null; selected: Building | null },
): RangeMark[] {
  const marks: RangeMark[] = [];
  const attack = state.placing ? BUILDINGS[state.placing].attack : undefined;
  if (state.placing && attack && state.tile >= 0) {
    const r = placementRect(game, state.placing, state.tile);
    const size = BUILDINGS[state.placing].size;
    marks.push({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, r: attack.range + (size - 1) / 2, color: RANGE_COLORS.keeper });
  }
  for (const b of new Set([state.hovered, state.selected])) {
    if (!b || b.dead || !BUILDINGS[b.kind].attack) continue;
    const c = game.center(b);
    marks.push({ x: c.x, y: c.y, r: game.towerRange(b) + (b.size - 1) / 2, color: RANGE_COLORS[b.faction] });
  }
  return marks;
}

export type RightClick = 'cancelPlacing' | 'drop' | 'rally' | 'command' | 'slap' | 'none';

/** What a right-click means; units held in the hand always take precedence over orders. */
export function rightClickAction(
  game: Game,
  state: { placing: boolean; tool: Tool; selected: number; building: Building | null },
  unit: Unit | null,
): RightClick {
  if (state.placing) return 'cancelPlacing';
  if (game.hand.length > 0) return 'drop';
  if (state.tool === 'command' && state.selected > 0) return 'command';
  if (state.building && state.building.faction === 'keeper') return 'rally';
  if (unit && unit.faction === 'keeper') return 'slap';
  return 'none';
}

/** Direction to scroll when the pointer is within `margin` pixels of the viewport edge. */
export function edgeScroll(x: number, y: number, width: number, height: number, margin: number): [number, number] {
  const dx = x < margin ? -1 : x > width - margin ? 1 : 0;
  const dz = y < margin ? -1 : y > height - margin ? 1 : 0;
  return [dx, dz];
}
