import type { Message, MessageLevel } from '../sim/game';
import { RESOURCES, type Cost, type Resource, type Unit } from '../sim/types';

const zero = (): Record<Resource, number> => ({ gold: 0, stone: 0, iron: 0, fungus: 0, souls: 0, crystal: 0 });

/** Income per minute over a sliding window, from the game's running totals of everything gathered. */
export class RateTracker {
  private samples: { time: number; earned: Record<Resource, number> }[] = [];

  constructor(private readonly window = 60) {}

  update(time: number, earned: Record<Resource, number>): Record<Resource, number> {
    const last = this.samples.at(-1);
    if (last && time < last.time) this.samples = [];
    if (!this.samples.length || time - this.samples.at(-1)!.time >= 1) this.samples.push({ time, earned: { ...earned } });
    while (this.samples.length > 2 && this.samples[1].time <= time - this.window) this.samples.shift();
    const oldest = this.samples[0];
    const span = time - oldest.time;
    const rates = zero();
    if (span < 1) return rates;
    for (const r of RESOURCES) rates[r] = ((earned[r] - oldest.earned[r]) / span) * 60;
    return rates;
  }
}

export interface Toast {
  text: string;
  count: number;
  /** Seconds since the latest occurrence. */
  age: number;
  level: MessageLevel;
  /** Map position of the latest occurrence. */
  at?: { x: number; y: number };
}

/** Seconds a critical toast stays up at the least, so it cannot vanish before it is read. */
const CRITICAL_TTL = 6;

export function toastTtl(level: MessageLevel, ttl: number): number {
  return level === 'critical' ? Math.max(ttl, CRITICAL_TTL) : ttl;
}

/** Recent messages, newest last; repeats of the same level are merged into one toast that moves to the newest position. Routine messages never show, and critical toasts take the slots first. */
export function groupMessages(messages: readonly Message[], now: number, ttl: number, max: number): Toast[] {
  const out: Toast[] = [];
  for (const m of messages) {
    if (m.level === 'routine' || now - m.time > toastTtl(m.level, ttl)) continue;
    const k = out.findIndex((t) => t.text === m.text && t.level === m.level);
    const count = k >= 0 ? out.splice(k, 1)[0].count + 1 : 1;
    out.push({ text: m.text, count, age: now - m.time, level: m.level, at: m.at });
  }
  const critical = out.filter((t) => t.level === 'critical').slice(-max);
  const room = max - critical.length;
  const info = room > 0 ? out.filter((t) => t.level !== 'critical').slice(-room) : [];
  return out.filter((t) => critical.includes(t) || info.includes(t));
}

/** Diglings that have had nothing to do for at least `threshold` seconds; the short pause between two jobs does not count. */
export class IdleTracker {
  private readonly since = new Map<number, number>();

  update(time: number, units: readonly Unit[], threshold: number): Unit[] {
    const idle = units.filter((u) => u.kind === 'digling' && !u.dead && u.activity === 'idle' && u.path.length === 0);
    const ids = new Set(idle.map((u) => u.id));
    for (const id of [...this.since.keys()]) if (!ids.has(id) || time < this.since.get(id)!) this.since.delete(id);
    for (const u of idle) if (!this.since.has(u.id)) this.since.set(u.id, time);
    return idle.filter((u) => time - this.since.get(u.id)! >= threshold);
  }
}

export function missingResources(resources: Record<Resource, number>, cost: Cost): Resource[] {
  return RESOURCES.filter((r) => resources[r] < (cost[r] ?? 0));
}
