import type { Game } from '../sim/game';
import { Room } from '../sim/types';

export type Tool = 'dig' | 'treasury' | 'lair' | 'hatchery' | 'training' | 'sell';

export const TOOLS: Tool[] = ['dig', 'treasury', 'lair', 'hatchery', 'training', 'sell'];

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
  else game.markDigRect(x0, y0, x1, y1);
  return tool;
}

/** Direction to scroll when the pointer is within `margin` pixels of the viewport edge. */
export function edgeScroll(x: number, y: number, width: number, height: number, margin: number): [number, number] {
  const dx = x < margin ? -1 : x > width - margin ? 1 : 0;
  const dz = y < margin ? -1 : y > height - margin ? 1 : 0;
  return [dx, dz];
}
