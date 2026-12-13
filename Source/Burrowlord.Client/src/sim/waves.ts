import { t } from '../i18n';
import { CHAMPION_ORDER, CHAMPIONS, CONFIG } from './config';
import type { Game } from './game';
import type { ChampionId, UnitKind } from './types';

export interface WaveGroup {
  kind: UnitKind;
  count: number;
}

export interface Wave {
  number: number;
  groups: WaveGroup[];
  /** Every hero in the wave gets this much more health than normal. */
  hpMul: number;
  /** The named hero leading it, every few waves. */
  champion?: ChampionId;
}

interface Spawn {
  kind: UnitKind;
  wave: number;
  hpMul: number;
  champion?: ChampionId;
  speedMul?: number;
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
  if (n >= CONFIG.thievesFrom) add('thief', 1 + Math.floor((n - CONFIG.thievesFrom) / 5));
  const champion = n % CONFIG.championEvery === 0 ? CHAMPION_ORDER[(n / CONFIG.championEvery - 1) % CHAMPION_ORDER.length] : undefined;
  return { number: n, groups: [...groups].map(([kind, count]) => ({ kind, count })), hpMul: 1 + growth(n, CONFIG.waveHpGrowth, CONFIG.endlessHpGrowth), champion };
}

/** Sends numbered hero waves on a fixed timer; they leave from the start of the predicted raid route and march on the Heart. */
export class WaveDirector {
  sent = 0;
  nextAt = CONFIG.waveFirst;
  /** Seconds at the end of the countdown that an early call added beyond the time already paid for, so calling again cannot pay for them. */
  private borrowed = 0;
  private queue: Spawn[] = [];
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

  /** Whether another wave is still to come, so it can be called early. */
  canCall(g: Game): boolean {
    return this.sent < CONFIG.waveCount || g.endless;
  }

  /** Gold for sending the next wave right now. */
  callBonus(g: Game): number {
    return Math.floor(Math.max(0, Math.min(this.nextAt - this.borrowed - g.time, CONFIG.waveInterval)) * CONFIG.callEarlyGoldPerSec);
  }

  /** Sends the next wave now and pays for the time given up. */
  callEarly(g: Game): boolean {
    if (!this.canCall(g) || g.status !== 'playing') return false;
    const bonus = this.callBonus(g);
    const paidTo = this.nextAt - this.borrowed - bonus / CONFIG.callEarlyGoldPerSec;
    g.earn('gold', bonus);
    g.log(t().log.calledEarly(this.sent + 1, bonus));
    this.launch(g);
    this.borrowed = Math.max(0, this.nextAt - paidTo);
    return true;
  }

  update(g: Game, dt: number): void {
    if (g.time >= this.nextAt && this.canCall(g)) this.launch(g);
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
    this.borrowed = 0;
    const champ = wave.champion && CHAMPIONS[wave.champion];
    const speedMul = champ?.waveSpeedMul;
    if (champ) this.queue.push({ kind: champ.kind, wave: wave.number, hpMul: wave.hpMul * CONFIG.championHpMul, champion: wave.champion, speedMul });
    for (const group of wave.groups) for (let k = 0; k < group.count; k++) this.queue.push({ kind: group.kind, wave: wave.number, hpMul: wave.hpMul, speedMul });
    this.spawnTimer = 0;
    g.log(wave.champion ? t().log.championWave(wave.number, t().champions[wave.champion].name) : t().log.waveMarching(wave.number));
  }

  private spawn(g: Game, { kind, wave, hpMul, champion, speedMul }: Spawn): void {
    const start = g.raidRoute()[0];
    if (start === undefined) return;
    const u = g.spawnUnit(kind, start);
    this.waveOf.set(u.id, wave);
    u.champion = champion;
    u.speedMul = speedMul;
    u.maxHp = Math.round(u.maxHp * hpMul);
    u.hp = u.maxHp;
    u.stance = 'aggressive';
    u.anchor = -1;
    u.activity = 'raid';
  }
}
