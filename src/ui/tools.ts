import type { Game } from '../sim/game';
import { Room, type Unit } from '../sim/types';

export type Tool = 'dig' | 'treasury' | 'lair' | 'hatchery' | 'training' | 'sell' | 'command' | 'banner';

export const TOOLS: Tool[] = ['dig', 'treasury', 'lair', 'hatchery', 'training', 'sell', 'command', 'banner'];

export const TOOL_ROOM: Partial<Record<Tool, Room>> = {
  treasury: Room.Treasury,
  lair: Room.Lair,
  hatchery: Room.Hatchery,
  training: Room.Training,
};

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Applies a tool to a rectangle and returns the tool to keep using: after building a room the player is back to digging. */
export function applyTool(game: Game, tool: Tool, { x0, y0, x1, y1 }: Rect): Tool {
  const room = TOOL_ROOM[tool];
  if (room !== undefined) return game.buildRoomRect(x0, y0, x1, y1, room) > 0 ? 'dig' : tool;
  if (tool === 'sell') game.sellRoomRect(x0, y0, x1, y1);
  else if (tool === 'dig') game.markDigRect(x0, y0, x1, y1);
  else if (tool === 'banner') {
    const tile = game.grid.idx(x1, y1);
    if (game.banner === tile) game.removeBanner();
    else game.placeBanner(tile);
  }
  return tool;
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

/** Right-click order for the selection: attack the clicked hero, otherwise move to and guard the clicked tile. */
export function commandAt(game: Game, ids: number[], tile: number, unit: Unit | null): number {
  if (unit && unit.faction === 'hero') return game.orderAttack(ids, unit.id);
  return tile >= 0 ? game.orderMove(ids, tile) : 0;
}

/** Direction to scroll when the pointer is within `margin` pixels of the viewport edge. */
export function edgeScroll(x: number, y: number, width: number, height: number, margin: number): [number, number] {
  const dx = x < margin ? -1 : x > width - margin ? 1 : 0;
  const dz = y < margin ? -1 : y > height - margin ? 1 : 0;
  return [dx, dz];
}
