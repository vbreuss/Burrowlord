import { frighten, raidCost, revealed, silenced, updateBelly, updateDigling, updateFighter, updateTower, updateTrap, updateWatch, walkCost, washBack } from './ai';
import { t, unitName, upgradeName } from '../i18n';
import { attackElement, attackHasLine, BUILDINGS, CHAMPIONS, COMMAND, CONFIG, DIFFICULTY, ERA_TECHS, leavesRuin, RELICS, SPELLS, SPELL_KINDS, RESOURCE_ERA, TECH_EFFECTS, TECHS, THIEF_PRIORITY, TOWER_COMMANDS, UNIT_ERA, UNIT_STATS, type CrewPerk, type Mastery, type Shrine, type SpellTwist, type TowerAttack, type TowerAwakening, type TowerTrait, type Trap, type UpgradeDef } from './config';
import type { Grid } from './grid';
import { WaveDirector } from './waves';
import { generateMap, type MapData } from './map';
import { OBJECTIVES } from './objectives';
import { useCommand } from './commands';
import { findPath } from './path';
import { createRng, type Rng } from './rng';
import { emptyStats, type RunStats } from './stats';
import { accepts, applyStatus, clearStatus, hasStatus, ignite, misses, statusStrength, tickStatuses, weakness, withStatusViews } from './status';
import {
  type Difficulty,
  isBuilding,
  RELIC_KINDS,
  RESOURCES,
  TARGET_MODES,
  Tile,
  type Building,
  type BuildingKind,
  type Cost,
  type Element,
  type Entity,
  type Faction,
  type GameEffect,
  type PowerLink,
  type QueueItem,
  type RelicDrop,
  type RelicKind,
  type Resource,
  type Shard,
  type Shot,
  type SpellKind,
  type Stance,
  type Status as UnitStatus,
  type StatusKind,
  type TechId,
  type TowerLine,
  type Unit,
  type UnitKind,
} from './types';

export type Status = 'playing' | 'lost';

/** critical alerts must never be crowded out; routine ones are too frequent to show as toasts at all. */
export type MessageLevel = 'critical' | 'info' | 'routine';

export interface Message {
  text: string;
  time: number;
  level: MessageLevel;
  at?: Point;
}

export interface GameOptions {
  seed?: number;
  resources?: Partial<Record<Resource, number>>;
  /** Diglings at the start; the Core replaces lost ones up to this number. */
  diglings?: number;
  heroAI?: boolean;
  /** Teaches the first-session goals; off by default so tests and replays stay free of rewards. */
  objectives?: boolean;
  difficulty?: Difficulty;
}

/** `units` split by side, and the units that carry an aura, in `units` order; rebuilt whenever `units` changes. */
interface Sides {
  units: Unit[];
  length: number;
  version: number;
  keeper: Unit[];
  hero: Unit[];
  auras: Unit[];
}

interface RememberedAttack {
  level: number;
  branch: number;
  relic: RelicKind | undefined;
  rank: number;
  x: number;
  y: number;
  grid: number;
  techs: number;
  attack: TowerAttack | null;
}

/** Caches kept outside the game, so saving skips them and a restored game simply starts them afresh. */
const sideLists = new WeakMap<Game, Sides>();
const attacks = new WeakMap<Building, RememberedAttack>();

interface Point {
  x: number;
  y: number;
}

function nearestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** The share of the summed costs in basic resources, rounded up; rare resources are left out. */
function basicShare(costs: Cost[], share: number): Cost {
  const out: Cost = {};
  for (const r of RESOURCES) {
    const total = costs.reduce((s, c) => s + (c[r] ?? 0), 0);
    // The epsilon keeps float noise such as 54.000000000001 from rounding up a whole unit.
    if (RESOURCE_ERA[r] === 1 && total > 0) out[r] = Math.ceil(total * share - 1e-9);
  }
  return out;
}

/** Scales max HP and HP alike, so the unit keeps its share of health. */
function scaleHp(u: Unit, mul: number): void {
  u.maxHp *= mul;
  u.hp *= mul;
}

/** A socketed relic's effect on the tower's attack; piercer works on the damage dealt instead, in `towerDamage`. */
function withRelic(a: TowerAttack, relic: RelicKind): TowerAttack {
  switch (relic) {
    case 'ember':
      return { ...a, damage: a.damage * RELICS.ember.damageMul };
    case 'hawkeye':
      return { ...a, range: a.range + RELICS.hawkeye.range };
    case 'quicksilver':
      return { ...a, cooldown: a.cooldown * RELICS.quicksilver.cooldownMul };
    case 'frost':
      return { ...a, slow: Math.max(a.slow ?? 0, RELICS.frost.slow), slowMul: Math.min(a.slowMul ?? 1, RELICS.frost.slowMul) };
    case 'skyhook':
      return { ...a, air: true };
    case 'piercer':
      return a;
  }
}

export class Game {
  readonly rng: Rng;
  /** The map seed: the same seed gives the same map and waves, so players can compare scores. */
  readonly seed: number;
  readonly grid: Grid;
  readonly units: Unit[] = [];
  readonly buildings: Building[] = [];
  readonly hand: Unit[] = [];
  /** Earth and ore tiles Diglings have dug out. */
  tilesDug = 0;
  spellsCast = 0;
  readonly stats: RunStats = emptyStats();
  /** Index into OBJECTIVES of the goal being taught; -1 while goals are off. */
  objective = -1;
  readonly messages: Message[] = [];
  readonly shots: Shot[] = [];
  /** Tiles a Lava Flow set burning, with the seconds each has left. */
  readonly burningGround = new Map<number, number>();
  /** The tower that set each burning tile alight, so the fires it lights earn that tower XP. */
  readonly burningBy = new Map<number, number>();
  readonly shards: Shard[] = [];
  private nextShardId = 1;
  readonly relicDrops: RelicDrop[] = [];
  private nextRelicId = 1;
  /** Relics Diglings brought home, waiting to be socketed into a tower. */
  readonly relics: RelicKind[] = [];
  readonly links: PowerLink[] = [];
  /** Recent happenings for the renderer and audio; they drain it, and it stays short if nobody does. */
  readonly effects: GameEffect[] = [];
  readonly techs = new Set<TechId>();
  readonly heart: Building;
  /** Where every wave comes through; it cannot be harmed. */
  readonly portal: Building | null;
  readonly waves: WaveDirector | null;
  /** Bumped whenever the powered area changes, so the renderer can recolour your territory. */
  powerVersion = 0;
  private powerKey = '';
  private areaVersion = -1;
  private area = new Uint8Array(0);
  resources: Record<Resource, number>;
  /** Everything ever gathered, so the UI can show income rates regardless of spending. */
  readonly earned: Record<Resource, number> = { gold: 0, stone: 0, iron: 0, fungus: 0, souls: 0, crystal: 0 };
  time = 0;
  /** The latest action refused for lack of resources, so the resource bar can flash what was missing. */
  shortage: { time: number; cost: Cost } | null = null;
  status: Status = 'playing';
  /** Missing from saves made before there were difficulties, which were all played as medium: read it through `level()`. */
  difficulty: Difficulty = 'medium';
  /** Set when the player quits: the run ends with the score reached so far. */
  abandoned = false;
  private nextId = 1;
  private upkeepDebt = 0;
  /** True while the fighters' fungus upkeep cannot be paid; hungry fighters hit softer. */
  hungry = false;
  mana: number = CONFIG.manaStart;
  readonly spellLevel: Record<SpellKind, number> = { bolt: 1, cavein: 1, snare: 1, unveil: 1, reclaim: 1, deluge: 1, surge: 1, upheaval: 1, heartfire: 1 };
  /** Seconds until each spell can be cast again. */
  readonly spellCooldown: Record<SpellKind, number> = { bolt: 0, cavein: 0, snare: 0, unveil: 0, reclaim: 0, deluge: 0, surge: 0, upheaval: 0, heartfire: 0 };
  /** For a spell that cools down in waves (`SpellDef.cooldownWaves`), the wave at whose start it is ready again; missing from older saves. */
  spellReadyWave?: Partial<Record<SpellKind, number>>;
  /** The spells in the slots in key order, null for an empty one; slots not open yet are left out. */
  private spellSlots: (SpellKind | null)[] = [...CONFIG.spellStart];
  private popWarned = false;
  /** Ids of keeper buildings with power, as of the last `refreshPower`. */
  private powered = new Set<number>();
  private route: number[] = [];
  private readonly diglingFloor: number;
  private refillTimer: number = CONFIG.diglingRefill;
  private routeVersion = -1;
  private chokeRoute: number[] | null = null;
  private chokes = new Set<number>();
  /** Bumped by every change to `units` here, so the side lists notice a removal and an addition that leave the count unchanged. */
  private unitsVersion = 0;

  constructor(map: MapData, options: GameOptions = {}) {
    this.grid = map.grid;
    this.seed = options.seed ?? 1;
    this.rng = createRng(this.seed);
    this.difficulty = options.difficulty ?? 'medium';
    const scale = DIFFICULTY[this.difficulty].resources;
    const start = Object.fromEntries(Object.entries(CONFIG.startResources).map(([r, n]) => [r, Math.round(n * scale)])) as Record<Resource, number>;
    this.resources = { ...start, ...options.resources };
    for (const p of map.buildings) this.addBuilding(p.kind, p.x, p.y, true);
    const heart = this.buildings.find((b) => b.kind === 'heart');
    if (!heart) throw new Error('Map has no Ember Core');
    this.heart = heart;
    heart.hp = heart.maxHp = DIFFICULTY[this.difficulty].coreHp;
    this.portal = this.buildings.find((b) => b.kind === 'portal') ?? null;
    this.waves = this.portal && options.heroAI !== false ? new WaveDirector(this.difficulty) : null;
    this.refreshPower();
    const spots = this.tilesAround(heart);
    this.objective = options.objectives ? 0 : -1;
    this.diglingFloor = options.diglings ?? CONFIG.startDiglings;
    for (let k = 0; k < this.diglingFloor && spots.length > 0; k++) this.spawnUnit('digling', spots[k % spots.length]);
  }

  level(): Difficulty {
    return this.difficulty ?? 'medium';
  }

  static create(seed: number, options: GameOptions = {}): Game {
    return new Game(generateMap(seed, options.difficulty), { seed, ...options });
  }

  // ---- queries ----

  tileOf(u: Point): number {
    return this.grid.idx(Math.round(u.x), Math.round(u.y));
  }

  entity(id: number): Entity | undefined {
    return this.units.find((u) => u.id === id) ?? this.buildings.find((b) => b.id === id);
  }

  building(id: number): Building | undefined {
    return this.buildings.find((b) => b.id === id);
  }

  buildingAt(tile: number): Building | undefined {
    const id = this.grid.occupant[tile];
    return id >= 0 ? this.building(id) : undefined;
  }

  footprint(b: { x: number; y: number; size: number }): number[] {
    return this.grid.tilesInRect(b.x, b.y, b.x + b.size - 1, b.y + b.size - 1);
  }

  /** Walkable tiles touching the building's footprint; with `own`, also the keeper's towers beside it, which only the keeper's units can stand on. */
  tilesAround(b: Building, own = false): number[] {
    const out: number[] = [];
    for (const i of this.grid.tilesInRect(b.x - 1, b.y - 1, b.x + b.size, b.y + b.size)) {
      if (this.grid.isWalkable(i, own) && this.grid.neighbors4(i).some((n) => this.grid.occupant[n] === b.id)) out.push(i);
    }
    return out;
  }

  center(e: Entity): Point {
    return isBuilding(e) ? { x: e.x + (e.size - 1) / 2, y: e.y + (e.size - 1) / 2 } : { x: e.x, y: e.y };
  }

  /** Distance from a point to a unit, or to the nearest tile of a building. */
  distanceTo(p: Point, e: Entity): number {
    if (!isBuilding(e)) return Math.hypot(e.x - p.x, e.y - p.y);
    const dx = Math.max(e.x - p.x, 0, p.x - (e.x + e.size - 1));
    const dy = Math.max(e.y - p.y, 0, p.y - (e.y + e.size - 1));
    return Math.hypot(dx, dy);
  }

  nearestPoint(p: Point, e: Entity): Point {
    if (!isBuilding(e)) return { x: e.x, y: e.y };
    return {
      x: Math.min(e.x + e.size - 1, Math.max(e.x, Math.round(p.x))),
      y: Math.min(e.y + e.size - 1, Math.max(e.y, Math.round(p.y))),
    };
  }

