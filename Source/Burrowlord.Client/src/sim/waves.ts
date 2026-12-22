import { t } from '../i18n';
import { BUILDINGS, CHAMPION_ORDER, CHAMPIONS, CONFIG, DIFFICULTY, KEEPER_BUILDINGS, UNIT_STATS, WAVE_MODIFIERS } from './config';
import { warningText, waveWarnings } from './counters';
import type { Game } from './game';
import type { ChampionId, Difficulty, UnitKind, WaveModifier } from './types';

export interface WaveGroup {
  kind: UnitKind;
  count: number;
}

export interface Wave {
  number: number;
  groups: WaveGroup[];
  /** Every hero in the wave gets this much more health than normal. */
  hpMul: number;
  /** The named heroes leading it: every few waves, more of them as the waves go on. */
  champions: ChampionId[];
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
  const count = Math.min(WAVE_MODIFIERS.length, 1 + Math.floor((n - CONFIG.modifiersFrom) / CONFIG.modifierEvery));
  const before = count === 1 ? waveModifiers(n - 1) : [];
  const pool = WAVE_MODIFIERS.filter((m) => before.length !== 1 || m !== before[0]);
  return Array.from({ length: count }, (_, k) => pool.splice(hash(turn(n) * WAVE_MODIFIERS.length + k) % pool.length, 1)[0]);
}

/**
 * What each hero costs from a wave's budget, and the wave it first marches in: never a champion wave, so a new hero and a champion do not arrive together.
 * At most two heroes share a debut: the first listed is the wave's theme, the second its second theme.
 */
export const ROSTER: { kind: UnitKind; cost: number; from: number }[] = [
  { kind: 'squire', cost: 1, from: 1 },
  { kind: 'archer', cost: 1.5, from: 3 },
  { kind: 'scout', cost: 1.5, from: 6 },
  { kind: 'priest', cost: 2, from: 8 },
  { kind: 'knight', cost: 3, from: 11 },
  { kind: 'dwarf', cost: 2, from: 12 },
  { kind: 'shieldbearer', cost: 3, from: 13 },
  { kind: 'gryphon', cost: 4, from: 14 },
  { kind: 'wraith', cost: 2, from: 14 },
  { kind: 'paladin', cost: 4, from: 16 },
  { kind: 'spellbreaker', cost: 3, from: 16 },
  { kind: 'ram', cost: 6, from: 17 },
  { kind: 'standardbearer', cost: 3, from: 18 },
  { kind: 'berserker', cost: 3, from: 18 },
  { kind: 'battlemage', cost: 3, from: 19 },
  { kind: 'salamander', cost: 3, from: 21 },
  { kind: 'burrower', cost: 3, from: 21 },
  { kind: 'plaguedoctor', cost: 2, from: 22 },
  { kind: 'golem', cost: 6, from: 23 },
  { kind: 'disruptor', cost: 3, from: 24 },
];

/** Heroes that ask for the opposite defence: a wave with one as its theme brings the other as its second theme, so no one kind of tower answers it. */
const COUNTERPARTS: Partial<Record<UnitKind, UnitKind>> = {
  knight: 'paladin',
  paladin: 'knight',
  wraith: 'spellbreaker',
  spellbreaker: 'wraith',
  shieldbearer: 'scout',
  scout: 'shieldbearer',
  salamander: 'plaguedoctor',
  plaguedoctor: 'salamander',
};

/** The wave's second theme: a hero making its debut alongside the first, else the first's counterpart once unlocked, else the hero half a rotation further on. */
function secondTheme(n: number, theme: UnitKind, themes: (typeof ROSTER)[number][]): (typeof ROSTER)[number] | undefined {
  if (n < CONFIG.secondThemeFrom || themes.length < 2) return undefined;
  const debut = ROSTER.find((r) => r.from === n && r.kind !== theme);
  if (debut) return debut;
  const counterpart = themes.find((r) => r.kind === COUNTERPARTS[theme]);
  if (counterpart) return counterpart;
  const half = themes[(turn(n) + Math.floor(themes.length / 2)) % themes.length];
  return half.kind === theme ? themes[(turn(n) + Math.floor(themes.length / 2) + 1) % themes.length] : half;
}

