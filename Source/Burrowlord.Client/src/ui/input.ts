import type { GameRenderer, Pick } from '../render/renderer';
import { MARK_HEX } from '../render/renderer';
import { KEEPER_BUILDINGS } from '../sim/config';
import type { Game } from '../sim/game';
import type { Building, BuildingKind, Stance } from '../sim/types';
import { HOTKEYS } from './text';
import {
  applyTool,
  buildingActions,
  commandAt,
  edgeScroll,
  placementRect,
  rightClickAction,
  runAction,
  rangeMarks,
  selectInRect,
  TOOLS,
  tryMove,
  tryPlace,
  type Rect,
  type Tool,
} from './tools';

const PAN_SPEED = 12;
const EDGE_MARGIN = 40;
/** The HUD panels sit this far from the screen edge, so only the strip outside them scrolls while hovering a panel. */
const HUD_EDGE_MARGIN = 10;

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

const TOOL_COLORS: Record<Tool, number> = { dig: MARK_HEX, command: 0x66ff88, banner: 0xff4433, demolish: 0xff4444, wall: 0xffa040 };

export class Input {
  tool: Tool = 'dig';
  /** Building waiting to be placed with the next click. */
  placing: BuildingKind | null = null;
  /** Building being relocated while `placing` is set, or -1 for a new one. */
  movingId = -1;
  placementProblem: string | null = null;
  trayOpen = false;
  helpOpen = false;
  selectedBuildingId = -1;
  hover: Pick = { tile: -1, unit: null, building: null, point: null };
  readonly selection = new Set<number>();
  private dragStart = -1;
  private readonly keys = new Set<string>();
  private middleDrag: { x: number; y: number } | null = null;
  private pointer = { x: 0, y: 0 };
  private pointerInside = false;
  private overHud = false;
  /** The pause menu: while it is open the game stands still and only Esc and its buttons work. */
  menuOpen = false;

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

  get selectedBuilding(): Building | null {
    return this.getGame().building(this.selectedBuildingId) ?? null;
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.placing = null;
  }

  startPlacing(kind: BuildingKind): void {
    this.placing = kind;
    this.movingId = -1;
    this.trayOpen = false;
    this.selectedBuildingId = -1;
  }

  startMoving(b: Building): void {
    this.startPlacing(b.kind);
    this.movingId = b.id;
  }

  /** The building being relocated, if the current placement is a move. */
  get moving(): Building | null {
    return this.placing && this.movingId >= 0 ? (this.getGame().building(this.movingId) ?? null) : null;
  }

  setStance(stance: Stance): void {
    this.getGame().setStance([...this.selection], stance);
  }

  toggleRetreat(): void {
    const units = this.getGame().commandable([...this.selection]);
    this.getGame().setRetreat([...this.selection], units.some((u) => !u.retreat));
  }

  reset(): void {
    this.menuOpen = false;
    this.selection.clear();
    this.selectedBuildingId = -1;
    this.trayOpen = false;
    this.setTool('dig');
  }

  update(dt: number): void {
    if (this.menuOpen) return;
    const game = this.getGame();
    for (const id of this.selection) if (game.commandable([id]).length === 0) this.selection.delete(id);
    if (this.selectedBuildingId >= 0 && !this.selectedBuilding) this.selectedBuildingId = -1;
    let [dx, dz] = this.pointerInside ? edgeScroll(this.pointer.x, this.pointer.y, window.innerWidth, window.innerHeight, this.overHud ? HUD_EDGE_MARGIN : EDGE_MARGIN) : [0, 0];
    for (const code of this.keys) {
      const dir = PAN_KEYS[code];
      if (dir) {
        dx += dir[0];
        dz += dir[1];
      }
    }
    if (dx || dz) this.renderer.pan(Math.sign(dx) * PAN_SPEED * dt, Math.sign(dz) * PAN_SPEED * dt);
    this.hover = this.renderer.pick(this.pointer.x, this.pointer.y);

    this.placementProblem = null;
    const moving = this.moving;
    if (this.placing && this.movingId >= 0 && !moving) this.placing = null;
    if (this.placing && this.hover.tile >= 0) {
      const r = placementRect(game, this.placing, this.hover.tile);
      this.placementProblem = game.placementProblem(this.placing, r.x0, r.y0, moving ?? undefined);
      this.renderer.showSelection(r, this.placementProblem ? 0xff4444 : 0x66ff88);
    } else {
      this.renderer.showSelection(this.dragStart >= 0 ? this.dragRect() : null, TOOL_COLORS[this.tool]);
    }
    this.renderer.showRanges(
      rangeMarks(game, { placing: this.placing, moving, tile: this.hover.tile, hovered: this.hover.building, selected: this.selectedBuilding }),
    );
  }

