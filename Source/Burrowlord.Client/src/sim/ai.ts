import { attackElement, BUILDINGS, CHAMPIONS, CONFIG, digWorkFor, TECH_EFFECTS, UNIT_STATS, type TowerAttack, type TowerAwakening } from './config';
import type { Game } from './game';
import { updateCommand } from './commands';
import { findPath, type CostFn } from './path';
import { accepts, applyStatus, clearStatus, hasStatus, ignite, immunities, quake, regenerates, statusStrength } from './status';
import { isBuilding, RESOURCES, Tile, type Building, type Entity, type RelicDrop, type StatusKind, type Unit, type UnitKind } from './types';

function boost(g: Game, u: Unit): number {
  if (hasStatus(u, 'root')) return 0;
  const smoke = u.smokeTimer ? CHAMPIONS[u.champion!].smoke!.speedMul : 1;
  const hasted = u.modifiers?.includes('hasted') ? CONFIG.hastedSpeedMul : 1;
  return (1 - statusStrength(u, 'slow')) * (1 + statusStrength(u, 'swift')) * (1 + g.aura(u, 'speed')) * (1 - statusStrength(u, 'shaken')) * smoke * hasted * (u.shard ? CONFIG.shardCarrierSpeedMul : 1);
}

function slowDown(u: Unit, mul: number, seconds: number): void {
  applyStatus(u, 'slow', seconds, 1 - mul);
}

/** A feared hero lets go of its Core shard and gives up its jam and its path, to turn back the way it came. */
export function frighten(g: Game, u: Unit, seconds: number): void {
  if (!accepts(u, 'fear')) return;
  applyStatus(u, 'fear', seconds);
  g.dropShard(u);
  u.jam = undefined;
  u.path = [];
}

/** Raiders walk back towards their portal, heroes running home back towards the Core; thinking again the moment the fear ends. */
function cower(g: Game, u: Unit, dt: number, cost: CostFn): void {
  u.activity = 'flee';
  u.thinkTimer = 0;
  if (u.path.length === 0) u.path = backRoad(g, u, cost);
  moveAlongPath(g, u, dt);
}

/** The road back a feared hero walks: a raider's towards its portal, a hero running home's back towards the Core. */
function backRoad(g: Game, u: Unit, cost: CostFn): number[] {
  const goal = u.escaping ? g.heart : g.portal;
  if (!goal) return [];
  const grid = g.grid;
  return findPath(grid, g.tileOf(u), (i) => g.distanceTo({ x: grid.x(i), y: grid.y(i) }, goal) <= 2, cost)?.slice(1) ?? [];
}

function setIdle(u: Unit): void {
  u.activity = 'idle';
  u.target = -1;
  u.path = [];
  u.thinkTimer = 0;
}

/** Slow ground costs the time it takes to cross; lava-side tiles cost extra so units only skirt lava when it saves a detour. */
function stepCost(g: Game, i: number): number {
  return 1 / g.grid.speedAt(i) + (g.grid.nearLava(i) ? CONFIG.lavaPathPenalty : 0);
}

/** How the keeper's own units walk, through the keeper's towers too. */
export function walkCost(g: Game): CostFn {
  return (i) => (g.grid.isWalkable(i, true) ? stepCost(g, i) : Infinity);
}

/** Heroes tunnel: rock costs roughly the tiles they could have walked in the time it takes to dig it. */
export function heroCost(g: Game, u: Unit): CostFn {
  return heroCostFor(g, u.kind);
}

/** Every raider routes like a Squire, so all of them take the one route the player is shown. */
export function raidCost(g: Game): CostFn {
  return heroCostFor(g, 'squire');
}

/** Underground, rock and your buildings are no obstacle: only bedrock, water, chasms and the Ember Core itself are. */
function burrowCost(g: Game): CostFn {
  return (i) => (g.grid.isWalkable(i) ? stepCost(g, i) : g.grid.isDiggable(i) || (g.grid.occupant[i] >= 0 && g.grid.occupant[i] !== g.heart.id) ? 1 : Infinity);
}

function heroCostFor(g: Game, kind: UnitKind): CostFn {
  const stats = UNIT_STATS[kind];
  const digPenalty = CONFIG.heroDigWork * (stats.digMul ?? 1) * stats.speed;
  return (i) => {
    if (g.grid.isWalkable(i)) return stepCost(g, i);
    if (g.grid.isDiggable(i)) return 1 + digPenalty * hardness(g, i);
    return g.grid.occupant[i] >= 0 && g.grid.occupant[i] !== g.heart.id ? CONFIG.heroSmashCost : Infinity;
  };
}

/** How many times longer than plain rock a tile takes heroes to tunnel through. */
function hardness(g: Game, i: number): number {
  const t = g.grid.tiles[i];
  return t === Tile.Fortified ? g.fortifiedDigMul() : t === Tile.Granite ? CONFIG.graniteDigMul : 1;
}

/** Seconds this hero needs to tunnel through the tile. */
export function heroDigTime(g: Game, u: Unit, i: number): number {
  return (CONFIG.heroDigWork * (UNIT_STATS[u.kind].digMul ?? 1) * hardness(g, i)) / ((u.champion && CHAMPIONS[u.champion].siegeMul) || 1);
}

export function moveAlongPath(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  const stats = UNIT_STATS[u.kind];
  let step = stats.speed * boost(g, u) * (stats.flying ? 1 : grid.speedAt(g.tileOf(u))) * dt;
  const fullStep = step;
  let sidestepped = false;
  const under = !!u.burrowed;
  while (step > 0 && u.path.length > 0) {
    const next = u.path[0];
    if (!under && grid.isDiggable(next) && u.faction === 'hero' && !stats.flying) {
      if (u.target !== next) {
        u.target = next;
        u.digProgress = 0;
      }
      u.digProgress += dt;
      if (u.digProgress >= heroDigTime(g, u, next)) {
        g.digOut(next);
        u.digProgress = 0;
      }
      return;
    }
    const blocker = u.faction === 'hero' && !stats.flying && !under ? g.building(grid.occupant[next]) : undefined;
    if (blocker && !grid.isWalkable(next) && g.canHit(u, blocker)) {
      if (u.cooldown <= 0) {
        g.hit(u, blocker);
        u.cooldown = stats.cooldown;
      }
      return;
    }
    if (!stats.flying && !under && !grid.isWalkable(next, u.faction === 'keeper') && next !== g.tileOf(u)) {
      u.path = [];
      return;
    }
    const dx = grid.x(next) - u.x;
    const dy = grid.y(next) - u.y;
    const d = Math.hypot(dx, dy);
    const arrives = d <= step;
    const to = arrives ? { x: grid.x(next), y: grid.y(next) } : { x: u.x + (dx / d) * step, y: u.y + (dy / d) * step };
    const blocked = crowds(u) && !hasRoom(g, u, g.tileOf(to));
    if ((u.jam?.tile ?? -1) >= 0) {
      if (blocked) wait(g, u, (dt * step) / fullStep);
      return;
    }
    if (blocked) {
      if (sidestepped || !sidestep(g, u)) return wait(g, u, (dt * step) / fullStep);
      sidestepped = true;
      continue;
    }
    u.x = to.x;
    u.y = to.y;
    if (arrives) {
      u.path.shift();
      step -= d;
    } else step = 0;
  }
}

/** Heroes on foot take up room on the floor; flyers, creatures and Diglings pass through everyone. */
function crowds(u: Unit): boolean {
  return u.faction === 'hero' && !UNIT_STATS[u.kind].flying && !u.burrowed;
}

/**
 * Whether the hero may step onto the tile without overfilling it. Heroes there that are heading onto the hero's own tile
 * don't count, so two heroes meeting head-on in a tunnel swap places instead of blocking each other for good. A feared hero
 * gets no such pass, so turning back in a narrow way jams the heroes behind it.
 */
function hasRoom(g: Game, u: Unit, tile: number): boolean {
  const from = g.tileOf(u);
  if (tile === from) return true;
  const feared = hasStatus(u, 'fear');
  let load = UNIT_STATS[u.kind].crowd ?? 1;
  for (const o of g.units) {
    if (o !== u && !o.dead && crowds(o) && g.tileOf(o) === tile && (o.path[0] !== from || feared || hasStatus(o, 'fear'))) load += UNIT_STATS[o.kind].crowd ?? 1;
  }
  return load <= CONFIG.crowdCapacity;
}

/** How many tiles of its path a sidestepping hero looks ahead for a place to rejoin it. */
const REJOIN_LOOKAHEAD = 4;