/** How far through the opening wave `n` is, from 0 at wave 1 to 1 where it ends (see `CONFIG.openingEnd`). */
const opening = (n: number) => (n - 1) / (CONFIG.openingEnd - 1);

/** Wave `n`'s step on the strength curve: past the opening n - `CONFIG.openingShift`, within it partway from step 1 to the step it ends on. */
function curveStep(n: number): number {
  return n >= CONFIG.openingEnd ? n - CONFIG.openingShift : 1 + opening(n) * (CONFIG.openingEnd - CONFIG.openingShift - 1);
}

/** Picks wave `n`'s place in the theme rotation and its modifiers, so every wave past the opening is the same as the wave it used to be. */
const turn = (n: number) => Math.round(curveStep(n));

export function waveBudget(n: number): number {
  return CONFIG.waveBudget + CONFIG.waveBudgetGrowth * (curveStep(n) - 1);
}

/** The effective HP wave `n` is sized to (see `CONFIG.waveStrength` and `CONFIG.openingStrength`). */
export function waveTarget(n: number): number {
  if (n < CONFIG.openingEnd) return CONFIG.openingStrength * (waveTarget(CONFIG.openingEnd) / CONFIG.openingStrength) ** opening(n);
  const s = curveStep(n);
  return CONFIG.waveStrength * (1 + CONFIG.waveStrengthStep * (s - 1)) * CONFIG.waveStrengthGrowth ** (s - 1);
}

/**
 * Deterministic, so the preview always shows exactly what will come. The champions, thieves and Pillagers come first; the wave's theme (a new hero on its debut wave,
 * afterwards a rotation through everything unlocked but the Squire) takes `CONFIG.waveThemeShare` of the budget and at most half of the strength left, a third once there is a second one: from
 * `CONFIG.secondThemeFrom` a second theme (see `secondTheme`) takes as much again, at most half of the strength then left, so it stays out of a wave its champions already fill
 * unless it makes its debut there. Archers take a third of what is left of the budget,
 * though no more than a third of the strength left; squires make up the rest. So every wave is just short of `waveTarget` strong, whatever its themes, champions or modifiers.
 */
