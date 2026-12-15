import { t } from '../i18n';
import { BUILDINGS, CONFIG, ERA_TECHS, KEEPER_BUILDINGS } from '../sim/config';
import type { Game } from '../sim/game';
import { isBuilding, type Building, type BuildingKind, type Entity, type TechId, type UnitKind } from '../sim/types';
import type { TwoStep } from './confirm';
import { icon } from './icons';
import { CARD_PAGE, GROUP_KEYS, LEVEL_UP_CELLS } from './keys';

/** What a left click or drag does: dig and select by default, or the wall order picked from its dock button. */
export type Tool = 'dig' | 'wall';

/** The build menus, one per bottom button, so the player finds a building by what it is for. */
export const TRAY_SECTIONS: { icon: string; items: BuildingKind[] }[] = [
  { icon: icon('buildings'), items: KEEPER_BUILDINGS.filter((k) => !BUILDINGS[k].attack && !BUILDINGS[k].trap) },
  { icon: icon('towers'), items: KEEPER_BUILDINGS.filter((k) => !!BUILDINGS[k].attack) },
  { icon: icon('traps'), items: KEEPER_BUILDINGS.filter((k) => !!BUILDINGS[k].trap) },
];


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

export type PlaceResult = 'failed' | 'placed' | 'again';

/** Places a building; with Shift held (`keep`) the placement goes on while another one is affordable, otherwise it ends and says why. */
export function confirmPlacement(game: Game, kind: BuildingKind, tile: number, keep: boolean): PlaceResult {
  if (!tryPlace(game, kind, tile)) return 'failed';
  if (!keep) return 'placed';
  if (game.canAfford(BUILDINGS[kind].cost)) return 'again';
  game.refuse(BUILDINGS[kind].cost);
  return 'placed';
}

export function tryMove(game: Game, b: Building, tile: number): boolean {
  const r = placementRect(game, b.kind, tile);
  return game.moveBuilding(b.id, r.x0, r.y0);
}

/** Seconds a first Delete press or Demolish click stays armed. */
export const DEMOLISH_CONFIRM = 2;
/** Seconds a first click on Restart, New map or Quit stays armed. */
export const MENU_CONFIRM = 3;

/** Demolishes only on the second press within the confirm window, so one stray key or click never costs a building. True once it is gone. */
export function confirmDemolish(game: Game, arm: TwoStep<number>, b: Building, now: number): boolean {
  return arm.press(b.id, now) && game.demolish(b.id);
}

/** Handles a key press on the selected building; false if the key is not the demolish key. */
export function demolishKey(game: Game, arm: TwoStep<number>, code: string, b: Building, now: number): boolean {
  if (code !== 'Delete') return false;
  if (b.kind === 'heart') game.log(t().problems.coreDemolish(game.coreName()));
  else confirmDemolish(game, arm, b, now);
  return true;
}

/** Applies a dragged or clicked tool to a rectangle. */
export function applyTool(game: Game, tool: Tool, { x0, y0, x1, y1 }: Rect): void {
  if (tool === 'dig') game.markDigRect(x0, y0, x1, y1);
  else game.markWallRect(x0, y0, x1, y1);
}

export type LeftRelease = 'selectBuilding' | 'selectUnits' | 'apply';

/**
 * What releasing a left click or drag means without a placement: clicking a building selects it; with the default
 * tool, a drag that starts on open floor selects creatures and one that starts on earth marks it for digging.
 */
export function leftReleaseAction(game: Game, tool: Tool, rect: Rect): LeftRelease {
  const start = game.grid.idx(rect.x0, rect.y0);
  const click = rect.x0 === rect.x1 && rect.y0 === rect.y1;
  if (click && game.buildingAt(start)) return 'selectBuilding';
  return tool === 'dig' && game.grid.isOpen(start) ? 'selectUnits' : 'apply';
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

/** Seconds within which a second press on a group key also centres the view on it. */
export const GROUP_DOUBLE_PRESS = 0.3;

/** Own fighters in the field; held and garrisoned creatures are not in `game.units`. */
export function fieldFighters(game: Game): number[] {
  return game.commandable(game.units.map((u) => u.id)).map((u) => u.id);
}

/** Creatures saved under a key. Only the dead leave a group; one resting in a tower or the hand returns to it once back in the field. */
export class ControlGroups {
  private readonly groups = new Map<string, number[]>();
  private last = { key: '', at: -Infinity };

  assign(key: string, ids: number[]): void {
    this.groups.set(key, [...ids]);
  }

  add(key: string, ids: number[]): void {
    this.groups.set(key, [...new Set([...(this.groups.get(key) ?? []), ...ids])]);
  }

  recall(game: Game, key: string, now: number): { ids: number[]; centre: boolean } {
    const alive = new Set([...game.units, ...game.hand, ...game.buildings.flatMap((b) => b.garrison)].filter((u) => !u.dead).map((u) => u.id));
    const members = (this.groups.get(key) ?? []).filter((id) => alive.has(id));
    this.groups.set(key, members);
    const centre = this.last.key === key && now - this.last.at < GROUP_DOUBLE_PRESS;
    this.last = { key, at: now };
    return { ids: game.commandable(members).map((u) => u.id), centre };
  }

  keys(): string[] {
    return GROUP_KEYS.filter((k) => this.groups.get(k)?.length);
  }
}

export function selectionKinds(game: Game, ids: number[]): { kind: UnitKind; count: number }[] {
  const counts = new Map<UnitKind, number>();
  for (const u of game.commandable(ids)) counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);
  return [...counts].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count);
}