  private onMove(e: PointerEvent): void {
    this.pointer = { x: e.clientX, y: e.clientY };
    this.pointerInside = true;
    this.overHud = !(e.target instanceof HTMLCanvasElement);
    if (this.middleDrag) {
      this.renderer.pan(-(e.clientX - this.middleDrag.x) * 0.03, -(e.clientY - this.middleDrag.y) * 0.03);
      this.middleDrag = { x: e.clientX, y: e.clientY };
    }
  }

  private onDown(e: PointerEvent): void {
    if (this.menuOpen) return;
    const game = this.getGame();
    this.pointer = { x: e.clientX, y: e.clientY };
    this.hover = this.renderer.pick(e.clientX, e.clientY);
    const { tile, unit, building } = this.hover;
    if (e.button === 1) {
      this.middleDrag = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    } else if (e.button === 0) {
      if (this.placing) {
        const moving = this.moving;
        if (tile >= 0 && (moving ? tryMove(game, moving, tile) : tryPlace(game, this.placing, tile))) this.setTool('dig');
      } else if (this.tool === 'command' && unit && game.commandable([unit.id]).length > 0) {
        if (!e.shiftKey) this.selection.clear();
        this.selection.add(unit.id);
        this.selectedBuildingId = -1;
      } else if (this.tool !== 'command' && unit && unit.faction === 'keeper') {
        game.pickUp(unit.id);
      } else if (tile >= 0) {
        this.dragStart = tile;
      }
    } else if (e.button === 2) {
      const selected = this.selectedBuilding;
      const state = { placing: !!this.placing, tool: this.tool, selected: this.selection.size, building: selected };
      switch (rightClickAction(game, state, unit)) {
        case 'cancelPlacing':
          this.placing = null;
          break;
        case 'drop':
          if (tile >= 0 && !game.drop(tile)) game.log('You can only drop units on free red floor.');
          break;
        case 'command':
          commandAt(game, [...this.selection], tile, unit ?? building);
          break;
        case 'rally':
          if (tile >= 0 && !game.setRally(selected!.id, tile)) game.log('Rally points must be on open ground or one of your towers.');
          break;
        case 'slap':
          game.slap(unit!.id);
          break;
      }
    }
  }

  private onUp(e: PointerEvent): void {
    if (e.button === 1) this.middleDrag = null;
    if (e.button !== 0 || this.dragStart < 0) return;
    const rect = this.dragRect();
    this.dragStart = -1;
    const game = this.getGame();
    const clicked = rect.x0 === rect.x1 && rect.y0 === rect.y1 ? game.buildingAt(game.grid.idx(rect.x0, rect.y0)) : undefined;
    if (clicked && (this.tool === 'dig' || this.tool === 'command') && game.revealed[game.grid.idx(rect.x0, rect.y0)]) {
      this.selectedBuildingId = clicked.id;
      this.selection.clear();
      return;
    }
    if (this.tool === 'command') {
      if (!e.shiftKey) this.selection.clear();
      for (const id of selectInRect(game, rect)) this.selection.add(id);
      if (this.selection.size > 0) this.selectedBuildingId = -1;
      return;
    }
    applyTool(game, this.tool, rect);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.code === 'Escape') {
      const busy = !!this.placing || this.selection.size > 0 || this.selectedBuildingId >= 0 || this.trayOpen || this.helpOpen || this.tool !== 'dig';
      if (busy && !this.menuOpen) {
        this.reset();
        this.helpOpen = false;
      } else this.menuOpen = !this.menuOpen;
      return;
    }
    if (this.menuOpen) return;
    if (PAN_KEYS[e.code]) {
      this.keys.add(e.code);
      e.preventDefault();
    }
    if (e.code === 'KeyH') this.helpOpen = !this.helpOpen;
    if (e.code === 'KeyB') {
      this.trayOpen = !this.trayOpen;
      this.placing = null;
      return;
    }
    const slot = HOTKEYS.indexOf(e.key.toUpperCase());
    const building = this.selectedBuilding;
    if (slot >= 0 && this.trayOpen) {
      if (KEEPER_BUILDINGS[slot]) this.startPlacing(KEEPER_BUILDINGS[slot]);
      return;
    }
    if (slot >= 0 && building) {
      const action = buildingActions(building)[slot];
      if (action) runAction(this.getGame(), building, action);
      return;
    }
    const n = Number(e.key);
    if (n >= 1 && n <= TOOLS.length) this.setTool(TOOLS[n - 1]);
    if (e.code === 'Space') {
      e.preventDefault();
      this.onTogglePause();
    }
    if (e.code === 'KeyF') this.setStance('aggressive');
    if (e.code === 'KeyG') this.setStance('guard');
    if (e.code === 'KeyR') this.toggleRetreat();
  }

  private dragRect(): Rect {
    const g = this.getGame().grid;
    const end = this.hover.tile >= 0 ? this.hover.tile : this.dragStart;
    return { x0: g.x(this.dragStart), y0: g.y(this.dragStart), x1: g.x(end), y1: g.y(end) };
  }
}