export function waveFor(n: number, difficulty: Difficulty = 'medium'): Wave {
  const hpMul = hpMulFor(n);
  const champions = championsFor(n);
  const modifiers = waveModifiers(n);
  const armor = (modifiers.includes('armored') ? CONFIG.armoredArmor : 0) + champions.reduce((s, c) => s + (CHAMPIONS[c].buff.status === 'bulwark' ? CHAMPIONS[c].buff.strength : 0), 0);
  const absorb = modifiers.includes('shielded') ? CONFIG.shieldedAbsorb : 0;
  const strength = (kind: UnitKind, mul = 1) => (UNIT_STATS[kind].hp * hpMul * mul * CONFIG.waveArmorHit) / Math.max(CONFIG.waveArmorHit / CONFIG.waveArmorMaxMul, CONFIG.waveArmorHit - UNIT_STATS[kind].armor - armor) + absorb;
  let rest = waveTarget(n) - champions.reduce((s, c) => s + strength(CHAMPIONS[c].kind, CONFIG.championHpMul), 0);
  const thieves = n >= CONFIG.thievesFrom ? 1 + Math.floor((n - CONFIG.thievesFrom) / 5) : 0;
  rest -= thieves * strength('thief');
  const pillagers = n >= CONFIG.pillagersFrom ? 1 + Math.floor((n - CONFIG.pillagersFrom) / CONFIG.pillagersEvery) : 0;
  rest -= pillagers * strength('pillager');
  const groups = new Map<UnitKind, number>();
  const add = (kind: UnitKind, count: number) => {
    if (count <= 0) return;
    groups.set(kind, (groups.get(kind) ?? 0) + count);
    rest -= count * strength(kind);
  };
  const unlocked = ROSTER.filter((r) => r.from <= n);
  const themes = unlocked.length > 1 ? unlocked.slice(1) : unlocked;
  const theme = unlocked.find((r) => r.from === n && n > 1) ?? themes[turn(n) % themes.length];
  const themed = Math.max(1, Math.min(Math.floor(waveBudget(n) * CONFIG.waveThemeShare / theme.cost), Math.floor(rest / (n >= CONFIG.secondThemeFrom ? 3 : 2) / strength(theme.kind))));
  add(theme.kind, themed);
  const second = secondTheme(n, theme.kind, themes);
  const seconded = second ? Math.max(second.from === n ? 1 : 0, Math.min(Math.floor(waveBudget(n) * CONFIG.waveThemeShare / second.cost), Math.floor(rest / 2 / strength(second.kind)))) : 0;
  if (second) add(second.kind, seconded);
  const spent = themed * theme.cost + seconded * (second?.cost ?? 0);
  if (unlocked.some((r) => r.kind === 'archer') && theme.kind !== 'archer' && second?.kind !== 'archer') add('archer', Math.min(Math.floor((waveBudget(n) - spent) / 3 / 1.5), Math.floor(rest / 3 / strength('archer'))));
  add('squire', Math.floor(rest / strength('squire')));
  add('thief', thieves);
  add('pillager', pillagers);
  return { number: n, groups: [...groups].map(([kind, count]) => ({ kind, count })), hpMul: hpMul * DIFFICULTY[difficulty].heroHp, champions, modifiers };
}

/** How many champions of `CHAMPION_ORDER` wave `n` brings. */
function championCount(n: number): number {
  if (n < CONFIG.championsFrom || n % CONFIG.championEvery !== 0) return 0;
  return Math.min(CHAMPION_ORDER.length, 1 + Math.floor(curveStep(n) / CONFIG.championMoreEvery));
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
  if (n < CONFIG.openingEnd) return CONFIG.openingHpMul * (hpMulFor(CONFIG.openingEnd) / CONFIG.openingHpMul) ** opening(n);
  return CONFIG.waveHpGrowth ** (curveStep(n) - 1);
}

/**
 * Sends numbered hero waves, each a short break after the previous one is cleared, or after a fixed longest wait;
 * they leave from the start of the predicted raid route and march on the Heart.
 */
export class WaveDirector {
  sent = 0;
  /** Waves the player has called early; missing from saves made before it was counted. */
  called = 0;
  nextAt = CONFIG.waveFirst;
  /** When the latest wave was sent and cleared, so the HUD can split the wait into march and break. */
  launchedAt = 0;
  clearedAt?: number;
  private queue: Spawn[] = [];
  private spawnTimer = 0;
  /** How many cleared waves have been announced as effects. */
  private reported = 0;
  /** Cleared waves in a row from which no Core shard got away. */
  streak = 0;
  /** Waves still marching from which a Core shard got away. */
  private flawed: number[] = [];

  /** Missing from saves made before there were difficulties; `waveFor` then plays medium. */
  constructor(readonly difficulty: Difficulty = 'medium') {}

  get next(): Wave {
    return waveFor(this.sent + 1, this.difficulty);
  }

  /** Waves sent none of whose heroes are still alive, swallowed ones included, or waiting to come through the portal. */
  cleared(g: Game): number {
    return this.sent - this.openWaves(g).size;
  }

  private openWaves(g: Game): Set<number> {
    const open = new Set(this.queue.map((q) => q.wave));
    for (const h of [...g.heroes(), ...g.swallowed()]) if (h.wave !== undefined) open.add(h.wave);
    return open;
  }