  /** True when no rock lies on the straight line between two points; the tile at the far end never blocks. */
  hasLineOfSight(a: Point, b: Point): boolean {
    const end = this.tileOf(b);
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const tile = this.tileOf({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      if (tile !== end && !this.grid.isOpen(tile)) return false;
    }
    return true;
  }

  /**
   * Where the tower's piercing line towards `to` ends: past the tower's range, or just short of the first tile that blocks sight.
   * An awakened line first passes through `pierceRock` tiles of diggable rock, never bedrock.
   */
  lineEnd(b: Building, to: Point): Point {
    const from = this.center(b);
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    if (d === 0) return from;
    const length = this.towerRange(b) + b.size / 2;
    const steps = Math.ceil(length * 4);
    const at = (s: number) => ({ x: from.x + ((to.x - from.x) / d) * ((length * s) / steps), y: from.y + ((to.y - from.y) / d) * ((length * s) / steps) });
    let rock = this.towerAwakening(b)?.pierceRock ?? 0;
    let passing = -1;
    for (let s = 1; s <= steps; s++) {
      const tile = this.tileOf(at(s));
      if (tile === passing || this.grid.isOpen(tile)) continue;
      if (rock === 0 || !this.grid.isDiggable(tile)) return at(s - 1);
      rock--;
      passing = tile;
    }
    return at(steps);
  }

  /** Whether the tower's piercing line towards the hero reaches it. */
  lineReaches(b: Building, u: Unit): boolean {
    const from = this.center(b);
    const end = this.lineEnd(b, u);
    return Math.hypot(u.x - from.x, u.y - from.y) <= Math.hypot(end.x - from.x, end.y - from.y);
  }

  /**
   * The heroes the tower's piercing line towards `target` passes, the target first, then the rest from near to far: every one `canHit` allows
   * within half the line's width of it, before it ends and within the tower's range.
   */
  lineHits(b: Building, target: Unit, canHit: (u: Unit) => boolean): Unit[] {
    const from = this.center(b);
    const end = this.lineEnd(b, target);
    const dx = end.x - from.x;
    const dy = end.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return [target];
    const half = (this.towerAttack(b)?.pierce ?? 0) / 2;
    const range = this.towerRange(b);
    const along = (u: Unit) => ((u.x - from.x) * dx + (u.y - from.y) * dy) / length;
    const off = (u: Unit) => Math.abs((u.x - from.x) * dy - (u.y - from.y) * dx) / length;
    const rest = this.side('hero').filter((u) => u !== target && canHit(u) && along(u) > 0 && along(u) <= length && off(u) <= half && this.distanceTo(u, b) <= range);
    return [target, ...rest.sort((p, q) => along(p) - along(q))];
  }

  /** Flyers soar above the rock, so they can always be seen. */
  canSee(from: Point, target: Entity): boolean {
    return this.isFlying(target) || this.hasLineOfSight(from, this.nearestPoint(from, target));
  }

  isDropOff(tile: number): boolean {
    return (
      this.grid.isWalkable(tile, true) &&
      this.grid.neighbors4(tile).some((n) => {
        const b = this.buildingAt(n);
        return !!b && b.built && b.faction === 'keeper' && !!BUILDINGS[b.kind].storage && this.isPowered(b);
      })
    );
  }

  isNearHealer(p: Point): boolean {
    return this.healPower(p) > 0;
  }

  /** Healing speed multiplier at a point: the strongest healer in reach, 0 if none. */
  healPower(p: Point): number {
    return this.buildings
      .filter((b) => b.built && !b.dead && b.faction === 'keeper' && BUILDINGS[b.kind].heals && this.isPowered(b) && this.inHealReach(p, b))
      .reduce((best, b) => Math.max(best, this.levelBonus(b)?.healMul ?? 1), 0);
  }

  /** The Heart heals across the very circle it powers, so the player has one area to keep in mind instead of two. */
  private inHealReach(p: Point, b: Building): boolean {
    if (b.kind === 'heart') return Math.hypot(this.center(b).x - p.x, this.center(b).y - p.y) <= this.healRadius(b);
    return this.distanceTo(p, b) <= this.healRadius(b);
  }

  healRadius(b: Building): number {
    if (b.kind === 'heart') return this.heartPowerRadius();
    return CONFIG.regenRadius + (this.levelBonus(b)?.healRadius ?? 0);
  }

  /** What the farm, quarry or Mine yields; undefined for any other building, and for a Mine with no ore in reach. */
  produce(b: Building): Resource | undefined {
    return BUILDINGS[b.kind].farm ?? (BUILDINGS[b.kind].mine ? b.ore : undefined);
  }

  /** What the farm, quarry or Mine grows into its stock each second while powered; nothing for a Mine that ran out of ore. */
  farmGrowth(b: Building): number {
    const r = this.produce(b);
    if (!r) return 0;
    const mul = this.levelBonus(b)?.harvestMul ?? 1;
    if (BUILDINGS[b.kind].mine) {
      if (this.mineVein(b) !== undefined) return CONFIG.mineGrowth[r]! * mul;
      const lode = r === 'iron' ? Tile.IronLode : Tile.CrystalLode;
      return this.mineTiles(b.x, b.y, b.size).some((i) => this.grid.tiles[i] === lode) ? CONFIG.mineLodeGrowth[r]! * mul : 0;
    }
    const bloom = r === 'fungus' && this.techs.has('fungalBloom') ? 1.5 : 1;
    return CONFIG.farmGrowth[r]! * mul * bloom;
  }

  /** The most the farm, quarry or Mine holds before it stops growing. */
  farmCap(b: Building): number {
    const mul = this.levelBonus(b)?.harvestMul ?? 1;
    return (BUILDINGS[b.kind].mine ? CONFIG.mineStock : CONFIG.farmStock[this.produce(b)!]!) * mul;
  }

  /** The tiles within a Mine's reach of a footprint at x/y. */
  private mineTiles(x: number, y: number, size: number): number[] {
    const r = BUILDINGS.mine.mine!.reach;
    return this.grid.tilesInRect(x - r, y - r, x + size - 1 + r, y + size - 1 + r);
  }

  /** The ore a Mine at x/y would draw: iron if any is in reach, else crystal once the Core reached Era 3, else none. */
  mineOre(x: number, y: number, size: number): Resource | undefined {
    const tiles = this.mineTiles(x, y, size).map((i) => this.grid.tiles[i]);
    if (tiles.some((tile) => tile === Tile.Iron || tile === Tile.IronLode)) return 'iron';
    if (this.era() >= 3 && tiles.some((tile) => tile === Tile.Crystal || tile === Tile.CrystalLode)) return 'crystal';
    return undefined;
  }

  /** The vein tile of its ore nearest the Mine, which it empties first. */
  private mineVein(b: Building): number | undefined {
    const vein = b.ore === 'iron' ? Tile.Iron : Tile.Crystal;
    const c = this.center(b);
    let best: number | undefined;
    let nearest = Infinity;
    for (const i of this.mineTiles(b.x, b.y, b.size)) {
      const d = Math.hypot(this.grid.x(i) - c.x, this.grid.y(i) - c.y);
      if (this.grid.tiles[i] !== vein || d >= nearest) continue;
      best = i;
      nearest = d;
    }
    return best;
  }

  /** A farm, quarry, Mine or Burrow hacked below `CONFIG.producerDamagedShare` of its HP produces nothing until Diglings mend it. */
  producing(b: Building): boolean {
    return b.hp >= b.maxHp * CONFIG.producerDamagedShare;
  }

  /** A Pillager grabs everything the producer has grown; like a thief's loot, it comes back if the Pillager dies. */
  plunder(u: Unit, b: Building): void {
    const r = this.produce(b);
    const take = Math.floor(b.stock ?? 0);
    if (!r || take <= 0) return;
    u.cargo[r] += take;
    b.stock = (b.stock ?? 0) - take;
    this.log(t().log.plundered(unitName(u), t().buildings[b.kind].name, t().resourceAmount(take, r)), 'critical', this.center(b));
  }

  /** Adds what the producer grew; a Mine draws it out of its nearest vein, which turns to plain rock, not open floor, once it gave all it held. */
  private grow(b: Building, dt: number): void {
    const before = b.stock ?? 0;
    const vein = BUILDINGS[b.kind].mine ? this.mineVein(b) : undefined;
    b.stock = Math.min(this.farmCap(b), before + this.farmGrowth(b) * dt);
    if (vein === undefined) return;
    b.drawn = (b.drawn ?? 0) + b.stock - before;
    const holds = b.ore === 'iron' ? CONFIG.digYield.iron : CONFIG.digYield.crystal;
    // The epsilon keeps float noise from leaving a fully drawn tile standing.
    if (b.drawn < holds - 1e-9) return;
    b.drawn -= holds;
    this.grid.setTile(vein, Tile.Rock);
  }

  /** The upgrade steps the building has completed, in order. */
  reachedUpgrades(b: Building): UpgradeDef[] {
    return BUILDINGS[b.kind].upgrades?.slice(0, b.level - 1) ?? [];
  }

  /** The trap's values with its reached upgrade steps. */
  trapStats(b: Building): Trap {
    return Object.assign({}, BUILDINGS[b.kind].trap!, ...this.reachedUpgrades(b).map((u) => u.trap));
  }

  /** Whether the trap lies on a choke point, where it re-arms faster and hits harder. */
  onChokePoint(b: Building): boolean {
    return this.chokePoints().has(this.grid.idx(b.x, b.y));
  }

  /** The upgrade step the building can take next, if any; a specialised tower takes no more. */
  nextUpgrade(b: Building): UpgradeDef | undefined {
    return b.branch >= 0 ? undefined : BUILDINGS[b.kind].upgrades?.[b.level - 1];
  }

  /** The latest upgrade's extras once the building has it. */
  private levelBonus(b: Building): UpgradeDef | undefined {
    return this.reachedUpgrades(b).at(-1);
  }

  /** What the building trains now: its own creatures plus those its upgrades unlocked. */
  trainable(b: Building): UnitKind[] {
    return [...(BUILDINGS[b.kind].trains ?? []), ...this.reachedUpgrades(b).flatMap((u) => u.trains ?? [])];
  }

  /** The living and dead units of one side, in `units` order, without scanning every unit: heroes ask for their enemies every step. */
  side(faction: Faction): readonly Unit[] {
    return this.sideLists()[faction];
  }

  private sideLists(): Sides {
    const s = sideLists.get(this);
    if (s && s.units === this.units && s.length === this.units.length && s.version === this.unitsVersion) return s;
    const units = this.units;
    const fresh = { units, length: units.length, version: this.unitsVersion, keeper: units.filter((u) => u.faction === 'keeper'), hero: units.filter((u) => u.faction === 'hero'), auras: units.filter((u) => !!UNIT_STATS[u.kind].aura) };
    sideLists.set(this, fresh);
    return fresh;
  }

  /** Everything of the other side that can be fought; a trap only once it has given itself away. */
  hostiles(faction: Faction): Entity[] {
    return [
      ...this.side(faction === 'hero' ? 'keeper' : 'hero').filter((u) => !u.dead),
      ...this.buildings.filter((b) => !b.dead && b.faction !== faction && (!BUILDINGS[b.kind].trap || b.revealed)),
    ];
  }

  creatures(): Unit[] {
    return this.units.filter((u) => !u.dead && u.faction === 'keeper' && u.kind !== 'digling');
  }

  heroes(): Unit[] {
    return this.units.filter((u) => !u.dead && u.faction === 'hero');
  }

  diglingCount(): number {
    return [...this.units, ...this.hand].filter((u) => !u.dead && u.kind === 'digling').length;
  }

  era(): number {
    return 1 + ERA_TECHS.filter((t) => this.techs.has(t)).length;
  }

  /** The Core is renamed each time it grows. */
  coreName(): string {
    return t().eras[this.era()];
  }

  popUsed(): number {
    const sheltered = this.buildings.flatMap((b) => b.garrison);
    return [...this.units, ...this.hand, ...sheltered].filter((u) => !u.dead && u.faction === 'keeper').reduce((s, u) => s + UNIT_STATS[u.kind].pop, 0);
  }

  /**
   * The tower's attack as it stands: level 2 hits harder and further; a specialisation, then its mastery, replace only the stats they name, keeping the rest; its rank, its trait, its awakening's wider cone and a socketed relic come on top.
   * Shared between calls: never mutate it. Remembered per tower, because heroes ask for it of every tower every step; techs are only ever
   * added, so their count stands for which ones are researched (and the era), and the grid version covers the terrain the tower borders.
   */
  towerAttack(b: Building): TowerAttack | null {
    const seen = attacks.get(b);
    const rank = this.towerRank(b);
    if (seen && seen.level === b.level && seen.branch === b.branch && seen.relic === b.relic && seen.rank === rank && seen.x === b.x && seen.y === b.y && seen.grid === this.grid.version && seen.techs === this.techs.size) return seen.attack;
    const attack = this.workOutAttack(b);
    attacks.set(b, { level: b.level, branch: b.branch, relic: b.relic, rank, x: b.x, y: b.y, grid: this.grid.version, techs: this.techs.size, attack });
    return attack;
  }

  private workOutAttack(b: Building): TowerAttack | null {
    const def = BUILDINGS[b.kind];
    if (!def.attack) return null;
    const upgraded = b.level < 2 ? def.attack : { ...def.attack, damage: def.attack.damage * CONFIG.upgradeDamageMul, range: def.attack.range + CONFIG.upgradeRange };
    const branch = b.branch >= 0 ? def.branches?.[b.branch] : undefined;
    const mastered = b.level >= 4 ? branch?.mastery?.attack : undefined;
    const researched = this.hardened(b, this.boosted(b, this.researched(b.kind, branch ? { ...upgraded, ...branch.attack, ...mastered } : upgraded)));
    const widened = this.towerAwakening(b)?.cone;
    const attack = { ...researched, damage: researched.damage * (1 + CONFIG.towerRankDamage * this.towerRank(b)) };
    if (attack.cone && widened) attack.cone = Math.max(attack.cone, widened);
    return b.relic ? withRelic(attack, b.relic) : attack;
  }

  /** What the tower's trait adds to its attack; Wet and chains only grow on an attack that already has them. */
  private hardened(b: Building, attack: TowerAttack): TowerAttack {
    const trait = this.towerTrait(b);
    if (!trait) return attack;
    const a = { ...attack, range: attack.range + (trait.range ?? 0) };
    if (a.minRange && trait.minRange !== undefined) a.minRange = Math.min(a.minRange, trait.minRange);
    if (a.wet && trait.wet) a.wet += trait.wet;
    if (a.chain && trait.chain) a.chain += trait.chain;
    if (a.digest && trait.digest) a.digest *= 1 + trait.digest;
    return a;
  }

  /** The tower's trait once it has reached `CONFIG.traitRank`, otherwise none. */
  towerTrait(b: Building): TowerTrait | undefined {
    return this.towerRank(b) >= CONFIG.traitRank ? BUILDINGS[b.kind].trait : undefined;
  }

  /** The tower's awakening once it has reached `CONFIG.awakeningRank`, otherwise none. */
  towerAwakening(b: Building): TowerAwakening | undefined {
    return this.towerRank(b) >= CONFIG.awakeningRank ? BUILDINGS[b.kind].awakening : undefined;
  }

  /** What the terrain next to the tower adds to its attack. */
  private boosted(b: Building, attack: TowerAttack): TowerAttack {
    const boost = BUILDINGS[b.kind].terrainBoost;
    if (!boost || !this.borders(b.x, b.y, b.size, boost.near)) return attack;
    const a = { ...attack };
    if (a.splash) a.splash += boost.splash;
    if (a.poison) a.poison += boost.poison;
    return a;
  }

  /** What your research adds to a tower's attack. */
  private researched(kind: BuildingKind, attack: TowerAttack): TowerAttack {
    const has = (tech: TechId) => this.techs.has(tech);
    const a = { ...attack };
    if (a.magic) {
      if (has('focus')) a.range += TECH_EFFECTS.focus.range;
      if (has('soulHarvest')) a.reap = true;
    } else {
      if (has('heavyShells') && a.splash) a.splash += TECH_EFFECTS.heavyShells.splash;
      if (has('skyBarbs')) a.flyerMul = (a.flyerMul ?? 1) * TECH_EFFECTS.skyBarbs.flyerMul;
    }
    if (has('lingeringHex') && a.mark) a.mark *= TECH_EFFECTS.lingeringHex.durationMul;
    if (has('venomBolts') && kind === 'bonetower') a.poison = (a.poison ?? 0) + TECH_EFFECTS.venomBolts.poison;
    if (has('stormRods') && (kind === 'hextower' || kind === 'prism')) a.stun = Math.max(a.stun ?? 0, TECH_EFFECTS.stormRods.stun);
    if (has('conductors') && a.stun) a.chain = (a.chain ?? 0) + TECH_EFFECTS.conductors.jumps;
    if (a.root) a.root = this.rootTime(a.root);
    return a;
  }

  /**
   * The crew only lends its strength to the tower's main target; splash, chains and extra volleys carry the tower's own damage.
   * Given a target, armor and ward soak the tower's damage by its own type and each creature's share as that creature's own hits, so manning a tower does not bypass them.
   * A wounded tower hits softer (`CONFIG.woundedDamageMin`), and a hero held by another tower's control status takes the combo bonus.
   */
  towerDamage(b: Building, primary = true, target?: Entity): number {
    const attack = this.towerAttack(b);
    const magic = this.towerShotMagic(b, primary);
    const wounded = CONFIG.woundedDamageMin + (1 - CONFIG.woundedDamageMin) * (b.built && b.maxHp > 0 ? b.hp / b.maxHp : 1);
    const hero = target && !isBuilding(target) ? target : undefined;
    const surging = b.surge ? (this.spellTwist('surge').pierce ?? 0) : 0;
    const ignoredArmor = (b.relic === 'piercer' ? RELICS.piercer.armor : 0) + (this.techs.has('serratedBolts') ? TECH_EFFECTS.serratedBolts.armor : 0) + surging;
    const pierce = hero && !magic ? Math.min(ignoredArmor, this.armorOf(hero)) : 0;
    const unweave = (this.techs.has('unweaving') ? TECH_EFFECTS.unweaving.ward : 0) + (this.towerTrait(b)?.ward ?? 0);
    const soak = (raw: number, magic?: boolean, ignored = 0, ward = 0) => (target ? this.mitigate(target, raw * wounded + ignored, !!magic, ward) : raw * wounded);
    const vsFlyer = target && this.isFlying(target) ? (attack?.flyerMul ?? 1) : 1;
    const inferno = hero && !magic && this.techs.has('inferno') && hasStatus(hero, 'fire') ? TECH_EFFECTS.inferno.damageMul : 1;
    const wet = hero && attack?.wetMul && hasStatus(hero, 'wet') ? attack.wetMul : 1;
    const combo = hero && this.comboed(hero, b) ? 1 + CONFIG.comboBonus : 1;
    const base = soak((attack?.damage ?? 0) * vsFlyer * (b.garrison.length > 0 ? 1 : this.unmannedMul()), magic, pierce, unweave) * inferno * wet * combo;
    const perSecond = b.garrison.reduce((s, u) => s + soak(this.damageOf(u), UNIT_STATS[u.kind].magic) / UNIT_STATS[u.kind].cooldown, 0);
    const share = CONFIG.garrisonDamageShare + (this.techs.has('drilledCrews') ? TECH_EFFECTS.drilledCrews.share : 0);
    const crew = primary ? perSecond * this.towerCooldown(b) * share : 0;
    const spread = hero && attack && (attack.splash || attack.chain || attack.pierce || attack.cone || attack.aura) ? 1 - (UNIT_STATS[hero.kind].skirmish ?? 0) : 1;
    return (base + crew) * spread;
  }

  /** Brings a burrowed hero up into the open. */
  surface(u: Unit): void {
    if (!u.burrowed) return;
    u.burrowed = false;
    this.effect({ type: 'surfaced', unit: u.id, x: u.x, y: u.y });
  }

  /** What an empty tower fires at: full strength until crews are needed (`CONFIG.crewNeededFromEra`). */
  unmannedMul(): number {
    return this.era() >= CONFIG.crewNeededFromEra ? CONFIG.unmannedDamageMul : 1;
  }

  /** Whether wave `n` has been sent, unlocking what waits for it. A game without waves has everything. */
  waveSent(n: number): boolean {
    return !this.waves || this.waves.sent >= n;
  }

  /** Uses the tower's command from the HUD, aimed at `tile` if it needs aiming. */
  towerCommand(id: number, tile = -1): boolean {
    const b = this.building(id);
    return !!b && useCommand(this, b, tile >= 0 ? { x: this.grid.x(tile), y: this.grid.y(tile) } : undefined);
  }

  /** Switches the tower's command between used by hand and left to the tower. */
  toggleCommandAuto(id: number): void {
    const b = this.building(id);
    if (b) b.commandManual = !b.commandManual;
  }

  /** Whether a Disruptor stands close enough to keep the tower from firing. */
  jammed(b: Building): boolean {
    return this.units.some((h) => !h.dead && h.faction === 'hero' && !!UNIT_STATS[h.kind].jam && this.distanceTo(h, b) <= UNIT_STATS[h.kind].jam!);
  }

  /** Whether the attacker's damage can hurt the hero at all: physical hits pass through the ethereal and magic does nothing to the spellproof, unless fire or poison comes with it. */
  private canHurt(attacker: Unit | Building, target: Unit): boolean {
    const stats = UNIT_STATS[target.kind];
    if (!stats.ethereal && !stats.spellproof) return true;
    const attack = isBuilding(attacker) ? this.towerAttack(attacker) : null;
    if (attack && (attack.damage <= 0 || attack.ignite || attack.poison || attack.swallow)) return true;
    const magic = isBuilding(attacker) ? this.towerShotMagic(attacker) : !!UNIT_STATS[attacker.kind].magic;
    return magic ? !stats.spellproof : !stats.ethereal;
  }

  /** Whether the hero is held by a control status that a tower or trap other than `b` put on it. */
  comboed(hero: Unit, b: Building): boolean {
    return CONFIG.comboStatuses.some((kind) => {
      const s = hero.statuses[kind];
      return !!s && s.time > 0 && s.source !== undefined && s.source !== b.id;
    });
  }

  /** A Warlock in the crew turns the tower's main shot magic; splash, chains and extra volleys keep the tower's own kind. */
  towerShotMagic(b: Building, primary = true): boolean {
    return !!this.towerAttack(b)?.magic || (primary && b.garrison.some((u) => u.kind === 'warlock'));
  }

  towerRange(b: Building): number {
    return (this.towerAttack(b)?.range ?? 0) + this.crewPerk(b, 'range') + this.shrineBonus(b).reach;
  }

  /** Seconds between the tower's shots, shortened by Shades in the crew, the best Ember Shrine haste around it, an Ember Surge and a Frenzy spun up. */
  towerCooldown(b: Building): number {
    const frenzy = this.towerAwakening(b)?.frenzy;
    const spun = frenzy ? Math.max(1 / frenzy.max, 1 - frenzy.step * (b.frenzy ?? 0)) : 1;
    const surge = b.surge ? this.spellStat('surge', 'power') : 0;
    const command = TOWER_COMMANDS[b.kind];
    const quick = b.quickened && (command === 'volley' || command === 'breath') ? COMMAND[command].haste : 0;
    return ((this.towerAttack(b)?.cooldown ?? 0) * spun) / (1 + this.crewPerk(b, 'haste') + this.shrineBonus(b).haste + surge + quick);
  }

  /** The Shrine's blessing as it stands: a specialisation, then its mastery, replace the stats they name. */
  shrineAura(b: Pick<Building, 'kind' | 'branch' | 'level'>): Shrine | null {
    const def = BUILDINGS[b.kind];
    if (!def.shrine) return null;
    const branch = b.branch >= 0 ? def.branches?.[b.branch] : undefined;
    const aura = branch ? { ...def.shrine, ...branch.shrine, ...(b.level >= 4 ? branch.mastery?.shrine : undefined) } : def.shrine;
    return this.techs.has('resonance') ? { ...aura, range: aura.range + TECH_EFFECTS.resonance.range } : aura;
  }

  /** What every working Ember Shrine of yours whose range reaches the point lends. */
  private shrinesReaching(p: Point): Shrine[] {
    return this.buildings
      .filter((s) => BUILDINGS[s.kind].shrine && s.faction === 'keeper' && s.built && !s.dead && this.isPowered(s))
      .map((s) => ({ s, aura: this.shrineAura(s)! }))
      .filter(({ s, aura }) => this.distanceTo(p, s) <= aura.range)
      .map(({ aura }) => aura);
  }

  /** The best haste and reach any Shrine lends this tower of yours; several Shrines never add up. */
  shrineBonus(b: Building): { haste: number; reach: number } {
    if (b.faction !== 'keeper' || !BUILDINGS[b.kind].attack) return { haste: 0, reach: 0 };
    const auras = this.shrinesReaching(this.center(b));
    return { haste: Math.max(0, ...auras.map((a) => a.haste)), reach: Math.max(0, ...auras.map((a) => a.reach)) };
  }

  /** Gold per soul for a hero killed here: the best Shrine of Plunder reaching the spot. */
  plunderAt(p: Point): number {
    return Math.max(0, ...this.shrinesReaching(p).map((a) => a.plunder));
  }

  /** 0 to 3: how far a creature has risen from the kills of the towers it manned. */
  crewRank(u: Unit): number {
    const rank = CONFIG.crewRankXp.filter((xp) => (u.xp ?? 0) >= xp).length;
    return this.techs.has('veterans') ? Math.max(TECH_EFFECTS.veterans.rank, rank) : rank;
  }

  /** What the crew lends the tower of one perk: each creature's share by its rank, all of it cut down when kinds are mixed. */
  crewPerk(b: Building, perk: keyof CrewPerk): number {
    const mixed = new Set(b.garrison.map((u) => u.kind)).size > 1 ? CONFIG.mixedCrewMul : 1;
    const bonded = this.techs.has('bondedCrews') ? TECH_EFFECTS.bondedCrews.perkMul : 1;
    return mixed * bonded * b.garrison.reduce((s, u) => s + (CONFIG.crewPerks[u.kind]?.[perk] ?? 0) * CONFIG.crewRankMul[this.crewRank(u)], 0);
  }

  /** Damage multiplier on the main shot about to be fired: heavy on every `fiendEvery`th shot. */
  heavyShotMul(b: Building): number {
    return ((b.shots ?? 0) % CONFIG.fiendEvery === 0 ? 1 + this.crewPerk(b, 'heavy') : 1) * (b.overcharge ? COMMAND.overcharge.mul : 1);
  }

  /** Every creature inside shares in the tower's kills. */
  creditKills(b: Building, kills: number): void {
    if (kills <= 0 || b.garrison.length === 0) return;
    for (const u of b.garrison) u.xp = (u.xp ?? 0) + kills;
    this.refreshMaxHp(b);
  }

  /** 0 to 5, Raw to Ancient: how far the tower has risen on its own XP, at most one rank above the Core's era. */
  towerRank(b: Building): number {
    return Math.min(this.towerRankCap(), CONFIG.towerRankXp.filter((xp) => (b.xp ?? 0) >= xp).length);
  }

  /** The highest rank a tower can hold in the Core's current era. */
  towerRankCap(): number {
    return Math.min(this.era() + 1, CONFIG.towerRankXp.length);
  }

  /** Adds tower XP, half as much again with Battle Lore and more during an Ember Surge; only towers that attack earn it. */
  gainTowerXp(b: Building, xp: number): void {
    if (!BUILDINGS[b.kind].attack) return;
    const rank = this.towerRank(b);
    const surge = b.surge ? CONFIG.surgeXpMul : 1;
    b.xp = (b.xp ?? 0) + xp * surge * (this.techs.has('battleLore') ? TECH_EFFECTS.battleLore.xpMul : 1);
    this.rankChanged(b, rank);
  }

  /** A tower whose rank moved since `before` takes its new max HP, and announces a rise. */
  private rankChanged(b: Building, before: number): void {
    const rank = this.towerRank(b);
    if (rank === before) return;
    this.refreshMaxHp(b);
    if (rank > before) this.log(t().log.towerRankUp(t().buildings[b.kind].name, t().towerRanks[rank]), 'info', this.center(b));
  }

  /** The tower named on the status as the one that put it on, while it still stands. */
  private sourceOf(s: UnitStatus | undefined): Building | undefined {
    return s?.source === undefined ? undefined : this.building(s.source);
  }

  /** Names the tower as the one that put the status on the hero, if the status took hold. */
  claim(u: Unit, kind: StatusKind, source: number | undefined): void {
    const s = u.statuses[kind];
    if (source !== undefined && s && s.time > 0) s.source = source;
  }

  /** Rescales max HP to the crew's HP perk and the tower's rank, keeping the share of HP left, so swapping crews never heals or wounds the tower. */
  private refreshMaxHp(b: Building): void {
    const rank = this.towerRank(b);
    const ranked = 1 + CONFIG.towerRankHp * CONFIG.towerRankHpAt.filter((r) => rank >= r).length;
    const max = BUILDINGS[b.kind].hp * CONFIG.upgradeHpMul ** this.reachedUpgrades(b).length * (1 + this.crewPerk(b, 'hp')) * ranked;
    b.hp *= max / b.maxHp;
    b.maxHp = max;
  }

  /** Heroes in the bellies of your Bog Maws: off the map, yet alive and still part of their wave. */
  swallowed(): Unit[] {
    return this.buildings.flatMap((b) => b.belly ?? []);
  }

  /** The Bog Maw swallows the hero whole: it drops its Core shard where it stood, and a thief's loot goes back into your stores. */
  swallow(b: Building, u: Unit): void {
    this.recover(u);
    this.units.splice(this.units.indexOf(u), 1);
    this.unitsVersion++;
    u.swallowed = 0;
    u.path = [];
    u.jam = undefined;
    (b.belly ??= []).push(u);
    this.effect({ type: 'swallow', building: b.id, x: u.x, y: u.y });
  }

  /** Lets the hero out at the Maw's edge, on the side it was swallowed from, with the HP it has left. */
  disgorge(b: Building, u: Unit): void {
    b.belly!.splice(b.belly!.indexOf(u), 1);
    const near = (i: number) => Math.hypot(this.grid.x(i) - u.x, this.grid.y(i) - u.y);
    const tile = this.tilesAround(b).sort((p, q) => near(p) - near(q))[0] ?? this.nearestWalkable(this.grid.idx(b.x, b.y));
    u.x = this.grid.x(tile);
    u.y = this.grid.y(tile);
    u.swallowed = undefined;
    u.path = [];
    u.thinkTimer = 0;
    this.units.push(u);
    this.unitsVersion++;
    this.effect({ type: 'spit', building: b.id, x: u.x, y: u.y });
  }

  /** A Shade leaps out of its tower beside the hero it chases. */
  sortie(b: Building, u: Unit, prey: Unit): void {
    b.garrison.splice(b.garrison.indexOf(u), 1);
    const near = (i: number) => Math.hypot(this.grid.x(i) - prey.x, this.grid.y(i) - prey.y);
    const tile = this.tilesAround(b).sort((p, q) => near(p) - near(q))[0] ?? this.nearestWalkable(this.grid.idx(b.x, b.y));
    u.x = this.grid.x(tile);
    u.y = this.grid.y(tile);
    u.path = [];
    u.activity = 'fight';
    u.attackTarget = prey.id;
    u.sortie = b.id;
    u.thinkTimer = 0;
    this.units.push(u);
    this.unitsVersion++;
    this.refreshMaxHp(b);
  }

  /**
   * Whether the relic would do anything for the tower as it stands. Auras without damage, like the Gloom Totem's, waste ember, quicksilver and piercer while hawkeye and frost still widen and deepen the pall;
   * piercer is also wasted on magic, skyhook on towers that already hit flyers, and frost on towers that already slow at least as hard and as long.
   */
  relicFits(b: Building, relic: RelicKind): boolean {
    const a = this.towerAttack(b);
    if (!a) return false;
    if (a.swallow) return relic === 'hawkeye' || relic === 'quicksilver';
    if (relic === 'skyhook') return !a.air;
    if (relic === 'frost') return (a.slow ?? 0) < RELICS.frost.slow || (a.slowMul ?? 1) > RELICS.frost.slowMul;
    const harmless = !!a.aura && !a.damage;
    if (relic === 'piercer') return !harmless && !a.magic;
    return relic === 'hawkeye' || !harmless;
  }

  /** Sets a relic from the inventory into a built tower of yours for good; each tower takes only one. */
  socketRelic(buildingId: number, relic: RelicKind): boolean {
    const b = this.building(buildingId);
    const k = this.relics.indexOf(relic);
    if (!b || b.dead || !b.built || b.faction !== 'keeper' || b.relic || k < 0 || !this.relicFits(b, relic)) return false;
    this.relics.splice(k, 1);
    b.relic = relic;
    this.log(t().log.relicSocketed(t().relics[relic].name, t().buildings[b.kind].name));
    return true;
  }

  /** A Digling beside the Ember Core hands in the relic it carries. */
  storeRelic(u: Unit): boolean {
    if (!u.relic || !this.grid.neighbors4(this.tileOf(u)).some((n) => this.grid.occupant[n] === this.heart.id)) return false;
    this.relics.push(u.relic);
    this.log(t().log.relicFetched(t().relics[u.relic].name, this.coreName()), 'critical', this.center(this.heart));
    u.relic = undefined;
    return true;
  }

  canUpgrade(b: Building): boolean {
    const up = this.nextUpgrade(b);
    return !!up && b.faction === 'keeper' && b.built && !b.dead && this.isPowered(b) && !b.levelUp && this.era() >= up.era;
  }

  canBranch(b: Building, branch: number): boolean {
    const choice = BUILDINGS[b.kind].branches?.[branch];
    return !!choice && b.faction === 'keeper' && b.built && !b.dead && this.isPowered(b) && b.level === 2 && !b.levelUp && this.era() >= choice.era;
  }

  /** The mastery a specialised tower can take next, if its kind has one and it has not taken it yet. */
  nextMastery(b: Building): Mastery | undefined {
    return b.level === 3 && b.branch >= 0 ? BUILDINGS[b.kind].branches?.[b.branch].mastery : undefined;
  }

  /** Mastering needs the tree's Mastery research on top of the mastery's era. */
  canMaster(b: Building): boolean {
    const mastery = this.nextMastery(b);
    const tech = BUILDINGS[b.kind].masteredBy;
    return !!mastery && !!tech && this.techs.has(tech) && b.faction === 'keeper' && b.built && !b.dead && this.isPowered(b) && !b.levelUp && this.era() >= mastery.era;
  }

  popCap(): number {
    const pop = this.ownBuilt().reduce((s, b) => s + (BUILDINGS[b.kind].pop ?? 0) + this.reachedUpgrades(b).reduce((p, u) => p + (u.pop ?? 0), 0), 0);
    return Math.min(CONFIG.maxPop, pop);
  }

  private ownBuilt(): Building[] {
    return this.buildings.filter((b) => b.built && !b.dead && b.faction === 'keeper' && this.isPowered(b));
  }

  /**
   * The tiles raiders will walk and tunnel through from the portal to the Core, recomputed whenever the map changes.
   * Raids follow this route (fights and power lines aside), so the player can plan defences along it.
   */
  raidRoute(): number[] {
    if (this.routeVersion !== this.grid.version) {
      this.routeVersion = this.grid.version;
      const start = this.portal ? this.grid.idx(this.portal.x + Math.floor(this.portal.size / 2), this.portal.y + Math.floor(this.portal.size / 2)) : undefined;
      this.route =
        start === undefined || this.heart.dead
          ? []
          : (findPath(this.grid, start, (i) => this.distanceTo({ x: this.grid.x(i), y: this.grid.y(i) }, this.heart) <= CONFIG.breachReach, raidCost(this)) ?? []);
    }
    return this.route;
  }

  /** Open tiles of the raid route where the way is at most `CONFIG.chokeWidth` tiles across: heroes jam there, so splash and traps hit more of them. */
  chokePoints(): Set<number> {
    const route = this.raidRoute();
    if (this.chokeRoute === route) return this.chokes;
    const grid = this.grid;
    const across = (i: number, dx: number, dy: number) => {
      let width = 1;
      for (const s of [1, -1]) {
        for (let x = grid.x(i) + dx * s, y = grid.y(i) + dy * s; width <= CONFIG.chokeWidth && grid.inBounds(x, y) && grid.isWalkable(grid.idx(x, y)); x += dx * s, y += dy * s) width++;
      }
      return width;
    };
    this.chokeRoute = route;
    this.chokes = new Set(
      route.filter((i, k) => {
        if (!grid.isWalkable(i)) return false;
        const prev = route[Math.max(0, k - 1)];
        const next = route[Math.min(route.length - 1, k + 1)];
        const alongX = grid.x(prev) !== grid.x(next);
        const alongY = grid.y(prev) !== grid.y(next);
        const width = Math.min(alongX ? across(i, 0, 1) : Infinity, alongY ? across(i, 1, 0) : Infinity);
        return width <= CONFIG.chokeWidth;
      }),
    );
    return this.chokes;
  }

  // ---- power grid ----

  heartPowerRadius(): number {
    return CONFIG.heartPowerRadius + CONFIG.heartPowerPerEra * (this.era() - 1);
  }

  /** Hero buildings and the Heart always work; everything else of the keeper needs power. */
  isPowered(b: Building): boolean {
    return b.faction !== 'keeper' || b.kind === 'heart' || this.powered.has(b.id);
  }

  /** The Heart and finished relays: the nodes power lines run between. */
  private powerNodes(exclude?: Building): Building[] {
    return this.buildings.filter((b) => b !== exclude && !b.dead && b.faction === 'keeper' && (b.kind === 'heart' || (b.built && !!BUILDINGS[b.kind].relay)));
  }

  /** How far from a node's centre it hands out power. */
  /** Tiles within reach of a powered node, recomputed only when the grid's sources change. */
  powerArea(): Uint8Array {
    if (this.areaVersion !== this.powerVersion) {
      this.areaVersion = this.powerVersion;
      this.area = new Uint8Array(this.grid.size);
      const sources = this.connectedNodes().map((n) => ({ c: this.center(n), r: this.supplyRadius(n) }));
      for (let i = 0; i < this.grid.size; i++) {
        const x = this.grid.x(i);
        const y = this.grid.y(i);
        if (sources.some((s) => Math.hypot(s.c.x - x, s.c.y - y) <= s.r)) this.area[i] = 1;
      }
    }
    return this.area;
  }

  /** Open floor inside the power grid's reach: your territory, where you build and drop creatures. */
  isBuildable(i: number): boolean {
    return this.grid.isGround(i) && this.powerArea()[i] === 1;
  }

  supplyRadius(node: Building): number {
    return node.kind === 'heart' ? this.heartPowerRadius() : (BUILDINGS[node.kind].relay?.supply ?? 0);
  }

  /** Relays link from their centre to the edge of the Heart, or to another relay's centre. */
  private linkDistance(p: Point, node: Building): number {
    return node.kind === 'heart' ? this.distanceTo(p, node) : Math.hypot(this.center(node).x - p.x, this.center(node).y - p.y);
  }

  /** Nodes that currently get power from the Heart through unbroken lines. */
  connectedNodes(exclude?: Building): Building[] {
    const nodes = this.powerNodes(exclude);
    const live = new Set([this.heart.id]);
    for (let changed = true; changed; ) {
      changed = false;
      for (const l of this.links) {
        if (l.hp <= 0 || live.has(l.a) === live.has(l.b)) continue;
        const next = live.has(l.a) ? l.b : l.a;
        if (exclude && next === exclude.id) continue;
        live.add(next);
        changed = true;
      }
    }
    return nodes.filter((n) => live.has(n.id));
  }

  /** Whether a building centred here would get power, optionally ignoring one building (the one being moved). */
  suppliedAt(p: Point, exclude?: Building): boolean {
    return this.connectedNodes(exclude).some((n) => Math.hypot(this.center(n).x - p.x, this.center(n).y - p.y) <= this.supplyRadius(n));
  }

  /** Whether a relay centred here could link into the powered grid. */
  canLinkAt(p: Point, exclude?: Building): boolean {
    return this.connectedNodes(exclude).some((n) => this.linkDistance(p, n) <= BUILDINGS.relay.relay!.link);
  }

  linkEnds(l: PowerLink): [Point, Point] | null {
    const a = this.building(l.a);
    const b = this.building(l.b);
    return a && b ? [this.center(a), this.center(b)] : null;
  }

  /** An unbroken line passing within `range` of the point, in sight of it, for heroes to hack at. */
  linkInReach(p: Point, range: number): PowerLink | null {
    for (const l of this.links) {
      const ends = l.hp > 0 ? this.linkEnds(l) : null;
      if (!ends) continue;
      const near = nearestOnSegment(p, ends[0], ends[1]);
      if (Math.hypot(near.x - p.x, near.y - p.y) <= range && this.hasLineOfSight(p, near)) return l;
    }
    return null;
  }

  damageLink(l: PowerLink, amount: number): void {
    if (l.hp <= 0) return;
    l.hp = Math.max(0, l.hp - amount);
    if (l.hp === 0) {
      const ends = this.linkEnds(l);
      this.log(t().log.lineCut, 'critical', ends ? { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2 } : undefined);
      this.refreshPower();
    }
  }

  repairLink(l: PowerLink, amount: number): void {
    const wasBroken = l.hp <= 0;
    l.hp = Math.min(l.maxHp, l.hp + amount);
    if (wasBroken && l.hp > 0) this.refreshPower();
  }

  /** Re-links every pair of nodes in range (keeping the damage of existing lines) and works out which buildings get power. */
  refreshPower(): void {
    const nodes = this.powerNodes();
    const range = BUILDINGS.relay.relay!.link;
    const lines: PowerLink[] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const [relay, other] = nodes[i].kind === 'heart' ? [nodes[j], nodes[i]] : [nodes[i], nodes[j]];
        if (this.linkDistance(this.center(relay), other) > range) continue;
        const a = Math.min(relay.id, other.id);
        const b = Math.max(relay.id, other.id);
        lines.push(this.links.find((l) => l.a === a && l.b === b) ?? { id: this.nextId++, a, b, hp: CONFIG.linkHp, maxHp: CONFIG.linkHp });
      }
    }
    this.links.splice(0, this.links.length, ...lines);

