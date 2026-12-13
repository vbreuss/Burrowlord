import { BUILDINGS, CHAMPIONS, CONFIG, digWorkFor, UNIT_STATS } from './config';
import type { Game } from './game';
import { findPath, type CostFn } from './path';
import { RESOURCES, Tile, type Building, type Entity, type RelicDrop, type Unit, type UnitKind } from './types';

function boost(u: Unit): number {
  if (u.rootTimer > 0) return 0;
  const smoke = u.smokeTimer ? CHAMPIONS[u.champion!].smoke!.speedMul : 1;
  const hasted = u.modifiers?.includes('hasted') ? CONFIG.hastedSpeedMul : 1;
  return (u.slowTimer > 0 ? u.slowMul : 1) * (u.speedMul ?? 1) * smoke * hasted * (u.shard ? CONFIG.shardCarrierSpeedMul : 1);
}

/** Slows never stack: a stronger slow takes over, an equal one extends, and a weaker one waits until the current slow has worn off. */
function slowDown(u: Unit, mul: number, seconds: number): void {
  if (u.modifiers?.includes('unslowable')) return;
  if (u.slowTimer <= 0 || mul < u.slowMul) {
    u.slowMul = mul;
    u.slowTimer = seconds;
  } else if (mul === u.slowMul) u.slowTimer = Math.max(u.slowTimer, seconds);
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

export function walkCost(g: Game): CostFn {
  return (i) => (g.grid.isWalkable(i) ? stepCost(g, i) : Infinity);
}

/** Heroes tunnel: rock costs roughly the tiles they could have walked in the time it takes to dig it. */
export function heroCost(g: Game, u: Unit): CostFn {
  return heroCostFor(g, u.kind);
}

/** Every raider routes like a Squire, so all of them take the one route the player is shown. */
export function raidCost(g: Game): CostFn {
  return heroCostFor(g, 'squire');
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
  return t === Tile.Fortified ? CONFIG.fortifiedDigMul : t === Tile.Granite ? CONFIG.graniteDigMul : 1;
}

export function moveAlongPath(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  const stats = UNIT_STATS[u.kind];
  let step = stats.speed * boost(u) * (stats.flying ? 1 : grid.speedAt(g.tileOf(u))) * dt;
  while (step > 0 && u.path.length > 0) {
    const next = u.path[0];
    if (grid.isDiggable(next) && u.faction === 'hero' && !stats.flying) {
      if (u.target !== next) {
        u.target = next;
        u.digProgress = 0;
      }
      u.digProgress += dt;
      if (u.digProgress >= (CONFIG.heroDigWork * (stats.digMul ?? 1) * hardness(g, next)) / ((u.champion && CHAMPIONS[u.champion].siegeMul) || 1)) {
        g.digOut(next);
        u.digProgress = 0;
      }
      return;
    }
    const blocker = u.faction === 'hero' && !stats.flying ? g.building(grid.occupant[next]) : undefined;
    if (blocker && !grid.isWalkable(next) && g.canHit(u, blocker)) {
      if (u.cooldown <= 0) {
        g.hit(u, blocker);
        u.cooldown = stats.cooldown;
      }
      return;
    }
    if (!stats.flying && !grid.isWalkable(next) && next !== g.tileOf(u)) {
      u.path = [];
      return;
    }
    const dx = grid.x(next) - u.x;
    const dy = grid.y(next) - u.y;
    const d = Math.hypot(dx, dy);
    if (d <= step) {
      u.x = grid.x(next);
      u.y = grid.y(next);
      u.path.shift();
      step -= d;
    } else {
      u.x += (dx / d) * step;
      u.y += (dy / d) * step;
      step = 0;
    }
  }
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
      patient.hp = Math.min(patient.maxHp, patient.hp + (stats.heal ?? 0));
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
  } else if (u.faction === 'hero' ? engage(g, u, dt, CONFIG.heroAggroRange, cost, (e) => worthLeavingRouteFor(g, u, e)) : engage(g, u, dt, CONFIG.aggroRange, cost)) {
    return true;
  }
  return false;
}

