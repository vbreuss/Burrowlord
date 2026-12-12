import type { BuildingKind, Resource, TechId, UnitKind } from '../sim/types';

/** Keys for build-tray and building-card slots; skips W, A, S and D, which pan the camera, and B, F, G, H and M. Must cover every buildable kind. */
export const HOTKEYS = ['Q', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'Z', 'X', 'C', 'V'];

export const UPGRADE_ICON = '⏫';

export const RESOURCE_COLORS: Record<Resource, string> = { gold: '#ffcc33', stone: '#a8a8a8', iron: '#9ab8e0', fungus: '#30d0b0', souls: '#a060ff', crystal: '#60e8ff' };

export const BUILDING_ICON: Record<BuildingKind, string> = {
  heart: '❤️',
  burrow: '🕳️',
  storage: '📦',
  farm: '🍄',
  warpit: '⚔️',
  archive: '📜',
  forge: '⚒️',
  spire: '🗼',
  den: '🦴',
  keep: '🏰',
  barracks: '🛡️',
  chapel: '⛪',
  tower: '🗼',
  bonetower: '💀',
  spikes: '🔱',
  tar: '⚫',
  vent: '🔥',
  relay: '⚡',
};

export const BUILDING_TEXT: Record<BuildingKind, string> = {
  heart: 'The core of your dungeon. Trains Diglings and advances your era. Lose it and you lose.',
  burrow: 'Houses 5 more creatures. Fighters nearby slowly heal. Can be deepened to house more.',
  relay: 'Carries power from the Heart. Powers buildings close by and links to every relay or the Heart in reach; extra links keep the grid alive when heroes cut a line.',
  storage: 'Diglings drop their loot here: build it near your digging for shorter trips.',
  farm: 'A Digling tends it and brings the fungus home.',
  warpit: 'Trains Gnashers, sturdy melee brutes.',
  archive: 'Researches upgrades for your Diglings.',
  forge: 'Forges claws and hides for your fighters.',
  spire: 'Trains fast Shades and ranged Warlocks.',
  den: 'Trains the mighty Horror and, in the Abyss, the Fiend.',
  keep: 'The heart of the heroes. Raze it to win.',
  barracks: 'Trains squires, archers, dwarves and paladins.',
  chapel: 'Trains priests who heal other heroes.',
  tower: 'Shoots any creature that comes close.',
  bonetower:
    'Shoots heroes in range. Send creatures inside (Command, right-click the tower) to add their strength. Each tower within 4 tiles adds +20% damage (max +60%).',
  spikes: 'Hidden. Impales the hero who steps on it, then re-arms.',
  tar: 'Hidden. Heroes wading through it are badly slowed for a few seconds.',
  vent: 'Hidden. Bursts into flame, burning every hero next to it. Slow to re-arm.',
};

export const UNIT_ICON: Record<UnitKind, string> = {
  digling: '⛏️',
  gnasher: '👹',
  shade: '👻',
  warlock: '🔮',
  horror: '🐙',
  fiend: '😈',
  squire: '🗡️',
  archer: '🏹',
  priest: '✨',
  dwarf: '⚒️',
  paladin: '🛡️',
  knight: '🪖',
  scout: '🏃',
  gryphon: '🦅',
  ram: '🪵',
};

export const UNIT_TEXT: Partial<Record<UnitKind, string>> = {
  digling: 'Digs, builds, farms, repairs and hauls. Cannot fight.',
  gnasher: 'Cheap, sturdy melee brute.',
  shade: 'Fast, hard-hitting but fragile.',
  warlock: 'Casts magic bolts from range: they ignore armor and can hit flyers.',
  paladin: 'Holy warrior: shrugs off half of all magic damage.',
  knight: 'Heavily armored: physical attacks barely scratch it. Use magic.',
  scout: 'Very fast and fragile: slow it down or it slips past.',
  gryphon: 'Flies over walls, lava and chasms. Only anti-air towers and ranged creatures can hit it.',
  ram: 'Siege engine: ignores your creatures and batters buildings.',
  priest: 'Heals other heroes.',
  dwarf: 'Tunnels through earth very quickly.',
  horror: 'A slow, enormous wall of flesh. Takes 3 population.',
  fiend: 'An elite demon. Takes 2 population.',
};

export const TECH_ICON: Record<TechId, string> = {
  era2: '🌒',
  era3: '🌓',
  era4: '🌑',
  tireless: '💪',
  bigPacks: '🎒',
  deepSight: '👁️',
  fungalBloom: '🌱',
  claws1: '🗡️',
  claws2: '⚔️',
  hide1: '🛡️',
  hide2: '🪨',
};

export const TOOL_ICON = { dig: '⛏️', command: '✋', banner: '🚩', demolish: '💥', wall: '🧱' } as const;
