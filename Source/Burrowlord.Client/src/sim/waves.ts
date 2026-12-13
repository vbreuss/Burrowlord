import { t } from '../i18n';
import { CHAMPION_ORDER, CHAMPIONS, CONFIG, FINALE_CHAMPIONS, WAVE_MODIFIERS } from './config';
import type { Game } from './game';
import type { ChampionId, UnitKind, WaveModifier } from './types';

export interface WaveGroup {
  kind: UnitKind;
  count: number;
}

export interface Wave {
  number: number;
  groups: WaveGroup[];
  /** Every hero in the wave gets this much more health than normal. */
  hpMul: number;
  /** The named heroes leading it: one every few waves, all of them in the finale. */
  champions: ChampionId[];
  /** The last regular wave, fixed rather than rotated. */
  finale?: boolean;
  modifiers: WaveModifier[];
}

interface Spawn {
  kind: UnitKind;
  wave: number;
  hpMul: number;
  champion?: ChampionId;
  modifiers: WaveModifier[];
}

/** Fixes each wave's modifiers by its number alone, without drawing from the game's random stream. */
function hash(n: number): number {
  let h = Math.imul(n, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca77);
  return (h ^ (h >>> 13)) >>> 0;
}

function waveModifiers(n: number): WaveModifier[] {
  if (n < CONFIG.modifiersFrom) return [];
  const count = Math.min(WAVE_MODIFIERS.length, 1 + Math.floor(Math.max(0, n - CONFIG.waveCount) / CONFIG.endlessModifierEvery));
  const before = count === 1 ? waveModifiers(n - 1) : [];
  const pool = WAVE_MODIFIERS.filter((m) => before.length !== 1 || m !== before[0]);
  return Array.from({ length: count }, (_, k) => pool.splice(hash(n * WAVE_MODIFIERS.length + k) % pool.length, 1)[0]);
}

/** What each hero costs from a wave's budget, and the wave it first marches in. */
export const ROSTER: { kind: UnitKind; cost: number; from: number }[] = [
  { kind: 'squire', cost: 1, from: 1 },
  { kind: 'archer', cost: 1.5, from: 2 },
  { kind: 'scout', cost: 1, from: 3 },
  { kind: 'priest', cost: 2, from: 4 },
  { kind: 'knight', cost: 3, from: 5 },
  { kind: 'dwarf', cost: 2, from: 6 },
  { kind: 'gryphon', cost: 3, from: 7 },
  { kind: 'shieldbearer', cost: 3, from: 8 },
  { kind: 'paladin', cost: 4, from: 9 },
  { kind: 'ram', cost: 6, from: 10 },
  { kind: 'standardbearer', cost: 2, from: 11 },
  { kind: 'battlemage', cost: 3, from: 12 },
  { kind: 'salamander', cost: 3, from: 13 },
  { kind: 'plaguedoctor', cost: 2, from: 14 },
  { kind: 'golem', cost: 6, from: 15 },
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
  if (n === CONFIG.waveCount) return finale(n);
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
  return { number: n, groups: [...groups].map(([kind, count]) => ({ kind, count })), hpMul: hpMulFor(n), champions: championsFor(n), modifiers: waveModifiers(n) };
}

/** How many champions of `CHAMPION_ORDER` a regular or endless wave brings; the finale brings its own. */
function championCount(n: number): number {
  if (n % CONFIG.championEvery !== 0 || n === CONFIG.waveCount) return 0;
  return n >= CONFIG.championPairsFrom && n < CONFIG.waveCount ? 2 : 1;
}

/** The next champions in `CHAMPION_ORDER`, going on from where the champion waves before left off. */
function championsFor(n: number): ChampionId[] {
  let next = 0;
  for (let k = CONFIG.championEvery; k < n; k += CONFIG.championEvery) next += championCount(k);
  return Array.from({ length: championCount(n) }, (_, k) => CHAMPION_ORDER[(next + k) % CHAMPION_ORDER.length]);
}

/** Heroes the first `waves` waves send, champions included. */
export function heroesSent(waves: number): number {
  let n = 0;
  for (let k = 1; k <= waves; k++) {
    const wave = waveFor(k);
    n += wave.champions.length + wave.groups.reduce((s, g) => s + g.count, 0);
  }
  return n;
}

function hpMulFor(n: number): number {
  return 1 + growth(n, CONFIG.waveHpGrowth, CONFIG.endlessHpGrowth);
}

/**
 * The finale champions, escorted by what is left of the budget once each has taken `championBudgetCost`: one of every unlocked hero (toughest first),
 * even if that alone overruns the budget, then an even share of whatever is left for each, the change going to squires.
 */