/** One step to a neighbouring walkable tile, diagonals only where they don't cut a wall's corner. */
function canStep(g: Game, a: number, b: number): boolean {
  const grid = g.grid;
  const dx = grid.x(b) - grid.x(a);
  const dy = grid.y(b) - grid.y(a);
  if (Math.max(Math.abs(dx), Math.abs(dy)) !== 1 || !grid.isWalkable(b)) return false;
  return dx === 0 || dy === 0 || (grid.isWalkable(a + dx) && grid.isWalkable(a + dy * grid.width));
}

/** The nearest legal step from `i` back onto the path ahead, and the steps left to the goal from `i`, counted relative to the path's start. */
function rejoin(g: Game, ahead: number[], i: number): { k: number; left: number } | null {
  let best: { k: number; left: number } | null = null;
  ahead.forEach((p, k) => {
    const on = p === i;
    if (!on && !canStep(g, i, p)) return;
    const left = (on ? 0 : 1) - k;
    if (!best || left < best.left) best = { k: on ? k + 1 : k, left };
  });
  return best;
}

/** Steps a blocked hero aside onto a free neighbour no farther from its goal, the one closest to its path, and leads it back onto the path from there. */
function sidestep(g: Game, u: Unit): boolean {
  const grid = g.grid;
  const from = g.tileOf(u);
  const ahead = u.path.slice(0, REJOIN_LOOKAHEAD);
  const fromLeft = rejoin(g, ahead, from)?.left ?? 1;
  const offPath = (i: number) => Math.min(...ahead.map((p) => Math.hypot(grid.x(p) - grid.x(i), grid.y(p) - grid.y(i))));
  let best: { tile: number; k: number; left: number; off: number } | null = null;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!grid.inBounds(grid.x(from) + dx, grid.y(from) + dy)) continue;
      const tile = from + dx + dy * grid.width;
      if (!canStep(g, from, tile) || !hasRoom(g, u, tile)) continue;
      const back = rejoin(g, ahead, tile);
      if (!back || back.left > fromLeft) continue;
      const off = offPath(tile);
      if (!best || off < best.off || (off === best.off && back.left < best.left)) best = { tile, k: back.k, left: back.left, off };
    }
  }
  if (!best) return false;
  u.path = [best.tile, ...u.path.slice(best.k)];
  return true;
}

function wait(g: Game, u: Unit, seconds: number): void {
  const since = g.time - CONFIG.crowdedWindow;
  u.waits = (u.waits ?? []).filter(([at]) => at > since);
  u.waits.push([g.time, seconds]);
}

/** A hero that stood stuck behind others for long enough lately; a state of its movement, not a slow. */
export function isCrowded(g: Game, u: Unit): boolean {
  const since = g.time - CONFIG.crowdedWindow;
  return (u.waits ?? []).reduce((s, [at, seconds]) => (at > since ? s + seconds : s), 0) >= CONFIG.crowdedWait;
}

/** A hero crowded long enough digs out a side tile to widen the narrow way, standing still meanwhile; leaving the jam loses the work on that tile. */
function widenJam(g: Game, u: Unit, dt: number): void {
  if (!isCrowded(g, u)) {
    u.jam = undefined;
    return;
  }
  const jam = (u.jam ??= { since: g.time, dug: 0, tile: -1, progress: 0 });
  if (jam.tile >= 0 && !g.grid.isDiggable(jam.tile)) jam.tile = -1;
  if (jam.tile < 0) {
    if (g.time - jam.since < CONFIG.jamDigDelay || jam.dug >= CONFIG.jamDigMax) return;
    const tile = jamTile(g, u);
    if (tile < 0 || g.units.some((o) => o !== u && !o.dead && o.jam?.tile === tile)) return;
    jam.tile = tile;
    jam.progress = 0;
  }
  jam.progress += dt;
  if (jam.progress >= heroDigTime(g, u, jam.tile)) {
    g.digOut(jam.tile);
    jam.dug++;
    jam.tile = -1;
  }
}

/** The diggable tile beside the hero, off its path, nearest its goal; ties go to the lower index. Never a building's tile or the map's rim. */
function jamTile(g: Game, u: Unit): number {
  const grid = g.grid;
  const goal = u.path[u.path.length - 1];
  if (goal === undefined) return -1;
  const far = (i: number) => (grid.x(i) - grid.x(goal)) ** 2 + (grid.y(i) - grid.y(goal)) ** 2;
  const rim = (i: number) => grid.x(i) === 0 || grid.y(i) === 0 || grid.x(i) === grid.width - 1 || grid.y(i) === grid.height - 1;
  let best = -1;
  for (const i of grid.neighbors4(g.tileOf(u))) {
    if (!grid.isDiggable(i) || grid.occupant[i] >= 0 || rim(i) || u.path.includes(i)) continue;
    if (best < 0 || far(i) < far(best) || (far(i) === far(best) && i < best)) best = i;
  }
  return best;
}

// ---- combat ----

function inReach(g: Game, from: { x: number; y: number }, target: Entity, range: number): boolean {
  if (g.distanceTo(from, target) > range) return false;
  return range <= 4 || g.canSee(from, target);
}