export function ofKind(game: Game, ids: number[], kind: UnitKind): number[] {
  return game.commandable(ids).filter((u) => u.kind === kind).map((u) => u.id);
}

/** Right-click order for the selection: attack a hero, garrison an own tower, otherwise move to and guard the tile; says why when nobody can obey. */
export function commandAt(game: Game, ids: number[], tile: number, target: Entity | null): number {
  if (target && target.faction === 'hero' && target !== game.portal) return game.orderAttack(ids, target.id);
  if (target && isBuilding(target) && BUILDINGS[target.kind].garrison && target.faction === 'keeper') {
    const sent = game.orderGarrison(ids, target.id);
    if (sent === 0) game.log(t().problems.towerFull);
    return sent;
  }
  const moved = tile >= 0 ? game.orderMove(ids, tile) : 0;
  if (moved === 0) game.log(t().problems.cannotGo);
  return moved;
}

/** `advance` is the Ember Core's single slot for researching the next era. */
export type BuildingAction = { type: 'unit'; unit: UnitKind } | { type: 'tech'; tech: TechId } | { type: 'upgrade' } | { type: 'advance' } | { type: 'branch'; branch: number } | { type: 'mastery' };

/**
 * A building's slots in a fixed order, so each keeps its hotkey: the upgrade (or the Core's next era) always comes
 * first, so it sits in the same place on every building, then specialisations, training and research.
 */
export function buildingActions(b: Building): BuildingAction[] {
  if (b.faction !== 'keeper') return [];
  const def = BUILDINGS[b.kind];
  const trains = [...(def.trains ?? []), ...(def.upgrades ?? []).flatMap((u) => u.trains ?? [])];
  return [
    ...(def.upgrades ? [{ type: 'upgrade' as const }] : []),
    ...(def.researches?.some((t) => ERA_TECHS.includes(t)) ? [{ type: 'advance' as const }] : []),
    ...(def.branches ?? []).map((_, branch) => ({ type: 'branch' as const, branch })),
    ...(def.masteredBy ? [{ type: 'mastery' as const }] : []),
    ...trains.map((unit) => ({ type: 'unit' as const, unit })),
    ...(def.researches ?? []).filter((t) => !ERA_TECHS.includes(t)).map((tech) => ({ type: 'tech' as const, tech })),
  ];
}

const isLevelUp = (a: BuildingAction) => a.type === 'upgrade' || a.type === 'advance' || a.type === 'branch' || a.type === 'mastery';

/** What the building card trains and still has to research, in slot order; finished research drops out so the pages stay full. */
function pagedActions(game: Game, b: Building): BuildingAction[] {
  return buildingActions(b).filter((a) => a.type === 'unit' || (a.type === 'tech' && !game.techs.has(a.tech)));
}

export function cardPages(game: Game, b: Building): number {
  return Math.max(1, Math.ceil(pagedActions(game, b).length / CARD_PAGE));
}

/**
 * The building card on the command grid, cell by cell: its level-ups on the top row (the fifth cell is the target mode's key),
 * then one page of training and research on the two rows below; null where a cell is empty.
 */
export function cardCells(game: Game, b: Building, page: number): (BuildingAction | null)[] {
  const ups = buildingActions(b).filter(isLevelUp);
  const p = Math.min(page, cardPages(game, b) - 1);
  const rest = pagedActions(game, b).slice(p * CARD_PAGE, (p + 1) * CARD_PAGE);
  const pad = (list: BuildingAction[], n: number) => Array.from({ length: n }, (_, i) => list[i] ?? null);
  return [...pad(ups, LEVEL_UP_CELLS), null, ...pad(rest, CARD_PAGE)];
}

export function runAction(game: Game, b: Building, action: BuildingAction): boolean {
  if (action.type === 'unit') return game.queueUnit(b.id, action.unit);
  if (action.type === 'tech') return game.queueTech(b.id, action.tech);
  if (action.type === 'branch') return game.queueBranch(b.id, action.branch);
  if (action.type === 'mastery') return game.queueMastery(b.id);
  if (action.type === 'advance') {
    const era = game.nextEra();
    return !!era && game.queueTech(b.id, era);
  }
  return game.queueUpgrade(b.id);
}

