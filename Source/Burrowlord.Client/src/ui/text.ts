import { t, upgradeName } from '../i18n';
import { BUILDINGS, CONFIG, SPELLS, UNIT_STATS, type TowerAttack } from '../sim/config';
import type { Game } from '../sim/game';
import { heroTraits, towerCounters, type CounterTarget, type HeroTrait } from '../sim/counters';
import { crossedIcon, icon, immunityIcons } from './icons';
import { RESOURCES, type Building, type BuildingKind, type Cost, type Resource, type SpellKind, type TechId, type UnitKind, type WaveModifier } from '../sim/types';

export const SPELL_ICON: Record<SpellKind, string> = { bolt: icon('firebolt'), cavein: icon('cavein'), snare: icon('snare'), unveil: icon('unveil'), reclaim: icon('reclaim'), deluge: icon('deluge'), surge: icon('surge'), upheaval: icon('upheaval'), heartfire: icon('heartfire') };

/** What a spell does at a level (1-based), and from level 3 on its twist in words. */
export function spellText(kind: SpellKind, level: number): string {
  const text = spellNumbers(kind, level);
  return level >= 3 ? `${text} ${t().spellLevel3[kind]}` : text;
}

function spellNumbers(kind: SpellKind, level: number): string {
  const s = SPELLS[kind];
  const k = level - 1;
  if (kind === 'bolt') return t().spellText.bolt(s.power![k]);
  if (kind === 'cavein') return t().spellText.cavein(s.power![k], s.radius![k] > 1);
  if (kind === 'unveil') return t().spellText.unveil(s.power![k], s.radius![k], s.seconds![k]);
  if (kind === 'reclaim') return t().spellText.reclaim(s.power![k], s.radius![k]);
  if (kind === 'deluge') return t().spellText.deluge(s.power![k], s.radius![k], s.seconds![k], (level >= 3 && s.level3.slow) || CONFIG.delugeSlow);
  if (kind === 'surge') return t().spellText.surge(s.power![k], s.seconds![k]);
  if (kind === 'upheaval') return t().spellText.upheaval(s.power![k], s.radius![k]);
  if (kind === 'heartfire') return t().spellText.heartfire(s.power![k], s.radius![k], s.seconds![k]);
  return t().spellText.snare(s.power![k], s.radius![k]);
}

/** The name the building goes by now, after its era, upgrades, specialisation and mastery. */
export function buildingName(game: Game, b: Building): string {
  const names = t().buildings[b.kind];
  const branchName = b.branch >= 0 && names.branches ? names.branches[b.branch].name : '';
  const reachedUpgrade = game.reachedUpgrades(b).at(-1);
  return b.kind === 'heart' ? game.coreName() : branchName ? (b.level >= 4 ? t().masteryName(branchName) : branchName) : reachedUpgrade ? upgradeName(b.kind, reachedUpgrade) : names.name;
}

export function housing(game: Game, b: Building): number {
  return (BUILDINGS[b.kind].pop ?? 0) + game.reachedUpgrades(b).reduce((s, u) => s + (u.pop ?? 0), 0);
}

export function buildingText(game: Game, b: Building): string {
  const names = t().buildings[b.kind];
  if (!names.textAt) return names.text;
  const attack = game.towerAttack(b);
  return names.textAt({
    attack: attack ? { ...attack, range: +game.towerRange(b).toFixed(1), cooldown: +attack.cooldown.toFixed(1) } : undefined,
    shrine: game.shrineAura(b) ?? undefined,
    houses: housing(game, b),
    goldPerMinute: Math.round(game.burrowGold(b) * 60),
  });
}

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
  ethereal: icon('wraith'),
  spellproof: icon('spellbreaker'),
  skirmisher: icon('scout'),
  jammer: icon('disruptor'),
  regenerating: icon('regenerating'),
  burrowing: icon('burrower'),
  groups: icon('pop'),
};

export const BUILDING_ICON: Record<BuildingKind, string> = {
  heart: icon('core'),
  burrow: icon('burrow'),
  storage: icon('storage'),
  farm: icon('farm'),
  quarry: icon('quarry'),
  archive: icon('archive'),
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
  mine: icon('mine'),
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
  pillager: icon('pillager'),
  shieldbearer: icon('shieldbearer'),
  standardbearer: icon('standardbearer'),
  battlemage: icon('battlemage'),
  salamander: icon('salamander'),
  plaguedoctor: icon('plaguedoctor'),
  golem: icon('golem'),
  wraith: icon('wraith'),
  spellbreaker: icon('spellbreaker'),
  disruptor: icon('disruptor'),
  berserker: icon('berserker'),
  burrower: icon('burrower'),
};

