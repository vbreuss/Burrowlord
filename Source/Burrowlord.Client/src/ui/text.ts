import { t } from '../i18n';
import { SPELLS } from '../sim/config';
import type { CounterTarget } from '../sim/counters';
import { icon } from './icons';
import type { BuildingKind, Resource, SpellKind, TechId, UnitKind, WaveModifier } from '../sim/types';

export const SPELL_ICON: Record<SpellKind, string> = { bolt: icon('firebolt'), cavein: icon('cavein'), snare: icon('snare'), unveil: icon('unveil'), reclaim: icon('reclaim'), deluge: icon('deluge'), surge: icon('surge') };

/** What a spell does at a level (1-based). */
export function spellText(kind: SpellKind, level: number): string {
  const s = SPELLS[kind];
  const k = level - 1;
  if (kind === 'bolt') return t().spellText.bolt(s.power![k]);
  if (kind === 'cavein') return t().spellText.cavein(s.power![k], s.radius![k] > 1);
  if (kind === 'unveil') return t().spellText.unveil(s.power![k], s.radius![k]);
  if (kind === 'reclaim') return t().spellText.reclaim(s.power![k], s.radius![k]);
  if (kind === 'deluge') return t().spellText.deluge(s.power![k], s.radius![k], s.seconds![k]);
  if (kind === 'surge') return t().spellText.surge(s.power![k], s.seconds![k]);
  return t().spellText.snare(s.power![k], s.radius![k]);
}

/** Keys for build-tray and building-card slots; skips W, A, S and D, which pan the camera, B, F, G, H and M, and the tool keys 1 to 5. Must cover every buildable kind. */
/** R is left out: it toggles Retreat for selected creatures. The digits open the three build menus. */
export const HOTKEYS = ['Q', 'E', 'T', 'Y', 'U', 'I', 'O', 'P', 'Z', 'X', 'C', 'V', 'J', 'K', 'L', 'N'];

/** Key codes of the spell slots: Q for the fourth, since 7 to 0 recall control groups. */
export const SPELL_KEYS = ['Digit4', 'Digit5', 'Digit6', 'KeyQ'];

/** The key printed for a spell slot. */
export const spellKey = (slot: number): string => SPELL_KEYS[slot].slice(-1);

/** B for barricade: W is taken by the camera, M by music. */
export const WALL_HOTKEY = 'B';

/** The key code that cycles the game speed: every letter and digit already has a job, and the full stop sits in the same place on English and German keyboards. */
export const SPEED_KEY = 'Period';

export const UPGRADE_ICON = icon('upgrade');

export const RESOURCE_COLORS: Record<Resource, string> = { gold: '#ffcc33', stone: '#a8a8a8', iron: '#9ab8e0', fungus: '#30d0b0', souls: '#a060ff', crystal: '#ff5ac8' };

/** Matches the rings modified heroes wear on the map. */
export const MODIFIER_COLORS: Record<WaveModifier, string> = { armored: '#c8d0dc', warded: '#8a7aff', unslowable: '#ffb040', regenerating: '#ff6080', hasted: '#50d8ff', shielded: '#f0e6a0', purified: '#80f0a0' };

export const TRAIT_ICON: Record<CounterTarget, string> = {
  armored: icon('armored'),
  warded: icon('warded'),
  flying: icon('gryphon'),
  healer: icon('heal'),
  siege: icon('ram'),
  fast: icon('hasted'),
  thief: icon('thief'),
  tunneller: icon('claws'),
  groups: icon('pop'),
};

export const BUILDING_ICON: Record<BuildingKind, string> = {
  heart: icon('core'),
  burrow: icon('burrow'),
  storage: icon('storage'),
  farm: icon('farm'),
  quarry: icon('quarry'),
  archive: icon('archive'),
  forge: icon('forge'),
  sanctum: icon('skeleton'),
  portal: icon('portal'),
  bonetower: icon('bonetower'),
  hextower: icon('hextower'),
  mortar: icon('mortar'),
  totem: icon('totem'),
  drum: icon('drum'),
  geyser: icon('geyser'),
  flue: icon('flue'),
  magma: icon('magma'),
  prism: icon('prism'),
  spear: icon('spear'),
  eye: icon('eye'),
  maw: icon('maw'),
  spikes: icon('spikes'),
  tar: icon('tar'),
  vent: icon('vent'),
  spore: icon('spore'),
  pitfall: icon('pitfall'),
  relay: icon('relay'),
  shrine: icon('shrine'),
  watch: icon('watch'),
};

export const UNIT_ICON: Record<UnitKind, string> = {
  digling: icon('digling'),
  gnasher: icon('gnasher'),
  shade: icon('shade'),
  warlock: icon('warlock'),
  horror: icon('horror'),
  fiend: icon('fiend'),
  skeleton: icon('skeleton'),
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
  shieldbearer: icon('shieldbearer'),
  standardbearer: icon('standardbearer'),
  battlemage: icon('battlemage'),
  salamander: icon('salamander'),
  plaguedoctor: icon('plaguedoctor'),
  golem: icon('golem'),
};

/** Order in which the scout card picks the hero to give a counter hint for. */
export const HINT_PRIORITY: UnitKind[] = ['golem', 'ram', 'gryphon', 'battlemage', 'plaguedoctor', 'priest', 'shieldbearer', 'standardbearer', 'salamander', 'paladin', 'knight', 'dwarf', 'thief', 'scout', 'archer', 'squire'];

export const TECH_ICON: Record<TechId, string> = {
  era2: icon('era2'),
  era3: icon('era3'),
  era4: icon('era4'),
  tireless: icon('tireless'),
  bigPacks: icon('packs'),
  ladenPacks: icon('packs'),
  fungalBloom: icon('sprout'),
  claws1: icon('claws'),
  claws2: icon('claws2'),
  hide1: icon('hide'),
  hide2: icon('hide2'),
  sporecraft: icon('spores'),
  runecraft: icon('rune'),
  drilledCrews: icon('pop'),
  veterans: icon('champion'),
  bondedCrews: icon('link'),
  battleLore: icon('journal'),
  serratedBolts: icon('bonetower'),
  heavyShells: icon('mortar'),
  skyBarbs: icon('gryphon'),
  focus: icon('range'),
  unweaving: icon('warded'),
  lingeringHex: icon('hextower'),
  venomBolts: icon('spore'),
  virulence: icon('spores'),
  contagion: icon('plaguedoctor'),
  pitch: icon('vent'),
  wildfire: icon('magma'),
  inferno: icon('firebolt'),
  stormRods: icon('prism'),
  conductors: icon('eye'),
  overcharge: icon('hasted'),
  corrodedSpikes: icon('spikes'),
  deepRot: icon('armored'),
  soulHarvest: icon('souls'),
  graveCall: icon('skeleton'),
  deeperTar: icon('tar'),
  resonance: icon('shrine'),
  quicksand: icon('snare'),
  bedrock: icon('wall'),
  boneMastery: icon('upgrade'),
  arcaneMastery: icon('upgrade'),
  earthMastery: icon('upgrade'),
};

export const WALL_ICON = icon('wall');