    const sources = this.connectedNodes();
    const key = sources.map((n) => `${n.id}:${this.supplyRadius(n)}`).join();
    if (key !== this.powerKey) {
      this.powerKey = key;
      this.powerVersion++;
    }
    const before = this.powered;
    this.powered = new Set(sources.map((n) => n.id));
    for (const b of this.buildings) {
      if (b.dead || b.faction !== 'keeper' || b.kind === 'heart') continue;
      const c = this.center(b);
      if (sources.some((n) => Math.hypot(this.center(n).x - c.x, this.center(n).y - c.y) <= this.supplyRadius(n))) this.powered.add(b.id);
      else if (b.built && before.has(b.id)) this.log(t().log.lostPower(t().buildings[b.kind].name), 'critical', c);
    }
  }

  workMul(): number {
    return this.techs.has('tireless') ? 1.25 : 1;
  }

  carryCap(r: Resource): number {
    return CONFIG.carry[r] * (this.techs.has('ladenPacks') ? 2 : this.techs.has('bigPacks') ? 1.5 : 1);
  }

  farmYield(r: Resource): number {
    return r === 'stone' ? CONFIG.quarryYield : r === 'fungus' ? CONFIG.farmYield : CONFIG.mineYield;
  }

  /** Gold per second from finished, powered Burrows. */
  goldIncome(): number {
    return this.buildings.filter((b) => b.kind === 'burrow' && b.built && !b.dead && this.isPowered(b) && this.producing(b)).reduce((s, b) => s + this.burrowGold(b), 0);
  }

  /** Gold per second the Burrow earns while powered. */
  burrowGold(b: Building): number {
    return CONFIG.burrowGold * (this.levelBonus(b)?.goldMul ?? 1);
  }

  damageOf(u: Unit): number {
    if (u.raised) return u.raised.damage;
    const base = UNIT_STATS[u.kind].damage;
    if (base <= 0) return 0;
    if (u.faction === 'hero') return base + Math.floor(this.time * CONFIG.heroDamageGrowth * DIFFICULTY[this.level()].heroDamage);
    const fed = this.hungry && u.kind !== 'digling' ? CONFIG.hungryDamageMul : 1;
    return (base + (this.techs.has('claws1') ? 3 : 0) + (this.techs.has('claws2') ? 3 : 0)) * fed;
  }

  /** Fungus all your fighters eat per second, wherever they are: walking, in a tower or in the hand. */
  upkeep(): number {
    const sheltered = this.buildings.flatMap((b) => b.garrison);
    const fighters = [...this.units, ...this.hand, ...sheltered].filter((u) => !u.dead && u.faction === 'keeper' && u.kind !== 'digling');
    return fighters.reduce((s, u) => s + UNIT_STATS[u.kind].pop, 0) * CONFIG.fighterUpkeep;
  }

  armorOf(u: Unit): number {
    const base = UNIT_STATS[u.kind].armor;
    if (u.faction === 'hero') return this.heroArmor(u) - this.armorLost(u);
    if (u.kind === 'digling') return base;
    return base + (this.techs.has('hide1') ? 1 : 0) + (this.techs.has('hide2') ? 2 : 0);
  }

  /** Armour Acid has eaten off the hero, never more than it had. */
  armorLost(u: Unit): number {
    return Math.min(statusStrength(u, 'acid'), this.heroArmor(u));
  }

  private heroArmor(u: Unit): number {
    return UNIT_STATS[u.kind].armor + (u.modifiers?.includes('armored') ? CONFIG.armoredArmor : 0) + statusStrength(u, 'bulwark') + this.aura(u, 'armor');
  }

  /** The best of `stat` the auras of the heroes around lend this hero, 0 if none reaches it. */
  aura(u: Unit, stat: 'guard' | 'speed' | 'armor'): number {
    if (u.faction !== 'hero') return 0;
    let best = 0;
    for (const o of this.sideLists().auras) {
      const a = UNIT_STATS[o.kind].aura;
      if (a?.[stat] && !o.dead && o.faction === u.faction && Math.hypot(o.x - u.x, o.y - u.y) <= a.radius) best = Math.max(best, a[stat]);
    }
    return best;
  }

  wardOf(u: Unit): number {
    const base = UNIT_STATS[u.kind].ward ?? 0;
    return u.modifiers?.includes('warded') ? Math.max(base, CONFIG.wardedWard) : base;
  }

  canAfford(cost: Cost): boolean {
    return RESOURCES.every((r) => this.resources[r] >= (cost[r] ?? 0));
  }

  /** The era advance still to be researched, in order, or undefined once the Core is fully grown. */
  nextEra(): TechId | undefined {
    return ERA_TECHS.find((t) => !this.techs.has(t));
  }

  /** Your Dark Archive, standing, being built or in ruins; there is never more than one. */
  archive(): Building | undefined {
    return this.buildings.find((b) => b.kind === 'archive' && b.faction === 'keeper' && !b.dead);
  }

  /** The level of your standing Archive, which opens research up to era `level + 1`; 0 without one. */
  archiveLevel(): number {
    const b = this.archive();
    return b?.built ? b.level : 0;
  }

  canResearch(tech: TechId): boolean {
    const def = TECHS[tech];
    const queued = this.buildings.some((b) => [...b.queue, b.levelUp].some((q) => q?.type === 'tech' && q.tech === tech));
    const opened = ERA_TECHS.includes(tech) || def.era - 1 <= this.archiveLevel();
    return !this.techs.has(tech) && !queued && this.era() >= def.era && opened && (!def.requires || this.techs.has(def.requires)) && (!def.line || this.hasTowerLine(def.line));
  }

  /** Whether a built tower of yours deals hits of this line. */
  hasTowerLine(line: TowerLine): boolean {
    return this.ownBuilt().some((b) => !!BUILDINGS[b.kind].attack && attackHasLine(this.towerAttack(b)!, line));
  }

  /** Seconds a new poison stack lasts. */
  poisonDuration(): number {
    return CONFIG.poisonDuration * (this.techs.has('lingeringHex') ? TECH_EFFECTS.lingeringHex.durationMul : 1);
  }

  /** Adds poison stacks to the unit, each restarting the poison's time. */
  poison(u: Unit, stacks: number): void {
    const cap = this.techs.has('virulence') ? TECH_EFFECTS.virulence.maxStacks : undefined;
    for (let k = 0; k < stacks; k++) applyStatus(u, 'poison', this.poisonDuration(), 1, false, cap);
  }

  /** Puts Acid on the unit, up to the cap your research allows. */
  corrode(u: Unit, acid: number): void {
    applyStatus(u, 'acid', Infinity, acid, false, this.techs.has('deepRot') ? TECH_EFFECTS.deepRot.cap : undefined);
  }

  /** Seconds a fire lasts. */
  burnTime(): number {
    return (this.techs.has('pitch') ? TECH_EFFECTS.pitch.burnTime : CONFIG.burnTime) * (this.techs.has('lingeringHex') ? TECH_EFFECTS.lingeringHex.durationMul : 1);
  }

  /** Seconds a root of `seconds` lasts once your research has its say. */
  rootTime(seconds: number): number {
    return seconds + (this.techs.has('quicksand') ? TECH_EFFECTS.quicksand.root : 0);
  }

  /** How many times longer heroes take to tunnel through fortified earth. */
  fortifiedDigMul(): number {
    return this.techs.has('bedrock') ? TECH_EFFECTS.bedrock.fortifiedDigMul : CONFIG.fortifiedDigMul;
  }

  /** Queued Diglings count as owned, so queueing many at once doesn't lock in the low price. */
  unitCost(kind: UnitKind): Cost {
    if (kind !== 'digling') return UNIT_STATS[kind].cost;
    const queued = this.buildings.flatMap((b) => b.queue).filter((q) => q.type === 'unit' && q.unit === 'digling').length;
    return { fungus: CONFIG.diglingBaseCost + CONFIG.diglingCostStep * (this.diglingCount() + queued) };
  }

  /** Every Burrow you have, built or not, makes the next cost `CONFIG.burrowCostStep` more stone, so gold income cannot be stacked without limit. */
  buildingCost(kind: BuildingKind): Cost {
    const cost = BUILDINGS[kind].cost;
    if (kind !== 'burrow') return cost;
    const owned = this.buildings.filter((b) => b.kind === 'burrow' && !b.dead).length;
    return { ...cost, stone: (cost.stone ?? 0) + CONFIG.burrowCostStep * owned };
  }

  canTrain(kind: UnitKind): boolean {
    return this.era() >= (UNIT_ERA[kind] ?? 1);
  }

  /** Why the building cannot go there, or null if it can. A building being moved may overlap its own spot and costs its move cost instead. */
  placementProblem(kind: BuildingKind, x: number, y: number, moving?: Building): string | null {
    const def = BUILDINGS[kind];
    if (def.faction !== 'keeper' || kind === 'heart') return t().problems.cannotBuild;
    if (!moving && def.era > this.era()) return t().problems.requiresEra(t().eras[def.era]);
    if (!moving && def.unlockWave && !this.waveSent(def.unlockWave)) return t().problems.unlocksWithWave(def.unlockWave);
    if (!moving && def.requires && !this.techs.has(def.requires)) return t().problems.requiresResearch(t().techs[def.requires].name);
    if (!moving && def.unique && this.buildings.some((b) => b.kind === kind && b.faction === 'keeper' && !b.dead)) return t().problems.onlyOne(t().buildings[kind].name);
    for (let dy = 0; dy < def.size; dy++) {
      for (let dx = 0; dx < def.size; dx++) {
        if (!this.grid.inBounds(x + dx, y + dy)) return t().problems.needsFloor;
        const i = this.grid.idx(x + dx, y + dy);
        const taken = this.grid.occupant[i] >= 0 && this.grid.occupant[i] !== moving?.id;
        const fits = def.on !== undefined ? this.grid.tiles[i] === def.on : this.grid.isGround(i);
        if (!fits || taken) return def.on !== undefined ? t().problems.on[def.on]! : t().problems.needsFloor;
        if (!def.relay && !this.suppliedAt({ x: x + dx, y: y + dy }, moving)) return t().problems.noPower(this.coreName());
      }
    }
    if (def.near !== undefined && !this.borders(x, y, def.size, def.near)) return t().problems.near[def.near]!;
    if (def.mine && !this.mineOre(x, y, def.size)) return t().problems.noOre(def.mine.reach, t().eras[3]);
    if (def.on !== undefined && !this.reachableAt(x, y, def.size)) return t().problems.unreachable;
    const c = { x: x + (def.size - 1) / 2, y: y + (def.size - 1) / 2 };
    if (def.relay ? !this.canLinkAt(c, moving) : !this.suppliedAt(c, moving)) return t().problems.noPower(this.coreName());
    if (moving && !this.canAfford(this.moveCost(moving))) return t().problems.noMoveResources;
    if (!moving && !this.canAfford(this.buildingCost(kind))) return t().problems.noResources;
    return null;
  }

  /** What moving the building costs: a share of its base cost, in basic resources only; nothing while it is still a construction site. */
  moveCost(b: Building): Cost {
    if (!b.built) return {};
    return basicShare([BUILDINGS[b.kind].cost], CONFIG.moveCostShare);
  }

  /** Whether any tile touching the footprint's sides or corners is of the given kind. */
  borders(x: number, y: number, size: number, tile: Tile): boolean {
    return this.grid.tilesInRect(x - 1, y - 1, x + size, y + size).some((i) => {
      const inside = this.grid.x(i) >= x && this.grid.x(i) < x + size && this.grid.y(i) >= y && this.grid.y(i) < y + size;
      return !inside && this.grid.tiles[i] === tile;
    });
  }

  /** Whether a walkable tile touches a side of the footprint, so Diglings can reach it to build. */
  private reachableAt(x: number, y: number, size: number): boolean {
    const inside = (n: number) => this.grid.x(n) >= x && this.grid.x(n) < x + size && this.grid.y(n) >= y && this.grid.y(n) < y + size;
    return this.grid.tilesInRect(x - 1, y - 1, x + size, y + size).some((i) => !inside(i) && this.grid.isWalkable(i) && this.grid.neighbors4(i).some(inside));
  }

  // ---- economy commands ----

  pay(cost: Cost): boolean {
    if (!this.canAfford(cost)) {
      this.refuse(cost);
      return false;
    }
    for (const r of RESOURCES) this.resources[r] -= cost[r] ?? 0;
    return true;
  }

  refuse(cost: Cost, message = t().problems.noResources): void {
    this.log(message);
    this.shortage = { time: this.time, cost };
  }

  refund(cost: Cost, fraction = 1): void {
    for (const r of RESOURCES) this.resources[r] += Math.floor((cost[r] ?? 0) * fraction);
  }

  /**
   * Marks diggable tiles in the rectangle; if the first tile was already marked the whole rectangle is unmarked instead.
   */
  markDigRect(x0: number, y0: number, x1: number, y1: number): void {
    const markable = (i: number) => this.grid.isMineable(i);
    const tiles = this.grid.tilesInRect(x0, y0, x1, y1).filter(markable);
    const first = this.grid.idx(x0, y0);
    const on = !(markable(first) && this.grid.marked[first]);
    for (const i of tiles) {
      this.grid.setMarked(i, on);
      if (on) this.grid.setWalled(i, false);
    }
  }

  /** Open ground can be walled up again (unless a building stands there); plain earth can be fortified. */
  isWallable(i: number): boolean {
    const t = this.grid.tiles[i];
    return (this.grid.isGround(i) && this.grid.occupant[i] < 0) || t === Tile.Rock;
  }

  /** Orders wall work in the rectangle, or cancels it if the first tile already had an order. */
  markWallRect(x0: number, y0: number, x1: number, y1: number): void {
    const tiles = this.grid.tilesInRect(x0, y0, x1, y1).filter((i) => this.isWallable(i));
    const first = this.grid.idx(x0, y0);
    const on = !(this.isWallable(first) && this.grid.walled[first]);
    for (const i of tiles) {
      this.grid.setWalled(i, on);
      if (on) this.grid.setMarked(i, false);
    }
  }

  /** A wall order a Digling can carry out now and you can afford: nobody may stand on a tile to refill; earth can be fortified anywhere. */
  wallJob(i: number): 'fill' | 'fortify' | null {
    if (!this.grid.walled[i]) return null;
    if (this.grid.tiles[i] === Tile.Rock) return this.canAfford(CONFIG.fortifyCost) ? 'fortify' : null;
    if (!this.grid.isGround(i) || this.grid.occupant[i] >= 0 || !this.canAfford(CONFIG.fillCost)) return null;
    return this.units.some((u) => !u.dead && this.tileOf(u) === i) ? null : 'fill';
  }

  /** Finishes a wall order: refills open ground with earth or fortifies earth. False if it can no longer be done. */
  buildWall(i: number): boolean {
    const job = this.wallJob(i);
    if (!job) return false;
    this.pay(job === 'fill' ? CONFIG.fillCost : CONFIG.fortifyCost);
    this.grid.setTile(i, job === 'fill' ? Tile.Rock : Tile.Fortified);
    this.grid.setWalled(i, false);
    this.effect({ type: 'walled', tile: i, fortified: job === 'fortify' });
    return true;
  }

  placeBuilding(kind: BuildingKind, x: number, y: number): Building | null {
    const problem = this.placementProblem(kind, x, y);
    if (problem) {
      if (problem === t().problems.noResources) this.refuse(this.buildingCost(kind));
      else this.log(problem);
      return null;
    }
    this.pay(this.buildingCost(kind));
    return this.addBuilding(kind, x, y, false);
  }

  /** What demolishing returns: a share of the base cost plus everything still queued; paid upgrades are lost. */
  demolishRefund(b: Building): Cost {
    const total: Cost = {};
    const add = (cost: Cost, fraction = 1) => {
      for (const r of RESOURCES) {
        const n = Math.floor((cost[r] ?? 0) * fraction);
        if (n) total[r] = (total[r] ?? 0) + n;
      }
    };
    add(BUILDINGS[b.kind].cost, CONFIG.demolishRefund);
    for (const q of b.levelUp ? [...b.queue, b.levelUp] : b.queue) add(this.itemCost(b, q));
    return total;
  }

  demolish(id: number): boolean {
    const b = this.building(id);
    if (!b || b.dead || b.faction !== 'keeper' || b.kind === 'heart') return false;
    this.refund(this.demolishRefund(b));
    if (b.relic) this.relics.push(b.relic);
    this.removeBuilding(b);
    return true;
  }

  /**
   * Relocates a building for its move cost, paid up front: it becomes a construction site at the new spot that Diglings must rebuild.
   * It keeps its upgrade level and queue (paused until rebuilt); the garrison steps out.
   */
  moveBuilding(id: number, x: number, y: number): boolean {
    const b = this.building(id);
    if (!b || b.dead || b.ruined || b.faction !== 'keeper' || b.kind === 'heart') return false;
    const problem = this.placementProblem(b.kind, x, y, b);
    if (problem) {
      if (problem === t().problems.noMoveResources) this.refuse(this.moveCost(b), problem);
      else this.log(problem);
      return false;
    }
    this.pay(this.moveCost(b));
    this.ejectGarrison(b);
    this.releaseBelly(b);
    for (const i of this.footprint(b)) this.grid.setOccupant(i, -1);
    for (const u of this.units) {
      if (u.target === b.id && (u.activity === 'build' || u.activity === 'farm' || u.activity === 'enter')) {
        u.activity = 'idle';
        u.target = -1;
        u.path = [];
        u.thinkTimer = 0;
      }
    }
    if (b.built && b.xp) {
      b.xp /= 2;
      this.refreshMaxHp(b);
    }
    if (b.built) b.hpTarget = b.hp;
    b.x = x;
    b.y = y;
    if (BUILDINGS[b.kind].mine) {
      const ore = this.mineOre(x, y, b.size);
      if (ore !== b.ore) b.stock = 0;
      b.ore = ore;
      b.drawn = 0;
    }
    b.built = false;
    b.progress = 0;
    b.hp = Math.max(1, Math.round((b.hpTarget ?? b.maxHp) * 0.1));
    b.rally = -1;
    b.cooldown = 0;
    b.revealed = false;
    this.occupy(b);
    this.refreshPower();
    this.log(t().log.moving(t().buildings[b.kind].name));
    return true;
  }

  /** Aura towers touch every hero in range and traps every hero on them, so neither picks targets. */
  hasTargetMode(b: Building): boolean {
    const attack = this.towerAttack(b);
    return b.faction === 'keeper' && !!attack && !attack.aura;
  }

  cycleTargetMode(buildingId: number): boolean {
    const b = this.building(buildingId);
    if (!b || b.dead || !this.hasTargetMode(b)) return false;
    b.target = TARGET_MODES[(TARGET_MODES.indexOf(b.target) + 1) % TARGET_MODES.length];
    return true;
  }

  togglePriority(buildingId: number): boolean {
    const b = this.building(buildingId);
    if (!b || b.dead || b.faction !== 'keeper' || !this.produce(b)) return false;
    b.priority = !b.priority;
    return true;
  }

  queueUpgrade(buildingId: number): boolean {
    const b = this.building(buildingId);
    if (!b || !this.canUpgrade(b)) return false;
    const up = this.nextUpgrade(b)!;
    if (!this.pay(up.cost)) return false;
    b.levelUp = { type: 'upgrade', remaining: up.time };
    return true;
  }

  queueBranch(buildingId: number, branch: number): boolean {
    const b = this.building(buildingId);
    if (!b || !this.canBranch(b, branch)) return false;
    const choice = BUILDINGS[b.kind].branches![branch];
    if (!this.pay(choice.cost)) return false;
    b.levelUp = { type: 'branch', branch, remaining: choice.time };
    return true;
  }

  /** Crew slots: one per level, so upgrades and masteries make room for more. */
  crewSlots(b: Building): number {
    return BUILDINGS[b.kind].garrison ? b.level : 0;
  }

  /** Free crew slots, not counting creatures already on their way in. */
  towerRoom(b: Building): number {
    if (b.faction !== 'keeper' || !b.built || b.dead || !this.isPowered(b)) return 0;
    const coming = this.units.filter((u) => !u.dead && u.activity === 'enter' && u.target === b.id).length;
    return this.crewSlots(b) - b.garrison.length - coming;
  }

  queueMastery(buildingId: number): boolean {
    const b = this.building(buildingId);
    if (!b || !this.canMaster(b)) return false;
    const mastery = this.nextMastery(b)!;
    if (!this.pay(mastery.cost)) return false;
    b.levelUp = { type: 'mastery', remaining: mastery.time };
    return true;
  }

  /** Towers with free crew slots, nearest to the given one first (itself included). */
  openTowersNear(b: Building): Building[] {
    const c = this.center(b);
    const dist = (o: Building) => Math.hypot(this.center(o).x - c.x, this.center(o).y - c.y);
    return this.buildings.filter((o) => this.towerRoom(o) > 0).sort((p, q) => dist(p) - dist(q));
  }

  /** Sends fighters into one of your towers; whoever does not fit mans the nearest towers to it that still have room. */
  orderGarrison(ids: number[], towerId: number): number {
    const target = this.building(towerId);
    if (!target || target.faction !== 'keeper' || !BUILDINGS[target.kind].garrison) return 0;
    const units = this.commandable(ids).filter((u) => !u.raised);
    let sent = 0;
    for (const tower of this.openTowersNear(target)) {
      for (const u of units.splice(0, this.towerRoom(tower))) {
        u.activity = 'enter';
        u.target = tower.id;
        u.attackTarget = -1;
        u.path = [];
        u.thinkTimer = 0;
        sent++;
      }
      if (units.length === 0) break;
    }
    return sent;
  }

  /** Moves a unit standing next to the tower inside; false when it is full or gone. */
  enterTower(u: Unit, b: Building): boolean {
    if (b.dead || !this.isPowered(b) || b.garrison.length >= this.crewSlots(b)) return false;
    this.units.splice(this.units.indexOf(u), 1);
    this.unitsVersion++;
    u.path = [];
    u.activity = 'idle';
    u.target = -1;
    u.sortie = undefined;
    b.garrison.push(u);
    this.refreshMaxHp(b);
    return true;
  }

  releaseGarrison(id: number): number {
    const b = this.building(id);
    if (!b || b.faction !== 'keeper') return 0;
    const count = b.garrison.length;
    this.ejectGarrison(b);
    return count;
  }

  queueUnit(buildingId: number, kind: UnitKind): boolean {
    const b = this.building(buildingId);
    if (!b || !b.built || b.dead || b.faction !== 'keeper' || !this.isPowered(b) || !this.trainable(b).includes(kind)) return false;
    const cost = this.unitCost(kind);
    if (!this.canTrain(kind) || b.queue.length >= CONFIG.queueLimit || !this.pay(cost)) return false;
    b.queue.push({ type: 'unit', unit: kind, remaining: UNIT_STATS[kind].trainTime, paid: cost });
    return true;
  }

  queueTech(buildingId: number, tech: TechId): boolean {
    const b = this.building(buildingId);
    if (!b || !b.built || b.dead || b.faction !== 'keeper' || !this.isPowered(b) || !BUILDINGS[b.kind].researches?.includes(tech)) return false;
    const era = ERA_TECHS.includes(tech);
    if (!this.canResearch(tech) || (era ? !!b.levelUp : b.queue.length >= CONFIG.queueLimit) || !this.pay(TECHS[tech].cost)) return false;
    const item: QueueItem = { type: 'tech', tech, remaining: TECHS[tech].time };
    if (era) b.levelUp = item;
    else b.queue.push(item);
    return true;
  }

  cancelQueued(buildingId: number, index: number): boolean {
    const b = this.building(buildingId);
    const item = b?.queue[index];
    if (!b || !item || b.faction !== 'keeper') return false;
    b.queue.splice(index, 1);
    this.refund(this.itemCost(b, item));
    return true;
  }

  cancelLevelUp(buildingId: number): boolean {
    const b = this.building(buildingId);
    const item = b?.levelUp;
    if (!b || !item || b.faction !== 'keeper') return false;
    b.levelUp = null;
    this.refund(this.itemCost(b, item));
    return true;
  }

  private itemCost(b: Building, q: QueueItem): Cost {
    if (q.type === 'unit') return q.paid;
    if (q.type === 'tech') return TECHS[q.tech].cost;
    if (q.type === 'branch') return BUILDINGS[b.kind].branches![q.branch].cost;
    if (q.type === 'mastery') return this.nextMastery(b)?.cost ?? {};
    return this.nextUpgrade(b)?.cost ?? {};
  }

  /** Sets where new units go; a rally point on one of your towers sends them straight inside to man it. */
  setRally(buildingId: number, tile: number): boolean {
    const b = this.building(buildingId);
    if (!b || b.faction !== 'keeper' || !(this.grid.isWalkable(tile) || this.rallyTower(tile))) return false;
    b.rally = tile;
    return true;
  }

  /** New units then stay at the building, as before any rally point was set. */
  clearRally(buildingId: number): void {
    const b = this.building(buildingId);
    if (!b || b.faction !== 'keeper') return;
    b.rally = -1;
    this.log(t().log.rallyCleared(b.kind === 'heart' ? this.coreName() : t().buildings[b.kind].name));
  }

  private rallyTower(tile: number): Building | undefined {
    const b = this.building(this.grid.occupant[tile]);
    return b && b.faction === 'keeper' && BUILDINGS[b.kind].garrison ? b : undefined;
  }

  // ---- combat commands ----

  /** Own fighters among the given ids that can take orders (diglings only work). */
  commandable(ids: number[]): Unit[] {
    return this.units.filter((u) => ids.includes(u.id) && !u.dead && u.faction === 'keeper' && u.kind !== 'digling');
  }

  // ---- spells ----

  manaRegen(): number {
    return CONFIG.manaRegen + CONFIG.manaRegenPerEra * (this.era() - 1);
  }

  manaCap(): number {
    return CONFIG.manaMax + CONFIG.manaMaxPerEra * (this.era() - 1);
  }

  spellSlotCount(): number {
    return CONFIG.spellSlots[this.era() - 1];
  }

  /** The spells the keeper knows, slotted or not. */
  knownSpells(): SpellKind[] {
    return SPELL_KINDS.filter((k) => SPELLS[k].era <= this.era());
  }

  /** What sits in each open slot, in key order; null is an empty slot. */
  loadout(): (SpellKind | null)[] {
    return Array.from({ length: this.spellSlotCount() }, (_, i) => this.spellSlots[i] ?? null);
  }

  /** A locked spell cannot leave its slot. For now that is while it cools down, so a spell is never slotted while on cooldown. */
  spellLocked(kind: SpellKind): boolean {
    return this.spellCooldown[kind] > 0 || this.spellReadyAt(kind) > 0;
  }

  /** The wave at whose start a spell cooling down in waves is ready again, or 0 once it is. */
  spellReadyAt(kind: SpellKind): number {
    const wave = this.spellReadyWave?.[kind] ?? 0;
    return wave > (this.waves?.sent ?? 0) ? wave : 0;
  }

  /** Why the spell cannot go into this open slot, or null. */
  slotProblem(slot: number, kind: SpellKind): string | null {
    const slots = this.loadout();
    if (slots[slot] === kind) return null;
    if (!this.knownSpells().includes(kind)) return t().problems.spellUnknown(t().spells[kind]);
    const leaving = [slots[slot], slots.includes(kind) ? kind : null].find((k) => k && this.spellLocked(k));
    return leaving ? t().problems.spellLocked(t().spells[leaving]) : null;
  }

  /** Puts a known spell into an open slot; one slotted elsewhere already trades places with what was there. Logs why when it cannot. */
  slotSpell(slot: number, kind: SpellKind): boolean {
    const problem = this.slotProblem(slot, kind);
    if (problem) {
      this.log(problem);
      return false;
    }
    const slots = this.loadout();
    const from = slots.indexOf(kind);
    if (from >= 0) slots[from] = slots[slot];
    slots[slot] = kind;
    this.spellSlots = slots;
    return true;
  }

  /** A spell's value at its current level. */
  spellStat(kind: SpellKind, stat: 'mana' | 'cooldown' | 'power' | 'radius' | 'seconds'): number {
    return SPELLS[kind][stat]?.[this.spellLevel[kind] - 1] ?? 0;
  }

  /** What the spell does differently at its current level: its twist from level 3 on, nothing before. */
  spellTwist(kind: SpellKind): SpellTwist {
    return this.spellLevel[kind] >= 3 ? SPELLS[kind].level3 : {};
  }

  /** The plain floor a Cave-in at this tile buries: none unless the target itself is free floor. */
  caveInTiles(center: number): number[] {
    const free = (i: number) => this.grid.isGround(i) && this.grid.occupant[i] < 0;
    if (center < 0 || !free(center)) return [];
    const r = this.spellStat('cavein', 'radius');
    const cx = this.grid.x(center);
    const cy = this.grid.y(center);
    return this.grid.tilesInRect(cx - r, cy - r, cx + r, cy + r).filter((i) => Math.abs(this.grid.x(i) - cx) + Math.abs(this.grid.y(i) - cy) <= r && free(i));
  }

  /** Why a spell cannot be cast at this target (a hero's id for the Ember Bolt, a building's id for the Ember Surge, the Core's for Heartfire, a tile otherwise), or null. A Soul Snare may land where no hero is yet. */
  spellProblem(kind: SpellKind, target: number): string | null {
    const name = t().spells[kind];
    if (!this.waveSent(CONFIG.spellsUnlockWave)) return t().problems.unlocksWithWave(CONFIG.spellsUnlockWave);
    if (!this.loadout().includes(kind)) return t().problems.spellNotSlotted(name);
    if (this.spellCooldown[kind] > 0) return t().problems.spellNotReady(name, Math.ceil(this.spellCooldown[kind]));
    if (this.spellReadyAt(kind)) return t().problems.spellNotReadyUntil(name, this.spellReadyAt(kind));
    if (this.mana < this.spellStat(kind, 'mana')) return t().problems.noMana(name);
    if (kind === 'bolt') {
      const u = this.units.find((x) => x.id === target);
      return u && !u.dead && u.faction === 'hero' ? null : t().problems.boltTarget;
    }
    if (kind === 'cavein') return this.caveInTiles(target).length > 0 ? null : t().problems.caveinTarget;
    if (kind === 'surge') return this.surgeProblem(this.building(target));
    if (kind === 'heartfire') return target === this.heart.id ? null : t().problems.heartfireTarget(this.coreName());
    return target >= 0 && this.grid.isWalkable(target) ? null : t().problems.groundTarget(name);
  }

  /** Casts a spell for mana; logs why when it cannot. */
  castSpell(kind: SpellKind, target: number): boolean {
    const problem = this.spellProblem(kind, target);
    if (problem) {
      this.log(problem);
      return false;
    }
    this.mana -= this.spellStat(kind, 'mana');
    this.spellsCast++;
    this.spellCooldown[kind] = this.spellStat(kind, 'cooldown');
    const cooldownWaves = SPELLS[kind].cooldownWaves;
    if (cooldownWaves) (this.spellReadyWave ??= {})[kind] = (this.waves?.sent ?? 0) + cooldownWaves;
    if (kind === 'bolt') {
      const u = this.units.find((x) => x.id === target)!;
      this.effect({ type: 'spell', spell: kind, x: u.x, y: u.y });
      const fire = this.spellTwist('bolt').ignite;
      this.damage(u, this.mitigate(u, this.spellStat(kind, 'power'), true), 1, fire ? 'fire' : undefined);
      if (fire && !u.dead) ignite(u, this.burnTime());
    } else if (kind === 'cavein') this.caveIn(target);
    else if (kind === 'unveil') this.unveil(target);
    else if (kind === 'reclaim') this.reclaim(target);
    else if (kind === 'deluge') this.deluge(target);
    else if (kind === 'surge') this.surge(this.building(target)!);
    else if (kind === 'upheaval') this.upheaval(target);
    else if (kind === 'heartfire') this.heartfire();
    else this.snare(target);
    return true;
  }

  /** Spends souls to raise a spell a level. */
  empowerSpell(kind: SpellKind): boolean {
    const cost = { souls: CONFIG.spellEmpowerCost[this.spellLevel[kind] - 1] ?? 0 };
    if (this.spellLevel[kind] > CONFIG.spellEmpowerCost.length) {
      this.log(t().log.spellMaxed(t().spells[kind]));
      return false;
    }
    if (!this.pay(cost)) {
      this.log(t().log.empowerCost(t().spells[kind], cost.souls!));
      return false;
    }
    this.spellLevel[kind]++;
    this.log(t().log.empowered(t().spells[kind], this.spellLevel[kind]));
    return true;
  }

  /** Roots every hero in reach, flyers too; a longer root already running is kept. */
  private snare(center: number): void {
    const x = this.grid.x(center);
    const y = this.grid.y(center);
    const r = this.spellStat('snare', 'radius');
    const seconds = this.rootTime(this.spellStat('snare', 'power'));
    const hush = this.spellTwist('snare').hush;
    this.effect({ type: 'spell', spell: 'snare', x, y });
    for (const u of this.units) {
      if (u.dead || u.faction !== 'hero' || Math.hypot(u.x - x, u.y - y) > r) continue;
      applyStatus(u, 'root', seconds);
      if (hush && hasStatus(u, 'root')) applyStatus(u, 'hushed', seconds);
    }
  }

  /** An Ember Surge needs a finished, standing and powered tower of yours that attacks. */
  private surgeProblem(b: Building | undefined): string | null {
    if (!b || b.faction !== 'keeper' || !BUILDINGS[b.kind].attack) return t().problems.surgeTarget;
    if (b.ruined) return t().problems.ruined;
    if (!b.built) return t().problems.underConstruction;
    return this.isPowered(b) ? null : t().problems.unpowered;
  }

  /** The tower fires faster and earns more XP for the spell's seconds; a new Surge restarts the time. */
  private surge(b: Building): void {
    const c = this.center(b);
    b.surge = this.spellStat('surge', 'seconds');
    this.effect({ type: 'spell', spell: 'surge', x: c.x, y: c.y });
  }

  /** Every hero on foot in reach is thrown back along its road, siege engines half as far; a hero running home is thrown back towards the Core. */
  private upheaval(center: number): void {
    const x = this.grid.x(center);
    const y = this.grid.y(center);
    const r = this.spellStat('upheaval', 'radius');
    const tiles = this.spellStat('upheaval', 'power');
    const stun = this.spellTwist('upheaval').stun;
    this.effect({ type: 'spell', spell: 'upheaval', x, y });
    for (const h of this.heroes()) {
      if (this.isFlying(h) || Math.hypot(h.x - x, h.y - y) > r) continue;
      if (washBack(this, h, UNIT_STATS[h.kind].siege ? Math.floor(tiles / 2) : tiles) && stun) applyStatus(h, 'stun', stun);
    }
  }

  /** The Core erupts: every hero in reach, flyers too, takes magic damage of the power plus a share of its own max HP, and the survivors are Feared. */
  private heartfire(): void {
    const c = this.center(this.heart);
    const r = this.spellStat('heartfire', 'radius');
    const burn = this.spellTwist('heartfire').burningGround;
    this.effect({ type: 'spell', spell: 'heartfire', x: c.x, y: c.y });
    if (burn) this.scorch(c, r, burn);
    for (const h of this.heroes()) {
      if (Math.hypot(h.x - c.x, h.y - c.y) > r) continue;
      this.damage(h, this.mitigate(h, this.spellStat('heartfire', 'power') + CONFIG.heartfireHpShare * h.maxHp, true));
      if (!h.dead) frighten(this, h, this.spellStat('heartfire', 'seconds'));
    }
  }

  /** Every hero in reach, flyers too, turns Wet and is slowed. */
  private deluge(center: number): void {
    const x = this.grid.x(center);
    const y = this.grid.y(center);
    const r = this.spellStat('deluge', 'radius');
    this.effect({ type: 'spell', spell: 'deluge', x, y });
    for (const h of this.heroes()) {
      if (Math.hypot(h.x - x, h.y - y) > r) continue;
      applyStatus(h, 'wet', this.spellStat('deluge', 'power'));
      applyStatus(h, 'slow', this.spellStat('deluge', 'seconds'), this.spellTwist('deluge').slow ?? CONFIG.delugeSlow);
    }
  }

  /** Every shrouded hero in reach stays revealed for the spell's seconds wherever it goes, as if a Watch Post stood beside it. */
  private unveil(center: number): void {
    const x = this.grid.x(center);
    const y = this.grid.y(center);
    const r = this.spellStat('unveil', 'radius');
    const markAll = !!this.spellTwist('unveil').markAll;
    this.effect({ type: 'spell', spell: 'unveil', x, y });
    for (const h of this.heroes()) {
      if (Math.hypot(h.x - x, h.y - y) > r) continue;
      const stealthy = hasStatus(h, 'shroud');
      if (stealthy) applyStatus(h, 'unveiled', this.spellStat('unveil', 'power'));
      if (stealthy || markAll) applyStatus(h, 'mark', this.spellStat('unveil', 'seconds'));
    }
  }

  /**
   * Every hero in reach carrying a shard or loot is stunned and drops it as if slain (stun immunity only keeps off the stun), then every shard lying in reach,
   * the ones just dropped too, goes straight home.
   */
  private reclaim(center: number): void {
    const x = this.grid.x(center);
    const y = this.grid.y(center);
    const r = this.spellStat('reclaim', 'radius');
    this.effect({ type: 'spell', spell: 'reclaim', x, y });
    for (const h of this.heroes()) {
      if (Math.hypot(h.x - x, h.y - y) > r || (!h.shard && !RESOURCES.some((k) => h.cargo[k] > 0))) continue;
      applyStatus(h, 'stun', this.spellStat('reclaim', 'power'));
      this.recover(h);
    }
    const bonus = this.spellTwist('reclaim').shardBonus ?? 0;
    for (let k = this.shards.length - 1; k >= 0; k--) {
      if (Math.hypot(this.shards[k].x - x, this.shards[k].y - y) > r) continue;
      this.heart.hp = Math.min(this.heart.maxHp, this.heart.hp + this.shards[k].amount * bonus);
      this.shardHome(k);
    }
  }

  /** Brings the ceiling down: the floor turns back to earth, heroes caught under it are crushed and the survivors shoved aside. */
  private caveIn(center: number): void {
    const tiles = new Set(this.caveInTiles(center));
    const fortified = !!this.spellTwist('cavein').fortify;
    for (const i of tiles) {
      this.grid.setTile(i, fortified ? Tile.Fortified : Tile.Rock);
      this.grid.setWalled(i, false);
      this.grid.setMarked(i, false);
      this.effect({ type: 'walled', tile: i, fortified });
    }
    this.effect({ type: 'spell', spell: 'cavein', x: this.grid.x(center), y: this.grid.y(center) });
    for (const u of [...this.units]) {
      if (u.dead || this.isFlying(u) || !tiles.has(this.tileOf(u))) continue;
      if (u.faction === 'hero') this.damage(u, this.mitigate(u, this.spellStat('cavein', 'power'), false));
      if (u.dead) continue;
      const spot = this.nearestFreeTile(this.tileOf(u));
      u.x = this.grid.x(spot);
      u.y = this.grid.y(spot);
      u.path = [];
    }
  }

  /** The closest walkable tile as the crow flies: walls in between don't matter, unlike `nearestWalkable`. */
  private nearestFreeTile(from: number): number {
    const fx = this.grid.x(from);
    const fy = this.grid.y(from);
    for (let r = 1; r < Math.max(this.grid.width, this.grid.height); r++) {
      const ring = this.grid.tilesInRect(fx - r, fy - r, fx + r, fy + r).filter((i) => this.grid.isWalkable(i));
      if (ring.length > 0) return ring.reduce((a, b) => (Math.hypot(this.grid.x(a) - fx, this.grid.y(a) - fy) <= Math.hypot(this.grid.x(b) - fx, this.grid.y(b) - fy) ? a : b));
    }
    return from;
  }

  /** Sends fighters to a tile, where they stay on guard. */
  orderMove(ids: number[], tile: number): number {
    if (!this.grid.isWalkable(tile)) return 0;
    const units = this.commandable(ids);
    for (const u of units) {
      u.stance = 'guard';
      u.anchor = tile;
      u.attackTarget = -1;
      u.sortie = undefined;
      u.activity = 'guard';
      u.path = findPath(this.grid, this.tileOf(u), (i) => i === tile, walkCost(this)) ?? [];
    }
    return units.length;
  }

  orderAttack(ids: number[], targetId: number): number {
    const target = this.entity(targetId);
    if (!target || target.dead || target.faction !== 'hero' || target === this.portal) return 0;
    const units = this.commandable(ids);
    for (const u of units) {
      u.attackTarget = targetId;
      u.sortie = undefined;
      u.activity = 'idle';
      u.path = [];
      u.thinkTimer = 0;
    }
    return units.length;
  }

  setStance(ids: number[], stance: Stance): number {
    const units = this.commandable(ids);
    for (const u of units) {
      u.stance = stance;
      u.anchor = stance === 'guard' ? this.tileOf(u) : -1;
      u.sortie = undefined;
      u.activity = 'idle';
      u.path = [];
      u.thinkTimer = 0;
    }
    return units.length;
  }

  setRetreat(ids: number[], on: boolean): number {
    const units = this.commandable(ids);
    for (const u of units) u.retreat = on;
    return units.length;
  }

  pickUp(id: number): boolean {
    const k = this.units.findIndex((u) => u.id === id);
    const u = this.units[k];
    if (!u || u.dead || u.faction !== 'keeper' || u.raised || this.hand.length >= CONFIG.handCapacity) return false;
    this.units.splice(k, 1);
    this.unitsVersion++;
    u.path = [];
    u.activity = 'idle';
    u.target = -1;
    u.thinkTimer = 0;
    this.hand.push(u);
    this.effect({ type: 'pickup', x: u.x, y: u.y });
    return true;
  }

  drop(tile: number): boolean {
    if (this.hand.length === 0 || !this.isBuildable(tile) || !this.grid.isWalkable(tile)) return false;
    const u = this.hand.pop()!;
    u.x = this.grid.x(tile);
    u.y = this.grid.y(tile);
    this.units.push(u);
    this.unitsVersion++;
    this.effect({ type: 'drop', x: u.x, y: u.y });
    return true;
  }

  // ---- simulation ----

  step(dt: number): void {
    if (this.status !== 'playing') return;
    this.time += dt;
    this.waves?.update(this, dt);
    this.updateObjective();
    this.updateUpkeep(dt);
    this.updateIncome(dt);
    this.updateMana(dt);
    this.refillDiglings(dt);
    this.refreshPower();
    this.updateBuildings(dt);
    this.updateBurningGround(dt);
    this.updateStatusXp(dt);
    for (const u of [...this.units]) {
      if (u.dead || !this.units.includes(u)) continue;
      u.cooldown = Math.max(0, u.cooldown - dt);
      if (u.raised && (u.raised.time -= dt) <= 0) {
        u.dead = true;
        this.effect({ type: 'death', id: u.id, x: u.x, y: u.y, kind: u.kind, faction: u.faction, souls: 0 });
        continue;
      }
      const fire = u.statuses.fire;
      const burning = fire?.time ?? 0;
      if (hasStatus(u, 'poison')) {
        this.damage(u, u.statuses.poison!.stacks * CONFIG.poisonDps * weakness(u, 'poison') * dt, 1, undefined, this.sourceOf(u.statuses.poison));
        if (u.dead) continue;
      }
      tickStatuses(u, dt, this.techs.has('overcharge') ? { stun: TECH_EFFECTS.overcharge.immunity } : {});
      if (fire && burning > 0) {
        this.burn(u, fire, burning);
        if (u.dead) continue;
      }
      if (u.shieldTimer) u.shieldTimer = Math.max(0, u.shieldTimer - dt);
      if (u.smokeTimer) u.smokeTimer = Math.max(0, u.smokeTimer - dt);
      const stunned = hasStatus(u, 'stun');
      if (u.champion && !stunned) this.championAbility(u, dt);
      if (UNIT_STATS[u.kind].cleanse && !stunned) this.cleanse(u, dt);
      if (!this.isFlying(u) && this.grid.nearLava(this.tileOf(u))) {
        this.damage(u, CONFIG.lavaDps * dt);
        if (u.dead) continue;
      }
      if (stunned) continue;
      if (u.kind === 'digling') updateDigling(this, u, dt);
      else updateFighter(this, u, dt);
    }
    for (const u of this.units) {
      if (!u.shrugged) continue;
      u.shrugged = false;
      this.effect({ type: 'immune', target: u.id, x: u.x, y: u.y });
    }
    this.updateShards(dt);
    for (let k = this.units.length - 1; k >= 0; k--) if (this.units[k].dead) this.units.splice(k, 1);
    this.unitsVersion++;
    while (this.shots.length > 0 && this.time - this.shots[0].time > CONFIG.shotLifetime) this.shots.shift();

    if (this.heart.dead) {
      this.status = 'lost';
      this.log(t().log.coreDestroyed(this.coreName()), 'critical', this.center(this.heart));
    }
  }

  /** Every whole second of `fire` burnt away since `before`: the hero sets the nearest hero beside it alight, then takes the burn through armor and ward, and Slag from its tower's trait eats its armor. */
  private burn(u: Unit, fire: UnitStatus, before: number): void {
    const seconds = (time: number) => Math.ceil(time - 1e-9);
    const amount = CONFIG.burnDamage * fire.strength * weakness(u, 'fire');
    const source = this.sourceOf(fire);
    const slag = source && this.towerTrait(source)?.slag;
    for (let k = seconds(before) - seconds(fire.time); k > 0 && !u.dead; k--) {
      const near = (o: Unit) => Math.hypot(o.x - u.x, o.y - u.y);
      const next = this.units
        .filter((o) => o !== u && !o.dead && o.faction === 'hero' && !hasStatus(o, 'fire') && accepts(o, 'fire') && near(o) <= (this.techs.has('wildfire') ? TECH_EFFECTS.wildfire.burnSpread : CONFIG.burnSpread))
        .sort((p, q) => near(p) - near(q) || p.id - q.id)[0];
      if (next) {
        ignite(next, this.burnTime());
        this.claim(next, 'fire', fire.source);
      }
      this.land(u, amount, amount, false, 1, undefined, source);
      if (slag && !u.dead && (fire.burnt = (fire.burnt ?? 0) + 1) % slag.seconds === 0) this.corrode(u, slag.acid);
    }
  }

  /** Sets the walkable tiles within `radius` of the spot, and inside `within` if given, burning for `seconds`, by the `source` tower if any. */
  scorch(at: Point, radius: number, seconds: number, source?: Building, within?: (p: Point) => boolean): void {
    const cx = Math.round(at.x);
    const cy = Math.round(at.y);
    const r = Math.floor(radius);
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (!this.grid.inBounds(x, y) || Math.hypot(x - cx, y - cy) > radius || (within && !within({ x, y }))) continue;
        const i = this.grid.idx(x, y);
        if (!this.grid.isWalkable(i)) continue;
        this.burningGround.set(i, Math.max(this.burningGround.get(i) ?? 0, seconds));
        if (source) this.burningBy.set(i, source.id);
        else this.burningBy.delete(i);
      }
    }
  }

  private updateBurningGround(dt: number): void {
    for (const [i, left] of this.burningGround) {
      if (left > dt) this.burningGround.set(i, left - dt);
      else {
        this.burningGround.delete(i);
        this.burningBy.delete(i);
      }
    }
    if (this.burningGround.size === 0) return;
    for (const u of this.units) {
      const tile = this.tileOf(u);
      if (u.dead || u.faction !== 'hero' || this.isFlying(u) || !this.burningGround.has(tile)) continue;
      ignite(u, this.burnTime());
      this.claim(u, 'fire', this.burningBy.get(tile));
    }
  }

  /** Every second a hero spends held by a tower's statuses, or silenced in its range, earns that tower `CONFIG.towerStatusXp`, once however many it holds it with. */
  private updateStatusXp(dt: number): void {
    const hushers = this.buildings.filter((b) => b.faction === 'keeper' && b.built && !b.dead && this.isPowered(b) && !!this.towerAttack(b)?.silence);
    for (const u of this.heroes()) {
      const holders = new Set<number>();
      for (const kind of CONFIG.towerXpStatuses) {
        const s = u.statuses[kind];
        if (s?.source !== undefined && s.time > 0) holders.add(s.source);
      }
      for (const b of hushers) if (this.distanceTo(u, b) <= this.towerRange(b)) holders.add(b.id);
      for (const id of holders) {
        const b = this.building(id);
        if (b) this.gainTowerXp(b, CONFIG.towerStatusXp * dt);
      }
    }
  }

  /** Ends the run at the player's request, keeping the score reached so far. */
  abandon(): void {
    if (this.status !== 'playing') return;
    this.status = 'lost';
    this.abandoned = true;
    this.log(t().log.abandoned);
  }

  /** 100 per wave beaten plus whatever is left of the Core, so on equal waves the cleaner defence wins. */
  score(): number {
    return (this.waves?.cleared(this) ?? 0) * 100 + Math.max(0, Math.ceil(this.heart.hp));
  }

  spawnUnit(kind: UnitKind, tile: number): Unit {
    const s = UNIT_STATS[kind];
    const u = withStatusViews({
      id: this.nextId++,
      kind,
      faction: s.faction,
      x: this.grid.x(tile),
      y: this.grid.y(tile),
      hp: s.hp,
      maxHp: s.hp,
      cooldown: 0,
      path: [],
      activity: 'idle',
      target: -1,
      timer: 0,
      thinkTimer: 0,
      cargo: { gold: 0, stone: 0, iron: 0, fungus: 0, souls: 0, crystal: 0 },
      statuses: {},
      digProgress: 0,
      stance: s.faction === 'hero' ? 'guard' : 'aggressive',
      anchor: s.faction === 'hero' ? tile : -1,
      retreat: false,
      attackTarget: -1,
      dead: false,
      ...(s.burrows ? { burrowed: true } : {}),
    });
    this.units.push(u);
    this.unitsVersion++;
    return u;
  }

  addBuilding(kind: BuildingKind, x: number, y: number, built: boolean): Building {
    const def = BUILDINGS[kind];
    const b: Building = {
      id: this.nextId++,
      kind,
      faction: def.faction,
      x,
      y,
      size: def.size,
      hp: built ? def.hp : Math.max(1, Math.round(def.hp * 0.1)),
      maxHp: def.hp,
      progress: built ? def.buildTime : 0,
      built,
      queue: [],
      levelUp: null,
      rally: -1,
      cooldown: 0,
      target: 'nearest',
      level: 1,
      branch: -1,
      garrison: [],
      dead: false,
    };
    if (def.mine) b.ore = this.mineOre(x, y, def.size);
    this.buildings.push(b);
    this.occupy(b);
    if (this.heart) this.refreshPower();
    return b;
  }

  /** Claims the building's footprint; units in the way step aside unless it is a walkable trap, farm, quarry or Mine, or it is the keeper's tower and they are the keeper's. */
  private occupy(b: Building): void {
    const tiles = this.footprint(b);
    const passable = !!BUILDINGS[b.kind].trap || !!BUILDINGS[b.kind].farm || !!BUILDINGS[b.kind].mine || b.kind === 'portal';
    const ownPassable = b.faction === 'keeper' && !!BUILDINGS[b.kind].garrison;
    for (const i of tiles) this.grid.setOccupant(i, b.id, passable, ownPassable);
    if (!passable) for (const u of this.units) if (tiles.includes(this.tileOf(u)) && !(ownPassable && u.faction === 'keeper')) this.evict(u);
  }

  advanceConstruction(b: Building, seconds: number): void {
    if (b.built) return;
    const def = BUILDINGS[b.kind];
    b.progress += seconds;
    const target = b.hpTarget ?? b.maxHp;
    b.hp = Math.min(target, b.hp + (target * 0.9 * seconds) / def.buildTime);
    if (b.progress >= def.buildTime) {
      b.built = true;
      b.hpTarget = undefined;
      this.effect({ type: 'built', building: b.id, ...this.center(b) });
      if (b.faction === 'keeper') this.log(t().log.completed(t().buildings[b.kind].name), 'info', this.center(b));
      this.refreshPower();
    }
  }

  /** Digging out a tile turns it into floor (crystal floor for a crystal vein) and returns what the digger gets for it; a lode stays as it is. */
  digOut(i: number): { resource: Resource; amount: number } {
    const t = this.grid.tiles[i];
    if (t === Tile.IronLode || t === Tile.CrystalLode) {
      this.effect({ type: 'broke', tile: i, was: t });
      return t === Tile.IronLode ? { resource: 'iron', amount: CONFIG.digYield.ironLode } : { resource: 'crystal', amount: CONFIG.digYield.crystalLode };
    }
    this.grid.setTile(i, t === Tile.Crystal ? Tile.CrystalFloor : Tile.Floor);
    this.grid.setWalled(i, false);
    this.effect({ type: 'broke', tile: i, was: t });
    if (t === Tile.Gold) return { resource: 'gold', amount: CONFIG.digYield.gold };
    if (t === Tile.Iron) return { resource: 'iron', amount: CONFIG.digYield.iron };
    if (t === Tile.Crystal) return { resource: 'crystal', amount: CONFIG.digYield.crystal };
    return { resource: 'stone', amount: CONFIG.digYield.rock };
  }

  deliver(u: Unit): void {
    for (const r of RESOURCES) {
      const amount = u.cargo[r];
      if (amount > 0) this.effect({ type: 'deliver', x: u.x, y: u.y, resource: r, amount });
      this.earn(r, amount);
      u.cargo[r] = 0;
    }
  }

  earn(r: Resource, amount: number): void {
    this.resources[r] += amount;
    this.earned[r] += amount;
  }

  /** Resolves one attack: armor soaks physical damage (at least 1 gets through), ward soaks magic; ranged attackers other than cone towers leave a visible projectile. `primary` is false for a tower's extra volleys; `heavy` multiplies a tower's shot. */
  hit(attacker: Unit | Building, target: Entity, primary = true, heavy = 1): void {
    let raw = isBuilding(attacker) ? this.towerDamage(attacker, primary) * heavy : this.damageOf(attacker);
    if (raw <= 0) return;
    if (!isBuilding(target)) (target.struckBy ??= new Map()).set(attacker.id, this.time);
    if (!isBuilding(attacker) && attacker.champion && isBuilding(target)) raw *= CHAMPIONS[attacker.champion].siegeMul ?? 1;
    const ranged = isBuilding(attacker) || UNIT_STATS[attacker.kind].range > 4;
    const to = this.center(target);
    const attack = isBuilding(attacker) ? this.towerAttack(attacker) : undefined;
    if (ranged && !attack?.cone) {
      const from = this.center(attacker);
      const end = isBuilding(attacker) && attack?.pierce ? this.lineEnd(attacker, to) : to;
      const tower = isBuilding(attacker) ? { tower: attacker.kind, source: attacker.id, splash: attack?.splash, ...(attack?.ramp ? { beam: true } : {}) } : {};
      this.shots.push({ fromX: from.x, fromY: from.y, toX: end.x, toY: end.y, time: this.time, kind: attacker.faction === 'keeper' ? 'bolt' : 'arrow', ...tower });
    }
    this.effect({ type: 'strike', unit: attacker.id, ranged, x: to.x, y: to.y, tower: isBuilding(attacker) ? attacker.kind : undefined });
    if (!isBuilding(attacker) && misses(attacker)) return;
    const magic = isBuilding(attacker) ? this.towerShotMagic(attacker, primary) : !!UNIT_STATS[attacker.kind].magic;
    if (!isBuilding(attacker) && isBuilding(target)) this.splashBuildings(attacker, target, raw, magic);
    const soaked = isBuilding(attacker) ? this.towerDamage(attacker, primary, target) * heavy : this.mitigate(target, raw, magic);
    const amount = !magic && !isBuilding(target) && this.singleTarget(attacker) ? soaked * (1 - this.aura(target, 'guard')) : soaked;
    const element = attack ? attackElement(attack) : undefined;
    const reaped = attack?.reap && !isBuilding(target) ? target : null;
    const tower = isBuilding(attacker) ? attacker : undefined;
    const combo = !!tower && !isBuilding(target) && this.comboed(target, tower);
    if (!reaped) return this.land(target, raw, amount, magic, 1, element, tower, combo);
    const mul = this.reapMul(reaped);
    this.land(target, raw * mul, amount * mul, magic, reaped.hp < reaped.maxHp * CONFIG.reapSoulBelow ? CONFIG.reapSoulMul : 1, element, tower, combo);
  }

  /** A blow with `buildingSplash` also lands its share on the enemy's other buildings within its radius of the one struck, the Ember Core aside. */
  private splashBuildings(attacker: Unit, target: Building, raw: number, magic: boolean): void {
    const splash = UNIT_STATS[attacker.kind].buildingSplash;
    if (!splash) return;
    const at = this.center(target);
    for (const o of this.buildings) {
      if (o === target || o === this.heart || o.dead || o.ruined || o.faction === attacker.faction || this.distanceTo(at, o) > splash.radius) continue;
      this.land(o, raw * splash.share, raw * splash.share, magic);
    }
  }

  /** Every unit's attack strikes one foe; a tower's only without splash, chain, extra volleys, a piercing line or a cone. */
  private singleTarget(attacker: Unit | Building): boolean {
    const a = isBuilding(attacker) ? this.towerAttack(attacker) : null;
    return !a?.splash && !a?.chain && !a?.multi && !a?.pierce && !a?.cone;
  }

  /** Reaping adds 1 % damage for every 1 % of HP the target is missing. */
  reapMul(u: Unit): number {
    return Math.min(CONFIG.reapMaxMul, 2 - u.hp / u.maxHp);
  }

  /** Deals `amount`, what got through armor or ward of `raw`, and reports the hit; a kill yields `soulMul` times the souls. Reaper's Gaze then finishes off a hero left too low, souls as for a reaping kill. */
  /** `combo` marks a tower hit that took the combo bonus, so the player sees it land. */
  land(target: Entity, raw: number, amount: number, magic: boolean, soulMul = 1, element?: Element, source?: Building, combo = false): void {
    const { x, y } = this.center(target);
    this.effect({ type: 'hit', target: target.id, x, y, faction: target.faction, amount, magic, damage: magic ? 'magic' : 'physical', resisted: amount < raw / 2, combo: combo && amount > 0 });
    this.damage(target, amount, soulMul, element, source);
    const execute = source && this.towerAwakening(source)?.execute;
    if (execute && !isBuilding(target) && target.faction === 'hero' && !target.dead && !target.champion && target.hp < target.maxHp * execute) {
      this.effect({ type: 'awakening', tower: source.kind, x, y });
      this.damage(target, Infinity, CONFIG.reapSoulMul, element, source);
    }
  }

  /** `wardIgnored` is the share of ward the hit goes through. */
  mitigate(target: Entity, raw: number, magic: boolean, wardIgnored = 0): number {
    if (isBuilding(target)) return raw;
    if (magic ? UNIT_STATS[target.kind].spellproof : UNIT_STATS[target.kind].ethereal) return 0;
    return magic ? raw * (1 - Math.max(0, this.wardOf(target) - wardIgnored)) : Math.max(1, raw - this.armorOf(target));
  }