  /** Reports wave `n` cleared; if no Core shard got away from it, it extends the perfect streak and pays for it. */
  private announce(g: Game, n: number): void {
    const perfect = !this.flawed.includes(n);
    this.flawed = this.flawed.filter((w) => w !== n);
    this.streak = perfect ? this.streak + 1 : 0;
    if (!perfect) return g.effect({ type: 'waveCleared', number: n });
    const gold = CONFIG.perfectWaveGold * Math.min(this.streak, CONFIG.perfectStreakMax);
    g.earn('gold', gold);
    g.log(t().log.perfectWave(n, this.streak, gold));
    g.effect({ type: 'waveCleared', number: n, perfect: { streak: this.streak, gold } });
  }

  /** True in the break after every wave sent so far has been cleared. */
  resting(g: Game): boolean {
    return this.sent > 0 && this.cleared(g) === this.sent;
  }

  /**
   * Gold for sending the next wave right now: the heroes of the latest wave already on the map, so calls cannot stack, and before the first wave
   * or in a break the seconds of wait skipped; a perfect streak raises it.
   */
  callBonus(g: Game): number {
    const heroes = g.heroes().filter((h) => h.wave === this.sent).length * CONFIG.callEarlyGoldPerHero;
    // The break shortens `nextAt` only on the next update, so cap the wait at a full break or a wave cleared mid-step pays for the longest wait.
    const wait = this.sent === 0 ? this.nextAt - g.time : this.resting(g) ? Math.min(this.nextAt, g.time + CONFIG.waveBreak) - g.time : 0;
    const waiting = Math.max(0, wait) * CONFIG.callEarlyGoldPerSecond;
    return Math.floor((heroes + waiting) * (1 + CONFIG.streakCallShare * Math.min(this.streak, CONFIG.perfectStreakMax)));
  }

  /** A Core shard got away from wave `n`, so it cannot be perfect. */
  flaw(n: number): void {
    this.flawed.push(n);
  }

  /** Sends the next wave now, on top of whatever still marches. */
  callEarly(g: Game): boolean {
    if (g.status !== 'playing') return false;
    const bonus = this.callBonus(g);
    g.earn('gold', bonus);
    g.log(t().log.calledEarly(this.sent + 1, bonus));
    this.called = (this.called ?? 0) + 1;
    this.launch(g);
    return true;
  }

  update(g: Game, dt: number): void {
    const open = this.openWaves(g);
    // In order, so a wave cleared while an earlier one still marches is announced after it, and its perfect streak counts in order.
    while (this.reported < this.sent && !open.has(this.reported + 1)) this.announce(g, ++this.reported);
    if (this.resting(g)) {
      this.clearedAt ??= g.time;
      this.nextAt = Math.min(this.nextAt, g.time + CONFIG.waveBreak);
    }
    if (this.queue.length > 0 && (this.spawnTimer -= dt) <= 0) {
      this.spawnTimer = CONFIG.waveSpawnInterval;
      this.spawn(g, this.queue.shift()!);
    }
    // Sent after spawning, so the step that sends a wave ends with none of its heroes out yet: the moment a save goes back to.
    if (g.time >= this.nextAt) this.launch(g);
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
    g.log(names.length ? t().log.championWave(wave.number, names) : t().log.waveMarching(wave.number), names.length ? 'critical' : 'info', portal);
    if (modifiers.length) g.log(t().log.modifiedWave(modifiers.map((m) => t().modifiers[m].name.toLowerCase()).join(', ')));
    const unlocked = [...KEEPER_BUILDINGS.filter((k) => BUILDINGS[k].unlockWave === wave.number).map((k) => t().buildings[k].name), ...(CONFIG.spellsUnlockWave === wave.number ? [t().hud.spellsUnlocked] : [])];
    if (unlocked.length) g.log(t().log.unlocked(unlocked.join(', ')), 'critical');
    const next = this.next;
    for (const w of waveWarnings(g, next)) g.log(t().log.nextWaveWarning(next.number, warningText(g, next, w)), 'critical');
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
