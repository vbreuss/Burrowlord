import type { Game } from '../sim/game';
import { MARK_HEX, ROOM_COLORS, type GameRenderer, type Pick } from '../render/renderer';
import type { Stance } from '../sim/types';
import { applyTool, commandAt, edgeScroll, selectInRect, TOOL_ROOM, TOOLS, type Rect, type Tool } from './tools';

const PAN_SPEED = 12;
const EDGE_MARGIN = 8;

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
  readonly selection = new Set<number>();
  private dragStart = -1;
  private readonly keys = new Set<string>();
  private middleDrag: { x: number; y: number } | null = null;
  private pointer = { x: 0, y: 0 };
  private pointerInside = false;

  constructor(
    private readonly renderer: GameRenderer,
    private readonly getGame: () => Game,
    private readonly onTogglePause: () => void,
  ) {
    const canvas = renderer.canvas;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    document.documentElement.addEventListener('pointerleave', () => (this.pointerInside = false));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      renderer.zoomBy(e.deltaY > 0 ? 1.1 : 1 / 1.1);
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.pointerInside = false;
    });
  }

  setStance(stance: Stance): void {
    this.getGame().setStance([...this.selection], stance);
  }

  toggleRetreat(): void {
    const units = this.getGame().commandable([...this.selection]);
    this.getGame().setRetreat([...this.selection], units.some((u) => !u.retreat));
  }

  update(dt: number): void {
    const game = this.getGame();
    for (const id of this.selection) if (game.commandable([id]).length === 0) this.selection.delete(id);
    let [dx, dz] = this.pointerInside ? edgeScroll(this.pointer.x, this.pointer.y, window.innerWidth, window.innerHeight, EDGE_MARGIN) : [0, 0];
    for (const code of this.keys) {
      const dir = PAN_KEYS[code];
      if (dir) {
        dx += dir[0];
        dz += dir[1];
      }
    }
    if (dx || dz) this.renderer.pan(Math.sign(dx) * PAN_SPEED * dt, Math.sign(dz) * PAN_SPEED * dt);
    this.hover = this.renderer.pick(this.pointer.x, this.pointer.y);
    this.renderer.showSelection(this.dragStart >= 0 ? this.dragRect() : null, this.toolColor());
  }

  private onMove(e: PointerEvent): void {
    this.pointer = { x: e.clientX, y: e.clientY };
    this.pointerInside = true;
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
      if (this.tool === 'command' && unit && game.commandable([unit.id]).length > 0) {
        if (!e.shiftKey) this.selection.clear();
        this.selection.add(unit.id);
      } else if (this.tool !== 'command' && unit && unit.faction === 'keeper') {
        game.pickUp(unit.id);
      } else if (tile >= 0) {
        this.dragStart = tile;
      }
    } else if (e.button === 2) {
      if (this.tool === 'command' && this.selection.size > 0) {
        commandAt(game, [...this.selection], tile, unit);
      } else if (game.hand.length > 0) {
        if (tile >= 0 && !game.drop(tile)) game.log('You can only drop units on claimed ground.');
      } else if (unit && unit.faction === 'keeper') {
        game.slap(unit.id);
      }
    }
  }

  private onUp(e: PointerEvent): void {
    if (e.button === 1) this.middleDrag = null;
    if (e.button !== 0 || this.dragStart < 0) return;
    const rect = this.dragRect();
    this.dragStart = -1;
    if (this.tool === 'command') {
      if (!e.shiftKey) this.selection.clear();
      for (const id of selectInRect(this.getGame(), rect)) this.selection.add(id);
      return;
    }
    this.tool = applyTool(this.getGame(), this.tool, rect);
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
    if (e.code === 'KeyF') this.setStance('aggressive');
    if (e.code === 'KeyG') this.setStance('guard');
    if (e.code === 'KeyR') this.toggleRetreat();
    if (e.code === 'Escape') {
      this.selection.clear();
      this.tool = 'dig';
    }
  }

  private dragRect(): Rect {
    const g = this.getGame().grid;
    const end = this.hover.tile >= 0 ? this.hover.tile : this.dragStart;
    return { x0: g.x(this.dragStart), y0: g.y(this.dragStart), x1: g.x(end), y1: g.y(end) };
  }

  private toolColor(): number {
    const room = TOOL_ROOM[this.tool];
    if (room !== undefined) return ROOM_COLORS[room];
    if (this.tool === 'command') return 0x66ff88;
    return this.tool === 'sell' ? 0xff4444 : MARK_HEX;
  }
}