/** A hero that reaches the Ember Core tears out a shard of it and runs for the portal; the Core only loses that HP if the shard gets through. Once all of the Core is out in shards, latecomers leave empty-handed. */
  breach(u: Unit): void {
    const left = Math.max(0, this.heart.hp - this.shardsAtLarge().amount);
    u.shard = Math.min(UNIT_STATS[u.kind].breach ?? 0, left);
    this.flee(u);
    if (!u.shard) return;
    this.effect({ type: 'breach', x: u.x, y: u.y });
    this.log(t().log.shardTorn(unitName(u), u.shard!, this.coreName()), 'critical', { x: u.x, y: u.y });
  }

  /** Shards out of the Core right now, carried or dropped, and the Core HP they are worth. */
  shardsAtLarge(): { count: number; amount: number } {
    const carried = this.heroes().filter((h) => h.shard).map((h) => h.shard!);
    const all = [...carried, ...this.shards.map((s) => s.amount)];
    return { count: all.length, amount: all.reduce((a, b) => a + b, 0) };
  }

  /** A thief grabs one load of the rarest resource you have stored, so it hurts, and runs for the portal. */
  steal(u: Unit): void {
    const r = THIEF_PRIORITY.find((p) => Math.floor(this.resources[p]) > 0);
    if (r) {
      const take = Math.min(CONFIG.thiefLoot[r], Math.floor(this.resources[r]));
      this.resources[r] -= take;
      u.cargo[r] += take;
    }
    this.flee(u);
    const loot = RESOURCES.filter((r) => u.cargo[r] > 0).map((r) => t().resourceAmount(u.cargo[r], r));
    if (loot.length > 0) this.log(t().log.thiefStole(loot), 'critical', { x: u.x, y: u.y });
    else this.log(t().log.thiefEmpty, 'info', { x: u.x, y: u.y });
  }