function nearestEnemy(g: Game, u: Unit, range: number, accept: (e: Entity) => boolean): Entity | null {
  let best: Entity | null = null;
  let bestD = range;
  for (const e of g.hostiles(u.faction)) {
    if (!accept(e) || !g.canHit(u, e)) continue;
    const d = g.distanceTo(u, e);
    if (d <= bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

/**
 * Walks into attack reach of the target and strikes it. Returns false when it cannot be reached.
 * Raids use their own activity so that "no enemy nearby" does not cancel the march.
 */
export function pursue(g: Game, u: Unit, dt: number, target: Entity, cost: CostFn, activity: 'fight' | 'raid' = 'fight', range = UNIT_STATS[u.kind].range): boolean {
  if (inReach(g, u, target, range)) {
    u.activity = activity;
    u.path = [];
    if (u.cooldown <= 0) {
      u.cooldown = UNIT_STATS[u.kind].cooldown;
      g.hit(u, target);
    }
    return true;
  }
  u.thinkTimer -= dt;
  if (u.activity !== activity || u.thinkTimer <= 0 || u.path.length === 0) {
    const grid = g.grid;
    const path = findPath(grid, g.tileOf(u), (i) => inReach(g, { x: grid.x(i), y: grid.y(i) }, target, range), cost);
    if (!path) {
      if (u.activity === activity) setIdle(u);
      return false;
    }
    u.activity = activity;
    u.path = path.length > 1 ? path.slice(1) : path;
    u.thinkTimer = CONFIG.repathInterval;
  }
  moveAlongPath(g, u, dt);
  return true;
}

function engage(g: Game, u: Unit, dt: number, range: number, cost: CostFn, accept: (e: Entity) => boolean = () => true): boolean {
  const enemy = nearestEnemy(g, u, range, accept);
  if (!enemy) {
    if (u.activity === 'fight') setIdle(u);
    return false;
  }
  return pursue(g, u, dt, enemy, cost);
}

function healAllies(g: Game, u: Unit, dt: number, cost: CostFn): boolean {
  const stats = UNIT_STATS[u.kind];
  let patient: Unit | null = null;
  let worst = 1;
  for (const o of g.units) {
    if (o === u || o.dead || o.faction !== u.faction || o.hp >= o.maxHp || Math.hypot(o.x - u.x, o.y - u.y) > 16) continue;
    if (o.hp / o.maxHp < worst) {
      worst = o.hp / o.maxHp;
      patient = o;
    }
  }
  if (!patient) return false;
  if (Math.hypot(patient.x - u.x, patient.y - u.y) <= stats.range) {
    u.path = [];
    if (u.cooldown <= 0) {
      u.cooldown = stats.cooldown;
      g.heal(patient, stats.heal ?? 0);
      g.shots.push({ fromX: u.x, fromY: u.y, toX: patient.x, toY: patient.y, time: g.time, kind: 'heal' });
    }
    return true;
  }
  u.thinkTimer -= dt;
  if (u.thinkTimer <= 0 || u.path.length === 0) {
    const goal = g.tileOf(patient);
    u.thinkTimer = CONFIG.repathInterval;
    u.path = findPath(g.grid, g.tileOf(u), (i) => i === goal, cost) ?? [];
  }
  moveAlongPath(g, u, dt);
  return true;
}

function startRetreat(g: Game, u: Unit): void {
  const grid = g.grid;
  u.activity = 'retreat';
  u.attackTarget = -1;
  u.path = findPath(grid, g.tileOf(u), (i) => g.isNearHealer({ x: grid.x(i), y: grid.y(i) }), walkCost(g)) ?? [];
}

/**
 * Everything that interrupts a fighter, in priority order: recovering and retreating when hurt,
 * the player's attack order, and enemies (near the guard post for guards).
 */
function combat(g: Game, u: Unit, dt: number, cost: CostFn): boolean {
  const stats = UNIT_STATS[u.kind];
  const fights = stats.damage > 0;
  if (u.activity === 'recover') {
    if (u.hp < u.maxHp && g.healPower(u) > 0) {
      const cornered = fights && engage(g, u, dt, stats.range, cost);
      if (!cornered) u.activity = 'recover';
      return true;
    }
    setIdle(u);
  }
  if (u.retreat && u.hp < u.maxHp * CONFIG.retreatThreshold) {
    if (u.activity !== 'retreat') startRetreat(g, u);
    if (u.path.length > 0) {
      moveAlongPath(g, u, dt);
      return true;
    }
    if (g.healPower(u) > 0) {
      u.activity = 'recover';
      return true;
    }
  }
  if (!fights) return false;
  if (u.attackTarget >= 0) {
    const target = g.entity(u.attackTarget);
    if (target && !target.dead && g.canHit(u, target) && pursue(g, u, dt, target, cost)) return true;
    u.attackTarget = -1;
    setIdle(u);
  }
  if (u.stance === 'guard' && u.anchor >= 0) {
    const anchor = { x: g.grid.x(u.anchor), y: g.grid.y(u.anchor) };
    if (engage(g, u, dt, Infinity, cost, (e) => g.distanceTo(anchor, e) <= CONFIG.guardRadius)) return true;
  } else if (UNIT_STATS[u.kind].siege && (drawnByHorror(g, u, dt, cost) || drawnToCluster(g, u, dt, cost))) {
    return true;
  } else if (u.faction === 'hero' ? engage(g, u, dt, CONFIG.heroAggroRange, cost, (e) => worthLeavingRouteFor(g, u, e)) : engage(g, u, dt, CONFIG.aggroRange, cost)) {
    return true;
  }
  return false;
}

/** A tower manned by a Horror draws siege engines in reach to it before anything else. */
function drawnByHorror(g: Game, u: Unit, dt: number, cost: CostFn): boolean {
  const tower = nearestEnemy(g, u, CONFIG.heroAggroRange, (e) => isBuilding(e) && e.garrison.some((c) => c.kind === 'horror'));
  return !!tower && pursue(g, u, dt, tower, cost);
}

/** Siege engines in reach of two or more towers standing close together go for the one with the most others around it, nearest first. */
function drawnToCluster(g: Game, u: Unit, dt: number, cost: CostFn): boolean {
  const towers = g.hostiles(u.faction).filter((e): e is Building => isBuilding(e) && !!BUILDINGS[e.kind].attack && g.canHit(u, e));
  let best: Building | null = null;
  let bestScore = 0;
  let bestD = Infinity;
  for (const b of towers) {
    const d = g.distanceTo(u, b);
    if (d > CONFIG.heroAggroRange) continue;
    const at = g.center(b);
    const score = towers.filter((o) => o !== b && g.distanceTo(at, o) <= CONFIG.siegeClusterRadius).length;
    if (score > bestScore || (score === bestScore && score > 0 && d < bestD)) {
      best = b;
      bestScore = score;
      bestD = d;
    }
  }
  return !!best && pursue(g, u, dt, best, cost);
}

/**
 * Siege engines go for every building in reach; sappers also for the towers that shot them lately; other heroes only for creatures that struck them lately or what stands in plain sight beside their way,
 * so they never tunnel to a decoy and a tower off the road is not torn down for shooting. Nobody chases a Digling.
 */
function worthLeavingRouteFor(g: Game, u: Unit, e: Entity): boolean {
  if (!isBuilding(e) && e.kind === 'digling') return inReach(g, u, e, UNIT_STATS[u.kind].range);
  if (UNIT_STATS[u.kind].siege) return true;
  const struck = u.struckBy?.get(e.id);
  if (struck !== undefined && g.time - struck <= CONFIG.heroGrudgeTime && (!isBuilding(e) || UNIT_STATS[u.kind].sapper)) return true;
  return g.distanceTo(u, e) <= CONFIG.heroPathAggroRange && g.canSee(u, e);
}

/** Fighters of both sides: keeper creatures and heroes. */
export function updateFighter(g: Game, u: Unit, dt: number): void {
  const stats = UNIT_STATS[u.kind];
  const cost = u.faction === 'hero' ? heroCost(g, u) : walkCost(g);
  if (u.faction === 'keeper' && u.activity !== 'fight') {
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * CONFIG.regenRate * g.healPower(u) * dt);
  } else {
    const own = stats.regen && !hasStatus(u, 'poison') ? stats.regen : 0;
    const rate = (u.modifiers?.includes('regenerating') ? CONFIG.regeneratingRate : 0) + statusStrength(u, 'mending') + own;
    if (rate > 0 && !u.shard && regenerates(u)) g.heal(u, u.maxHp * rate * dt);
  }
  if (u.sortie !== undefined && chaseOver(g, u)) returnToTower(g, u);
  if (u.activity === 'enter') return enterTower(g, u, dt);
  if (u.burrowed) {
    // It only comes up on open ground, never inside rock or a building.
    if (g.distanceTo(u, g.heart) > CONFIG.burrowSurfaceRange || !g.grid.isWalkable(g.tileOf(u))) return void pursue(g, u, dt, g.heart, burrowCost(g), 'raid', CONFIG.breachReach);
    g.surface(u);
  }
  if (u.faction === 'hero' && hasStatus(u, 'fear')) return cower(g, u, dt, cost);
  if (u.faction === 'hero') widenJam(g, u, dt);
  if (u.faction === 'hero' && u.escaping) return runHome(g, u, dt, cost);
  if (u.kind === 'thief' && u.stance === 'aggressive') return raidStores(g, u, dt, cost);
  if (u.kind === 'pillager' && u.stance === 'aggressive' && pillage(g, u, dt, cost)) return;
  if (stats.heal && !silenced(g, u) && healAllies(g, u, dt, cost)) return;
  if (combat(g, u, dt, cost)) return;
  if (u.faction === 'hero' && u.stance === 'aggressive') {
    const line = g.damageOf(u) > 0 ? g.linkInReach(u, stats.range) : null;
    if (line) {
      u.activity = 'raid';
      u.path = [];
      if (u.cooldown <= 0) {
        u.cooldown = stats.cooldown;
        g.damageLink(line, g.damageOf(u));
      }
      return;
    }
    if (g.heart.dead) return;
    if (inReach(g, u, g.heart, CONFIG.breachReach)) return g.breach(u);
    pursue(g, u, dt, g.heart, raidCost(g), 'raid', CONFIG.breachReach);
    return;
  }
  if (u.stance === 'guard' && u.anchor >= 0) {
    if (u.activity !== 'guard') {
      const anchor = u.anchor;
      u.activity = 'guard';
      u.path = findPath(g.grid, g.tileOf(u), (i) => i === anchor, cost) ?? [];
    }
    moveAlongPath(g, u, dt);
  }
}

/** Walks towards whatever tile satisfies the goal, re-planning now and then; false when there is no way. */
function walkTo(g: Game, u: Unit, dt: number, goal: (i: number) => boolean, cost: CostFn, activity: 'raid' | 'flee'): boolean {
  u.thinkTimer -= dt;
  if (u.activity !== activity || u.thinkTimer <= 0 || u.path.length === 0) {
    const path = findPath(g.grid, g.tileOf(u), goal, cost);
    if (!path) return false;
    u.activity = activity;
    u.path = path.length > 1 ? path.slice(1) : path;
    u.thinkTimer = CONFIG.repathInterval;
  }
  moveAlongPath(g, u, dt);
  return true;
}

/** A hero carrying spoils ignores every fight and heads for its portal; reaching it ends the chase. */
function runHome(g: Game, u: Unit, dt: number, cost: CostFn): void {
  const portal = g.portal;
  if (!portal || g.distanceTo(u, portal) <= 2) return g.escape(u);
  const grid = g.grid;
  walkTo(g, u, dt, (i) => g.distanceTo({ x: grid.x(i), y: grid.y(i) }, portal) <= 2, cost, 'flee');
}

/** Thieves go for the nearest store, the Ember Core included, rather than the Core's life. */
function raidStores(g: Game, u: Unit, dt: number, cost: CostFn): void {
  const stores = g.buildings.filter((b) => b.faction === 'keeper' && b.built && !b.dead && BUILDINGS[b.kind].storage);
  const store = stores.sort((a, b) => g.distanceTo(u, a) - g.distanceTo(u, b))[0];
  if (!store) return;
  if (g.distanceTo(u, store) <= 2) return g.steal(u);
  const grid = g.grid;
  walkTo(g, u, dt, (i) => g.distanceTo({ x: grid.x(i), y: grid.y(i) }, store) <= 2, cost, 'raid');
}

/** Pillagers skip the fighting for the nearest producer no tower covers: they grab what it has grown and smash it. With none left, they raid like any hero. */
function pillage(g: Game, u: Unit, dt: number, cost: CostFn): boolean {
  const prey = g.buildings.filter((b) => pillagerPrey(g, b)).sort((a, b) => g.distanceTo(u, a) - g.distanceTo(u, b))[0];
  if (!prey) return false;
  if (inReach(g, u, prey, UNIT_STATS[u.kind].range)) g.plunder(u, prey);
  return pursue(g, u, dt, prey, cost, 'raid');
}

/** A finished farm, quarry, Mine, Burrow or brazier of yours that no standing tower reaches. */
export function pillagerPrey(g: Game, b: Building): boolean {
  if (b.faction !== 'keeper' || !b.built || b.dead || !(g.produce(b) || b.kind === 'burrow' || BUILDINGS[b.kind].relay)) return false;
  return !g.buildings.some((t) => t.faction === 'keeper' && t.built && !t.dead && BUILDINGS[t.kind].attack && g.distanceTo(g.center(t), b) <= g.towerRange(t));
}

/** `first` ranks shard carriers by how close they are to escaping, then everyone else by how close they are to the Core. */
function targetOrder(g: Game, b: Building, mode = b.target): (p: Unit, q: Unit) => number {
  const nearest = (p: Unit, q: Unit) => g.distanceTo(p, b) - g.distanceTo(q, b);
  const fleeing = (u: Unit) => !!u.shard || !!u.escaping;
  const progress = (u: Unit) => (!fleeing(u) ? g.distanceTo(u, g.heart) : g.portal ? g.distanceTo(u, g.portal) : 0);
  switch (mode) {
    case 'first':
      return (p, q) => Number(fleeing(q)) - Number(fleeing(p)) || progress(p) - progress(q) || nearest(p, q);
    case 'strongest':
      return (p, q) => q.hp - p.hp || nearest(p, q);
    case 'weakest':
      return (p, q) => p.hp - q.hp || nearest(p, q);
    case 'champion':
      return (p, q) => Number(!!q.champion) - Number(!!p.champion) || q.hp - p.hp || nearest(p, q);
    case 'flyers':
      return (p, q) => Number(g.isFlying(q)) - Number(g.isFlying(p)) || nearest(p, q);
    case 'nearest':
      return nearest;
  }
}

export function updateTower(g: Game, b: Building, dt: number): void {
  const attack = g.towerAttack(b)!;
  const awakening = g.towerAwakening(b);
  b.cooldown = Math.max(0, b.cooldown - dt);
  if (b.rootTimer) b.rootTimer = Math.max(0, b.rootTimer - dt);
  if (b.awakeningTimer) b.awakeningTimer = Math.max(0, b.awakeningTimer - dt);
  if (b.surge) b.surge = Math.max(0, b.surge - dt);
  const from = g.center(b);
  const range = g.towerRange(b);
  crewDuties(g, b, dt, range);
  updateCommand(g, b, dt);
  if (g.jammed(b)) return;
  const enemy = (u: Unit) => !u.dead && u.faction !== b.faction && g.canHit(b, u);
  const throughRock = !!attack.pierce && !!awakening?.pierceRock;
  const inReach = (u: Unit) => {
    if (!enemy(u)) return false;
    if (attack.global) return true;
    const d = g.distanceTo(u, b);
    return d <= range && d >= (attack.minRange ?? 0) && (g.canSee(from, u) || (throughRock && g.lineReaches(b, u)));
  };
  if (awakening?.pall && !b.awakeningSpent) pall(g, b, g.units.filter(inReach), awakening.pall);
  if (b.cooldown > 0) return;
  if (attack.swallow) return gorge(g, b, attack.swallow, g.units.filter(inReach).sort(targetOrder(g, b)));
  const targets = g.units.filter(inReach).sort(targetOrder(g, b, attack.global ? 'strongest' : b.target));
  if (attack.auraFirst) targets.sort((p, q) => Number(!!UNIT_STATS[q.kind].aura) - Number(!!UNIT_STATS[p.kind].aura));
  // A ramping beam stays on its hero while it is in reach: re-picking by target mode every tick would reset the ramp, and Strongest would even flee the hero it is burning down.
  const focused = attack.ramp && b.focus ? targets.findIndex((u) => u.id === b.focus!.target) : -1;
  if (focused > 0) targets.unshift(...targets.splice(focused, 1));
  if (targets.length === 0) {
    if (attack.charge) b.charge = Math.min(attack.charge.time, (b.charge ?? 0) + dt);
    if (b.focus) b.focus = undefined;
    if (awakening?.frenzy && b.frenzy) {
      b.idle = (b.idle ?? 0) + dt;
      if (b.idle >= awakening.frenzy.idle) b.frenzy = b.idle = 0;
    }
    return;
  }
  b.cooldown = g.towerCooldown(b);
  if (awakening?.frenzy) spinUp(g, b, awakening.frenzy);
  const awakens = !!awakening?.every && !b.awakeningTimer;
  if (awakens) {
    b.awakeningTimer = awakening.every;
    g.effect({ type: 'awakening', tower: b.kind, ...from });
    if (awakening.mark) hexbind(g, b, targets, awakening.mark);
    for (const u of awakening.blind ? targets : []) {
      applyStatus(u, 'blind', awakening.blind!);
      g.claim(u, 'blind', b.id);
    }
    if (awakening.burn) g.scorch(from, awakening.burn.radius, awakening.burn.seconds, b);
  }
  const roots = !!attack.root && !b.rootTimer;
  if (roots) b.rootTimer = attack.rootEvery;
  const keepTar = (g.towerTrait(b)?.tar ?? 0) * CONFIG.tarredTime;
  const afflict = (u: Unit) => {
    if (attack.slow) slowDown(u, attack.slowMul!, attack.slow);
    if (attack.ignite) ignite(u, g.burnTime(), keepTar);
    if (roots) applyStatus(u, 'root', attack.root!);
    if (attack.stun) applyStatus(u, 'stun', attack.stun * (hasStatus(u, 'wet') ? CONFIG.wetStunMul : 1));
    if (attack.wet) applyStatus(u, 'wet', attack.wet);
    if (attack.poison) g.poison(u, attack.poison);
    if (attack.ground) applyStatus(u, 'grounded', attack.ground);
    if (attack.blind) applyStatus(u, 'blind', attack.blind);
    if (attack.mark) applyStatus(u, 'mark', attack.mark);
    if (attack.mark && attack.markSpread) {
      const near = (o: Unit) => Math.hypot(o.x - u.x, o.y - u.y);
      const next = g.heroes().filter((o) => o !== u && near(o) <= attack.markSpread!).sort((p, q) => near(p) - near(q) || p.id - q.id)[0];
      if (next) {
        applyStatus(next, 'mark', attack.mark);
        g.claim(next, 'mark', b.id);
      }
    }
    if (attack.fear) frighten(g, u, attack.fear);
    if (attack.seismic) g.surface(u);
    const claims: [unknown, StatusKind][] = [[attack.slow, 'slow'], [attack.ignite, 'fire'], [roots, 'root'], [attack.stun, 'stun'], [attack.wet, 'wet'], [attack.poison, 'poison'], [attack.ground, 'grounded'], [attack.blind, 'blind'], [attack.mark, 'mark'], [attack.fear, 'fear']];
    for (const [applied, kind] of claims) if (applied) g.claim(u, kind, b.id);
    if (attack.acid) g.corrode(u, attack.acid);
    if (attack.siegeStun && UNIT_STATS[u.kind].siege) applyStatus(u, 'stun', attack.siegeStun, 1, UNIT_STATS[u.kind].siegeCountered);
  };
  const extraJumps = (u: Unit) => (attack.stun && hasStatus(u, 'wet') ? CONFIG.wetExtraJumps : 0);
  if (attack.aura) {
    if (attack.damage > 0) pulse(g, b, targets, afflict);
    else targets.forEach(afflict);
    return;
  }
  const victims = new Set<Unit>();
  const splashOrChain = (u: Unit, mul = 1) => {
    (u.struckBy ??= new Map()).set(b.id, g.time);
    g.land(u, g.towerDamage(b, false) * mul, g.towerDamage(b, false, u) * mul, !!attack.magic, 1, attackElement(attack), b, g.comboed(u, b));
    victims.add(u);
    afflict(u);
  };
  b.shots = (b.shots ?? 0) + 1;
  const heavy = g.heavyShotMul(b);
  if (b.overcharge) b.overcharge--;
  if (attack.pierce) {
    const mul = surge(g, b, attack, targets[0]);
    const [target, ...rest] = g.lineHits(b, targets[0], enemy);
    g.hit(b, target, true, heavy * mul);
    victims.add(target);
    afflict(target);
    for (const u of rest) splashOrChain(u, mul);
  }
  const volleys = attack.pierce ? [] : awakens && awakening.shells ? densest(targets, attack.splash ?? 0, awakening.shells) : targets.slice(0, attack.multi ?? 1);
  const cone = attack.cone ? breathe(g, b, volleys[0], attack.cone, range) : undefined;
  for (const [k, target] of volleys.entries()) {
    g.hit(b, target, k === 0, k === 0 ? heavy : 1);
    victims.add(target);
    afflict(target);
    if (attack.burningGround) {
      if (cone) g.scorch(from, range, attack.burningGround, b, cone);
      else g.scorch(target, attack.splash ?? 0, attack.burningGround, b);
    }
    if (cone) for (const o of g.units) if (o !== target && inReach(o) && cone(o)) splashOrChain(o);
    if (attack.splash) for (const o of g.units) if (o !== target && enemy(o) && Math.hypot(o.x - target.x, o.y - target.y) <= attack.splash) splashOrChain(o);
    let last = target;
    const struck = new Set([target]);
    let jumps = (attack.chain ?? 0) + extraJumps(target);
    for (let k = 0; k < jumps; k++) {
      const near = g.units.filter((o) => !struck.has(o) && enemy(o) && Math.hypot(o.x - last.x, o.y - last.y) <= CONFIG.chainJump);
      const next = (attack.preferFlyers && near.find((o) => g.isFlying(o))) || near[0];
      if (!next) break;
      jumps += extraJumps(next);
      g.shots.push({ fromX: last.x, fromY: last.y, toX: next.x, toY: next.y, time: g.time, kind: 'bolt', tower: b.kind });
      splashOrChain(next);
      struck.add(next);
      last = next;
    }
  }
  if (awakens && awakening.push) torrent(g, b, volleys[0], attack.splash ?? 0, awakening.push);
  g.creditKills(b, [...victims].filter((u) => u.dead).length);
}

/** How much harder this shot hits: a Railspear's charge, which the shot spends, or a Searing Beam's focus on its main target, which a new target restarts. */
function surge(g: Game, b: Building, attack: TowerAttack, target: Unit): number {
  if (attack.charge) {
    const share = Math.min(1, (b.charge ?? 0) / attack.charge.time);
    b.charge = 0;
    return 1 + (attack.charge.max - 1) * share;
  }
  if (!attack.ramp) return 1;
  if (b.focus?.target !== target.id) b.focus = { target: target.id, since: g.time };
  return 1 + (attack.ramp.max - 1) * Math.min(1, (g.time - b.focus.since) / attack.ramp.time);
}

/** Turns the tower to its target and breathes a cone of `degrees` around it; returns whether a spot lies inside that cone. */
function breathe(g: Game, b: Building, target: Unit, degrees: number, range: number): (p: { x: number; y: number }) => boolean {
  const from = g.center(b);
  const aim = (b.aim = Math.atan2(target.x - from.x, target.y - from.y));
  const half = (degrees / 2) * (Math.PI / 180) + 1e-9;
  const element = attackElement(g.towerAttack(b)!);
  g.effect({ type: 'breath', tower: b.kind, x: from.x, y: from.y, aim, cone: degrees, range, element });
  return (p) => {
    const turn = Math.atan2(p.x - from.x, p.y - from.y) - aim;
    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= half;
  };
}

/** The Bog Maw swallows the first hero in reach while it has room: never a siege engine, a flyer or, unless Glutton lets them in, a champion. */
function gorge(g: Game, b: Building, room: number, targets: Unit[]): void {
  if ((b.belly?.length ?? 0) >= room) return;
  const champions = !!g.towerAwakening(b)?.champions;
  const prey = targets.find((u) => !g.isFlying(u) && (UNIT_STATS[u.kind].crowd ?? 1) < 2 && (!u.champion || champions));
  if (!prey) return;
  g.swallow(b, prey);
  if (prey.champion) g.effect({ type: 'awakening', tower: b.kind, x: prey.x, y: prey.y });
}

/**
 * Digests what the Bog Maw holds, powered or not, so a belly never holds up a wave. A hero that dies inside is the Maw's kill; Spit lets a hero out
 * once it has been held long enough, Glutton a champion. Every hero that leaves starts the wait for the next swallow.
 */
export function updateBelly(g: Game, b: Building, dt: number): void {
  const attack = g.towerAttack(b)!;
  const champions = g.towerAwakening(b)?.champions ?? 0;
  for (const u of [...b.belly!]) {
    u.swallowed = (u.swallowed ?? 0) + dt;
    g.damage(u, u.maxHp * attack.digest! * dt, 1, undefined, b);
    if (u.dead) {
      b.belly!.splice(b.belly!.indexOf(u), 1);
      g.creditKills(b, 1);
      g.effect({ type: 'gulp', building: b.id, ...g.center(b) });
    } else if (attack.spit && u.swallowed >= attack.spit) spit(g, b, u, attack);
    else if (u.champion && u.swallowed >= champions) g.disgorge(b, u);
    else continue;
    b.cooldown = g.towerCooldown(b);
  }
}

/** Spit: the hero comes out and is flung back along its road, eaten by Acid and Feared. */
function spit(g: Game, b: Building, u: Unit, attack: TowerAttack): void {
  g.disgorge(b, u);
  washBack(g, u, attack.spitTiles!);
  if (attack.acid) g.corrode(u, attack.acid);
  if (!attack.fear) return;
  frighten(g, u, attack.fear);
  g.claim(u, 'fear', b.id);
}

/**
 * A Quake Drum's pulse: every hero in reach takes the tower's damage, the nearest also the crew's share, and a quake stuns them and wipes out their digging.
 * Drumroll makes every `beat.every`th pulse `beat.mul` times as strong.
 */
function pulse(g: Game, b: Building, targets: Unit[], afflict: (u: Unit) => void): void {
  const attack = g.towerAttack(b)!;
  const beat = g.towerAwakening(b)?.beat;
  b.shots = (b.shots ?? 0) + 1;
  const strong = !!beat && b.shots % beat.every === 0;
  const mul = strong ? beat.mul : 1;
  const heavy = g.heavyShotMul(b);
  if (b.overcharge) b.overcharge--;
  const from = g.center(b);
  g.effect({ type: 'pulse', ...from, radius: g.towerRange(b), strong });
  if (strong) g.effect({ type: 'awakening', tower: b.kind, ...from });
  targets.forEach((u, k) => {
    const primary = k === 0;
    const power = mul * (primary ? heavy : 1);
    (u.struckBy ??= new Map()).set(b.id, g.time);
    g.land(u, g.towerDamage(b, primary) * power, g.towerDamage(b, primary, u) * power, g.towerShotMagic(b, primary), 1, attackElement(attack), b, g.comboed(u, b));
    afflict(u);
    if (!attack.quake) return;
    quake(u, attack.quake * mul);
    u.digProgress = 0;
    if (u.jam) u.jam.progress = 0;
  });
  g.creditKills(b, targets.filter((u) => u.dead).length);
}

/** Frenzy: every shot in a row cuts the cooldown further; the moment it reaches full speed shows. */
function spinUp(g: Game, b: Building, frenzy: NonNullable<TowerAwakening['frenzy']>): void {
  const full = Math.ceil((1 - 1 / frenzy.max) / frenzy.step - 1e-9);
  b.idle = 0;
  if ((b.frenzy ?? 0) >= full) return;
  b.frenzy = (b.frenzy ?? 0) + 1;
  if (b.frenzy === full) g.effect({ type: 'awakening', tower: b.kind, ...g.center(b) });
}

/** Hexbind: Marks the hero with the most HP, and no cleanse lifts that Mark. */
function hexbind(g: Game, b: Building, targets: Unit[], seconds: number): void {
  const u = [...targets].sort((p, q) => q.hp - p.hp || p.id - q.id)[0];
  applyStatus(u, 'mark', seconds);
  if (!hasStatus(u, 'mark')) return;
  u.statuses.mark!.bound = true;
  g.claim(u, 'mark', b.id);
}

/** Barrage: up to `shells` targets, each the centre of as many heroes within `splash` as possible, apart from the groups already picked while there are others. */
function densest(targets: Unit[], splash: number, shells: number): Unit[] {
  const near = (p: Unit, q: Unit) => Math.hypot(p.x - q.x, p.y - q.y) <= splash;
  const crowd = new Map(targets.map((u) => [u, targets.filter((o) => near(u, o)).length]));
  const ranked = [...targets].sort((p, q) => crowd.get(q)! - crowd.get(p)!);
  const picked: Unit[] = [];
  for (const u of ranked) if (picked.length < shells && !picked.some((p) => near(p, u))) picked.push(u);
  for (const u of ranked) if (picked.length < shells && !picked.includes(u)) picked.push(u);
  return picked;
}

/** Pall of Terror: once a wave, as soon as enough heroes stand in reach, fears them all, even those whose last fear has only just ended. */
function pall(g: Game, b: Building, heroes: Unit[], pall: NonNullable<TowerAwakening['pall']>): void {
  if (heroes.length < pall.heroes) return;
  b.awakeningSpent = true;
  g.effect({ type: 'awakening', tower: b.kind, ...g.center(b) });
  for (const u of heroes) {
    if (!hasStatus(u, 'fear')) clearStatus(u, 'fear');
    if (immunities(u).includes('fear')) u.shrugged = true;
    frighten(g, u, pall.seconds);
    g.claim(u, 'fear', b.id);
  }
}

/** Torrent: washes every hero on foot within `splash` of the spot back along its road, siege engines less far; flyers are out of its reach. */
function torrent(g: Game, b: Building, at: Unit, splash: number, push: NonNullable<TowerAwakening['push']>): void {
  g.effect({ type: 'awakening', tower: b.kind, x: at.x, y: at.y });
  for (const u of g.units) {
    if (u.dead || u.faction === b.faction || Math.hypot(u.x - at.x, u.y - at.y) > splash) continue;
    if (g.isFlying(u)) {
      if (immunities(u).includes('ground')) u.shrugged = true;
      continue;
    }
    washBack(g, u, UNIT_STATS[u.kind].siege ? push.siege : push.tiles);
  }
}

/** Moves the hero `tiles` steps back along the road a fear would walk it, stopping short of anything it would have to dig or smash through; false if it cannot move at all. */
export function washBack(g: Game, u: Unit, tiles: number): boolean {
  let to = -1;
  for (const i of backRoad(g, u, heroCost(g, u)).slice(0, tiles)) {
    if (!g.grid.isWalkable(i)) break;
    to = i;
  }
  if (to < 0) return false;
  u.x = g.grid.x(to);
  u.y = g.grid.y(to);
  u.jam = undefined;
  u.path = [];
  u.thinkTimer = 0;
  return true;
}

/** Gnashers patch the tower up while no hero is near; Shades leap out after fast heroes and thieves in range, one Shade per hero. */
function crewDuties(g: Game, b: Building, dt: number, range: number): void {
  const repair = g.crewPerk(b, 'repair');
  if (repair > 0 && b.hp < b.maxHp && !g.heroes().some((h) => g.distanceTo(h, b) <= CONFIG.crewRepairSafeRange)) b.hp = Math.min(b.maxHp, b.hp + b.maxHp * repair * dt);
  for (const shade of b.garrison.filter((u) => u.kind === 'shade')) {
    const chased = new Set(g.units.filter((u) => u.sortie === b.id).map((u) => u.attackTarget));
    const prey = g
      .heroes()
      .filter((h) => (UNIT_STATS[h.kind].speed > CONFIG.fastSpeed || h.kind === 'thief') && !chased.has(h.id) && g.canHit(shade, h) && g.distanceTo(h, b) <= range && g.canSee(g.center(b), h))
      .sort((p, q) => g.distanceTo(p, b) - g.distanceTo(q, b))[0];
    if (prey) g.sortie(b, shade, prey);
  }
}

/** A Shade's chase ends once its prey is gone or has left its tower's range. */
function chaseOver(g: Game, u: Unit): boolean {
  const tower = g.building(u.sortie!);
  const prey = g.entity(u.attackTarget);
  return !tower || tower.dead || !prey || prey.dead || g.distanceTo(prey, tower) > g.towerRange(tower);
}

/** Sends a Shade whose chase is over back into its tower. */
function returnToTower(g: Game, u: Unit): void {
  const tower = g.building(u.sortie!);
  u.sortie = undefined;
  u.attackTarget = -1;
  if (!tower || tower.dead) return setIdle(u);
  u.activity = 'enter';
  u.target = tower.id;
  u.path = [];
}

/** Priests standing in a Hush Totem's range, or hushed by a Soul Snare, cannot heal. */
export function silenced(g: Game, u: Unit): boolean {
  return hasStatus(u, 'hushed') || g.buildings.some((b) => b.faction !== u.faction && b.built && !b.dead && g.isPowered(b) && !!g.towerAttack(b)?.silence && g.distanceTo(u, b) <= g.towerRange(b));
}

/** Stealthy heroes can only be targeted while within the range of a working tower whose trait reveals, like a Hardened Abyssal Eye, or the reveal reach of a Watch Post, or while an Unveil lasts. */
export function revealed(g: Game, u: Unit): boolean {
  return hasStatus(u, 'unveiled') || g.buildings.some((b) => b.faction !== u.faction && b.built && !b.dead && !b.ruined && g.isPowered(b) && g.distanceTo(u, b) <= revealReach(g, b));
}

/** How far a building reveals stealthy heroes; below zero if it does not. */
export function revealReach(g: Game, b: Building): number {
  return g.towerTrait(b)?.reveal ? g.towerRange(b) : (BUILDINGS[b.kind].watch?.reveal ?? -1);
}

/** Every idle creature within rally reach of the Watch Post goes for the nearest thief within its reveal reach. */
export function updateWatch(g: Game, b: Building): void {
  const watch = BUILDINGS[b.kind].watch!;
  const thieves = g.heroes().filter((h) => h.kind === 'thief' && g.distanceTo(h, b) <= watch.reveal);
  if (thieves.length === 0) return;
  for (const c of g.creatures()) {
    if (c.activity !== 'idle' || c.attackTarget >= 0 || g.distanceTo(c, b) > watch.rally) continue;
    const near = (h: Unit) => Math.hypot(h.x - c.x, h.y - c.y);
    const thief = thieves.filter((h) => g.canHit(c, h)).sort((p, q) => near(p) - near(q))[0];
    if (thief) c.attackTarget = thief.id;
  }
}

/**
 * Fires when a hero stands on the trap, which gives it away, then waits to re-arm, hidden again. Every hero it catches is Exposed to towers for a while.
 * On a choke point it re-arms faster and hits harder.
 */
export function updateTrap(g: Game, b: Building, dt: number): void {
  const trap = g.trapStats(b);
  const choke = g.onChokePoint(b);
  const power = choke ? CONFIG.chokeTrap.power : 1;
  const rearming = b.cooldown > 0;
  b.cooldown = Math.max(0, b.cooldown - dt * (choke ? CONFIG.chokeTrap.rearmSpeed : 1));
  if (rearming && b.cooldown === 0) b.revealed = false;
  if (b.cooldown > 0 || b.sprung) return;
  const tiles = g.footprint(b);
  const heroes = g.units.filter((u) => !u.dead && u.faction !== b.faction && !g.isFlying(u) && u.maxHp >= (trap.pit?.minMaxHp ?? 0) && !(UNIT_STATS[u.kind].ethereal && !trap.slow && !trap.tar && !trap.ignite && !trap.poison) && !(trap.tar && hasStatus(u, 'skyborne')));
  const onTrap = heroes.filter((u) => tiles.includes(g.tileOf(u)));
  if (onTrap.length === 0) return;
  const c = g.center(b);
  const reaches = (u: Unit) => (trap.radius > 0 ? Math.hypot(u.x - c.x, u.y - c.y) <= trap.radius : tiles.includes(g.tileOf(u)));
  const victims = trap.radius > 0 ? heroes.filter(reaches) : onTrap;
  if (trap.slow || trap.tar || trap.ignite || trap.poison) for (const u of g.units) if (!u.dead && u.faction !== b.faction && immunities(u).includes('ground') && reaches(u)) u.shrugged = true;
  const slowMul = trap.tar && g.techs.has('deeperTar') ? TECH_EFFECTS.deeperTar.slowMul : trap.slowMul!;
  const acid = b.kind === 'spikes' && g.techs.has('corrodedSpikes') ? TECH_EFFECTS.corrodedSpikes.acid : 0;
  const damage = trap.damage * power;
  for (const u of victims) {
    if (trap.slow) slowDown(u, slowMul, trap.slow * power);
    if (trap.tar) applyStatus(u, 'tarred', CONFIG.tarredTime);
    if (trap.ignite) ignite(u, g.burnTime());
    if (trap.poison) g.poison(u, Math.round(trap.poison * power));
    if (acid) g.corrode(u, acid);
    if (damage > 0) g.land(u, damage, g.mitigate(u, damage, false), false);
    if (trap.pit) {
      applyStatus(u, 'root', g.rootTime(trap.pit.root * power), 1, UNIT_STATS[u.kind].siegeCountered);
      g.land(u, u.maxHp * trap.pit.hpShare, u.maxHp * trap.pit.hpShare, false);
    }
    applyStatus(u, 'exposed', CONFIG.exposedTime);
  }
  if (trap.pit) b.sprung = true;
  b.cooldown = trap.rearm;
  b.revealed = true;
}

function enterTower(g: Game, u: Unit, dt: number): void {
  const b = g.building(u.target);
  if (!b || b.dead || !b.built) return setIdle(u);
  if (b.garrison.length >= g.crewSlots(b)) {
    const next = g.openTowersNear(b)[0];
    if (!next) return setIdle(u);
    u.target = next.id;
    u.path = [];
    return;
  }
  if (g.distanceTo(u, b) <= 2.2) {
    if (!g.enterTower(u, b)) setIdle(u);
    return;
  }
  u.thinkTimer -= dt;
  if (u.path.length === 0 || u.thinkTimer <= 0) {
    u.thinkTimer = CONFIG.repathInterval;
    const path = findPath(g.grid, g.tileOf(u), (i) => g.distanceTo({ x: g.grid.x(i), y: g.grid.y(i) }, b) <= 2, walkCost(g));
    if (!path) return setIdle(u);
    u.path = path.length > 1 ? path.slice(1) : path;
  }
  moveAlongPath(g, u, dt);
}

// ---- diglings ----

function cargoFull(g: Game, u: Unit): boolean {
  return RESOURCES.some((r) => g.carryCap(r) > 0 && u.cargo[r] >= g.carryCap(r));
}

/** A harvest that would overfill the pack is cut short and takes only the share of the time it brings in. */
function harvestTime(g: Game, u: Unit, b: Building): number {
  const r = g.produce(b)!;
  return (CONFIG.farmWork * harvestAmount(g, u, b)) / g.farmYield(r);
}

/** One harvest's worth, cut short by what the farm has grown and what still fits in the pack. */
function harvestAmount(g: Game, u: Unit, b: Building): number {
  const r = g.produce(b)!;
  return Math.max(0, Math.min(g.farmYield(r), g.carryCap(r) - u.cargo[r], Math.floor(b.stock ?? 0)));
}

/** Worth the walk once it has grown a full pack, or as much as it can hold. */
function farmReady(g: Game, u: Unit, b: Building): boolean {
  const r = g.produce(b)!;
  return Math.floor(b.stock ?? 0) >= Math.min(g.carryCap(r) - u.cargo[r], g.farmCap(b));
}

function hasCargo(u: Unit): boolean {
  return RESOURCES.some((r) => u.cargo[r] > 0);
}

/** A lode is never used up, so a Digling with a pack less than half full waits for its turn there rather than walk a few nuggets home. */
function awaitingLode(g: Game, u: Unit): boolean {
  if (RESOURCES.some((r) => g.carryCap(r) > 0 && u.cargo[r] >= g.carryCap(r) / 2)) return false;
  return g.units.some((o) => o !== u && !o.dead && o.kind === 'digling' && o.activity === 'dig' && g.grid.isLode(o.target));
}

export function updateDigling(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  u.hp = Math.min(u.maxHp, u.hp + u.maxHp * CONFIG.regenRate * g.healPower(u) * dt);
  const work = dt * boost(g, u) * g.workMul();
  const danger = threats(g).some((h) => Math.hypot(h.x - u.x, h.y - u.y) <= CONFIG.diglingFleeRange);
  if (danger && u.activity !== 'flee') startFlight(g, u);
  switch (u.activity) {
    case 'flee':
      u.thinkTimer -= dt;
      if (danger && u.thinkTimer <= 0) startFlight(g, u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      if (g.isDropOff(g.tileOf(u))) g.deliver(u);
      g.storeRelic(u);
      if (!danger) setIdle(u);
      return;
    case 'fill':
    case 'fortify':
      if (g.wallJob(u.target) !== u.activity) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        g.buildWall(u.target);
        setIdle(u);
      }
      return;
    case 'dig':
      if (!grid.marked[u.target] || !grid.isMineable(u.target)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        const { resource, amount } = g.digOut(u.target);
        u.cargo[resource] += amount;
        if (!grid.isLode(u.target)) g.tilesDug++;
        setIdle(u);
      }
      return;
    case 'build': {
      const b = g.building(u.target);
      if (!b || b.dead || b.built) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      g.advanceConstruction(b, work);
      return;
    }
    case 'repair': {
      const l = g.links.find((k) => k.id === u.target);
      if (!l || l.hp >= l.maxHp) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      g.repairLink(l, (l.maxHp / CONFIG.linkRepairTime) * work);
      return;
    }
    case 'mend': {
      const b = g.building(u.target);
      if (!b || !mendable(g, b)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      g.mend(b, (b.maxHp / CONFIG.towerRepairTime) * work);
      return;
    }
    case 'redig': {
      const b = g.building(u.target);
      if (!b || !rediggable(g, b)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        b.sprung = false;
        setIdle(u);
      }
      return;
    }
    case 'farm': {
      const b = g.building(u.target);
      if (!b || b.dead || !b.built || !g.isPowered(b)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        const take = harvestAmount(g, u, b);
        u.cargo[g.produce(b)!] += take;
        b.stock = (b.stock ?? 0) - take;
        if (take > 0) g.effect({ type: 'harvest', x: u.x, y: u.y });
        u.timer = harvestTime(g, u, b);
        if (cargoFull(g, u) || u.timer <= 0) return setIdle(u);
      }
      return;
    }
    case 'fetch': {
      const drop = g.relicDrops.find((d) => d.id === u.target);
      if (!u.relic && (!drop || relicGuarded(g, drop))) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      if (!drop) {
        g.storeRelic(u);
        return setIdle(u);
      }
      if (!nearRelic(g, g.tileOf(u), drop)) return setIdle(u);
      g.relicDrops.splice(g.relicDrops.indexOf(drop), 1);
      u.relic = drop.kind;
      u.target = -1;
      u.path = pathToHeart(g, u);
      return;
    }
    case 'deliver':
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      if (g.isDropOff(g.tileOf(u))) g.deliver(u);
      return setIdle(u);
    default:
      moveAlongPath(g, u, dt);
      u.thinkTimer -= dt;
      if (u.thinkTimer > 0) return;
      u.thinkTimer = CONFIG.idleSearchInterval;
      if (u.relic) {
        assign(u, 'fetch', -1, pathToHeart(g, u), 0);
        return;
      }
      if (cargoFull(g, u) && startDelivery(g, u)) return;
      if (findDiglingJob(g, u)) return;
      if (hasCargo(u) && awaitingLode(g, u)) return;
      if (hasCargo(u) && startDelivery(g, u)) return;
      if (u.path.length === 0 && !g.isSheltered(u)) u.path = pathToHeart(g, u);
  }
}

/**
 * Drops everything and runs next to the Heart around the heroes; when they bar the way it runs out of their reach instead, and with nowhere to go it stays put.
 * Heroes move, so the way is planned again every repath interval.
 */
function startFlight(g: Game, u: Unit): void {
  u.activity = 'flee';
  u.target = -1;
  u.thinkTimer = CONFIG.repathInterval;
  u.path = pathToHeart(g, u);
  if (u.path.length > 0) return;
  const heroes = threats(g);
  const safe = (i: number) => heroes.every((h) => Math.hypot(g.grid.x(i) - h.x, g.grid.y(i) - h.y) > CONFIG.diglingFleeRange);
  u.path = findPath(g.grid, g.tileOf(u), safe, avoidHeroes(g, u)) ?? [];
}

/** Walking cost that never lets a Digling come closer than it already is to any hero within its flee range, so it never walks through or toward heroes. */
function avoidHeroes(g: Game, u: Unit): CostFn {
  const grid = g.grid;
  const blocked = new Set<number>();
  for (const h of threats(g)) {
    const keep = Math.min(CONFIG.diglingFleeRange, Math.hypot(h.x - u.x, h.y - u.y));
    for (let y = Math.max(0, Math.floor(h.y - keep)); y <= Math.min(grid.height - 1, Math.ceil(h.y + keep)); y++) {
      for (let x = Math.max(0, Math.floor(h.x - keep)); x <= Math.min(grid.width - 1, Math.ceil(h.x + keep)); x++) {
        if (Math.hypot(x - h.x, y - h.y) < keep) blocked.add(grid.idx(x, y));
      }
    }
  }
  const walk = walkCost(g);
  return (i) => (blocked.has(i) ? Infinity : walk(i));
}

function pathToHeart(g: Game, u: Unit): number[] {
  const heart = g.heart.id;
  return findPath(g.grid, g.tileOf(u), (i) => g.grid.neighbors4(i).some((n) => g.grid.occupant[n] === heart), avoidHeroes(g, u)) ?? [];
}

function startDelivery(g: Game, u: Unit): boolean {
  const path = findPath(g.grid, g.tileOf(u), (i) => g.isDropOff(i), avoidHeroes(g, u));
  if (!path) return false;
  u.activity = 'deliver';
  u.path = path;
  return true;
}

/** Close enough to pick the relic up: on its tile or right beside it. */
function nearRelic(g: Game, i: number, drop: RelicDrop): boolean {
  return Math.hypot(g.grid.x(i) - drop.x, g.grid.y(i) - drop.y) <= 1.5;
}

/**
 * Picks the nearest job by priority: farms given priority, then construction, then fetching relics no hero is near, then farms,
 * then digging and wall work. A farm is a job only once it has grown enough to fill a pack, so farming never crowds out digging.
 */
function findDiglingJob(g: Game, u: Unit): boolean {
  const grid = g.grid;
  const start = g.tileOf(u);
  const cost = avoidHeroes(g, u);
  const others = g.units.filter((o) => o !== u && !o.dead && o.kind === 'digling');
  const count = (activity: string, target: number) => others.filter((o) => o.activity === activity && o.target === target).length;
  const tendFarm = (priorityOnly = false): boolean => {
    const farmAt = new Map<number, number>();
    for (const b of g.buildings) {
      if (!b.built || b.dead || b.faction !== 'keeper' || !g.produce(b) || !g.isPowered(b) || count('farm', b.id) > 0 || (priorityOnly && !b.priority) || !farmReady(g, u, b)) continue;
      for (const i of g.tilesAround(b, true)) farmAt.set(i, b.id);
    }
    if (farmAt.size === 0) return false;
    const farmPath = findPath(grid, start, (i) => farmAt.has(i), cost);
    if (!farmPath) return false;
    const farm = farmAt.get(farmPath[farmPath.length - 1])!;
    return assign(u, 'farm', farm, farmPath, harvestTime(g, u, g.building(farm)!));
  };
  if (tendFarm(true)) return true;

  const siteAt = new Map<number, number>();
  for (const b of g.buildings) {
    if (b.built || b.ruined || b.dead || b.faction !== 'keeper' || count('build', b.id) > 0) continue;
    for (const i of g.tilesAround(b, true)) siteAt.set(i, b.id);
  }
  if (siteAt.size > 0) {
    const path = findPath(grid, start, (i) => siteAt.has(i), cost);
    if (path) return assign(u, 'build', siteAt.get(path[path.length - 1])!, path, 0);
  }

  const relics = g.relicDrops.filter((d) => count('fetch', d.id) === 0 && !relicGuarded(g, d));
  if (relics.length > 0) {
    let target: RelicDrop | undefined;
    const path = findPath(grid, start, (i) => !!(target = relics.find((d) => nearRelic(g, i, d))), cost);
    if (path && target) return assign(u, 'fetch', target.id, path, 0);
  }

  const repairAt = new Map<number, number>();
  for (const l of g.links) {
    if (l.hp >= l.maxHp || count('repair', l.id) > 0) continue;
    for (const id of [l.a, l.b]) {
      const node = g.building(id);
      if (node && node.kind !== 'heart') for (const i of g.tilesAround(node, true)) repairAt.set(i, l.id);
    }
  }
  if (repairAt.size > 0) {
    const path = findPath(grid, start, (i) => repairAt.has(i), cost);
    if (path) return assign(u, 'repair', repairAt.get(path[path.length - 1])!, path, 0);
  }

  const mendAt = new Map<number, number>();
  for (const b of g.buildings) {
    if (!mendable(g, b) || count('mend', b.id) > 0) continue;
    for (const i of g.tilesAround(b, true)) mendAt.set(i, b.id);
  }
  if (mendAt.size > 0) {
    const path = findPath(grid, start, (i) => mendAt.has(i), cost);
    if (path) return assign(u, 'mend', mendAt.get(path[path.length - 1])!, path, 0);
  }

  const pitAt = new Map<number, number>();
  for (const b of g.buildings) {
    if (!rediggable(g, b) || count('redig', b.id) > 0) continue;
    for (const i of g.tilesAround(b, true)) pitAt.set(i, b.id);
  }
  if (pitAt.size > 0) {
    const path = findPath(grid, start, (i) => pitAt.has(i), cost);
    if (path) {
      const b = g.building(pitAt.get(path[path.length - 1])!)!;
      return assign(u, 'redig', b.id, path, BUILDINGS[b.kind].trap!.pit!.redig);
    }
  }

  if (tendFarm()) return true;

  const deferred = deferredFills(g);
  const found: { activity?: 'dig' | 'fill' | 'fortify'; target?: number } = {};
  const path = findPath(
    grid,
    start,
    (i) => {
      for (const n of grid.neighbors4(i)) {
        if (grid.marked[n] && grid.isMineable(n) && count('dig', n) === 0) {
          found.activity = 'dig';
          found.target = n;
          return true;
        }
        const wall = grid.walled[n] ? g.wallJob(n) : null;
        if (wall && count(wall, n) === 0 && !deferred.has(n)) {
          found.activity = wall;
          found.target = n;
          return true;
        }
      }
      return false;
    },
    cost,
  );
  if (path && found.activity && found.target !== undefined) {
    const times = { fill: CONFIG.fillWork, fortify: CONFIG.fortifyWork, dig: digWorkFor(grid.tiles[found.target]) };
    return assign(u, found.activity, found.target, path, times[found.activity]);
  }
  return false;
}

/**
 * Fill orders to hold back so walls go up from the far end of a dead end outwards: those with another fill order beside them,
 * diagonals included, that lies deeper from the Heart, and those whose refilling would cut another fill order off from the Heart.
 * The order farthest from the Heart is never held back, so one is always left.
 */
function deferredFills(g: Game): Set<number> {
  const grid = g.grid;
  const deferred = new Set<number>();
  const fills: number[] = [];
  for (let i = 0; i < grid.size; i++) if (grid.walled[i] && grid.isGround(i)) fills.push(i);
  if (fills.length < 2) return deferred;
  const heart = g.tilesAround(g.heart, true);
  const seen = new Int32Array(grid.size);
  const depth = new Int32Array(grid.size).fill(-1);
  let stamp = 0;
  const reach = (blocked?: number): number[] => {
    stamp++;
    if (blocked !== undefined) seen[blocked] = stamp;
    const queue = heart.filter((i) => seen[i] !== stamp);
    for (const i of queue) {
      seen[i] = stamp;
      if (blocked === undefined) depth[i] = 0;
    }
    for (let k = 0; k < queue.length; k++) {
      for (const n of grid.neighbors4(queue[k])) {
        if (seen[n] !== stamp && grid.isWalkable(n, true)) {
          seen[n] = stamp;
          if (blocked === undefined) depth[n] = depth[queue[k]] + 1;
          queue.push(n);
        }
      }
    }
    return fills.filter((f) => f !== blocked && seen[f] === stamp);
  };
  const reachable = reach();
  for (const fill of reachable) {
    const around = grid.tilesInRect(grid.x(fill) - 1, grid.y(fill) - 1, grid.x(fill) + 1, grid.y(fill) + 1);
    const deeper = around.some((n) => grid.walled[n] && grid.isGround(n) && depth[n] > depth[fill]);
    if (deeper || reach(fill).length < reachable.length - 1) deferred.add(fill);
  }
  return deferred;
}

/** A damaged farm, quarry, Mine or Burrow of yours with no hero close enough to make the repair work dangerous; towers and the Archive mend themselves. */
export function mendable(g: Game, b: Building): boolean {
  const repairs = !!g.produce(b) || b.kind === 'burrow';
  if (b.dead || !b.built || b.faction !== 'keeper' || !repairs || b.hp >= b.maxHp) return false;
  return !threats(g).some((h) => g.distanceTo(h, b) <= CONFIG.towerRepairSafeRange);
}

/** A sprung pit of yours with no hero close enough to make digging it out dangerous. */
function rediggable(g: Game, b: Building): boolean {
  if (b.dead || !b.built || !b.sprung || b.faction !== 'keeper') return false;
  return !threats(g).some((h) => g.distanceTo(h, b) <= CONFIG.towerRepairSafeRange);
}

/** A hero within the range Diglings flee from makes fetching the relic too dangerous. */
function relicGuarded(g: Game, d: RelicDrop): boolean {
  return threats(g).some((h) => Math.hypot(h.x - d.x, h.y - d.y) <= CONFIG.diglingFleeRange);
}

/** Heroes running home with spoils no longer fight, so Diglings may work right in their path. */
function threats(g: Game): Unit[] {
  return g.heroes().filter((h) => !h.escaping);
}

function assign(u: Unit, activity: 'build' | 'fetch' | 'repair' | 'mend' | 'redig' | 'dig' | 'farm' | 'fill' | 'fortify', target: number, path: number[], timer: number): boolean {
  u.activity = activity;
  u.target = target;
  u.path = path;
  u.timer = timer;
  return true;
}
