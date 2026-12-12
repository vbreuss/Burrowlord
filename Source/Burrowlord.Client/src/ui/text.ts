import { CONFIG, SPELLS } from '../sim/config';
import { icon } from './icons';
import type { BuildingKind, Resource, SpellKind, TechId, UnitKind } from '../sim/types';

export const SPELL_ICON: Record<SpellKind, string> = { bolt: icon('firebolt'), cavein: icon('cavein'), call: icon('horn') };

/** What a spell does at a level (1-based). */
export function spellText(kind: SpellKind, level: number): string {
  const s = SPELLS[kind];
  const k = level - 1;
  if (kind === 'bolt') return `Click a hero: a bolt of fire deals ${s.power![k]} magic damage.`;
  if (kind === 'cavein') return `Click open floor: the ceiling comes down${s.radius![k] > 1 ? ' over a wide area' : ' on it and the tiles next to it'}. Heroes under it take ${s.power![k]} damage and are shoved aside, and the heroes must tunnel through the new earth.`;
  return 'Click a spot: every fighter in the field rushes there and guards it.';
}

/** Keys for build-tray and building-card slots; skips W, A, S and D, which pan the camera, B, F, G, H and M, and the tool keys 1 to 5. Must cover every buildable kind. */
/** R is left out: it toggles Retreat for selected creatures. The digits open the three build menus. */
export const HOTKEYS = ['Q', 'E', 'T', 'Y', 'U', 'I', 'O', 'P', 'Z', 'X', 'C', 'V', 'J', 'K', 'L', 'N'];

export const UPGRADE_ICON = icon('upgrade');

export const RESOURCE_COLORS: Record<Resource, string> = { gold: '#ffcc33', stone: '#a8a8a8', iron: '#9ab8e0', fungus: '#30d0b0', souls: '#a060ff', crystal: '#ff5ac8' };

export const BUILDING_ICON: Record<BuildingKind, string> = {
  heart: icon('core'),
  burrow: icon('burrow'),
  storage: icon('storage'),
  farm: icon('farm'),
  quarry: icon('quarry'),
  warpit: icon('warpit'),
  archive: icon('archive'),
  forge: icon('forge'),
  portal: icon('portal'),
  bonetower: icon('bonetower'),
  hextower: icon('hextower'),
  mortar: icon('mortar'),
  totem: icon('totem'),
  geyser: icon('geyser'),
  magma: icon('magma'),
  prism: icon('prism'),
  eye: icon('eye'),
  spikes: icon('spikes'),
  tar: icon('tar'),
  vent: icon('vent'),
  relay: icon('relay'),
};

export const BUILDING_TEXT: Record<BuildingKind, string> = {
  heart: 'The core of your dungeon. Trains Diglings and advances your era. Every hero that reaches it tears out a shard and runs for its portal: the Core only loses HP if the shard gets through.',
  burrow: 'Houses 5 more creatures and earns a steady trickle of gold. Fighters nearby slowly heal. Can be deepened to house more.',
  relay: 'Carries power from the Ember Core. Powers buildings close by and links to every brazier or the Core in reach; extra links keep the grid alive when heroes cut a line.',
  storage: `Diglings drop their loot here: build it near your digging for shorter trips. Holds ${CONFIG.stonePerPit} more stone.`,
  farm: 'A Digling tends it and brings the fungus home.',
  quarry: 'A Digling hews stone from it and brings it home, without ever running dry.',
  warpit: 'Trains Gnashers, sturdy melee brutes. Upgrade it into the Shadow Spire and then the Beast Den for stronger creatures and more housing.',
  archive: 'Researches upgrades for your Diglings.',
  forge: 'Forges claws and hides for your fighters.',
  portal: 'Every wave of heroes comes through here. It cannot be harmed; survive the last wave to win.',
  bonetower:
    'Shoots heroes in range. Send creatures inside (Command, right-click the tower) to add their strength. Each other Bone Tower within 4 tiles adds +20% damage (max +60%).',
  hextower: 'Casts magic hexes that ignore armor: the answer to Knights. Cannot hit flyers. Each other Hex Tower within 4 tiles adds +20% damage (max +60%).',
  mortar: 'Lobs spore shells that burst over groups. Cannot hit flyers or anyone right next to it.',
  totem: 'Deals no damage, but slows every hero in reach, flyers too.',
  geyser: 'Must stand next to water. Blasts groups with scalding water and slows them for a long while.',
  magma: 'Must stand next to lava. Fires devastating molten shells into groups.',
  prism: 'Must stand next to a crystal vein. Magic light that chains between heroes, flyers included.',
  eye: 'Watches from very far away and blasts heroes with magic, flyers included.',
  spikes: 'Hidden. Impales the hero who steps on it, then re-arms.',
  tar: 'Hidden. Heroes wading through it are badly slowed for a few seconds.',
  vent: 'Hidden. Bursts into flame, burning every hero next to it. Slow to re-arm.',
};