/** Dropped shards creep back to the Core along the heroes' road, so heroes keep passing them, and are safe once they arrive; any hero not already carrying one snatches it up on the way. With no road home they drift straight back. */
  private updateShards(dt: number): void {
    const home = this.center(this.heart);
    const grid = this.grid;
    for (let k = this.shards.length - 1; k >= 0; k--) {
      const s = this.shards[k];
      const thief = this.heroes().find((h) => !h.shard && !hasStatus(h, 'fear') && Math.hypot(h.x - s.x, h.y - s.y) <= CONFIG.shardPickupRange);
      if (thief) {
        this.shards.splice(k, 1);
        thief.shard = s.amount;
        this.flee(thief);
        this.log(t().log.shardSnatched(unitName(thief)), 'critical', { x: thief.x, y: thief.y });
        continue;
      }
      if (s.pathVersion !== grid.version) {
        s.pathVersion = grid.version;
        s.path = findPath(grid, this.tileOf(s), (i) => grid.neighbors4(i).some((n) => grid.occupant[n] === this.heart.id), raidCost(this)) ?? [];
      }
      let step = CONFIG.shardReturnSpeed * dt;
      while (step > 0 && s.path.length > 0) {
        const dx = grid.x(s.path[0]) - s.x;
        const dy = grid.y(s.path[0]) - s.y;
        const d = Math.hypot(dx, dy);
        if (d <= step) {
          s.x += dx;
          s.y += dy;
          s.path.shift();
          step -= d;
        } else {
          s.x += (dx / d) * step;
          s.y += (dy / d) * step;
          step = 0;
        }
      }
      const d = Math.hypot(home.x - s.x, home.y - s.y);
      if (d > 3 + step) {
        s.x += ((home.x - s.x) / d) * step;
        s.y += ((home.y - s.y) / d) * step;
        continue;
      }
      this.shardHome(k);
    }
  }

  /** The dropped shard at index `k` is back in the Core and safe. */
  private shardHome(k: number): void {
    const [s] = this.shards.splice(k, 1);
    this.stats.shardsRecovered++;
    this.effect({ type: 'harvest', x: s.x, y: s.y });
    this.log(t().log.shardHome(this.coreName()), 'routine', this.center(this.heart));
  }

  private flee(u: Unit): void {
    u.escaping = true;
    u.activity = 'flee';
    u.attackTarget = -1;
    u.path = [];
  }

  /** The hero made it home: whatever it carried is gone for good. */
  escape(u: Unit): void {
    u.dead = true;
    if (u.champion) this.endBuff(u);
    if (u.shard) {
      this.log(t().log.shardEscaped(unitName(u), u.shard, this.coreName()), 'critical', { x: u.x, y: u.y });
      this.effect({ type: 'shardEscaped', amount: u.shard });
      this.stats.escapes.push({ wave: u.wave ?? 0, kind: u.kind, amount: u.shard });
      if (u.wave !== undefined) this.waves?.flaw(u.wave);
      this.damage(this.heart, u.shard);
    }
    const loot = RESOURCES.filter((r) => u.cargo[r] > 0).map((r) => t().resourceAmount(u.cargo[r], r));
    if (loot.length > 0) this.log(t().log.thiefEscaped(loot), 'critical', { x: u.x, y: u.y });
  }

  /** A slain or swallowed carrier drops what it took: the shard falls where it was, stolen resources go straight back into your stores. */
  private recover(u: Unit): void {
    this.dropShard(u);
    for (const r of RESOURCES) {
      if (u.cargo[r] <= 0) continue;
      this.resources[r] += u.cargo[r];
      this.effect({ type: 'deliver', x: u.x, y: u.y, resource: r, amount: u.cargo[r] });
      u.cargo[r] = 0;
    }
  }

  /** The hero lets its Core shard fall where it stands, to drift home unless another hero snatches it up. */
  dropShard(u: Unit): void {
    if (u.shard) {
      this.shards.push({ id: this.nextShardId++, x: u.x, y: u.y, amount: u.shard, path: [], pathVersion: -1 });
      this.log(t().log.shardDropped(unitName(u)), 'info', { x: u.x, y: u.y });
    }
    u.shard = 0;
  }

  /** A grounded flyer counts as a hero on foot for every tower, trap and effect, though it still moves through the air. */
  isFlying(e: Entity): boolean {
    return !isBuilding(e) && !!UNIT_STATS[e.kind].flying && !hasStatus(e, 'grounded');
  }

  /** An idle Digling waiting beside the Ember Core hides inside it, out of every hero's reach. */
  isSheltered(u: Unit): boolean {
    if (u.kind !== 'digling' || (u.activity !== 'idle' && u.activity !== 'flee') || u.path.length > 0) return false;
    return this.grid.neighbors4(this.tileOf(u)).some((n) => this.grid.occupant[n] === this.heart.id);
  }

  /** Under a Shadow Queen's shroud a hero is stealthed while no keeper tower stands within the shroud's reach; the Queen herself always is. */
  isStealthed(u: Unit): boolean {
    if (!hasStatus(u, 'shroud')) return false;
    if (u.champion && CHAMPIONS[u.champion].stealth) return true;
    const reach = statusStrength(u, 'shroud');
    return !this.buildings.some((b) => b.faction === 'keeper' && b.built && !b.dead && !b.ruined && !!BUILDINGS[b.kind].attack && this.distanceTo(u, b) <= reach);
  }

  /**
   * Flyers can only be hit by ranged creatures and anti-air towers; siege engines only go for buildings; heroes never strike the Ember Core, they breach it.
   * Keeper towers and creatures leave the ethereal and the spellproof alone when their hits could not hurt them.
   */
  canHit(attacker: Unit | Building, target: Entity): boolean {
    if ((target === this.heart && attacker.faction === 'hero') || target === this.portal) return false;
    if (isBuilding(target) && target.ruined) return false;
    if (!isBuilding(target) && (this.isSheltered(target) || target.smokeTimer)) return false;
    if (!isBuilding(target) && target.burrowed && !(isBuilding(attacker) && this.towerAttack(attacker)?.seismic)) return false;
    if (!isBuilding(target) && this.isStealthed(target) && !revealed(this, target)) return false;
    if (!isBuilding(attacker) && UNIT_STATS[attacker.kind].siege && !isBuilding(target)) return false;
    if (!isBuilding(target) && attacker.faction === 'keeper' && !this.canHurt(attacker, target)) return false;
    if (!this.isFlying(target)) return true;
    return isBuilding(attacker) ? !!this.towerAttack(attacker)?.air : UNIT_STATS[attacker.kind].range > 4;
  }

  /** A Shielded hero's barrier soaks what is left after every multiplier, until it is spent. The `source` tower earns XP for the share of the hero's max HP it took. */
  damage(target: Entity, amount: number, soulMul = 1, element?: Element, source?: Building): void {
    if (target.dead) return;
    if (!isBuilding(target) && target.shieldTimer) amount *= target.shieldMul ?? 1;
    if (!isBuilding(target) && hasStatus(target, 'mark')) amount *= CONFIG.markDamageMul;
    if (!isBuilding(target) && source && hasStatus(target, 'exposed')) amount *= CONFIG.exposedDamageMul;
    if (!isBuilding(target) && target.faction === 'hero') amount *= 1 + this.exposure(target);
    if (!isBuilding(target) && element) amount *= weakness(target, element);
    if (!isBuilding(target) && target.barrier) {
      const soaked = Math.min(target.barrier, amount);
      target.barrier -= soaked;
      amount -= soaked;
    }
    if (source && !isBuilding(target) && amount > 0) {
      this.gainTowerXp(source, Math.min(amount, target.hp) / target.maxHp);
      if (target.champion) (target.damagedBy ??= new Set()).add(source.id);
    }
    target.hp -= amount;
    if (target === this.heart) this.effect({ type: 'coreHit', amount });
    if (target.hp > 0) {
      if (!isBuilding(target)) {
        this.championRally(target);
        this.smoke(target);
      }
      return;
    }
    if (isBuilding(target) && target.faction === 'keeper' && leavesRuin(target.kind)) return this.ruin(target);
    target.dead = true;
    const base = isBuilding(target) ? (BUILDINGS[target.kind].souls ?? 0) : target.faction === 'hero' ? UNIT_STATS[target.kind].souls + (target.champion ? CONFIG.championBounty : 0) : 0;
    const souls = Math.round(base * soulMul);
    this.effect({ type: 'death', id: target.id, ...this.center(target), kind: target.kind, faction: target.faction, souls });
    if (isBuilding(target)) {
      this.earn('souls', souls);
      if (target.faction === 'hero') this.log(t().log.heroBuildingDestroyed(t().buildings[target.kind].name), 'info', this.center(target));
      else this.log(t().log.buildingDestroyed(t().buildings[target.kind].name), 'critical', this.center(target));
      this.removeBuilding(target);
    } else if (target.faction === 'hero') {
      this.stats.kills[target.kind] = (this.stats.kills[target.kind] ?? 0) + 1;
      this.recover(target);
      this.earn('souls', souls);
      this.earn('gold', souls * this.plunderAt(target));
      if (target.champion) this.log(t().log.championFallen(unitName(target), CONFIG.championBounty), 'info', { x: target.x, y: target.y });
      else this.log(t().log.heroSlain(unitName(target)), 'routine', { x: target.x, y: target.y });
      if (UNIT_STATS[target.kind].jam) this.effect({ type: 'jamBroken', x: target.x, y: target.y, radius: UNIT_STATS[target.kind].jam! });
      if (target.champion) {
        for (const id of target.damagedBy ?? []) {
          const b = this.building(id);
          if (b) this.gainTowerXp(b, CONFIG.championTowerXp);
        }
        this.endBuff(target);
        for (const h of this.heroes()) if (h.wave === target.wave) applyStatus(h, 'shaken', CONFIG.shakenTime, CONFIG.shakenSlow);
        this.effect({ type: 'buffBroken', champion: target.champion, x: target.x, y: target.y });
        const kind = RELIC_KINDS[Math.floor(this.rng() * RELIC_KINDS.length)];
        this.dropRelic(target, kind);
        this.effect({ type: 'relicDropped', kind, x: target.x, y: target.y });
        this.log(t().log.relicDropped(unitName(target), t().relics[kind].name), 'critical', { x: target.x, y: target.y });
      }
      if (hasStatus(target, 'mark')) this.raiseDead(target);
      if (hasStatus(target, 'poison') && this.techs.has('contagion')) this.passPoison(target);
    } else {
      if (target.relic) this.dropRelic(target, target.relic);
      this.log(t().log.creatureKilled(unitName(target)), 'routine', { x: target.x, y: target.y });
    }
  }

  /** The slain Marked hero rises as a skeleton fighting for the keeper, unless a living Priest is close enough to lay it to rest. */
  private raiseDead(hero: Unit): void {
    if (this.heroes().some((p) => p.kind === 'priest' && Math.hypot(p.x - hero.x, p.y - hero.y) <= CONFIG.raiseDeadPriestRange)) return;
    const s = this.spawnUnit('skeleton', this.tileOf(hero));
    if (!this.grid.isWalkable(this.tileOf(s))) this.evict(s);
    s.hp = s.maxHp = hero.maxHp * CONFIG.raiseDeadShare;
    s.raised = { damage: this.damageOf(hero) * CONFIG.raiseDeadShare, time: this.techs.has('graveCall') ? TECH_EFFECTS.graveCall.raiseDeadTime : CONFIG.raiseDeadTime };
  }

  /** Extra share of damage the hero takes from everything: feared under a mastered Dread Totem, silenced by a mastered Hush Totem. */
  private exposure(u: Unit): number {
    const feared = hasStatus(u, 'fear');
    let fear = 0;
    let silence = 0;
    for (const b of this.buildings) {
      if (b.level < 4 || b.faction !== 'keeper' || !b.built || b.dead || !this.isPowered(b)) continue;
      const a = this.towerAttack(b);
      if (!a) continue;
      if (feared && a.fearedDamage) fear = Math.max(fear, a.fearedDamage);
      if (a.silence && a.silencedDamage && this.distanceTo(u, b) <= this.towerRange(b)) silence = Math.max(silence, a.silencedDamage);
    }
    return fear + silence;
  }

  /** Contagion: the slain hero's poison stacks pass to the nearest living hero, still earning the tower that laid them XP. */
  private passPoison(dead: Unit): void {
    const near = (o: Unit) => Math.hypot(o.x - dead.x, o.y - dead.y);
    const next = this.heroes().sort((p, q) => near(p) - near(q) || p.id - q.id)[0];
    if (!next) return;
    this.poison(next, dead.statuses.poison!.stacks);
    this.claim(next, 'poison', dead.statuses.poison!.source);
  }

  private dropRelic(at: Point, kind: RelicKind): void {
    this.relicDrops.push({ id: this.nextRelicId++, x: at.x, y: at.y, kind });
  }

  /** Poison halves every heal the unit receives; a hushed unit receives none. */
  heal(u: Unit, amount: number): void {
    if (hasStatus(u, 'hushed')) return;
    u.hp = Math.min(u.maxHp, u.hp + amount * (hasStatus(u, 'poison') ? CONFIG.poisonHealMul : 1));
  }

  /** A hero joining its wave takes on the buff of every living champion of it; a champion joining hands its own to the whole wave. */
  joinWave(u: Unit): void {
    const wave = this.heroes().filter((h) => h.wave === u.wave);
    for (const c of wave) {
      if (!c.champion) continue;
      const { status, strength, immune } = CHAMPIONS[c.champion].buff;
      for (const h of c === u ? wave : [u]) {
        if (status === 'skyborne' && UNIT_STATS[h.kind].flying && !hasStatus(h, status)) scaleHp(h, 1 + strength);
        applyStatus(h, status, Infinity, strength);
        for (const kind of immune ?? []) clearStatus(h, kind);
      }
    }
  }

  /** The champion's buff leaves its wave the moment the champion does. */
  private endBuff(champion: Unit): void {
    const { status, strength } = CHAMPIONS[champion.champion!].buff;
    for (const h of [...this.heroes(), ...this.swallowed()]) {
      if (h.wave !== champion.wave) continue;
      if (status === 'skyborne' && UNIT_STATS[h.kind].flying && hasStatus(h, status)) scaleHp(h, 1 / (1 + strength));
      clearStatus(h, status);
    }
  }

  /** A healing champion, at half health, heals every hero around her once; silenced, she saves it for a later hit. */
  private championRally(u: Unit): void {
    const radius = u.champion && CHAMPIONS[u.champion].healRadius;
    if (!radius || u.championSpent || u.hp > u.maxHp / 2 || silenced(this, u)) return;
    u.championSpent = true;
    for (const h of this.heroes()) {
      if (Math.hypot(h.x - u.x, h.y - u.y) > radius) continue;
      this.heal(h, h.maxHp - h.hp);
      this.shots.push({ fromX: u.x, fromY: u.y, toX: h.x, toY: h.y, time: this.time, kind: 'heal' });
    }
    this.log(t().log.healingLight(unitName(u)), 'info', { x: u.x, y: u.y });
  }

  /** Ticks a champion's recurring ability: Aldric's Shield Wall or Elune's Mending Light. */
  private championAbility(u: Unit, dt: number): void {
    const { shieldWall, mendingLight, healRadius } = CHAMPIONS[u.champion!];
    const every = shieldWall?.every ?? mendingLight?.every;
    if (every === undefined) return;
    u.abilityTimer = (u.abilityTimer ?? every) - dt;
    if (u.abilityTimer > 0) return;
    if (mendingLight && silenced(this, u)) {
      u.abilityTimer = 0;
      return;
    }
    u.abilityTimer += every;
    const near = (radius: number) => this.heroes().filter((h) => Math.hypot(h.x - u.x, h.y - u.y) <= radius);
    if (shieldWall) {
      for (const h of near(shieldWall.radius)) {
        h.shieldTimer = shieldWall.duration;
        h.shieldMul = shieldWall.damageMul;
      }
      this.effect({ type: 'ability', ability: 'shieldWall', x: u.x, y: u.y });
      this.log(t().log.shieldWall(unitName(u)), 'info', { x: u.x, y: u.y });
      return;
    }
    for (const h of near(healRadius ?? 0)) {
      this.heal(h, h.maxHp * mendingLight!.heal);
      this.shots.push({ fromX: u.x, fromY: u.y, toX: h.x, toY: h.y, time: this.time, kind: 'heal' });
    }
    this.effect({ type: 'ability', ability: 'mendingLight', x: u.x, y: u.y });
    this.log(t().log.mendingLight(unitName(u)), 'info', { x: u.x, y: u.y });
  }

  /** A silenced cleanser holds its cleanse until the silence lifts; a Mark from a Hexbind stays. */
  private cleanse(u: Unit, dt: number): void {
    const { every, radius, statuses } = UNIT_STATS[u.kind].cleanse!;
    u.abilityTimer = (u.abilityTimer ?? every) - dt;
    if (u.abilityTimer > 0) return;
    if (silenced(this, u)) {
      u.abilityTimer = 0;
      return;
    }
    u.abilityTimer += every;
    const lifted = (h: Unit) => statuses.filter((k) => hasStatus(h, k) && !h.statuses[k]!.bound);
    for (const h of this.heroes()) {
      if (Math.hypot(h.x - u.x, h.y - u.y) > radius || lifted(h).length === 0) continue;
      for (const k of lifted(h)) clearStatus(h, k);
      this.shots.push({ fromX: u.x, fromY: u.y, toX: h.x, toY: h.y, time: this.time, kind: 'heal' });
    }
  }

  /** Kestrel's Smoke: once, when she drops low, she slips out of every attacker's sight. */
  private smoke(u: Unit): void {
    const smoke = u.champion && CHAMPIONS[u.champion].smoke;
    if (!smoke || u.championSpent || u.hp >= u.maxHp * smoke.below) return;
    u.championSpent = true;
    u.smokeTimer = smoke.duration;
    this.effect({ type: 'ability', ability: 'smoke', x: u.x, y: u.y });
    this.log(t().log.smoke(unitName(u)), 'info', { x: u.x, y: u.y });
  }

  effect(e: GameEffect): void {
    this.effects.push(e);
    if (this.effects.length > 200) this.effects.shift();
  }

  log(text: string, level: MessageLevel = 'info', at?: Point): void {
    this.messages.push({ text, time: this.time, level, at });
    if (this.messages.length > 50) this.messages.shift();
  }

  private evict(u: Unit): void {
    const tile = this.nearestWalkable(this.tileOf(u));
    u.x = this.grid.x(tile);
    u.y = this.grid.y(tile);
    u.path = [];
  }

  /** Lets every hero a Bog Maw holds out at its edge. */
  private releaseBelly(b: Building): void {
    for (const u of [...(b.belly ?? [])]) this.disgorge(b, u);
  }

  /** Puts every sheltered creature back on the ground next to the building. */
  private ejectGarrison(b: Building): void {
    if (b.garrison.length === 0) return;
    const spots = this.tilesAround(b);
    b.garrison.forEach((u, k) => {
      const tile = spots.length ? spots[k % spots.length] : this.nearestWalkable(this.grid.idx(b.x, b.y));
      u.x = this.grid.x(tile);
      u.y = this.grid.y(tile);
      u.path = [];
      u.activity = 'idle';
      u.thinkTimer = 0;
      this.units.push(u);
      this.unitsVersion++;
    });
    b.garrison = [];
    this.refreshMaxHp(b);
  }

  private nearestWalkable(from: number): number {
    const path = findPath(this.grid, from, (i) => this.grid.isWalkable(i), (i) => (this.grid.isOpen(i) ? 1 : Infinity));
    return path ? path[path.length - 1] : from;
  }

  /** A fallen tower or Archive stays as rubble anyone can walk over, so it never walls off a route while it cannot be fought, until it has mended itself back up (`selfRepair`). */
  private ruin(b: Building): void {
    this.ejectGarrison(b);
    this.releaseBelly(b);
    b.hp = 0;
    b.built = false;
    b.ruined = true;
    b.cooldown = 0;
    b.surge = 0;
    for (const i of this.footprint(b)) this.grid.setOccupant(i, b.id, true);
    this.refreshPower();
    this.log(t().log.towerRuined(t().buildings[b.kind].name), 'critical', this.center(b));
  }

  /** Diglings patch up a damaged farm, quarry, Mine or Burrow for free. */
  mend(b: Building, amount: number): void {
    b.hp = Math.min(b.maxHp, b.hp + amount);
  }

  /** A powered tower or Archive slowly mends itself, also as a ruin, which rises again once it is back to `CONFIG.towerReviveShare` of its max HP. */
  private selfRepair(b: Building, dt: number): void {
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * CONFIG.towerRegen * dt);
    if (!b.ruined || b.hp < b.maxHp * CONFIG.towerReviveShare) return;
    b.ruined = false;
    b.built = true;
    this.occupy(b);
    this.refreshPower();
    this.log(t().log.repaired(t().buildings[b.kind].name), 'info', this.center(b));
  }

  private removeBuilding(b: Building): void {
    this.ejectGarrison(b);
    this.releaseBelly(b);
    b.dead = true;
    for (const i of this.footprint(b)) if (this.grid.occupant[i] === b.id) this.grid.setOccupant(i, -1);
    this.buildings.splice(this.buildings.indexOf(b), 1);
    this.refreshPower();
  }

  private updateBuildings(dt: number): void {
    for (const b of [...this.buildings]) {
      if (b.dead) continue;
      if (!b.built) {
        if (b.faction === 'hero') this.advanceConstruction(b, dt);
        else if (b.ruined && this.isPowered(b)) this.selfRepair(b, dt);
        continue;
      }
      if (b.belly?.length) updateBelly(this, b, dt);
      // Counts down with or without power, so a Volley cannot be saved up by cutting the tower off.
      if (b.quickened) b.quickened = Math.max(0, b.quickened - dt);
      if (!this.isPowered(b)) {
        this.damage(b, b.maxHp * CONFIG.unpoweredDecay * dt);
        continue;
      }
      if (leavesRuin(b.kind) && b.faction === 'keeper') this.selfRepair(b, dt);
      if (BUILDINGS[b.kind].attack) updateTower(this, b, dt);
      if (BUILDINGS[b.kind].trap) updateTrap(this, b, dt);
      if (BUILDINGS[b.kind].watch) updateWatch(this, b);
      if (this.produce(b) && this.producing(b)) this.grow(b, dt);
      if (b.levelUp && this.advanceItem(b, b.levelUp, dt)) b.levelUp = null;
      const running = b.queue.slice(0, BUILDINGS[b.kind].parallel ? b.level : 1);
      const done = running.filter((item) => this.advanceItem(b, item, dt));
      for (const item of done) b.queue.splice(b.queue.indexOf(item), 1);
    }
  }

  /** Works on one queued item for `dt` and applies it once done; true when it is finished. */
  private advanceItem(b: Building, item: QueueItem, dt: number): boolean {
    if (item.type === 'unit' && b.faction === 'keeper' && UNIT_STATS[item.unit].pop > 0 && this.popUsed() + UNIT_STATS[item.unit].pop > this.popCap()) {
      if (!this.popWarned) this.log(t().log.popLimit);
      this.popWarned = true;
      return false;
    }
    item.remaining -= dt;
    if (item.remaining > 0) return false;
    if (item.type === 'unit') {
      if (!this.completeUnit(b, item.unit)) return false;
      this.popWarned = false;
    } else if (item.type === 'upgrade') {
      const extra = b.maxHp * (CONFIG.upgradeHpMul - 1);
      const up = this.nextUpgrade(b)!;
      b.level++;
      b.maxHp += extra;
      b.hp += extra;
      this.effect({ type: 'upgraded', building: b.id, ...this.center(b) });
      this.log(t().log.upgraded(t().buildings[b.kind].name, upgradeName(b.kind, up)));
    } else if (item.type === 'branch') {
      b.level = 3;
      b.branch = item.branch;
      this.effect({ type: 'upgraded', building: b.id, ...this.center(b) });
      this.log(t().log.specialised(t().buildings[b.kind].name, t().buildings[b.kind].branches![item.branch].name));
    } else if (item.type === 'mastery') {
      b.level = 4;
      this.effect({ type: 'upgraded', building: b.id, ...this.center(b) });
      this.log(t().log.mastered(t().buildings[b.kind].name, t().masteryName(t().buildings[b.kind].branches![b.branch].name)));
    } else {
      const ranks = this.buildings.map((o) => this.towerRank(o));
      const slots = this.spellSlotCount();
      this.techs.add(item.tech);
      this.log(item.tech.startsWith('era') ? t().log.newEra(t().eras[this.era()]) : t().log.researched(t().techs[item.tech].name));
      if (this.spellSlotCount() > slots) this.log(t().log.spellSlotOpened);
      this.buildings.forEach((o, k) => this.rankChanged(o, ranks[k]));
    }
    return true;
  }

  private completeUnit(b: Building, kind: UnitKind): boolean {
    const spots = this.tilesAround(b);
    if (spots.length === 0) return false;
    const rally = b.rally;
    const dist = (i: number) => (rally >= 0 ? Math.hypot(this.grid.x(i) - this.grid.x(rally), this.grid.y(i) - this.grid.y(rally)) : 0);
    const tile = spots.reduce((best, i) => (dist(i) < dist(best) ? i : best), spots[0]);
    const u = this.spawnUnit(kind, tile);
    if (b.faction !== 'keeper' || rally < 0 || kind === 'digling') return true;
    const tower = this.rallyTower(rally);
    if (!tower) this.orderMove([u.id], rally);
    else if (this.orderGarrison([u.id], tower.id) === 0) {
      const near = this.tilesAround(tower)[0];
      if (near !== undefined) this.orderMove([u.id], near);
    }
    return true;
  }

  /** Losing every worker would end the game slowly and hopelessly, so the Core always grows lost Diglings back, for free. */
  private refillDiglings(dt: number): void {
    if (this.diglingCount() >= this.diglingFloor) {
      this.refillTimer = CONFIG.diglingRefill;
      return;
    }
    this.refillTimer -= dt;
    const spot = this.tilesAround(this.heart)[0];
    if (this.refillTimer > 0 || spot === undefined) return;
    this.refillTimer = CONFIG.diglingRefill;
    this.spawnUnit('digling', spot);
    this.log(t().log.diglingGrown(this.coreName()));
  }

  private updateMana(dt: number): void {
    this.mana = Math.min(this.manaCap(), this.mana + this.manaRegen() * dt);
    for (const k of Object.keys(this.spellCooldown) as SpellKind[]) this.spellCooldown[k] = Math.max(0, this.spellCooldown[k] - dt);
  }

  private updateIncome(dt: number): void {
    for (const b of this.buildings) {
      if ((b.kind !== 'burrow' && b.kind !== 'heart') || b.faction !== 'keeper' || !b.built || b.dead || !this.isPowered(b) || (b.kind === 'burrow' && !this.producing(b))) continue;
      b.payTimer = (b.payTimer ?? 0) + dt;
      if (b.payTimer < CONFIG.burrowPayInterval) continue;
      b.payTimer -= CONFIG.burrowPayInterval;
      const resource = b.kind === 'heart' ? 'fungus' : 'gold';
      const chunk = Math.round((b.kind === 'heart' ? CONFIG.coreFungus : this.burrowGold(b)) * CONFIG.burrowPayInterval);
      this.earn(resource, chunk);
      this.effect({ type: 'deliver', ...this.center(b), resource, amount: chunk });
    }
  }

  /** Turns the goals on for a game that started without them; goals already reached are never paid twice. */
  showObjectives(): void {
    if (this.objective < 0) this.objective = 0;
  }

  private updateObjective(): void {
    const goal = OBJECTIVES[this.objective];
    if (!goal || !goal.done(this)) return;
    const { resource, amount } = goal.reward;
    this.earn(resource, amount);
    this.log(t().log.goalReached(t().objectives[goal.id], t().resourceAmount(amount, resource)));
    this.objective++;
    if (this.objective === OBJECTIVES.length) this.log(t().log.goalsDone);
  }

  private updateUpkeep(dt: number): void {
    if (this.upkeep() === 0) this.hungry = false;
    this.upkeepDebt += this.upkeep() * dt;
    const due = Math.floor(this.upkeepDebt);
    if (due === 0) return;
    const hungry = this.resources.fungus < due;
    if (hungry && !this.hungry) this.log(t().log.starving);
    if (!hungry && this.hungry) this.log(t().log.fed);
    this.hungry = hungry;
    this.resources.fungus = Math.max(0, this.resources.fungus - due);
    this.upkeepDebt -= due;
  }
}