export interface RangeMark {
  x: number;
  y: number;
  r: number;
  color: number;
  fill?: number;
}

/** Power areas overlap a lot, so their inside stays faint. */
const POWER_FILL = 0.025;

export const RANGE_COLORS = { keeper: 0xc080ff, hero: 0xff4433, heal: 0x66dd88, power: 0xffc040, link: 0x8a6a30 } as const;

/**
 * Circles to draw: attack ranges of towers, healing reach of Burrows and power reach of the Heart and relays, for the
 * building being placed or moved and for any hovered or selected one, with its current bonuses. While placing,
 * every powered area is shown so the player sees where building is allowed.
 */
export function rangeMarks(
  game: Game,
  state: { placing: BuildingKind | null; moving: Building | null; tile: number; hovered: Building | null; selected: Building | null },
): RangeMark[] {
  const marks: RangeMark[] = [];
  const markFor = (b: { kind: BuildingKind; faction: 'keeper' | 'hero'; size: number; branch: number; level: number }, x: number, y: number, towerRange: number, healRadius: number) => {
    const half = (b.size - 1) / 2;
    const relay = BUILDINGS[b.kind].relay;
    if (BUILDINGS[b.kind].attack) marks.push({ x, y, r: towerRange + half, color: RANGE_COLORS[b.faction] });
    const reach = game.shrineAura(b)?.range ?? BUILDINGS[b.kind].watch?.reveal;
    if (reach) marks.push({ x, y, r: reach + half, color: RANGE_COLORS[b.faction] });
    if (BUILDINGS[b.kind].heals && b.kind !== 'heart') marks.push({ x, y, r: healRadius + half, color: RANGE_COLORS.heal });
    if (relay) marks.push({ x, y, r: relay.supply, color: RANGE_COLORS.power, fill: POWER_FILL }, { x, y, r: relay.link, color: RANGE_COLORS.link, fill: 0 });
  };
  if (state.placing) {
    for (const n of game.connectedNodes(state.moving ?? undefined)) {
      const c = game.center(n);
      marks.push({ x: c.x, y: c.y, r: game.supplyRadius(n), color: RANGE_COLORS.power, fill: POWER_FILL });
    }
  }
  if (state.placing && state.tile >= 0) {
    const r = placementRect(game, state.placing, state.tile);
    const def = BUILDINGS[state.placing];
    const ghost = state.moving ?? { kind: state.placing, faction: 'keeper' as const, size: def.size, branch: -1, level: 1 };
    const range = state.moving ? game.towerRange(state.moving) : (def.attack?.range ?? 0);
    const heal = state.moving ? game.healRadius(state.moving) : CONFIG.regenRadius;
    markFor(ghost, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, range, heal);
  }
  for (const b of new Set([state.hovered, state.selected])) {
    if (!b || b.dead || b === state.moving) continue;
    const c = game.center(b);
    markFor(b, c.x, c.y, game.towerRange(b), game.healRadius(b));
    if (b.kind === 'heart' && !state.placing) marks.push({ x: c.x, y: c.y, r: game.heartPowerRadius(), color: RANGE_COLORS.power, fill: POWER_FILL });
  }
  return marks;
}

export type RightClick = 'cancelDrag' | 'cancelPlacing' | 'cancelTool' | 'drop' | 'rally' | 'command' | 'none';

/** What a right-click means; aborting a drag comes first, then units held in the hand take precedence over orders. Only buildings that train fighters have a rally point. */
export function rightClickAction(
  game: Game,
  state: { dragging: boolean; placing: boolean; tool: Tool; selected: number; building: Building | null },
): RightClick {
  if (state.dragging) return 'cancelDrag';
  if (state.placing) return 'cancelPlacing';
  if (game.hand.length > 0) return 'drop';
  if (state.tool !== 'dig') return 'cancelTool';
  if (state.selected > 0) return 'command';
  if (state.building && trainsFighters(state.building)) return 'rally';
  return 'none';
}

/** Right-clicking the building itself clears its rally point; anywhere else sets it. */
export function rallyAt(game: Game, b: Building, tile: number): void {
  if (game.buildingAt(tile) === b) game.clearRally(b.id);
  else if (!game.setRally(b.id, tile)) game.log(t().problems.rallySpot);
}

export function trainsFighters(b: Building): boolean {
  return b.faction === 'keeper' && !!BUILDINGS[b.kind].trains?.some((u) => u !== 'digling');
}

/** Direction to scroll when the pointer is within `margin` pixels of the viewport edge. */
export function edgeScroll(x: number, y: number, width: number, height: number, margin: number): [number, number] {
  const dx = x < margin ? -1 : x > width - margin ? 1 : 0;
  const dz = y < margin ? -1 : y > height - margin ? 1 : 0;
  return [dx, dz];
}
