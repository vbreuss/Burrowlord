import { BUILDINGS, CHAMPIONS, CONFIG, UNIT_STATS, type TowerAttack } from './config';
import type { Game } from './game';
import type { UnitKind } from './types';
import type { Wave } from './waves';

export const HERO_TRAITS = ['armored', 'warded', 'flying', 'healer', 'siege', 'fast', 'thief', 'tunneller'] as const;
export type HeroTrait = (typeof HERO_TRAITS)[number];

/** What a tower can be good or bad against: a hero trait, or heroes bunched together. */
export type CounterTarget = HeroTrait | 'groups';

export interface TowerCounters {
  strong: CounterTarget[];
  weak: CounterTarget[];
  cantHit: CounterTarget[];
}

export type WaveWarning = 'flyersUnguarded' | 'slowsWasted';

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
  };
  return HERO_TRAITS.filter((t) => has[t]);
}

export function towerCounters(a: TowerAttack): TowerCounters {
  return {
    strong: [(a.magic || a.acid || a.swallow) && 'armored', (a.splash || a.chain || a.multi || a.pierce || a.cone || a.fear || a.aura) && 'groups', (a.slow || a.fear) && 'fast', (a.silence || a.poison) && 'healer', a.siegeStun && 'siege', a.swallow && 'thief', a.quake && 'tunneller'].filter(
      (c): c is CounterTarget => !!c,
    ),
    weak: a.magic ? ['warded'] : [],
    cantHit: [...(a.air ? [] : ['flying' as const]), ...(a.swallow ? ['siege' as const] : [])],
  };
}

/** Defences the next wave makes useless or leaves open; only built, standing keeper buildings count. */
export function waveWarnings(g: Game, wave: Wave): WaveWarning[] {
  const defences = g.buildings.filter((b) => b.faction === 'keeper' && b.built && !b.dead && !b.ruined);
  const kinds = [...wave.groups.map((w) => w.kind), ...wave.champions.map((c) => CHAMPIONS[c].kind)];
  const road = g.raidRoute().map((i) => ({ x: g.grid.x(i), y: g.grid.y(i) }));
  const coversRoad = defences.some((b) => g.towerAttack(b)?.air && road.some((p) => g.distanceTo(p, b) <= g.towerRange(b)));
  const slows = defences.some((b) => g.towerAttack(b)?.slow || BUILDINGS[b.kind].trap?.slow);
  return [
    kinds.some((k) => UNIT_STATS[k].flying) && !coversRoad && ('flyersUnguarded' as const),
    wave.modifiers.includes('unslowable') && slows && ('slowsWasted' as const),
  ].filter((w): w is WaveWarning => !!w);
}
