import type { Message } from '../sim/game';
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
}

/** Recent messages, newest last; repeats are merged into one toast that moves to the newest position. */
export function groupMessages(messages: readonly Message[], now: number, ttl: number, max: number): Toast[] {
  const out: Toast[] = [];
  for (const m of messages) {
    if (now - m.time > ttl) continue;
    const k = out.findIndex((t) => t.text === m.text);
    const count = k >= 0 ? out.splice(k, 1)[0].count + 1 : 1;
    out.push({ text: m.text, count, age: now - m.time });
  }
  return out.slice(-max);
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
