/**
 * Every keyboard shortcut, by physical key (`KeyboardEvent.code`), so QWERTZ and AZERTY play like QWERTY; `keyLabel` prints what the
 * player's own keyboard shows on that key. Two layers: global keys that never change meaning, and the command grid under the left
 * hand, which works the card that is open: a build menu, the selected building, or else the home card.
 */

/** The command grid, row by row; HUD cards are laid out the same way. */
export const GRID = ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB'];
export const GRID_COLUMNS = 5;

export const SPELL_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];
export const GROUP_KEYS = ['Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];

/** Home card: the three build menus on the top row, then walls. Kept clear of the creature orders so both work at once. */
export const MENU_KEYS = ['KeyQ', 'KeyW', 'KeyE'];
export const WALL_KEY = 'KeyR';
export const IDLE_KEY = 'KeyZ';
export const CALL_KEY = 'KeyC';
/** Creature orders: Attack, Stand guard, Flee when hurt. */
export const STANCE_KEYS = { aggressive: 'KeyA', guard: 'KeyS' } as const;
export const RETREAT_KEY = 'KeyF';
/** Building card: the top row holds its level-ups, T its target mode (on the Archive, its research tree); the two lower rows train, a page at a time. */
export const LEVEL_UP_CELLS = 4;
export const TARGET_KEY = 'KeyT';
export const MOVE_KEY = 'KeyM';
export const COMMAND_KEY = 'KeyY';
export const PAGE_KEY = 'Tab';
export const CORE_KEY = 'Home';
export const SELECT_ALL_KEY = 'Backquote';
export const SPEED_KEY = 'Period';
export const HELP_KEYS = ['KeyH', 'F1'];
/** Opens the Grimoire at whatever the pointer rests on; the other help key opens the Field Guide. */
export const CODEX_KEY = 'F1';

/** Cells of the building card that train and research, below the level-up row. */
export const CARD_PAGE = GRID.length - GRID_COLUMNS;

/** What is open, which decides what a grid key does. */
export interface KeyContext {
  tray: boolean;
  building: boolean;
  /** The selected building is the Archive, whose T opens the research tree. */
  tree?: boolean;
  creatures: boolean;
}

export type KeyCommand =
  | { type: 'spell'; slot: number }
  | { type: 'group'; index: number; mode: 'recall' | 'save' | 'add' }
  | { type: 'menu'; section: number }
  | { type: 'trayItem'; cell: number }
  | { type: 'card'; cell: number }
  | { type: 'stance'; stance: 'aggressive' | 'guard' }
  | { type: 'walls' | 'idle' | 'callWave' | 'retreat' | 'target' | 'command' | 'tree' | 'move' | 'page' | 'core' | 'selectAll' | 'speed' | 'pause' | 'help' | 'codex' | 'demolish' };

/** What a key press means here, or null if nothing; Esc, Enter and the camera keys are handled before. */
export function keyCommand(ctx: KeyContext, code: string, mods: { ctrl: boolean; shift: boolean }): KeyCommand | null {
  const spell = SPELL_KEYS.indexOf(code);
  if (spell >= 0) return { type: 'spell', slot: spell };
  const group = GROUP_KEYS.indexOf(code);
  if (group >= 0) return { type: 'group', index: group, mode: mods.ctrl ? 'save' : mods.shift ? 'add' : 'recall' };
  // Ctrl+R, Ctrl+C and the like stay the browser's.
  if (mods.ctrl) return null;
  const global: Record<string, KeyCommand['type']> = { [PAGE_KEY]: 'page', [CORE_KEY]: 'core', [SELECT_ALL_KEY]: 'selectAll', [SPEED_KEY]: 'speed', Space: 'pause', Delete: 'demolish' };
  if (code === CODEX_KEY) return { type: 'codex' };
  if (HELP_KEYS.includes(code)) return { type: 'help' };
  if (global[code]) return { type: global[code] } as KeyCommand;
  if (ctx.tray) return GRID.includes(code) ? { type: 'trayItem', cell: GRID.indexOf(code) } : null;
  if (ctx.building) {
    if (code === TARGET_KEY) return { type: ctx.tree ? 'tree' : 'target' };
    if (code === MOVE_KEY) return { type: 'move' };
    if (code === COMMAND_KEY) return { type: 'command' };
    return GRID.includes(code) ? { type: 'card', cell: GRID.indexOf(code) } : null;
  }
  if (ctx.creatures) {
    if (code === STANCE_KEYS.aggressive) return { type: 'stance', stance: 'aggressive' };
    if (code === STANCE_KEYS.guard) return { type: 'stance', stance: 'guard' };
    if (code === RETREAT_KEY) return { type: 'retreat' };
  }
  const menu = MENU_KEYS.indexOf(code);
  if (menu >= 0) return { type: 'menu', section: menu };
  if (code === WALL_KEY) return { type: 'walls' };
  if (code === IDLE_KEY) return { type: 'idle' };
  if (code === CALL_KEY) return { type: 'callWave' };
  return null;
}

/** What the player's keyboard prints on each key, once the browser has told us (Chromium only); US letters until then or elsewhere. */
let layout: ReadonlyMap<string, string> | null = null;

const NAMES: Record<string, string> = { Backquote: '`', Period: '.', Tab: 'Tab', Home: 'Home', Delete: 'Del', Space: 'Space', F1: 'F1' };

export function keyLabel(code: string): string {
  const label = layout?.get(code) ?? NAMES[code] ?? code.replace(/^(Key|Digit)/, '');
  return label.length === 1 ? label.toUpperCase() : label;
}

/** A key cap for the HUD; `data-code` lets `loadKeyboardLayout` fix its letter once the keyboard layout is known. */
export function kbd(code: string): string {
  return `<kbd data-code="${code}">${keyLabel(code)}</kbd>`;
}

/** Asks the browser for the keyboard layout and relabels every key cap already on screen. */
export async function loadKeyboardLayout(): Promise<void> {
  const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } }).keyboard;
  if (!keyboard?.getLayoutMap) return;
  layout = await keyboard.getLayoutMap();
  relabelKeys(document);
}

export function relabelKeys(root: ParentNode): void {
  root.querySelectorAll<HTMLElement | SVGElement>('[data-code]').forEach((k) => (k.textContent = keyLabel(k.dataset.code!)));
}
