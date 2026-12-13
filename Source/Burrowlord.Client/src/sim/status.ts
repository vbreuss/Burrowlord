import { CONFIG, STATUSES, UNIT_STATS } from './config';
import type { Status, StatusKind, Unit } from './types';

/** The one place a unit can refuse a status, so hero immunities and champion buffs join here rather than at every source. A running fear is not extended, so overlapping Totems cannot chain it. */
export function accepts(u: Unit, kind: StatusKind): boolean {
  if (UNIT_STATS[u.kind].immune?.includes(kind)) return false;
  if (kind === 'slow' && u.modifiers?.includes('unslowable')) return false;
  if (kind === 'fire' && isWet(u)) return false;
  if (kind === 'grounded' && (!UNIT_STATS[u.kind].flying || hasStatus(u, 'grounded'))) return false;
  if (kind === 'fear' && (u.champion || hasStatus(u, 'fear'))) return false;
  return (u.statuses[kind]?.immune ?? 0) <= 0;
}

/** Damage multiplier on the burn or poison the unit takes. */
export function weakness(u: Unit, kind: 'fire' | 'poison'): number {
  return UNIT_STATS[u.kind].weak?.includes(kind) ? CONFIG.weaknessMul : 1;
}

/** Wet heroes cannot catch fire. */
function isWet(u: Unit): boolean {
  return hasStatus(u, 'wet');
}

/** Sets the unit on fire; tar on it burns away into a fire that burns hotter. */
export function ignite(u: Unit): void {
  if (!accepts(u, 'fire')) return;
  const mul = hasStatus(u, 'tarred') ? CONFIG.tarredFireMul : 1;
  clearStatus(u, 'tarred');
  applyStatus(u, 'fire', CONFIG.burnTime, Math.max(mul, statusStrength(u, 'fire')));
}

/** Healing over time stops while burning; instant heals still land. */
export function regenerates(u: Unit): boolean {
  return !hasStatus(u, 'fire');
}

/** Puts a status on the unit for `seconds`, meeting one already running as its `STATUSES` rule says. */
export function applyStatus(u: Unit, kind: StatusKind, seconds: number, strength = 1): void {
  if (!accepts(u, kind)) return;
  const rule = STATUSES[kind];
  const s = u.statuses[kind];
  if (!s || s.time <= 0) {
    const permanent = rule.stacking === 'permanent';
    u.statuses[kind] = { time: permanent ? Infinity : seconds, stacks: 1, strength: permanent ? Math.min(rule.cap, strength) : strength, immune: 0 };
    return;
  }
  switch (rule.stacking) {
    case 'strongest':
      if (strength > s.strength) {
        s.strength = strength;
        s.time = seconds;
      } else if (strength === s.strength) s.time = Math.max(s.time, seconds);
      return;
    case 'refresh':
      s.time = Math.max(s.time, seconds);
      s.strength = strength;
      return;
    case 'stack':
      s.stacks = Math.min(rule.maxStacks, s.stacks + 1);
      s.time = seconds;
      s.strength = strength;
      return;
    case 'permanent':
      s.strength = Math.min(rule.cap, s.strength + strength);
      return;
  }
}

export function hasStatus(u: Unit, kind: StatusKind): boolean {
  return (u.statuses[kind]?.time ?? 0) > 0;
}

/** Counts an attack of the unit; while blind, the first and every second one after it miss. */
export function misses(u: Unit): boolean {
  if (!hasStatus(u, 'blind')) return false;
  return u.statuses.blind!.stacks++ % 2 === 1;
}

/** Strength of the status while it is active, otherwise 0. */
export function statusStrength(u: Unit, kind: StatusKind): number {
  return hasStatus(u, kind) ? u.statuses[kind]!.strength : 0;
}

/** Removes the status outright, without the immunity a status wearing off would leave. */
export function clearStatus(u: Unit, kind: StatusKind): void {
  delete u.statuses[kind];
}

export function tickStatuses(u: Unit, dt: number): void {
  for (const kind of Object.keys(u.statuses) as StatusKind[]) {
    const s = u.statuses[kind]!;
    if (s.time > 0) {
      s.time = Math.max(0, s.time - dt);
      if (s.time === 0) s.immune = STATUSES[kind].immunity ?? 0;
    } else s.immune = Math.max(0, s.immune - dt);
    if (s.time === 0 && s.immune === 0) delete u.statuses[kind];
  }
}

function entry(u: Unit, kind: StatusKind, strength: number): Status {
  return (u.statuses[kind] ??= { time: 0, stacks: 1, strength, immune: 0 });
}

const VIEWS: PropertyDescriptorMap = {
  slowTimer: {
    enumerable: true,
    get(this: Unit) {
      return this.statuses.slow?.time ?? 0;
    },
    set(this: Unit, v: number) {
      entry(this, 'slow', 0).time = v;
    },
  },
  slowMul: {
    enumerable: true,
    get(this: Unit) {
      return 1 - (this.statuses.slow?.strength ?? 0);
    },
    set(this: Unit, v: number) {
      entry(this, 'slow', 0).strength = 1 - v;
    },
  },
  rootTimer: {
    enumerable: true,
    get(this: Unit) {
      return this.statuses.root?.time ?? 0;
    },
    set(this: Unit, v: number) {
      entry(this, 'root', 1).time = v;
    },
  },
};

/** Keeps the old slow and root fields readable and writable as views of the store. */
export function withStatusViews(u: Omit<Unit, 'slowTimer' | 'slowMul' | 'rootTimer'>): Unit {
  return Object.defineProperties(u, VIEWS) as Unit;
}
