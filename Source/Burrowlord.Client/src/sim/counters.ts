import { revealReach } from './ai';
import { BUILDINGS, CHAMPIONS, CONFIG, UNIT_STATS, type TowerAttack } from './config';
import type { Game } from './game';
import { t } from '../i18n';
import type { Building, Immunity, UnitKind } from './types';
import type { Wave } from './waves';

export const HERO_TRAITS = ['armored', 'warded', 'flying', 'healer', 'siege', 'fast', 'thief', 'tunneller', 'ethereal', 'spellproof', 'skirmisher', 'jammer', 'regenerating', 'burrowing'] as const;
export type HeroTrait = (typeof HERO_TRAITS)[number];

/** What a tower can be good or bad against: a hero trait, or heroes bunched together. */
export type CounterTarget = HeroTrait | 'groups';

export interface TowerCounters {
  strong: CounterTarget[];
  weak: CounterTarget[];
  cantHit: CounterTarget[];
}

export type WaveWarning = 'unhurt' | 'flyersUnguarded' | 'stealthUnrevealed' | 'slowsWasted';

/** Thieves are told apart by kind alone, as the AI does. */
export function heroTraits(kind: UnitKind): HeroTrait[] {
  const s = UNIT_STATS[kind];
  const has: Record<HeroTrait, boolean> = {
    armored: s.armor > 0,
    warded: (s.ward ?? 0) > 0,
    flying: !!s.flying,
    healer: (s.heal ?? 0) > 0,
    siege: !!s.siege,
    fast: s.speed > CONFIG.fastSpeed,
    thief: kind === 'thief',
    tunneller: (s.digMul ?? 1) < 1,
    ethereal: !!s.ethereal,
    spellproof: !!s.spellproof,
    skirmisher: !!s.skirmish,
    jammer: !!s.jam,
    regenerating: !!s.regen,
    burrowing: !!s.burrows,
  };
  return HERO_TRAITS.filter((t) => has[t]);
}

/** Towers reaching this far pick off a Disruptor well before it gets close enough to silence them. */
const JAM_OUTRANGED = 12;

export function towerCounters(a: TowerAttack): TowerCounters {
  const elemental = !!a.ignite || !!a.poison || !!a.swallow || a.damage <= 0;
  return {
    strong: [a.seismic && 'burrowing', (a.ignite || a.poison) && 'regenerating', a.range >= JAM_OUTRANGED && 'jammer', (a.magic || a.acid || a.swallow) && 'armored', (a.splash || a.chain || a.multi || a.pierce || a.cone || a.fear || a.aura) && 'groups', (a.slow || a.fear) && 'fast', (a.silence || a.poison) && 'healer', a.siegeStun && 'siege', a.swallow && 'thief', a.quake && 'tunneller'].filter(
      (c): c is CounterTarget => !!c,
    ),
    weak: [...(a.magic ? ['warded' as const] : []), ...(a.damage > 0 && (a.splash || a.chain || a.pierce || a.cone || a.aura) ? ['skirmisher' as const] : [])],
    cantHit: [
      ...(a.air ? [] : ['flying' as const]),
      ...(a.swallow ? ['siege' as const] : []),
      ...(!elemental && !a.magic ? ['ethereal' as const] : []),
      ...(!elemental && a.magic ? ['spellproof' as const] : []),
    ],
  };
}

