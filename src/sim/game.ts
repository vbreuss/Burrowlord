import { updateCreature, updateDigling, updateHero } from './ai';
import { CONFIG, ROOM_COST, UNIT_STATS, unitName, type WaveDef } from './config';
import type { Grid } from './grid';
import { generateMap } from './map';
import { findPath } from './path';
import { createRng, type Rng } from './rng';
import { Room, Tile, type Stance, type Unit, type UnitKind } from './types';

export type Status = 'playing' | 'won' | 'lost';

export interface Message {
  text: string;
  time: number;
}

export interface GameOptions {
  seed?: number;
  gold?: number;
  diglings?: number;
  waves?: WaveDef[];
}

export class Game {
  readonly rng: Rng;
  readonly units: Unit[] = [];
  readonly hand: Unit[] = [];
  readonly messages: Message[] = [];
  readonly waves: WaveDef[];
  readonly heartIdx: number;
  readonly portalIdx: number;
  readonly gateIdx: number;
  readonly revealed: Uint8Array;
  /** Bumped whenever new tiles are revealed. */
  visionVersion = 0;
  gold: number;
  heartHp: number = CONFIG.heartHp;
  time = 0;
  status: Status = 'playing';
  waveIndex = 0;
  /** Tile of the War Banner, or -1. */
  banner = -1;
  spawnTimer: number = CONFIG.firstSpawnDelay;
  paydayTimer: number = CONFIG.paydayInterval;
  private nextId = 1;
  private portalWasActive = false;
  private lastFullWarning = -Infinity;
  private roomCounts: number[] = [];
  private roomCountsVersion = -1;
  private visionGridVersion = -1;
  private bannerDebt = 0;

  constructor(
    readonly grid: Grid,
    options: GameOptions = {},
  ) {
    this.rng = createRng(options.seed ?? 1);
    this.gold = options.gold ?? CONFIG.startGold;
    this.waves = options.waves ?? CONFIG.waves;
    this.heartIdx = grid.tiles.indexOf(Tile.Heart);
    if (this.heartIdx < 0) throw new Error('Map has no Dungeon Heart');
    this.portalIdx = grid.tiles.indexOf(Tile.Portal);
    this.gateIdx = grid.tiles.indexOf(Tile.HeroGate);
    this.revealed = new Uint8Array(grid.size);
    if (this.portalIdx >= 0) this.revealAround(this.portalIdx, 1);
    this.updateVision();
    const spots = this.heartSpots();
    const count = options.diglings ?? CONFIG.startDiglings;
    for (let k = 0; k < count && spots.length > 0; k++) this.spawnUnit('digling', spots[k % spots.length]);
  }

  static create(seed: number): Game {
    return new Game(generateMap(seed), { seed });
  }

  // ---- queries ----

  tileOf(u: Unit): number {
    return this.grid.idx(Math.round(u.x), Math.round(u.y));
  }

  countRoom(room: Room): number {
    if (this.roomCountsVersion !== this.grid.version) {
      this.roomCounts = [0, 0, 0, 0, 0];
      for (let i = 0; i < this.grid.size; i++) this.roomCounts[this.grid.rooms[i]]++;
      this.roomCountsVersion = this.grid.version;
    }
    return this.roomCounts[room];
  }

