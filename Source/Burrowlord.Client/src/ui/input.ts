import type { GameRenderer, Pick } from '../render/renderer';
import { MARK_HEX, SOULFIRE_HEX } from '../render/renderer';
import { t } from '../i18n';
import { commandAim, commandOf, commandProblem } from '../sim/commands';
import { CONFIG } from '../sim/config';
import type { Game } from '../sim/game';
import type { Building, BuildingKind, SpellKind, Stance, UnitKind } from '../sim/types';
import { TwoStep } from './confirm';
import { GestureTracker, type Gesture } from './gestures';
import { CODEX_KEY, GROUP_KEYS, keyCommand, TARGET_KEY } from './keys';
import {
  applyTool,
  cardCells,
  cardPages,
  commandAt,
  confirmPlacement,
  ControlGroups,
  DEMOLISH_CONFIRM,
  demolishKey,
  edgeScroll,
  fieldFighters,
  leftReleaseAction,
  ofKind,
  placementRect,
  rallyAt,
  rightClickAction,
  runAction,
  rangeMarks,
  selectInRect,
  TRAY_SECTIONS,
  tryMove,
  type BuildingAction,
  type Rect,
  type Tool,
} from './tools';

const PAN_SPEED = 12;
const EDGE_MARGIN = 40;
/** The HUD panels sit this far from the screen edge, so only the strip outside them scrolls while hovering a panel. */
const HUD_EDGE_MARGIN = 10;
/** How far the pointer must travel with a creature held down before it counts as carrying rather than clicking. */
const CARRY_THRESHOLD = 6;
/** View movement per pixel of a middle-button or two-finger drag. */
const DRAG_PAN = 0.03;

const PAN_KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

const TOOL_COLORS: Record<Tool, number> = { dig: MARK_HEX, wall: 0xffa040 };
const COMMAND_COLOR = 0xffc23a;
const SPELL_COLORS: Record<SpellKind, number> = { bolt: 0xff7a2a, cavein: 0xc8a070, snare: 0x8a40d0, unveil: 0x80e0ff, reclaim: 0xffb040, deluge: 0x3a8ad8, surge: 0xff9a20, upheaval: 0xa07848, heartfire: 0xff5020 };

/** Why a building's slot did nothing, so a hotkey press is never silently ignored. */
function actionProblem(game: Game, b: Building, action: BuildingAction): string {
  if (b.ruined) return t().problems.ruined;
  if (!b.built) return t().problems.underConstruction;
  if (!game.isPowered(b)) return t().problems.unpowered;
  if (action.type === 'unit' && b.queue.length >= CONFIG.queueLimit) return t().problems.queueFull;
  if (action.type === 'advance' && !game.nextEra()) return t().problems.lastEra;
  return t().problems.locked;
}

/** The side panel's tabs: looking things up, and the controls. */
export type SideTab = 'ask' | 'controls';

export class Input {
  tool: Tool = 'dig';
  /** Building waiting to be placed with the next click. */
  placing: BuildingKind | null = null;
  /** Spell waiting for a target: the next left click casts it. */
  spell: SpellKind | null = null;
  /** The tower whose aimed command waits for a spot: the next left click uses it there. -1 when none. */
  commanding = -1;
  /** The spell slot whose picker of known spells is open, or -1. */
  picker = -1;
  /** The page of training and research the building card shows, for the building it was turned on. */
  private page = { building: -1, page: 0 };
  /** Shows the next idle Digling; the HUD, which keeps track of them, sets it. */
  cycleIdle: () => void = () => {};
  /** Building being relocated while `placing` is set, or -1 for a new one. */
  movingId = -1;
  placementProblem: string | null = null;
  /** Index of the open build menu in TRAY_SECTIONS, or -1. */
  tray = -1;
  /** The side panel beside the hub and the tab it shows, or null while it is closed. */
  side: SideTab | null = null;
  /** The tab the side panel last showed, which the help key opens it on again. */
  private lastSide: SideTab = 'ask';
  /** Whether the Grimoire is open over the game, which pauses it like the menu. */
  codexOpen = false;
  /** Opens the Grimoire at what the pointer rests on; the HUD knows what that is. */
  openCodex: () => void = () => {};
  /** Whether the Archive's research tree is open; the game runs on behind it. */
  treeOpen = false;
  /** Lets the open research tree use a key first; true if it did. The HUD owns the tree. */
  treeKey: (code: string) => boolean = () => false;
  selectedBuildingId = -1;
  readonly demolishArm = new TwoStep<number>(DEMOLISH_CONFIRM);
  hover: Pick = { tile: -1, unit: null, building: null, point: null };
  readonly selection = new Set<number>();
  private groups = new ControlGroups();
  private dragStart = -1;
  /** The last tile the pointer was over during a drag, so releasing it off the map still uses the drag. */
  private dragEnd = -1;
  /** A creature pressed with the left button: a click selects it, dragging picks it up. */
  private press: { id: number; x: number; y: number; carrying: boolean } | null = null;
  private readonly keys = new Set<string>();
  private middleDrag: { x: number; y: number } | null = null;
  pointer = { x: 0, y: 0 };
  private pointerInside = false;
  overHud = false;
  private readonly gestures = new GestureTracker();
  /** Fills up under a resting finger until the long-press fires. */
  private readonly pressRing = document.createElement('div');
  /** The pause menu: while it is open the game stands still and only Esc and its buttons work. */
  menuOpen = false;
  /** The card that starts each run: the game waits behind it until the player begins. */
  introOpen = true;
  /** What Enter does on that card: begin, or continue a saved run when there is one, so a habitual Enter never discards it. */
  introPrimary: () => void = () => (this.introOpen = false);