export const UNIT_ICON: Record<UnitKind, string> = {
  digling: icon('digling'),
  gnasher: icon('gnasher'),
  shade: icon('shade'),
  warlock: icon('warlock'),
  horror: icon('horror'),
  fiend: icon('fiend'),
  squire: icon('squire'),
  archer: icon('archer'),
  priest: icon('priest'),
  dwarf: icon('dwarf'),
  paladin: icon('paladin'),
  knight: icon('knight'),
  scout: icon('scout'),
  gryphon: icon('gryphon'),
  ram: icon('ram'),
  thief: icon('thief'),
};

/** How to beat each hero, shown on the wave scout card for the most dangerous hero of the next wave. */
export const COUNTER_HINT: Partial<Record<UnitKind, string>> = {
  ram: 'The Ram ignores creatures and batters buildings. Slow it with Tar Pits and focus fire before it reaches your towers.',
  gryphon: 'Gryphons fly over everything. Only Bone Towers, ranged creatures and other anti-air towers can hit them.',
  priest: 'The Priest heals the others. Kill it first: the Hex Tower outranges it.',
  paladin: 'Paladins shrug off half of all magic. Hit them with Bone Towers and Gnashers.',
  knight: 'Knights shrug off arrows and claws. Hex Towers and Warlocks deal magic that ignores armor.',
  dwarf: 'Dwarves tunnel through earth fast. Fortify walls near the road or guard their shortcut.',
  scout: 'Scouts are fast and fragile. Tar Pits slow them long enough for your towers.',
  archer: 'Archers shoot from 4.5 tiles. Bone Towers reach 5 and hit them first.',
  thief: 'Thieves ignore your creatures and raid your nearest store for your rarest resources. Put Storage Pits deep inside and keep fast Shades nearby to run them down.',
  squire: 'Squires are plain foot soldiers. Bone Towers along the red road thin them out.',
};

/** Order in which the scout card picks the hero to give a counter hint for. */
export const HINT_PRIORITY: UnitKind[] = ['ram', 'gryphon', 'priest', 'paladin', 'knight', 'dwarf', 'thief', 'scout', 'archer', 'squire'];

export const UNIT_TEXT: Partial<Record<UnitKind, string>> = {
  digling: 'Digs, builds, farms, repairs and hauls. Cannot fight.',
  squire: 'Plain foot soldier: the bulk of every wave.',
  archer: 'Shoots your creatures and buildings from range.',
  gnasher: 'Cheap, sturdy melee brute.',
  shade: 'Fast, hard-hitting but fragile.',
  warlock: 'Casts magic bolts from range: they ignore armor and can hit flyers.',
  paladin: 'Holy warrior: shrugs off half of all magic damage.',
  knight: 'Heavily armored: physical attacks barely scratch it. Use magic.',
  scout: 'Very fast and fragile: slow it down or it slips past.',
  gryphon: 'Flies over walls, lava and chasms. Only anti-air towers and ranged creatures can hit it.',
  ram: 'Siege engine: ignores your creatures and batters buildings.',
  priest: 'Heals other heroes.',
  thief: 'Fast and fragile. Skips the fighting, steals your rarest stored resource from the nearest store and runs back to the portal. Kill it to get the loot back.',
  dwarf: 'Tunnels through earth very quickly.',
  horror: 'A slow, enormous wall of flesh. Takes 3 population.',
  fiend: 'An elite demon. Takes 2 population.',
};

export const TECH_ICON: Record<TechId, string> = {
  era2: icon('era2'),
  era3: icon('era3'),
  era4: icon('era4'),
  tireless: icon('tireless'),
  bigPacks: icon('packs'),
  fungalBloom: icon('sprout'),
  claws1: icon('claws'),
  claws2: icon('claws2'),
  hide1: icon('hide'),
  hide2: icon('hide2'),
  sporecraft: icon('spores'),
  runecraft: icon('rune'),
};

export const WALL_ICON = icon('wall');