/** Order in which the scout card picks the hero to give a counter hint for. */
export const HINT_PRIORITY: UnitKind[] = ['golem', 'ram', 'disruptor', 'burrower', 'gryphon', 'wraith', 'spellbreaker', 'berserker', 'battlemage', 'plaguedoctor', 'priest', 'shieldbearer', 'standardbearer', 'salamander', 'paladin', 'knight', 'dwarf', 'pillager', 'thief', 'scout', 'archer', 'squire'];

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

export function resIcon(r: Resource): string {
  return `<i class="ri" style="color:${RESOURCE_COLORS[r]}">${icon(r)}</i>`;
}

export function formatCost(cost: Cost, have?: Record<Resource, number>): string {
  return RESOURCES.filter((r) => cost[r])
    .map((r) => `<span class="${have && have[r] < cost[r]! ? 'short' : ''}">${resIcon(r)}${cost[r]}</span>`)
    .join(' ');
}

/** The special abilities of a tower's attack, in a few words. */
export function attackTraits(a: TowerAttack): string[] {
  const tr = t().hud.traits;
  return [
    a.magic ? tr.magic : '',
    a.air ? tr.air : tr.ground,
    a.splash ? tr.splash(a.splash) : '',
    a.chain ? tr.chain(a.chain) : '',
    a.multi ? tr.multi(a.multi) : '',
    a.slow ? tr.slow(a.slow) : '',
    a.root ? tr.root(a.root) : '',
    a.stun ? tr.stun(a.stun) : '',
    a.quake ? tr.quake(a.quake) : '',
    a.wet ? tr.wet(a.wet) : '',
    a.minRange ? tr.minRange(a.minRange) : '',
    a.aura ? tr.aura : '',
    a.cone ? tr.cone(a.cone) : '',
    a.silence ? tr.silence : '',
    a.poison ? tr.poison(a.poison) : '',
    a.ground ? tr.grounds(a.ground) : '',
    a.blind ? tr.blind(a.blind) : '',
    a.flyerMul ? tr.flyerMul(a.flyerMul) : '',
    a.preferFlyers ? tr.preferFlyers : '',
    a.mark ? tr.mark(a.mark) : '',
    a.fear ? tr.fear(a.fear) : '',
    a.global ? tr.global : '',
    a.reap ? tr.reap : '',
    a.acid ? tr.acid(a.acid) : '',
    a.siegeStun ? tr.siegeStun(a.siegeStun) : '',
    a.pierce ? tr.pierce : '',
    a.swallow ? tr.swallow(a.swallow) : '',
    a.digest ? tr.digest(+(a.digest * 100).toFixed(1)) : '',
    a.spit ? tr.spit(a.spit, a.spitTiles!) : '',
  ].filter(Boolean);
}

/** A hero kind's traits with their names, then its immunity and weakness; armor and ward carry their values. */
export function traitList(kind: UnitKind): string {
  const s = UNIT_STATS[kind];
  const tx = t().hud;
  const value = (tr: HeroTrait) => (tr === 'armored' ? ` ${s.armor}` : tr === 'warded' ? ` ${Math.round(s.ward! * 100)}%` : '');
  const traits = heroTraits(kind).map((tr) => `${TRAIT_ICON[tr]} ${tx.heroTraits[tr]}${value(tr)}`);
  if (s.immune?.length) traits.push(`${immunityMark(kind)} ${tx.immuneTo(s.immune.map((i) => tx.immunities[i] ?? i).join(', '))}`);
  if (s.weak?.length) traits.push(tx.weakTo(s.weak.map((e) => tx.elements[e]).join(', '), CONFIG.weaknessMul));
  return traits.join(' · ');
}

/** The hero kind's immunities as their status icons struck through, or nothing. */
export function immunityMark(kind: UnitKind): string {
  return immunityIcons(UNIT_STATS[kind].immune ?? []).map(crossedIcon).join('');
}

/** "Strong vs", "Weak vs" and "Can't hit", each only when it names something. */
export function counterParts(a: TowerAttack): string[] {
  const tx = t().hud;
  const c = towerCounters(a);
  const part = (label: string, list: CounterTarget[]) => (list.length ? `${label}: ${list.map((x) => `${TRAIT_ICON[x]} ${tx.heroTraits[x]}`).join(', ')}` : '');
  return [part(tx.counters.strong, c.strong), part(tx.counters.weak, c.weak), part(tx.counters.cantHit, c.cantHit)].filter(Boolean);
}