  constructor(
    private readonly renderer: GameRenderer,
    private readonly getGame: () => Game,
    private readonly onTogglePause: () => void,
    private readonly onCycleSpeed: () => void,
  ) {
    const canvas = renderer.canvas;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return this.onGestures(this.gestures.down(e.pointerId, e.clientX, e.clientY, performance.now()));
      if (e.button === 1) e.preventDefault();
      this.onDown(e.button, e.clientX, e.clientY, e.shiftKey);
    });
    window.addEventListener('pointermove', (e) => (e.pointerType === 'touch' ? this.onGestures(this.gestures.move(e.pointerId, e.clientX, e.clientY)) : this.onMove(e)));
    window.addEventListener('pointerup', (e) => (e.pointerType === 'touch' ? this.onGestures(this.gestures.up(e.pointerId, e.clientX, e.clientY, performance.now())) : this.onUp(e.button, e.shiftKey)));
    window.addEventListener('pointercancel', (e) => e.pointerType === 'touch' && this.onGestures(this.gestures.cancel(e.pointerId)));
    this.pressRing.className = 'press-ring';
    document.body.appendChild(this.pressRing);
    // In fullscreen the browser reports a leave once the cursor hits the screen edge, which is exactly where edge scrolling must keep going.
    document.documentElement.addEventListener('pointerleave', () => {
      if (!document.fullscreenElement && !matchMedia('(display-mode: fullscreen)').matches) this.pointerInside = false;
    });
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

  get trayOpen(): boolean {
    return this.tray >= 0;
  }

  /** Opens one of the build menus, or closes it if it is already open; a build menu, the side panel and the menu are never open together. */
  toggleTray(section: number): void {
    this.tray = this.tray === section ? -1 : section;
    this.placing = null;
    if (this.trayOpen) this.closePanels('tray');
  }

  /** The help key and the side knob: closes the side panel, or opens it on the tab it last showed. */
  toggleGuide(): void {
    if (this.side) this.side = null;
    else this.showSide(this.lastSide);
  }

  showSide(tab: SideTab): void {
    this.side = tab;
    this.lastSide = tab;
    this.closePanels('side');
  }

  toggleMenu(): void {
    this.menuOpen = !this.menuOpen;
    if (this.menuOpen) this.closePanels('menu');
  }

  private closePanels(keep: 'tray' | 'side' | 'menu' | 'picker'): void {
    if (keep !== 'picker') this.picker = -1;
    if (keep !== 'tray') this.tray = -1;
    if (keep !== 'side') this.side = null;
    if (keep !== 'menu') this.menuOpen = false;
  }

  get cardPage(): number {
    return this.page.building === this.selectedBuildingId ? this.page.page : 0;
  }

  /** Turns the building card to its next page of training and research. */
  nextCardPage(): void {
    const b = this.selectedBuilding;
    if (b) this.page = { building: b.id, page: (this.cardPage + 1) % cardPages(b) };
  }

  get selectedBuilding(): Building | null {
    return this.getGame().building(this.selectedBuildingId) ?? null;
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.placing = null;
    this.spell = null;
    this.picker = -1;
    this.commanding = -1;
  }

  /** Uses the tower's command, or for an aimed one waits for the spot; says why if it cannot be used now. */
  useCommand(b: Building): void {
    const game = this.getGame();
    if (this.commanding === b.id) {
      this.commanding = -1;
      return;
    }
    const id = commandOf(b);
    const aimed = !!id && commandAim(id) > 0;
    const problem = commandProblem(game, b, aimed ? game.center(b) : undefined);
    // An aimed command is only checked for a target once its spot is picked.
    if (problem && !(aimed && problem === t().problems.commandNoTarget)) return void game.log(problem);
    if (!aimed) return void game.towerCommand(b.id);
    this.setTool('dig');
    this.commanding = b.id;
  }

  /** Readies the spell in a slot for targeting, or puts it away if it is already readied; an empty slot opens or closes its picker instead. Heartfire needs no target and goes off at once. */
  toggleSpell(slot: number): void {
    const game = this.getGame();
    const kind = game.loadout()[slot] ?? null;
    if (kind === 'heartfire') {
      this.setTool('dig');
      game.castSpell(kind, game.heart.id);
      return;
    }
    const on = kind !== null && this.spell !== kind;
    const picking = kind === null && this.picker !== slot;
    this.setTool('dig');
    this.spell = on ? kind : null;
    this.tray = -1;
    if (picking) this.openPicker(slot);
  }

  /** A clicked spell gem readies its spell like its key and opens the slot's picker beside it; clicked again, it closes both. */
  clickSlot(slot: number): void {
    const open = this.picker !== slot;
    this.setTool('dig');
    if (!open) return;
    this.spell = this.getGame().loadout()[slot] ?? null;
    this.openPicker(slot);
  }

  private openPicker(slot: number): void {
    this.closePanels('picker');
    this.picker = slot;
  }

  /** Puts a spell into the open picker's slot and closes the picker. */
  pickSpell(kind: SpellKind): void {
    if (this.getGame().slotSpell(this.picker, kind)) this.setTool('dig');
  }

  /** Picks the wall order from its dock button. */
  chooseTool(tool: Tool): void {
    this.setTool(tool);
    this.tray = -1;
    this.selectedBuildingId = -1;
  }

  startPlacing(kind: BuildingKind): void {
    this.spell = null;
    this.placing = kind;
    this.movingId = -1;
    this.tray = -1;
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
    this.demolishArm.cancel();
    this.menuOpen = false;
    this.selection.clear();
    this.selectedBuildingId = -1;
    this.tray = -1;
    this.setTool('dig');
  }

  /** Unlike Esc, a new run also forgets the control groups. */
  newGame(): void {
    this.reset();
    this.groups = new ControlGroups();
  }

  /** Replaces the creature selection, as a click on a creature does. */
  private select(ids: number[]): void {
    this.selection.clear();
    for (const id of ids) this.selection.add(id);
    this.selectedBuildingId = -1;
  }

  selectKind(kind: UnitKind): void {
    this.select(ofKind(this.getGame(), [...this.selection], kind));
  }

  get groupKeys(): string[] {
    return this.groups.keys();
  }

  /** Saves the selection under the key or adds it to the group there; recalling selects the group, and a quick second press also centres the view on it. */
  private groupKey(code: string, mode: 'recall' | 'save' | 'add'): void {
    if (mode === 'save') return this.groups.assign(code, [...this.selection]);
    if (mode === 'add') return this.groups.add(code, [...this.selection]);
    const game = this.getGame();
    const { ids, centre } = this.groups.recall(game, code, performance.now() / 1000);
    if (ids.length === 0) return;
    this.select(ids);
    if (!centre) return;
    const units = game.commandable(ids);
    this.renderer.focus(units.reduce((s, u) => s + u.x, 0) / units.length, units.reduce((s, u) => s + u.y, 0) / units.length);
  }

  update(dt: number): void {
    const now = performance.now();
    this.onGestures(this.gestures.tick(now));
    const press = this.gestures.progress(now);
    // A quick tap should not flash the ring, so it only shows once the finger has clearly stayed.
    this.pressRing.style.display = press && press.progress > 0.25 ? 'block' : 'none';
    if (press) {
      this.pressRing.style.left = `${press.x}px`;
      this.pressRing.style.top = `${press.y}px`;
      this.pressRing.style.setProperty('--p', `${Math.round(press.progress * 100)}%`);
    }
    if (this.menuOpen || this.introOpen) return;
    const game = this.getGame();
    for (const id of this.selection) if (game.commandable([id]).length === 0) this.selection.delete(id);
    if (this.selectedBuildingId >= 0 && !this.selectedBuilding) this.selectedBuildingId = -1;
    if (this.demolishArm.target !== this.selectedBuildingId) this.demolishArm.cancel();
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
    // A tower that fell or was deselected while aiming must not keep swallowing the clicks.
    if (this.commanding >= 0 && (this.commanding !== this.selectedBuildingId || !game.building(this.commanding))) this.commanding = -1;
    if (this.dragStart >= 0 && this.hover.tile >= 0) this.dragEnd = this.hover.tile;

    this.placementProblem = null;
    const moving = this.moving;
    if (this.placing && this.movingId >= 0 && !moving) this.placing = null;
    const aiming = game.building(this.commanding);
    if (aiming && this.hover.tile >= 0) {
      const r = commandAim(commandOf(aiming)!);
      const at = { x: game.grid.x(this.hover.tile), y: game.grid.y(this.hover.tile) };
      const inRange = game.distanceTo(at, aiming) <= game.towerRange(aiming);
      this.renderer.showSelection({ x0: at.x - r, y0: at.y - r, x1: at.x + r, y1: at.y + r }, inRange ? COMMAND_COLOR : 0xff4444, !inRange);
    } else if (this.spell && this.hover.tile >= 0) {
      const g = game.grid;
      const r = game.spellStat(this.spell, 'radius');
      const { x, y } = this.spell === 'heartfire' ? game.center(game.heart) : { x: g.x(this.hover.tile), y: g.y(this.hover.tile) };
      this.renderer.showSelection({ x0: x - r, y0: y - r, x1: x + r, y1: y + r }, SPELL_COLORS[this.spell]);
    } else if (this.placing && this.hover.tile >= 0) {
      const r = placementRect(game, this.placing, this.hover.tile);
      this.placementProblem = game.placementProblem(this.placing, r.x0, r.y0, moving ?? undefined);
      this.renderer.showSelection(r, this.placementProblem ? 0xff4444 : SOULFIRE_HEX, !!this.placementProblem);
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
    this.overHud = e.target !== this.renderer.canvas;
    if (this.middleDrag) {
      this.renderer.pan(-(e.clientX - this.middleDrag.x) * DRAG_PAN, -(e.clientY - this.middleDrag.y) * DRAG_PAN);
      this.middleDrag = { x: e.clientX, y: e.clientY };
    }
    this.checkCarry(e.clientX, e.clientY);
  }

  /** Touch maps onto the mouse handlers: one finger acts as the left button, a long-press as the right. */
  private onGestures(gestures: Gesture[]): void {
    for (const g of gestures) {
      switch (g.type) {
        case 'tap':
          this.touchAt(g.x, g.y);
          this.onDown(0, g.x, g.y);
          this.onUp(0, false);
          break;
        case 'dragStart':
          this.touchAt(g.x, g.y);
          this.onDown(0, g.x, g.y);
          break;
        case 'dragMove':
          this.touchAt(g.x, g.y);
          this.checkCarry(g.x, g.y);
          break;
        case 'dragEnd':
          this.touchAt(g.x, g.y);
          this.onUp(0, false);
          break;
        case 'longPress':
          this.touchAt(g.x, g.y);
          this.onDown(2, g.x, g.y);
          break;
        case 'cancel':
          this.dragStart = -1;
          this.press = null;
          break;
        case 'pan':
          this.renderer.pan(-g.dx * DRAG_PAN, -g.dy * DRAG_PAN);
          break;
        case 'pinch':
          this.renderer.zoomBy(1 / g.scale);
          break;
      }
    }
  }

  /** Points at where a finger is without counting it as inside the window, which would start edge scrolling. */
  private touchAt(x: number, y: number): void {
    this.pointer = { x, y };
    this.pointerInside = false;
    this.hover = this.renderer.pick(x, y);
    if (this.dragStart >= 0 && this.hover.tile >= 0) this.dragEnd = this.hover.tile;
  }

  private checkCarry(x: number, y: number): void {
    const press = this.press;
    if (press && !press.carrying && Math.hypot(x - press.x, y - press.y) > CARRY_THRESHOLD) {
      const game = this.getGame();
      if (game.pickUp(press.id)) press.carrying = true;
      else {
        if (game.hand.length >= CONFIG.handCapacity) game.log(t().problems.handFull);
        this.press = null;
      }
    }
  }

  private onDown(button: number, x: number, y: number, shiftKey = false): void {
    const game = this.getGame();
    if (this.menuOpen || this.introOpen || game.status !== 'playing') return;
    this.pointer = { x, y };
    this.hover = this.renderer.pick(x, y);
    const { tile, unit, building } = this.hover;
    if (button === 1) {
      this.middleDrag = { x, y };
    } else if (button === 0) {
      if (this.commanding >= 0) {
        if (game.towerCommand(this.commanding, tile)) this.commanding = -1;
        else {
          const b = game.building(this.commanding);
          if (b) game.log(commandProblem(game, b, tile >= 0 ? { x: game.grid.x(tile), y: game.grid.y(tile) } : undefined) ?? '');
        }
      } else if (this.spell) {
        const target = this.spell === 'bolt' ? (unit?.id ?? -1) : this.spell === 'surge' || this.spell === 'heartfire' ? (building?.id ?? -1) : tile;
        if (game.castSpell(this.spell, target)) this.setTool('dig');
      } else if (this.placing) {
        const moving = this.moving;
        if (tile >= 0 && (moving ? tryMove(game, moving, tile) : confirmPlacement(game, this.placing, tile, shiftKey) === 'placed')) this.setTool('dig');
      } else if (this.tool === 'dig' && unit && unit.faction === 'keeper') {
        this.press = { id: unit.id, x, y, carrying: false };
      } else if (tile >= 0) {
        this.dragStart = tile;
        this.dragEnd = tile;
      }
    } else if (button === 2 && (this.spell || this.picker >= 0 || this.commanding >= 0)) {
      this.setTool('dig');
    } else if (button === 2) {
      const selected = this.selectedBuilding;
      const state = { dragging: this.dragStart >= 0, placing: !!this.placing, tool: this.tool, selected: this.selection.size, building: selected };
      switch (rightClickAction(game, state)) {
        case 'cancelDrag':
          this.dragStart = -1;
          break;
        case 'cancelPlacing':
          this.placing = null;
          break;
        case 'cancelTool':
          this.setTool('dig');
          break;
        case 'drop':
          if (!game.drop(tile)) game.log(t().problems.dropFloor);
          break;
        case 'command':
          commandAt(game, [...this.selection], tile, unit ?? building);
          break;
        case 'rally':
          rallyAt(game, selected!, tile);
          break;
      }
    }
  }

  private onUp(button: number, shiftKey: boolean): void {
    if (button === 1) this.middleDrag = null;
    if (button !== 0) return;
    const game = this.getGame();
    const press = this.press;
    this.press = null;
    if (press) {
      if (press.carrying) {
        if (!game.drop(this.hover.tile)) game.log(t().problems.dropFloorHint);
      } else if (game.commandable([press.id]).length > 0) {
        if (!shiftKey) this.selection.clear();
        this.selection.add(press.id);
        this.selectedBuildingId = -1;
      }
      return;
    }
    if (this.dragStart < 0) return;
    const rect = this.dragRect();
    this.dragStart = -1;
    switch (leftReleaseAction(game, this.tool, rect)) {
      case 'selectBuilding':
        this.selectedBuildingId = game.buildingAt(game.grid.idx(rect.x0, rect.y0))!.id;
        this.selection.clear();
        break;
      case 'selectUnits':
        if (!shiftKey) this.selection.clear();
        for (const id of selectInRect(game, rect)) this.selection.add(id);
        this.selectedBuildingId = -1;
        break;
      case 'apply':
        applyTool(game, this.tool, rect);
        break;
    }
  }

  private onKey(e: KeyboardEvent): void {
    const game = this.getGame();
    if (game.status !== 'playing') return;
    if (this.introOpen) {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') this.introPrimary();
      return;
    }
    if (this.codexOpen) {
      if (e.code === 'Escape' || e.code === CODEX_KEY) {
        e.preventDefault();
        this.codexOpen = false;
      }
      return;
    }
    if (this.treeOpen) {
      e.preventDefault();
      if (e.code === 'Escape' || e.code === TARGET_KEY) this.treeOpen = false;
      else this.treeKey(e.code);
      return;
    }
    // Letters typed into a search box are not shortcuts.
    if ((e.target as Element | null)?.closest?.('input') && e.code !== 'Escape') return;
    if (e.code === 'Escape') {
      if (this.dragStart >= 0) {
        this.dragStart = -1;
        return;
      }
      if (this.commanding >= 0) {
        this.commanding = -1;
        return;
      }
      const busy = !!this.spell || this.picker >= 0 || !!this.placing || this.selection.size > 0 || this.selectedBuildingId >= 0 || this.trayOpen || !!this.side || this.tool !== 'dig';
      if (busy && !this.menuOpen) {
        this.reset();
        this.side = null;
      } else this.toggleMenu();
      return;
    }
    if (this.menuOpen) return;
    if (PAN_KEYS[e.code]) {
      this.keys.add(e.code);
      e.preventDefault();
      return;
    }
    if (e.altKey || e.metaKey) return;
    const building = this.selectedBuilding;
    const command = keyCommand({ tray: this.trayOpen, building: !!building, tree: building?.kind === 'archive', creatures: this.selection.size > 0 }, e.code, { ctrl: e.ctrlKey, shift: e.shiftKey });
    if (!command) return;
    // Ctrl+digit, Tab, Space, Home and F1 all mean something to the browser too.
    e.preventDefault();
    if (e.repeat) return;
    switch (command.type) {
      case 'spell':
        if (command.slot < game.spellSlotCount()) this.toggleSpell(command.slot);
        else game.log(t().problems.spellSlotClosed(t().eras[CONFIG.spellSlots.findIndex((n) => n > command.slot) + 1]));
        break;
      case 'group':
        this.groupKey(GROUP_KEYS[command.index], command.mode);
        break;
      case 'menu':
        this.toggleTray(command.section);
        break;
      case 'trayItem': {
        const item = TRAY_SECTIONS[this.tray].items[command.cell];
        if (item) this.startPlacing(item);
        break;
      }
      case 'card': {
        const action = cardCells(building!, this.cardPage)[command.cell];
        if (action && !runAction(game, building!, action)) game.log(actionProblem(game, building!, action));
        break;
      }
      case 'page':
        if (this.trayOpen) this.toggleTray((this.tray + 1) % TRAY_SECTIONS.length);
        else this.nextCardPage();
        break;
      case 'target':
        game.cycleTargetMode(building!.id);
        break;
      case 'command':
        this.useCommand(building!);
        break;
      case 'tree':
        this.treeOpen = true;
        break;
      case 'move':
        if (building!.kind !== 'heart') this.startMoving(building!);
        break;
      case 'demolish':
        if (building && demolishKey(game, this.demolishArm, e.code, building, performance.now() / 1000) && !game.building(building.id)) this.selectedBuildingId = -1;
        break;
      case 'stance':
        this.setStance(command.stance);
        break;
      case 'retreat':
        this.toggleRetreat();
        break;
      case 'walls':
        this.chooseTool('wall');
        break;
      case 'idle':
        this.cycleIdle();
        break;
      case 'callWave':
        game.waves?.callEarly(game);
        break;
      case 'core': {
        const c = game.center(game.heart);
        this.renderer.focus(c.x, c.y);
        break;
      }
      case 'selectAll':
        this.select(fieldFighters(game));
        break;
      case 'speed':
        this.onCycleSpeed();
        break;
      case 'pause':
        this.onTogglePause();
        break;
      case 'help':
        this.toggleGuide();
        break;
      case 'codex':
        this.openCodex();
        break;
    }
  }

  private dragRect(): Rect {
    const g = this.getGame().grid;
    const end = this.dragEnd >= 0 ? this.dragEnd : this.dragStart;
    return { x0: g.x(this.dragStart), y0: g.y(this.dragStart), x1: g.x(end), y1: g.y(end) };
  }
}
