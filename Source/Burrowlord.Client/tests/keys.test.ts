import { describe, expect, it } from 'vitest';
import { BUILDINGS, KEEPER_BUILDINGS } from '../src/sim/config';
import type { Building, BuildingKind } from '../src/sim/types';
import {
  CALL_KEY,
  CARD_PAGE,
  CORE_KEY,
  GRID,
  GRID_COLUMNS,
  GROUP_KEYS,
  HELP_KEYS,
  IDLE_KEY,
  keyCommand,
  keyLabel,
  LEVEL_UP_CELLS,
  MENU_KEYS,
  MOVE_KEY,
  PAGE_KEY,
  RETREAT_KEY,
  SELECT_ALL_KEY,
  SPEED_KEY,
  SPELL_KEYS,
  STANCE_KEYS,
  TARGET_KEY,
  WALL_KEY,
  type KeyContext,
} from '../src/ui/keys';
import { buildingActions, cardCells, cardPages, ControlGroups, TRAY_SECTIONS } from '../src/ui/tools';
import { HOME, makeGame, RICH } from './helpers';

const home: KeyContext = { tray: false, building: false, creatures: false };
const press = (ctx: Partial<KeyContext>, code: string, mods = { ctrl: false, shift: false }) => keyCommand({ ...home, ...ctx }, code, mods);
const keeper = (kind: BuildingKind) => ({ kind, faction: 'keeper' }) as Building;

describe('the key table', () => {
  it('lays the command grid out as three rows of five under the left hand', () => {
    expect(GRID).toHaveLength(3 * GRID_COLUMNS);
    expect(new Set(GRID).size).toBe(GRID.length);
    expect(GRID.slice(0, GRID_COLUMNS).map(keyLabel).join('')).toBe('QWERT');
  });

  it('keeps the global keys off the grid and apart from each other', () => {
    const global = [...SPELL_KEYS, ...GROUP_KEYS, PAGE_KEY, CORE_KEY, SELECT_ALL_KEY, SPEED_KEY, ...HELP_KEYS, MOVE_KEY, 'Space', 'Delete', 'Escape'];
    expect(new Set(global).size).toBe(global.length);
    for (const key of global) expect(GRID, key).not.toContain(key);
  });

  it('keeps the home card clear of the creature orders, so both work while creatures are selected', () => {
    const homeKeys = [...MENU_KEYS, WALL_KEY, IDLE_KEY, CALL_KEY];
    const orders = [STANCE_KEYS.aggressive, STANCE_KEYS.guard, RETREAT_KEY];
    expect(new Set([...homeKeys, ...orders]).size).toBe(homeKeys.length + orders.length);
    for (const key of [...homeKeys, ...orders]) expect(GRID, key).toContain(key);
  });

  it('fits every build menu on the grid', () => {
    for (const s of TRAY_SECTIONS) expect(s.items.length).toBeLessThanOrEqual(GRID.length);
  });

  it('prints the key, US letters while the keyboard layout is unknown', () => {
    expect(['KeyZ', 'Digit5', 'Backquote', 'Tab'].map(keyLabel)).toEqual(['Z', '5', '`', 'Tab']);
  });
});

