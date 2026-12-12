import type { Game } from '../sim/game';
import { Room } from '../sim/types';
import { MARK_HEX, ROOM_COLORS, type GameRenderer, type Pick } from '../render/renderer';

export type Tool = 'dig' | 'treasury' | 'lair' | 'hatchery' | 'training' | 'sell';

export const TOOLS: Tool[] = ['dig', 'treasury', 'lair', 'hatchery', 'training', 'sell'];

export const TOOL_ROOM: Partial<Record<Tool, Room>> = {
  treasury: Room.Treasury,
  lair: Room.Lair,
  hatchery: Room.Hatchery,
  training: Room.Training,
};

const PAN_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export class Input {
  tool: Tool = 'dig';
  hover: Pick = { tile: -1, unit: null, point: null };
  private dragStart = -1;
  private readonly keys = new Set<string>();
  private middleDrag: { x: number; y: number } | null = null;
  private pointer = { x: 0, y: 0 };

  constructor(
    private readonly renderer: GameRenderer,
    private readonly getGame: () => Game,
    private readonly onTogglePause: () => void,
  ) {
    const canvas = renderer.canvas;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      renderer.zoomBy(e.deltaY > 0 ? 1.1 : 1 / 1.1);
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  update(dt: number): void {
    let dx = 0;
    let dz = 0;
    for (const code of this.keys) {
      const dir = PAN_KEYS[code];
      if (dir) {
        dx += dir[0];
        dz += dir[1];
      }
    }
    if (dx || dz) this.renderer.pan(dx * 12 * dt, dz * 12 * dt);
    this.hover = this.renderer.pick(this.pointer.x, this.pointer.y);
    this.renderer.showSelection(this.dragStart >= 0 ? this.dragRect() : null, this.toolColor());
  }

  private onMove(e: PointerEvent): void {
    this.pointer = { x: e.clientX, y: e.clientY };
    if (this.middleDrag) {
      this.renderer.pan(-(e.clientX - this.middleDrag.x) * 0.03, -(e.clientY - this.middleDrag.y) * 0.03);
      this.middleDrag = { x: e.clientX, y: e.clientY };
    }
  }

  private onDown(e: PointerEvent): void {
    const game = this.getGame();
    this.pointer = { x: e.clientX, y: e.clientY };
    this.hover = this.renderer.pick(e.clientX, e.clientY);
    const { tile, unit } = this.hover;
    if (e.button === 1) {
      this.middleDrag = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    } else if (e.button === 0) {
      if (unit && unit.faction === 'keeper') game.pickUp(unit.id);
      else if (tile >= 0) this.dragStart = tile;
    } else if (e.button === 2) {
      if (game.hand.length > 0) {
        if (tile >= 0 && !game.drop(tile)) game.log('You can only drop units on claimed ground.');
      } else if (unit && unit.faction === 'keeper') {
        game.slap(unit.id);
      }
    }
  }

  private onUp(e: PointerEvent): void {
    if (e.button === 1) this.middleDrag = null;
    if (e.button !== 0 || this.dragStart < 0) return;
    const { x0, y0, x1, y1 } = this.dragRect();
    this.dragStart = -1;
    const game = this.getGame();
    const room = TOOL_ROOM[this.tool];
    if (this.tool === 'dig') game.markDigRect(x0, y0, x1, y1);
    else if (this.tool === 'sell') game.sellRoomRect(x0, y0, x1, y1);
    else if (room !== undefined) game.buildRoomRect(x0, y0, x1, y1, room);
  }

  private onKey(e: KeyboardEvent): void {
    if (PAN_KEYS[e.code]) {
      this.keys.add(e.code);
      e.preventDefault();
    }
    const n = Number(e.key);
    if (n >= 1 && n <= TOOLS.length) this.tool = TOOLS[n - 1];
    if (e.code === 'Space') {
      e.preventDefault();
      this.onTogglePause();
    }
  }

  private dragRect(): { x0: number; y0: number; x1: number; y1: number } {
    const g = this.getGame().grid;
    const end = this.hover.tile >= 0 ? this.hover.tile : this.dragStart;
    return { x0: g.x(this.dragStart), y0: g.y(this.dragStart), x1: g.x(end), y1: g.y(end) };
  }

  private toolColor(): number {
    const room = TOOL_ROOM[this.tool];
    if (room !== undefined) return ROOM_COLORS[room];
    return this.tool === 'sell' ? 0xff4444 : MARK_HEX;
  }
}
