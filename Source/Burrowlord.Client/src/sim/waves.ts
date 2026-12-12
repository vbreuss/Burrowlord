import { CONFIG } from './config';
import type { Game } from './game';
import type { UnitKind } from './types';

export interface WaveGroup {
  kind: UnitKind;
  count: number;
}

export interface Wave {
  number: number;
  groups: WaveGroup[];
  /** Every hero in the wave gets this much more health than normal. */
  hpMul: number;
}

/** What each hero costs from a wave's budget, and the wave it first marches in. */
const ROSTER: { kind: UnitKind; cost: number; from: number }[] = [
  { kind: 'squire', cost: 1, from: 1 },
  { kind: 'archer', cost: 1.5, from: 2 },
  { kind: 'scout', cost: 1, from: 3 },
  { kind: 'priest', cost: 2, from: 4 },
  { kind: 'knight', cost: 3, from: 5 },
  { kind: 'dwarf', cost: 2, from: 6 },
  { kind: 'gryphon', cost: 3, from: 7 },
  { kind: 'paladin', cost: 4, from: 9 },
  { kind: 'ram', cost: 6, from: 10 },
];

/**
 * Deterministic, so the preview always shows exactly what will come. Half the budget goes to the wave's theme
 * (a new hero on its debut wave, afterwards a rotation through everything unlocked but the Squire), the rest to archers and squires.
 */
/** Endless waves grow faster than the regular ones. */
function growth(n: number, regularRate: number, endlessRate: number): number {
  return regularRate * (Math.min(n, CONFIG.waveCount) - 1) + endlessRate * Math.max(0, n - CONFIG.waveCount);
}

export function waveBudget(n: number): number {
  return CONFIG.waveBudget + growth(n, CONFIG.waveBudgetGrowth, CONFIG.endlessBudgetGrowth);
}

export function waveFor(n: number): Wave {
  const budget = waveBudget(n);
  const unlocked = ROSTER.filter((r) => r.from <= n);
  const themes = unlocked.length > 1 ? unlocked.slice(1) : unlocked;
  const theme = unlocked.find((r) => r.from === n && n > 1) ?? themes[n % themes.length];
  const groups = new Map<UnitKind, number>();
  const add = (kind: UnitKind, count: number) => {
    if (count > 0) groups.set(kind, (groups.get(kind) ?? 0) + count);
  };
  const themed = Math.max(1, Math.floor(budget / 2 / theme.cost));
  add(theme.kind, themed);
  let rest = budget - themed * theme.cost;
  const archers = n >= 2 ? Math.floor(rest / 3 / 1.5) : 0;
  add('archer', archers);
  rest -= archers * 1.5;
  add('squire', Math.floor(rest));
  return { number: n, groups: [...groups].map(([kind, count]) => ({ kind, count })), hpMul: 1 + growth(n, CONFIG.waveHpGrowth, CONFIG.endlessHpGrowth) };
}

/** Sends numbered hero waves on a fixed timer; they leave from the start of the predicted raid route and march on the Heart. */
export class WaveDirector {
  sent = 0;
  nextAt = CONFIG.waveFirst;
  private queue: { kind: UnitKind; wave: number; hpMul: number }[] = [];
  private spawnTimer = 0;
  private waveOf = new Map<number, number>();

  get next(): Wave {
    return waveFor(this.sent + 1);
  }

  /** Waves sent none of whose heroes are still alive or waiting to come through the portal. */
  cleared(g: Game): number {
    const open = new Set(this.queue.map((q) => q.wave));
    for (const h of g.heroes()) {
      const wave = this.waveOf.get(h.id);
      if (wave !== undefined) open.add(wave);
    }
    return this.sent - open.size;
  }

  /** True once the final regular wave has been sent and beaten. */
  survived(g: Game): boolean {
    return this.cleared(g) >= CONFIG.waveCount;
  }

  update(g: Game, dt: number): void {
    if (g.time >= this.nextAt && (this.sent < CONFIG.waveCount || g.endless)) this.launch(g);
    if (this.queue.length === 0) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = CONFIG.waveSpawnInterval;
    this.spawn(g, this.queue.shift()!);
  }

  private launch(g: Game): void {
    const wave = this.next;
    this.sent++;
    this.nextAt = g.time + CONFIG.waveInterval;
    for (const group of wave.groups) for (let k = 0; k < group.count; k++) this.queue.push({ kind: group.kind, wave: wave.number, hpMul: wave.hpMul });
    this.spawnTimer = 0;
    g.log(`Wave ${wave.number} is marching on your dungeon!`);
  }

  private spawn(g: Game, { kind, wave, hpMul }: { kind: UnitKind; wave: number; hpMul: number }): void {
    const start = g.raidRoute()[0];
    if (start === undefined) return;
    const u = g.spawnUnit(kind, start);
    this.waveOf.set(u.id, wave);
    u.maxHp = Math.round(u.maxHp * hpMul);
    u.hp = u.maxHp;
    u.stance = 'aggressive';
    u.anchor = -1;
    u.activity = 'raid';
  }
}