describe('what a key does', () => {
  it('casts spells and recalls, saves or extends groups whatever is open', () => {
    for (const ctx of [home, { tray: true }, { building: true }, { creatures: true }]) {
      expect(press(ctx, 'Digit1')).toEqual({ type: 'spell', slot: 0 });
      expect(press(ctx, 'Digit4')).toEqual({ type: 'spell', slot: 3 });
      expect(press(ctx, 'Digit5')).toEqual({ type: 'group', index: 0, mode: 'recall' });
    }
    expect(press({}, 'Digit0', { ctrl: true, shift: false })).toEqual({ type: 'group', index: 5, mode: 'save' });
    expect(press({}, 'Digit0', { ctrl: false, shift: true })).toEqual({ type: 'group', index: 5, mode: 'add' });
    expect(press({}, 'KeyR', { ctrl: true, shift: false }), 'Ctrl+R still reloads').toBeNull();
  });

  it('works the home card when nothing is open', () => {
    expect(MENU_KEYS.map((k) => press({}, k))).toEqual([0, 1, 2].map((section) => ({ type: 'menu', section })));
    expect(press({}, WALL_KEY)).toEqual({ type: 'walls' });
    expect(press({}, IDLE_KEY)).toEqual({ type: 'idle' });
    expect(press({}, CALL_KEY)).toEqual({ type: 'callWave' });
    expect(press({}, 'KeyD'), 'WASD no longer moves the view').toBeNull();
  });

  it('gives creature orders on top of the home card', () => {
    expect(press({ creatures: true }, 'KeyA')).toEqual({ type: 'stance', stance: 'aggressive' });
    expect(press({ creatures: true }, 'KeyS')).toEqual({ type: 'stance', stance: 'guard' });
    expect(press({ creatures: true }, 'KeyF')).toEqual({ type: 'retreat' });
    expect(press({ creatures: true }, 'KeyQ'), 'the build menus stay at hand').toEqual({ type: 'menu', section: 0 });
    expect(press({}, 'KeyA'), 'no orders without creatures').toBeNull();
  });

  it('hands the whole grid to an open build menu, then to the selected building', () => {
    GRID.forEach((code, cell) => expect(press({ tray: true, creatures: true }, code)).toEqual({ type: 'trayItem', cell }));
    expect(press({ building: true }, 'KeyQ')).toEqual({ type: 'card', cell: 0 });
    expect(press({ building: true }, 'KeyB')).toEqual({ type: 'card', cell: 14 });
    expect(press({ building: true }, TARGET_KEY)).toEqual({ type: 'target' });
    expect(press({ building: true }, MOVE_KEY)).toEqual({ type: 'move' });
    expect(press({}, MOVE_KEY), 'nothing to move').toBeNull();
  });

  it('keeps the global keys everywhere', () => {
    for (const ctx of [home, { tray: true }, { building: true }]) {
      expect(press(ctx, PAGE_KEY)).toEqual({ type: 'page' });
      expect(press(ctx, CORE_KEY)).toEqual({ type: 'core' });
      expect(press(ctx, 'Space')).toEqual({ type: 'pause' });
      expect(press(ctx, 'KeyH')).toEqual({ type: 'help' });
      expect(press(ctx, 'F1')).toEqual({ type: 'codex' });
    }
  });
});

describe('the building card on the grid', () => {
  it('puts every building’s level-ups on the top row and leaves the target mode’s cell free', () => {
    const game = makeGame(HOME, { resources: RICH });
    for (const kind of KEEPER_BUILDINGS.concat('heart')) {
      const b = keeper(kind);
      const ups = buildingActions(b).filter((a) => a.type !== 'unit' && a.type !== 'tech');
      expect(ups.length, kind).toBeLessThanOrEqual(LEVEL_UP_CELLS);
      const cells = cardCells(game, b, 0);
      expect(cells).toHaveLength(GRID.length);
      expect(cells.slice(0, LEVEL_UP_CELLS).filter(Boolean), kind).toEqual(ups);
      expect(cells[GRID.indexOf(TARGET_KEY)]).toBeNull();
    }
  });

  it('pages through long research lists, and finished research leaves them', () => {
    const game = makeGame(HOME, { resources: RICH });
    const archive = keeper('archive');
    const techs = BUILDINGS.archive.researches!;
    expect(cardPages(game, archive)).toBe(Math.ceil(techs.length / CARD_PAGE));
    const second = cardCells(game, archive, 1).slice(GRID_COLUMNS);
    expect(second[0]).toEqual({ type: 'tech', tech: techs[CARD_PAGE] });
    for (const tech of techs.slice(0, CARD_PAGE)) game.techs.add(tech);
    expect(cardCells(game, archive, 0).slice(GRID_COLUMNS)[0], 'the next research moves up').toEqual({ type: 'tech', tech: techs[CARD_PAGE] });
    const last = cardPages(game, archive) - 1;
    expect(cardCells(game, archive, 99), 'a page past the end shows the last one').toEqual(cardCells(game, archive, last));
  });

  it('trains the Core’s six creatures from the two lower rows', () => {
    const game = makeGame(HOME, { resources: RICH });
    const cells = cardCells(game, keeper('heart'), 0).slice(GRID_COLUMNS);
    expect(cells.filter(Boolean).map((a) => a!.type === 'unit' && a!.unit)).toEqual(BUILDINGS.heart.trains);
  });
});

describe('control groups', () => {
  it('add creatures to a group without dropping who is in it', () => {
    const game = makeGame(HOME, { resources: RICH, heroAI: false });
    const [a, b] = [10, 12].map((x) => game.spawnUnit('gnasher', game.grid.idx(x, 4)));
    const groups = new ControlGroups();
    groups.assign('Digit5', [a.id]);
    groups.add('Digit5', [a.id, b.id]);
    expect(groups.recall(game, 'Digit5', 0).ids).toEqual([a.id, b.id]);
  });
});
