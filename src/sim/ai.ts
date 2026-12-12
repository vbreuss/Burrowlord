import { BUILDINGS, CONFIG, UNIT_STATS } from './config';
import type { Game } from './game';
import { findPath, type CostFn } from './path';
import { RESOURCES, Tile, type Building, type Entity, type Unit } from './types';

function boost(u: Unit): number {
  return (u.slapTimer > 0 ? CONFIG.slapSpeedMul : 1) * (u.slowTimer > 0 ? CONFIG.tarSlowMul : 1);
}

function setIdle(u: Unit): void {
  u.activity = 'idle';
  u.target = -1;
  u.path = [];
  u.thinkTimer = 0;
}

export function walkCost(g: Game): CostFn {
  return (i) => (g.grid.isWalkable(i) ? 1 : Infinity);
}

/** Heroes tunnel: rock costs roughly the tiles they could have walked in the time it takes to dig it. */
export function heroCost(g: Game, u: Unit): CostFn {
  const stats = UNIT_STATS[u.kind];
  const digPenalty = CONFIG.heroDigWork * (stats.digMul ?? 1) * stats.speed;
  return (i) => (g.grid.isWalkable(i) ? 1 : g.grid.isDiggable(i) ? 1 + digPenalty : Infinity);
}

export function moveAlongPath(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  const stats = UNIT_STATS[u.kind];
  let step = stats.speed * boost(u) * dt;
  while (step > 0 && u.path.length > 0) {
    const next = u.path[0];
    if (grid.isDiggable(next) && u.faction === 'hero') {
      if (u.target !== next) {
        u.target = next;
        u.digProgress = 0;
      }
      u.digProgress += dt;
      if (u.digProgress >= CONFIG.heroDigWork * (stats.digMul ?? 1)) {
        g.digOut(next);
        u.digProgress = 0;
      }
      return;
    }
    if (!grid.isWalkable(next) && next !== g.tileOf(u)) {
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
  return range <= 2 || g.hasLineOfSight(from, g.nearestPoint(from, target));
}

function nearestEnemy(g: Game, u: Unit, range: number, accept: (e: Entity) => boolean): Entity | null {
  let best: Entity | null = null;
  let bestD = range;
  for (const e of g.hostiles(u.faction)) {
    if (!accept(e)) continue;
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
export function pursue(g: Game, u: Unit, dt: number, target: Entity, cost: CostFn, activity: 'fight' | 'raid' = 'fight'): boolean {
  const range = UNIT_STATS[u.kind].range;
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
    if (o === u || o.dead || o.faction !== u.faction || o.hp >= o.maxHp || Math.hypot(o.x - u.x, o.y - u.y) > 8) continue;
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
 * the player's attack order, enemies (near the guard post for guards), and the War Banner.
 */
function combat(g: Game, u: Unit, dt: number, cost: CostFn): boolean {
  const stats = UNIT_STATS[u.kind];
  const fights = stats.damage > 0;
  if (u.activity === 'recover') {
    if (u.hp < u.maxHp) {
      const cornered = fights && engage(g, u, dt, stats.range, cost);
      if (!cornered) u.activity = 'recover';
      return true;
    }
    setIdle(u);
  }
  if (u.retreat && u.hp < u.maxHp * CONFIG.retreatThreshold) {
    if (u.activity !== 'retreat') startRetreat(g, u);
    if (u.path.length > 0) moveAlongPath(g, u, dt);
    else u.activity = 'recover';
    return true;
  }
  if (!fights) return false;
  if (u.attackTarget >= 0) {
    const target = g.entity(u.attackTarget);
    if (target && !target.dead && pursue(g, u, dt, target, cost)) return true;
    u.attackTarget = -1;
    setIdle(u);
  }
  if (u.stance === 'guard' && u.anchor >= 0) {
    const anchor = { x: g.grid.x(u.anchor), y: g.grid.y(u.anchor) };
    if (engage(g, u, dt, Infinity, cost, (e) => g.distanceTo(anchor, e) <= CONFIG.guardRadius)) return true;
  } else if (engage(g, u, dt, u.faction === 'hero' ? CONFIG.heroAggroRange : CONFIG.aggroRange, cost)) {
    return true;
  }
  if (u.faction === 'keeper' && g.banner >= 0 && u.stance === 'aggressive') {
    const far = Math.hypot(g.grid.x(g.banner) - u.x, g.grid.y(g.banner) - u.y) > CONFIG.bannerGatherRadius;
    if (u.activity !== 'rally') {
      u.activity = 'rally';
      u.path = [];
      u.thinkTimer = 0;
    }
    u.thinkTimer -= dt;
    if (far && u.path.length === 0 && u.thinkTimer <= 0) {
      u.thinkTimer = CONFIG.repathInterval;
      const banner = g.banner;
      u.path = findPath(g.grid, g.tileOf(u), (i) => i === banner, cost) ?? [];
    }
    if (!far) u.path = [];
    moveAlongPath(g, u, dt);
    return true;
  }
  if (u.activity === 'rally') setIdle(u);
  return false;
}

/** Fighters of both sides: keeper creatures and heroes. */
export function updateFighter(g: Game, u: Unit, dt: number): void {
  const stats = UNIT_STATS[u.kind];
  const cost = u.faction === 'hero' ? heroCost(g, u) : walkCost(g);
  if (u.faction === 'keeper' && u.activity !== 'fight') {
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * CONFIG.regenRate * g.healPower(u) * dt);
  }
  if (u.activity === 'enter') return enterTower(g, u, dt);
  if (stats.heal && healAllies(g, u, dt, cost)) return;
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
    if (!g.heart.dead) pursue(g, u, dt, g.heart, cost, 'raid');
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

export function updateTower(g: Game, b: Building, dt: number): void {
  const attack = BUILDINGS[b.kind].attack!;
  b.cooldown = Math.max(0, b.cooldown - dt);
  if (b.cooldown > 0) return;
  const from = g.center(b);
  const range = g.towerRange(b);
  let target: Unit | null = null;
  let bestD = Infinity;
  for (const u of g.units) {
    if (u.dead || u.faction === b.faction) continue;
    const d = g.distanceTo(u, b);
    if (d <= range && d < bestD && g.hasLineOfSight(from, u)) {
      target = u;
      bestD = d;
    }
  }
  if (!target) return;
  b.cooldown = attack.cooldown;
  g.hit(b, target);
}

/** Fires when a hero stands on the trap, then waits to re-arm. */
export function updateTrap(g: Game, b: Building, dt: number): void {
  const trap = BUILDINGS[b.kind].trap!;
  b.cooldown = Math.max(0, b.cooldown - dt);
  if (b.cooldown > 0) return;
  const tile = g.grid.idx(b.x, b.y);
  const heroes = g.units.filter((u) => !u.dead && u.faction !== b.faction);
  if (!heroes.some((u) => g.tileOf(u) === tile)) return;
  const victims = trap.radius > 0 ? heroes.filter((u) => Math.hypot(u.x - b.x, u.y - b.y) <= trap.radius) : heroes.filter((u) => g.tileOf(u) === tile);
  for (const u of victims) {
    if (trap.slow) u.slowTimer = trap.slow;
    if (trap.damage > 0) g.damage(u, Math.max(1, trap.damage - g.armorOf(u)));
  }
  b.cooldown = trap.rearm;
}

function enterTower(g: Game, u: Unit, dt: number): void {
  const b = g.building(u.target);
  if (!b || b.dead || !b.built || b.garrison.length >= (BUILDINGS[b.kind].garrison ?? 0)) return setIdle(u);
  if (g.distanceTo(u, b) <= 1.1) {
    if (!g.enterTower(u, b)) setIdle(u);
    return;
  }
  u.thinkTimer -= dt;
  if (u.path.length === 0 || u.thinkTimer <= 0) {
    u.thinkTimer = CONFIG.repathInterval;
    const path = findPath(g.grid, g.tileOf(u), (i) => g.distanceTo({ x: g.grid.x(i), y: g.grid.y(i) }, b) <= 1, walkCost(g));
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
  switch (u.activity) {
    case 'dig':
      if (!grid.marked[u.target] || !grid.isDiggable(u.target)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        const { resource, amount } = g.digOut(u.target);
        u.cargo[resource] += amount;
        setIdle(u);
      }
      return;
    case 'claim':
      if (!isClaimable(g, u.target)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        grid.setTile(u.target, Tile.Claimed);
        g.effect({ type: 'claimed', tile: u.target });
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
    case 'farm': {
      const b = g.building(u.target);
      if (!b || b.dead || !b.built || !g.isPowered(b)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= work;
      if (u.timer <= 0) {
        u.cargo.fungus += g.farmYield();
        g.effect({ type: 'harvest', x: u.x, y: u.y });
        setIdle(u);
      }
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
      if (cargoFull(g, u) && startDelivery(g, u)) return;
      if (findDiglingJob(g, u)) return;
      if (hasCargo(u)) startDelivery(g, u);
  }
}

export function isClaimable(g: Game, i: number): boolean {
  const grid = g.grid;
  return grid.tiles[i] === Tile.Floor && grid.occupant[i] < 0 && grid.neighbors4(i).some((n) => grid.tiles[n] === Tile.Claimed);
}

function startDelivery(g: Game, u: Unit): boolean {
  const path = findPath(g.grid, g.tileOf(u), (i) => g.isDropOff(i), walkCost(g));
  if (!path) return false;
  u.activity = 'deliver';
  u.path = path;
  return true;
}

/**
 * Picks the nearest job by priority: construction, then farms (one tender each, at most half the diglings),
 * then digging and claiming, then any untended farm. Without the farm quota, digging always outranks farming and fungus never comes in.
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
      for (const i of g.tilesAround(b)) farmAt.set(i, b.id);
    }
    if (farmAt.size === 0) return false;
    const farmPath = findPath(grid, start, (i) => farmAt.has(i), cost);
    return !!farmPath && assign(u, 'farm', farmAt.get(farmPath[farmPath.length - 1])!, farmPath, CONFIG.farmWork);
  };

  const siteAt = new Map<number, number>();
  for (const b of g.buildings) {
    if (b.built || b.dead || b.faction !== 'keeper' || count('build', b.id) >= CONFIG.maxBuilders) continue;
    for (const i of g.tilesAround(b)) siteAt.set(i, b.id);
  }
  if (siteAt.size > 0) {
    const path = findPath(grid, start, (i) => siteAt.has(i), cost);
    if (path) return assign(u, 'build', siteAt.get(path[path.length - 1])!, path, 0);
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

  const farmers = others.filter((o) => o.activity === 'farm').length;
  if (farmers < Math.floor((others.length + 1) / 2) && tendFarm()) return true;

  const found: { activity?: 'dig' | 'claim'; target?: number } = {};
  const path = findPath(
    grid,
    start,
    (i) => {
      if (isClaimable(g, i) && count('claim', i) === 0) {
        found.activity = 'claim';
        found.target = i;
        return true;
      }
      for (const n of grid.neighbors4(i)) {
        if (grid.marked[n] && grid.isDiggable(n) && count('dig', n) === 0) {
          found.activity = 'dig';
          found.target = n;
          return true;
        }
      }
      return false;
    },
    cost,
  );
  if (path && found.activity && found.target !== undefined) {
    const t = grid.tiles[found.target];
    const time = found.activity === 'claim' ? CONFIG.claimWork : t === Tile.Gold ? CONFIG.digWork.gold : t === Tile.Iron ? CONFIG.digWork.iron : CONFIG.digWork.rock;
    return assign(u, found.activity, found.target, path, time);
  }
  return tendFarm();
}

function assign(u: Unit, activity: 'build' | 'repair' | 'dig' | 'claim' | 'farm', target: number, path: number[], timer: number): boolean {
  u.activity = activity;
  u.target = target;
  u.path = path;
  u.timer = timer;
  return true;
}