  roomTiles(room: Room): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.grid.size; i++) if (this.grid.rooms[i] === room) out.push(i);
    return out;
  }

  creatures(includeHand = false): Unit[] {
    const pool = includeHand ? [...this.units, ...this.hand] : this.units;
    return pool.filter((u) => !u.dead && u.faction === 'keeper' && u.kind !== 'digling');
  }

  heroes(): Unit[] {
    return this.units.filter((u) => !u.dead && u.faction === 'hero');
  }

  diglingCount(): number {
    return [...this.units, ...this.hand].filter((u) => !u.dead && u.kind === 'digling').length;
  }

  diglingCost(): number {
    return CONFIG.diglingBaseCost + CONFIG.diglingCostStep * this.diglingCount();
  }

  storageCapacity(): number {
    return CONFIG.heartStorage + CONFIG.treasuryTileStorage * this.countRoom(Room.Treasury);
  }

  isPortalActive(): boolean {
    return this.portalIdx >= 0 && this.grid.neighbors4(this.portalIdx).some((n) => this.grid.tiles[n] === Tile.Claimed);
  }

  isClaimable(i: number): boolean {
    const g = this.grid;
    return g.tiles[i] === Tile.Floor && g.neighbors4(i).some((n) => g.tiles[n] === Tile.Claimed || g.tiles[n] === Tile.Heart);
  }

  isStorage(i: number): boolean {
    return this.grid.isWalkable(i) && (this.grid.rooms[i] === Room.Treasury || this.grid.neighbors4(i).includes(this.heartIdx));
  }

  nextWaveIn(): number | null {
    const wave = this.waves[this.waveIndex];
    return wave ? Math.max(0, wave.at - this.time) : null;
  }

  // ---- player commands ----

  /**
   * Marks diggable tiles in the rectangle; if the first tile was already marked the whole rectangle is unmarked instead.
   * Unexplored tiles are always markable so the mark gives nothing away; vision drops it if the tile proves undiggable.
   */
  markDigRect(x0: number, y0: number, x1: number, y1: number): void {
    const markable = (i: number) => !this.revealed[i] || this.grid.isDiggable(i);
    const tiles = this.grid.tilesInRect(x0, y0, x1, y1).filter(markable);
    const first = this.grid.idx(x0, y0);
    const on = !(markable(first) && this.grid.marked[first]);
    for (const i of tiles) this.grid.setMarked(i, on);
  }

  buildRoomRect(x0: number, y0: number, x1: number, y1: number, room: Room): number {
    const cost = ROOM_COST[room];
    let built = 0;
    for (const i of this.grid.tilesInRect(x0, y0, x1, y1)) {
      if (this.grid.tiles[i] !== Tile.Claimed || this.grid.rooms[i] !== Room.None) continue;
      if (this.gold < cost) {
        this.log('Not enough gold.');
        break;
      }
      this.gold -= cost;
      this.grid.setRoom(i, room);
      built++;
    }
    return built;
  }

  sellRoomRect(x0: number, y0: number, x1: number, y1: number): number {
    let refund = 0;
    for (const i of this.grid.tilesInRect(x0, y0, x1, y1)) {
      const room = this.grid.rooms[i] as Room;
      if (room === Room.None) continue;
      refund += Math.floor(ROOM_COST[room] * CONFIG.sellRefund);
      this.grid.setRoom(i, Room.None);
    }
    this.gold += refund;
    return refund;
  }

  summonDigling(): boolean {
    if (this.diglingCount() >= CONFIG.maxDiglings) {
      this.log('You cannot control any more diglings.');
      return false;
    }
    const cost = this.diglingCost();
    if (this.gold < cost) {
      this.log('Not enough gold.');
      return false;
    }
    const spots = this.heartSpots();
    if (spots.length === 0) return false;
    this.gold -= cost;
    this.spawnUnit('digling', spots[Math.floor(this.rng() * spots.length)]);
    return true;
  }

  pickUp(id: number): boolean {
    const k = this.units.findIndex((u) => u.id === id);
    const u = this.units[k];
    if (!u || u.dead || u.faction !== 'keeper' || u.activity === 'leave' || this.hand.length >= CONFIG.handCapacity) return false;
    this.units.splice(k, 1);
    u.path = [];
    u.activity = 'idle';
    u.target = -1;
    u.thinkTimer = 0;
    this.hand.push(u);
    return true;
  }

  drop(tile: number): boolean {
    if (this.hand.length === 0 || this.grid.tiles[tile] !== Tile.Claimed) return false;
    const u = this.hand.pop()!;
    u.x = this.grid.x(tile);
    u.y = this.grid.y(tile);
    this.units.push(u);
    return true;
  }

  slap(id: number): boolean {
    const u = this.units.find((o) => o.id === id);
    if (!u || u.dead || u.faction !== 'keeper') return false;
    u.hp = Math.max(1, u.hp - u.maxHp * CONFIG.slapDamageFrac);
    u.slapTimer = CONFIG.slapDuration;
    if (u.kind !== 'digling') u.happiness = Math.max(0, u.happiness - CONFIG.slapHappinessLoss);
    return true;
  }

  // ---- combat commands ----

  /** Own creatures among the given ids that can take orders (diglings only dig). */
  commandable(ids: number[]): Unit[] {
    return this.units.filter((u) => ids.includes(u.id) && !u.dead && u.faction === 'keeper' && u.kind !== 'digling' && u.activity !== 'leave');
  }

  /** Sends creatures to a tile, where they stay on guard. */
  orderMove(ids: number[], tile: number): number {
    if (!this.grid.isWalkable(tile)) return 0;
    const units = this.commandable(ids);
    for (const u of units) {
      u.stance = 'guard';
      u.anchor = tile;
      u.attackTarget = -1;
      u.activity = 'guard';
      u.path = findPath(this.grid, this.tileOf(u), (i) => i === tile, (i) => (this.grid.isWalkable(i) ? 1 : Infinity)) ?? [];
    }
    return units.length;
  }

  orderAttack(ids: number[], targetId: number): number {
    const target = this.units.find((u) => u.id === targetId);
    if (!target || target.dead || target.faction !== 'hero') return 0;
    const units = this.commandable(ids);
    for (const u of units) {
      u.attackTarget = targetId;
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

  /** Plants the War Banner (or moves it, for free) on an explored floor tile. */
  placeBanner(tile: number): boolean {
    if (!this.revealed[tile] || !this.grid.isWalkable(tile)) return false;
    if (this.banner < 0) {
      if (this.gold < CONFIG.bannerCost) {
        this.log('Not enough gold.');
        return false;
      }
      this.gold -= CONFIG.bannerCost;
      this.log('Your creatures rally to the War Banner!');
    }
    this.banner = tile;
    return true;
  }

  removeBanner(): void {
    this.banner = -1;
    this.bannerDebt = 0;
  }

  // ---- simulation ----

  step(dt: number): void {
    if (this.status !== 'playing') return;
    this.time += dt;
    this.checkPortal();
    this.updateSpawning(dt);
    this.updatePayday(dt);
    this.updateBanner(dt);
    this.updateWaves();
    this.assignBeds();
    for (const u of this.units) {
      if (u.dead) continue;
      u.cooldown = Math.max(0, u.cooldown - dt);
      u.slapTimer = Math.max(0, u.slapTimer - dt);
      if (u.faction === 'hero') updateHero(this, u, dt);
      else if (u.kind === 'digling') updateDigling(this, u, dt);
      else updateCreature(this, u, dt);
    }
    for (let k = this.units.length - 1; k >= 0; k--) if (this.units[k].dead) this.units.splice(k, 1);
    this.updateVision();

    if (this.heartHp <= 0) {
      this.status = 'lost';
      this.log('Your Dungeon Heart has been destroyed!');
    } else if (this.waves.length > 0 && this.waveIndex >= this.waves.length && this.heroes().length === 0) {
      this.status = 'won';
      this.log('All hero waves have been crushed. The realm is yours!');
    }
  }

  spawnUnit(kind: UnitKind, tile: number): Unit {
    const s = UNIT_STATS[kind];
    const u: Unit = {
      id: this.nextId++,
      kind,
      faction: s.faction,
      x: this.grid.x(tile),
      y: this.grid.y(tile),
      hp: s.hp,
      maxHp: s.hp,
      damage: s.damage,
      cooldown: 0,
      path: [],
      activity: 'idle',
      target: -1,
      timer: 0,
      thinkTimer: 0,
      carrying: 0,
      hunger: 0,
      energy: 100,
      happiness: CONFIG.startHappiness,
      bed: -1,
      xp: 0,
      level: 1,
      slapTimer: 0,
      digProgress: 0,
      stance: 'aggressive',
      anchor: -1,
      retreat: false,
      attackTarget: -1,
      dead: false,
    };
    this.units.push(u);
    return u;
  }

  digOut(i: number): void {
    this.grid.setTile(i, Tile.Floor);
  }

  /** Adds gold up to storage capacity and returns how much was actually stored. */
  addGold(amount: number): number {
    const accepted = Math.max(0, Math.min(amount, this.storageCapacity() - this.gold));
    this.gold += accepted;
    return accepted;
  }

  deposit(u: Unit): void {
    if (u.carrying <= 0) return;
    const accepted = this.addGold(u.carrying);
    if (accepted < u.carrying && this.time - this.lastFullWarning > 10) {
      this.log('Your treasury is full! Build more Treasury tiles.');
      this.lastFullWarning = this.time;
    }
    u.carrying = 0;
  }

  damageUnit(target: Unit, amount: number): void {
    if (target.dead) return;
    target.hp -= amount;
    if (target.hp <= 0) {
      target.dead = true;
      this.log(target.faction === 'hero' ? `A ${unitName(target)} has been slain.` : `Your ${unitName(target)} was killed!`);
    }
  }

  damageHeart(amount: number): void {
    this.heartHp = Math.max(0, this.heartHp - amount);
  }

  log(text: string): void {
    this.messages.push({ text, time: this.time });
    if (this.messages.length > 50) this.messages.shift();
  }

  /** Reveals everything within vision range of floor connected to the heart; revealed tiles stay revealed. */
  updateVision(): void {
    if (this.visionGridVersion === this.grid.version) return;
    this.visionGridVersion = this.grid.version;
    const g = this.grid;
    const seen = new Uint8Array(g.size);
    const queue = [this.heartIdx];
    seen[this.heartIdx] = 1;
    let changed = false;
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      changed = this.revealAround(i, CONFIG.visionRadius) || changed;
      for (const n of g.neighbors4(i)) {
        if (!seen[n] && g.isWalkable(n)) {
          seen[n] = 1;
          queue.push(n);
        }
      }
    }
    if (changed) this.visionVersion++;
  }

  private revealAround(i: number, r: number): boolean {
    let changed = false;
    for (const t of this.grid.tilesInRect(this.grid.x(i) - r, this.grid.y(i) - r, this.grid.x(i) + r, this.grid.y(i) + r)) {
      if (!this.revealed[t]) {
        this.revealed[t] = 1;
        if (this.grid.marked[t] && !this.grid.isDiggable(t)) this.grid.setMarked(t, false);
        changed = true;
      }
    }
    return changed;
  }

  private heartSpots(): number[] {
    const hx = this.grid.x(this.heartIdx);
    const hy = this.grid.y(this.heartIdx);
    return this.grid.tilesInRect(hx - 1, hy - 1, hx + 1, hy + 1).filter((i) => this.grid.isWalkable(i));
  }

  private checkPortal(): void {
    const active = this.isPortalActive();
    if (active && !this.portalWasActive) this.log('You have claimed a Portal. Creatures will come if you have a Lair and a Hatchery.');
    this.portalWasActive = active;
  }

  private updateSpawning(dt: number): void {
    const count = this.creatures(true).length;
    const canSpawn =
      this.isPortalActive() &&
      this.countRoom(Room.Hatchery) > 0 &&
      count < this.countRoom(Room.Lair) &&
      count < CONFIG.maxCreatures;
    if (!canSpawn) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = CONFIG.portalSpawnInterval;
    const kind: UnitKind = this.countRoom(Room.Training) > 0 && this.rng() < CONFIG.shadeChance ? 'shade' : 'gnasher';
    this.spawnUnit(kind, this.portalIdx);
    this.log(`A ${UNIT_STATS[kind].name} has arrived through the Portal.`);
  }

  private updatePayday(dt: number): void {
    this.paydayTimer -= dt;
    if (this.paydayTimer > 0) return;
    this.paydayTimer = CONFIG.paydayInterval;
    let paid = 0;
    let unpaid = 0;
    for (const c of this.creatures(true)) {
      const wage = UNIT_STATS[c.kind].wage * c.level;
      if (this.gold >= wage) {
        this.gold -= wage;
        paid += wage;
      } else {
        c.happiness = Math.max(0, c.happiness - CONFIG.unpaidPenalty);
        unpaid++;
      }
    }
    if (paid > 0 || unpaid > 0) this.log(`Payday: ${paid} gold paid${unpaid ? `, ${unpaid} creatures unpaid and angry!` : '.'}`);
  }

  private updateBanner(dt: number): void {
    if (this.banner < 0) return;
    this.bannerDebt += CONFIG.bannerUpkeep * dt;
    const due = Math.floor(this.bannerDebt);
    if (due === 0) return;
    if (this.gold < due) {
      this.removeBanner();
      this.log('You can no longer pay for the War Banner.');
      return;
    }
    this.gold -= due;
    this.bannerDebt -= due;
  }

  private updateWaves(): void {
    while (this.waveIndex < this.waves.length && this.time >= this.waves[this.waveIndex].at) {
      const wave = this.waves[this.waveIndex++];
      if (this.gateIdx < 0) continue;
      for (let k = 0; k < wave.squire; k++) this.spawnUnit('squire', this.gateIdx);
      for (let k = 0; k < wave.paladin; k++) this.spawnUnit('paladin', this.gateIdx);
      this.log(`Wave ${this.waveIndex}/${this.waves.length}: heroes are invading!`);
    }
  }

  private assignBeds(): void {
    const creatures = this.creatures(true);
    const taken = new Set<number>();
    for (const c of creatures) {
      if (c.bed >= 0 && this.grid.rooms[c.bed] !== Room.Lair) c.bed = -1;
      if (c.bed >= 0) taken.add(c.bed);
    }
    const homeless = creatures.filter((c) => c.bed < 0);
    if (homeless.length === 0) return;
    const free = this.roomTiles(Room.Lair).filter((i) => !taken.has(i));
    for (const c of homeless) {
      const bed = free.shift();
      if (bed === undefined) break;
      c.bed = bed;
    }
  }
}