function finale(n: number): Wave {
  const unlocked = ROSTER.filter((r) => r.from <= n).reverse();
  let rest = waveBudget(n) - FINALE_CHAMPIONS.length * CONFIG.championBudgetCost - unlocked.reduce((s, r) => s + r.cost, 0);
  const share = Math.max(0, rest) / unlocked.length;
  const groups = unlocked.map((r) => ({ kind: r.kind, count: 1 + Math.floor(share / r.cost) }));
  for (const [k, g] of groups.entries()) rest -= (g.count - 1) * unlocked[k].cost;
  groups.find((g) => g.kind === 'squire')!.count += Math.max(0, Math.floor(rest));
  return { number: n, groups, hpMul: hpMulFor(n), champions: [...FINALE_CHAMPIONS], finale: true, modifiers: waveModifiers(n) };
}

/**
 * Sends numbered hero waves, each a short break after the previous one is cleared, or after a fixed longest wait;
 * they leave from the start of the predicted raid route and march on the Heart.
 */
export class WaveDirector {
  sent = 0;
  nextAt = CONFIG.waveFirst;
  /** When the latest wave was sent and cleared, so the HUD can split the wait into march and break. */
  launchedAt = 0;
  clearedAt?: number;
  private queue: Spawn[] = [];
  private spawnTimer = 0;
  /** How many cleared waves have been announced as effects. */
  private reported = 0;

  get next(): Wave {
    return waveFor(this.sent + 1);
  }

  /** Waves sent none of whose heroes are still alive, swallowed ones included, or waiting to come through the portal. */
  cleared(g: Game): number {
    const open = new Set(this.queue.map((q) => q.wave));
    for (const h of [...g.heroes(), ...g.swallowed()]) if (h.wave !== undefined) open.add(h.wave);
    return this.sent - open.size;
  }

  /** True in the break after every wave sent so far has been cleared. */
  resting(g: Game): boolean {
    return this.sent > 0 && this.cleared(g) === this.sent;
  }

  /** True once the final regular wave has been sent and beaten. */
  survived(g: Game): boolean {
    return this.cleared(g) >= CONFIG.waveCount;
  }

  /** Whether another wave is still to come, so it can be called early. */
  canCall(g: Game): boolean {
    return this.sent < CONFIG.waveCount || g.endless;
  }

  /** Gold for sending the next wave right now: only heroes of the latest wave already on the map count, so calls cannot stack. */
  callBonus(g: Game): number {
    return g.heroes().filter((h) => h.wave === this.sent).length * CONFIG.callEarlyGoldPerHero;
  }

  /** Sends the next wave now, on top of whatever still marches. */
  callEarly(g: Game): boolean {
    if (!this.canCall(g) || g.status !== 'playing') return false;
    const bonus = this.callBonus(g);
    g.earn('gold', bonus);
    g.log(t().log.calledEarly(this.sent + 1, bonus));
    this.launch(g);
    return true;
  }

  update(g: Game, dt: number): void {
    const cleared = this.cleared(g);
    while (this.reported < cleared) g.effect({ type: 'waveCleared', number: ++this.reported });
    if (this.resting(g)) {
      this.clearedAt ??= g.time;
      this.nextAt = Math.min(this.nextAt, g.time + CONFIG.waveBreak);
    }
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
    this.launchedAt = g.time;
    this.clearedAt = undefined;
    this.nextAt = g.time + CONFIG.waveMaxInterval;
    const modifiers = wave.modifiers;
    const escort: Spawn[] = wave.groups.flatMap((group) => Array.from({ length: group.count }, () => ({ kind: group.kind, wave: wave.number, hpMul: wave.hpMul, modifiers })));
    const champions = wave.champions.map((c) => ({ kind: CHAMPIONS[c].kind, wave: wave.number, hpMul: wave.hpMul * CONFIG.championHpMul, champion: c, modifiers }));
    const middle = Math.floor(escort.length / 2);
    this.queue.push(...escort.slice(0, middle), ...champions, ...escort.slice(middle));
    this.spawnTimer = 0;
    for (const b of g.buildings) b.awakeningSpent = undefined;
    g.effect({ type: 'waveStart', number: wave.number, champions: wave.champions });
    const names = wave.champions.map((c) => t().champions[c].name);
    const start = g.raidRoute()[0];
    const portal = start === undefined ? undefined : { x: g.grid.x(start), y: g.grid.y(start) };
    g.log(wave.finale ? t().log.finaleWave(wave.number, names) : names.length ? t().log.championWave(wave.number, names) : t().log.waveMarching(wave.number), names.length ? 'critical' : 'info', portal);
    if (modifiers.length) g.log(t().log.modifiedWave(modifiers.map((m) => t().modifiers[m].name.toLowerCase()).join(', ')));
  }

  private spawn(g: Game, { kind, wave, hpMul, champion, modifiers }: Spawn): void {
    const start = g.raidRoute()[0];
    if (start === undefined) return;
    const u = g.spawnUnit(kind, start);
    u.wave = wave;
    u.champion = champion;
    u.modifiers = modifiers;
    if (modifiers.includes('shielded')) u.barrier = CONFIG.shieldedAbsorb;
    u.maxHp = Math.round(u.maxHp * hpMul);
    u.hp = u.maxHp;
    u.stance = 'aggressive';
    u.anchor = -1;
    u.activity = 'raid';
    g.joinWave(u);
  }
}