/** Siege engines go for every building in reach; other heroes only for what struck them lately or stands in plain sight beside their way, so they never tunnel to a decoy. */
function worthLeavingRouteFor(g: Game, u: Unit, e: Entity): boolean {
  if (UNIT_STATS[u.kind].siege) return true;
  const struck = u.struckBy?.get(e.id);
  if (struck !== undefined && g.time - struck <= CONFIG.heroGrudgeTime) return true;
  return g.distanceTo(u, e) <= CONFIG.heroPathAggroRange && g.canSee(u, e);
}

/** Fighters of both sides: keeper creatures and heroes. */
export function updateFighter(g: Game, u: Unit, dt: number): void {
  const stats = UNIT_STATS[u.kind];
  const cost = u.faction === 'hero' ? heroCost(g, u) : walkCost(g);
  if (u.faction === 'keeper' && u.activity !== 'fight') {
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * CONFIG.regenRate * g.healPower(u) * dt);
  } else if (u.modifiers?.includes('regenerating') && !u.shard) {
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * CONFIG.regeneratingRate * dt);
  }
  if (u.activity === 'enter') return enterTower(g, u, dt);
  if (u.faction === 'hero' && u.escaping) return runHome(g, u, dt, cost);
  if (u.kind === 'thief' && u.stance === 'aggressive') return raidStores(g, u, dt, cost);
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