/** Defences the next wave makes useless or leaves open; only built, standing keeper buildings count, and a slotted Unveil for the stealthy. `unhurt` names its heroes through `unhurtKinds`. */
export function waveWarnings(g: Game, wave: Wave): WaveWarning[] {
  const defences = standing(g);
  const road = roadOf(g);
  const kinds = waveKinds(wave);
  const coversRoad = defences.some((b) => g.towerAttack(b)?.air && road.some((p) => g.distanceTo(p, b) <= g.towerRange(b)));
  const slows = defences.some((b) => g.towerAttack(b)?.slow || BUILDINGS[b.kind].trap?.slow);
  const stealthy = wave.champions.some((c) => CHAMPIONS[c].stealth);
  const revealed = g.loadout().includes('unveil') || defences.some((b) => road.some((p) => g.distanceTo(p, b) <= revealReach(g, b)));
  return [
    unhurtKinds(g, wave).length > 0 && ('unhurt' as const),
    kinds.some((k) => UNIT_STATS[k].flying) && !coversRoad && ('flyersUnguarded' as const),
    stealthy && !revealed && ('stealthUnrevealed' as const),
    wave.modifiers.includes('unslowable') && slows && ('slowsWasted' as const),
  ].filter((w): w is WaveWarning => !!w);
}

/**
 * The heroes on foot in the wave that nothing the player has can hurt: no tower reaching their road deals damage that gets through to them, or fire or poison they are not
 * immune to (their champions' buffs included), no trap on the road does, and no fighting creature whose hits get through to them is about. Flyers have a warning of their own.
 */
export function unhurtKinds(g: Game, wave: Wave): UnitKind[] {
  const fighters = g.units.filter((u) => u.faction === 'keeper' && !u.dead && u.kind !== 'digling' && UNIT_STATS[u.kind].damage > 0);
  const road = roadOf(g);
  const near = (b: Building, reach: number) => road.some((p) => g.distanceTo(p, b) <= reach);
  const shielded = wave.champions.flatMap((c) => CHAMPIONS[c].buff.immune ?? []);
  const lands = (k: UnitKind, magic: boolean) => !(magic ? UNIT_STATS[k].spellproof : UNIT_STATS[k].ethereal);
  // A Burrower comes up only near the Core: before that, towers other than seismic ones cannot reach it.
  const surfaced = road.filter((p) => g.distanceTo(p, g.heart) <= CONFIG.burrowSurfaceRange);
  const hurts = (b: Building, k: UnitKind) => {
    const immune = (s: Immunity) => [...(UNIT_STATS[k].immune ?? []), ...shielded].includes(s);
    const attack = g.towerAttack(b);
    const reachable = UNIT_STATS[k].burrows && !attack?.seismic ? surfaced : road;
    if (attack && reachable.some((p) => g.distanceTo(p, b) <= g.towerRange(b))) return (attack.damage > 0 && lands(k, g.towerShotMagic(b))) || (!!attack.ignite && !immune('fire')) || (!!attack.poison && !immune('poison')) || (!!attack.swallow && !UNIT_STATS[k].siege);
    const trap = BUILDINGS[b.kind].trap;
    if (trap && near(b, Math.max(1, trap.radius) + b.size / 2)) return (trap.damage > 0 && lands(k, false)) || (!!trap.pit && !UNIT_STATS[k].ethereal) || (!!trap.ignite && !immune('fire')) || (!!trap.poison && !immune('poison'));
    return false;
  };
  const defences = standing(g);
  const fought = (k: UnitKind) => fighters.some((u) => lands(k, !!UNIT_STATS[u.kind].magic));
  return [...new Set(waveKinds(wave))].filter((k) => !UNIT_STATS[k].flying && !fought(k) && !defences.some((b) => hurts(b, k)));
}

/** A warning as the scout panel and the message log put it. */
export function warningText(g: Game, wave: Wave, w: WaveWarning): string {
  const tx = t().hud.waveWarnings;
  return w === 'unhurt' ? tx.unhurt(unhurtKinds(g, wave).map((k) => t().units[k].name).join(', ')) : tx[w];
}

const standing = (g: Game) => g.buildings.filter((b) => b.faction === 'keeper' && b.built && !b.dead && !b.ruined);
const roadOf = (g: Game) => g.raidRoute().map((i) => ({ x: g.grid.x(i), y: g.grid.y(i) }));
const waveKinds = (wave: Wave) => [...wave.groups.map((w) => w.kind), ...wave.champions.map((c) => CHAMPIONS[c].kind)];