/** `first` ranks shard carriers by how close they are to escaping, then everyone else by how close they are to the Core. */
function targetOrder(g: Game, b: Building): (p: Unit, q: Unit) => number {
  const nearest = (p: Unit, q: Unit) => g.distanceTo(p, b) - g.distanceTo(q, b);
  const fleeing = (u: Unit) => !!u.shard || !!u.escaping;
  const progress = (u: Unit) => (!fleeing(u) ? g.distanceTo(u, g.heart) : g.portal ? g.distanceTo(u, g.portal) : 0);
  switch (b.target) {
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
  b.cooldown = Math.max(0, b.cooldown - dt);
  if (b.cooldown > 0) return;
  const from = g.center(b);
  const range = g.towerRange(b);
  const enemy = (u: Unit) => !u.dead && u.faction !== b.faction && g.canHit(b, u);
  const targets = g.units
    .filter((u) => {
      if (!enemy(u)) return false;
      const d = g.distanceTo(u, b);
      return d <= range && d >= (attack.minRange ?? 0) && g.canSee(from, u);
    })
    .sort(targetOrder(g, b));
  if (targets.length === 0) return;
  b.cooldown = attack.cooldown;
  const slow = (u: Unit) => {
    if (attack.slow) slowDown(u, attack.slowMul!, attack.slow);
  };
  if (attack.aura) {
    targets.forEach(slow);
    return;
  }
  const splashOrChain = (u: Unit) => {
    (u.struckBy ??= new Map()).set(b.id, g.time);
    g.damage(u, g.towerDamage(b, false, u));
    slow(u);
  };
  for (const [k, target] of targets.slice(0, attack.multi ?? 1).entries()) {
    g.hit(b, target, k === 0);
    slow(target);
    if (attack.splash) for (const o of g.units) if (o !== target && enemy(o) && Math.hypot(o.x - target.x, o.y - target.y) <= attack.splash) splashOrChain(o);
    let last = target;
    const struck = new Set([target]);
    for (let k = 0; k < (attack.chain ?? 0); k++) {
      const next = g.units.find((o) => !struck.has(o) && enemy(o) && Math.hypot(o.x - last.x, o.y - last.y) <= CONFIG.chainJump);
      if (!next) break;
      g.shots.push({ fromX: last.x, fromY: last.y, toX: next.x, toY: next.y, time: g.time, kind: 'bolt', tower: b.kind });
      splashOrChain(next);
      struck.add(next);
      last = next;
    }
  }
}

/** Priests standing in a Hush Totem's range cannot heal. */
export function silenced(g: Game, u: Unit): boolean {
  return g.buildings.some((b) => b.faction !== u.faction && b.built && !b.dead && g.isPowered(b) && !!g.towerAttack(b)?.silence && g.distanceTo(u, b) <= g.towerRange(b));
}

/** Fires when a hero stands on the trap, which gives it away, then waits to re-arm. */
export function updateTrap(g: Game, b: Building, dt: number): void {
  const trap = BUILDINGS[b.kind].trap!;
  b.cooldown = Math.max(0, b.cooldown - dt);
  if (b.cooldown > 0) return;
  const tiles = g.footprint(b);
  const heroes = g.units.filter((u) => !u.dead && u.faction !== b.faction && !g.isFlying(u));
  const onTrap = heroes.filter((u) => tiles.includes(g.tileOf(u)));
  if (onTrap.length === 0) return;
  const c = g.center(b);
  const victims = trap.radius > 0 ? heroes.filter((u) => Math.hypot(u.x - c.x, u.y - c.y) <= trap.radius) : onTrap;
  for (const u of victims) {
    if (trap.slow) slowDown(u, trap.slowMul!, trap.slow);
    if (trap.damage > 0) g.damage(u, Math.max(1, trap.damage - g.armorOf(u)));
  }
  b.cooldown = trap.rearm;
  b.revealed = true;
}

function enterTower(g: Game, u: Unit, dt: number): void {
  const b = g.building(u.target);
  if (!b || b.dead || !b.built) return setIdle(u);
  if (b.garrison.length >= (BUILDINGS[b.kind].garrison ?? 0)) {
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

function hasCargo(u: Unit): boolean {
  return RESOURCES.some((r) => u.cargo[r] > 0);
}

export function updateDigling(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  const work = dt * boost(u) * g.workMul();
  const danger = threats(g).some((h) => Math.hypot(h.x - u.x, h.y - u.y) <= CONFIG.diglingFleeRange);
  if (danger && u.activity !== 'flee') startFlight(g, u);
  switch (u.activity) {
    case 'flee':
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
      if (!grid.marked[u.target] || !grid.isDiggable(u.target)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        const { resource, amount } = g.digOut(u.target);
        u.cargo[resource] += amount;
        g.tilesDug++;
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
    case 'farm': {
      const b = g.building(u.target);
      if (!b || b.dead || !b.built || !g.isPowered(b)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        const r = BUILDINGS[b.kind].farm!;
        u.cargo[r] += g.farmYield(r);
        g.effect({ type: 'harvest', x: u.x, y: u.y });
        setIdle(u);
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
      if (hasCargo(u) && startDelivery(g, u)) return;
      if (u.path.length === 0 && !g.isSheltered(u)) u.path = pathToHeart(g, u);
  }
}

/** Drops everything and runs next to the Heart; with no way there it stays put until the danger passes. */
function startFlight(g: Game, u: Unit): void {
  u.activity = 'flee';
  u.target = -1;
  u.path = pathToHeart(g, u);
}

function pathToHeart(g: Game, u: Unit): number[] {
  const heart = g.heart.id;
  return findPath(g.grid, g.tileOf(u), (i) => g.grid.neighbors4(i).some((n) => g.grid.occupant[n] === heart), walkCost(g)) ?? [];
}

function startDelivery(g: Game, u: Unit): boolean {
  const path = findPath(g.grid, g.tileOf(u), (i) => g.isDropOff(i), walkCost(g));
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
 * Picks the nearest job by priority: construction, then fetching relics no hero is near, then farms (one tender each, at most half the diglings),
 * then digging and wall work, then any untended farm. Without the farm quota, digging always outranks farming and fungus never comes in.
 */
function findDiglingJob(g: Game, u: Unit): boolean {
  const grid = g.grid;
  const start = g.tileOf(u);
  const cost = walkCost(g);
  const others = g.units.filter((o) => o !== u && !o.dead && o.kind === 'digling');
  const count = (activity: string, target: number) => others.filter((o) => o.activity === activity && o.target === target).length;
  const tendFarm = (): boolean => {
    const farmAt = new Map<number, number>();
    for (const b of g.buildings) {
      if (!b.built || b.dead || b.faction !== 'keeper' || !BUILDINGS[b.kind].farm || !g.isPowered(b) || count('farm', b.id) > 0) continue;
      if (BUILDINGS[b.kind].farm === 'stone' && g.resources.stone >= g.stoneCap()) continue;
      for (const i of g.tilesAround(b)) farmAt.set(i, b.id);
    }
    if (farmAt.size === 0) return false;
    const farmPath = findPath(grid, start, (i) => farmAt.has(i), cost);
    return !!farmPath && assign(u, 'farm', farmAt.get(farmPath[farmPath.length - 1])!, farmPath, CONFIG.farmWork);
  };

  const siteAt = new Map<number, number>();
  for (const b of g.buildings) {
    if (b.built || b.ruined || b.dead || b.faction !== 'keeper' || count('build', b.id) >= CONFIG.maxBuilders) continue;
    for (const i of g.tilesAround(b)) siteAt.set(i, b.id);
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
      if (node && node.kind !== 'heart') for (const i of g.tilesAround(node)) repairAt.set(i, l.id);
    }
  }
  if (repairAt.size > 0) {
    const path = findPath(grid, start, (i) => repairAt.has(i), cost);
    if (path) return assign(u, 'repair', repairAt.get(path[path.length - 1])!, path, 0);
  }

  const mendAt = new Map<number, number>();
  for (const b of g.buildings) {
    if (!mendable(g, b) || count('mend', b.id) >= 2) continue;
    for (const i of g.tilesAround(b)) mendAt.set(i, b.id);
  }
  if (mendAt.size > 0) {
    const path = findPath(grid, start, (i) => mendAt.has(i), cost);
    if (path) return assign(u, 'mend', mendAt.get(path[path.length - 1])!, path, 0);
  }

  const farmers = others.filter((o) => o.activity === 'farm').length;
  if (farmers < Math.floor((others.length + 1) / 2) && tendFarm()) return true;

  const found: { activity?: 'dig' | 'fill' | 'fortify'; target?: number } = {};
  const path = findPath(
    grid,
    start,
    (i) => {
      for (const n of grid.neighbors4(i)) {
        if (grid.marked[n] && grid.isDiggable(n) && count('dig', n) === 0) {
          found.activity = 'dig';
          found.target = n;
          return true;
        }
        const wall = grid.walled[n] ? g.wallJob(n) : null;
        if (wall && count(wall, n) === 0) {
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
  return tendFarm();
}

/** A damaged or ruined tower of yours with no hero close enough to make the repair work dangerous; a ruin also needs its rebuild cost. */
export function mendable(g: Game, b: Building): boolean {
  if (b.dead || !(b.built || b.ruined) || b.faction !== 'keeper' || !BUILDINGS[b.kind].attack || b.hp >= b.maxHp) return false;
  if (threats(g).some((h) => g.distanceTo(h, b) <= CONFIG.towerRepairSafeRange)) return false;
  return g.canRebuild(b);
}

/** A hero within the range Diglings flee from makes fetching the relic too dangerous. */
function relicGuarded(g: Game, d: RelicDrop): boolean {
  return threats(g).some((h) => Math.hypot(h.x - d.x, h.y - d.y) <= CONFIG.diglingFleeRange);
}

/** Heroes running home with spoils no longer fight, so Diglings may work right in their path. */
function threats(g: Game): Unit[] {
  return g.heroes().filter((h) => !h.escaping);
}

function assign(u: Unit, activity: 'build' | 'fetch' | 'repair' | 'mend' | 'dig' | 'farm' | 'fill' | 'fortify', target: number, path: number[], timer: number): boolean {
  u.activity = activity;
  u.target = target;
  u.path = path;
  u.timer = timer;
  return true;
}
