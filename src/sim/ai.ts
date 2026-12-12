import { CONFIG, UNIT_STATS, unitName } from './config';
import type { Game } from './game';
import { findPath, type CostFn } from './path';
import { Room, Tile, type Unit } from './types';

function boost(u: Unit): number {
  return u.slapTimer > 0 ? CONFIG.slapSpeedMul : 1;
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
  const digPenalty = CONFIG.heroDigWork * UNIT_STATS[u.kind].speed;
  return (i) => (g.grid.isWalkable(i) ? 1 : g.grid.isDiggable(i) ? 1 + digPenalty : Infinity);
}

export function moveAlongPath(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  let step = UNIT_STATS[u.kind].speed * boost(u) * dt;
  while (step > 0 && u.path.length > 0) {
    const next = u.path[0];
    if (grid.isDiggable(next)) {
      if (u.faction !== 'hero') {
        u.path = [];
        return;
      }
      if (u.target !== next) {
        u.target = next;
        u.digProgress = 0;
      }
      u.digProgress += dt * boost(u);
      if (u.digProgress >= CONFIG.heroDigWork) {
        g.digOut(next);
        u.digProgress = 0;
      }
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

function nearestEnemy(g: Game, u: Unit, range: number, accept: (e: Unit) => boolean): Unit | null {
  let best: Unit | null = null;
  let bestD = range;
  for (const o of g.units) {
    if (o.dead || o.faction === u.faction || !accept(o)) continue;
    const d = Math.hypot(o.x - u.x, o.y - u.y);
    if (d <= bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

function strike(g: Game, u: Unit, target: Unit): void {
  if (u.cooldown > 0) return;
  u.cooldown = UNIT_STATS[u.kind].cooldown;
  g.damageUnit(target, u.damage);
}

/** Chases and attacks the nearest acceptable enemy in range. Returns false when there is nothing reachable to fight. */
function engage(g: Game, u: Unit, dt: number, range: number, cost: CostFn, accept: (e: Unit) => boolean = () => true): boolean {
  const enemy = nearestEnemy(g, u, range, accept);
  if (!enemy) {
    if (u.activity === 'fight') setIdle(u);
    return false;
  }
  return pursue(g, u, dt, enemy, cost);
}

function pursue(g: Game, u: Unit, dt: number, enemy: Unit, cost: CostFn): boolean {
  if (Math.hypot(enemy.x - u.x, enemy.y - u.y) <= CONFIG.attackRange) {
    u.activity = 'fight';
    u.path = [];
    strike(g, u, enemy);
    return true;
  }
  u.thinkTimer -= dt;
  if (u.activity !== 'fight' || u.thinkTimer <= 0 || u.path.length === 0) {
    const goal = g.tileOf(enemy);
    const path = findPath(g.grid, g.tileOf(u), (i) => i === goal, cost);
    if (!path) {
      if (u.activity === 'fight') setIdle(u);
      return false;
    }
    u.activity = 'fight';
    u.path = path;
    u.thinkTimer = CONFIG.repathInterval;
  }
  moveAlongPath(g, u, dt);
  return true;
}

// ---- diglings ----

export function updateDigling(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  switch (u.activity) {
    case 'dig':
      if (!grid.marked[u.target] || !grid.isDiggable(u.target)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= dt * boost(u);
      if (u.timer <= 0) {
        if (grid.tiles[u.target] === Tile.Gold) u.carrying += CONFIG.goldPerTile;
        g.digOut(u.target);
        setIdle(u);
      }
      return;
    case 'claim':
      if (!g.isClaimable(u.target)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.timer -= dt * boost(u);
      if (u.timer <= 0) {
        grid.setTile(u.target, Tile.Claimed);
        setIdle(u);
      }
      return;
    case 'deliver':
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      if (g.isStorage(g.tileOf(u))) g.deposit(u);
      return setIdle(u);
    default:
      moveAlongPath(g, u, dt);
      u.thinkTimer -= dt;
      if (u.thinkTimer > 0) return;
      u.thinkTimer = CONFIG.idleSearchInterval;
      if (u.carrying > 0 && startDelivery(g, u)) return;
      findDiglingJob(g, u);
  }
}

function startDelivery(g: Game, u: Unit): boolean {
  const path = findPath(g.grid, g.tileOf(u), (i) => g.isStorage(i), walkCost(g));
  if (!path) return false;
  u.activity = 'deliver';
  u.path = path;
  return true;
}

function findDiglingJob(g: Game, u: Unit): void {
  const grid = g.grid;
  const taken = new Set(
    g.units
      .filter((o) => o !== u && !o.dead && o.kind === 'digling' && (o.activity === 'dig' || o.activity === 'claim'))
      .map((o) => `${o.activity}:${o.target}`),
  );
  const found: { activity?: 'dig' | 'claim'; target?: number } = {};
  const path = findPath(
    grid,
    g.tileOf(u),
    (i) => {
      if (g.isClaimable(i) && !taken.has(`claim:${i}`)) {
        found.activity = 'claim';
        found.target = i;
        return true;
      }
      for (const n of grid.neighbors4(i)) {
        if (grid.marked[n] && grid.isDiggable(n) && !taken.has(`dig:${n}`)) {
          found.activity = 'dig';
          found.target = n;
          return true;
        }
      }
      return false;
    },
    walkCost(g),
  );
  if (!path || found.activity === undefined || found.target === undefined) return;
  u.activity = found.activity;
  u.target = found.target;
  u.path = path;
  u.timer =
    found.activity === 'claim' ? CONFIG.claimWork : grid.tiles[found.target] === Tile.Gold ? CONFIG.goldDigWork : CONFIG.rockDigWork;
}

// ---- creatures ----

function needsAttention(g: Game, u: Unit): boolean {
  return (u.hunger >= CONFIG.hungerThreshold && g.countRoom(Room.Hatchery) > 0) || u.energy <= CONFIG.sleepThreshold;
}

function updateHappiness(u: Unit, dt: number): void {
  let delta = 0;
  if (u.bed < 0) delta -= CONFIG.noBedPenalty;
  if (u.hunger >= 100) delta -= CONFIG.starvingPenalty;
  if (delta === 0) delta = CONFIG.happinessGain;
  u.happiness = Math.min(100, Math.max(0, u.happiness + delta * dt));
}

function levelUp(g: Game, u: Unit): void {
  while (u.level < CONFIG.maxLevel && u.xp >= CONFIG.xpPerLevel * u.level) {
    u.xp -= CONFIG.xpPerLevel * u.level;
    u.level++;
    const gained = Math.round(u.maxHp * CONFIG.levelBonus);
    u.maxHp += gained;
    u.hp += gained;
    u.damage *= 1 + CONFIG.levelBonus;
    g.log(`Your ${unitName(u)} reached level ${u.level}.`);
  }
}

function startLeaving(g: Game, u: Unit): void {
  const path = g.portalIdx >= 0 ? findPath(g.grid, g.tileOf(u), (i) => i === g.portalIdx, walkCost(g)) : null;
  if (!path) {
    u.dead = true;
    g.log(`An unhappy ${unitName(u)} has abandoned your dungeon.`);
    return;
  }
  u.activity = 'leave';
  u.path = path;
  g.log(`An unhappy ${unitName(u)} is leaving your dungeon!`);
}

export function updateCreature(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  if (u.activity !== 'sleep') u.energy = Math.max(0, u.energy - CONFIG.energyRate * dt);
  u.hunger = Math.min(100, u.hunger + CONFIG.hungerRate * dt);
  if (u.activity === 'sleep' && u.path.length === 0) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * CONFIG.sleepHealRate * dt);
  updateHappiness(u, dt);

  if (u.activity === 'leave') {
    moveAlongPath(g, u, dt);
    if (u.path.length === 0) {
      u.dead = true;
      g.log(`An unhappy ${unitName(u)} has abandoned your dungeon.`);
    }
    return;
  }
  if (u.happiness <= 0) return startLeaving(g, u);
  if (combat(g, u, dt)) return;

  switch (u.activity) {
    case 'guard':
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      if (needsAttention(g, u)) return setIdle(u);
      return;
    case 'eat':
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      if (grid.rooms[g.tileOf(u)] !== Room.Hatchery) return setIdle(u);
      u.timer -= dt;
      if (u.timer <= 0) {
        u.hunger = 0;
        setIdle(u);
      }
      return;
    case 'sleep':
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      u.energy = Math.min(100, u.energy + CONFIG.sleepRestore * dt);
      if (u.energy >= 100 && u.hp >= u.maxHp) setIdle(u);
      return;
    case 'train':
      if (needsAttention(g, u)) return setIdle(u);
      if (u.path.length > 0) return moveAlongPath(g, u, dt);
      if (grid.rooms[g.tileOf(u)] !== Room.Training) return setIdle(u);
      u.xp += CONFIG.trainXpRate * boost(u) * dt;
      levelUp(g, u);
      return;
    case 'wander':
      moveAlongPath(g, u, dt);
      if (u.path.length === 0 || needsAttention(g, u)) {
        setIdle(u);
        u.thinkTimer = 1 + g.rng() * 2;
      }
      return;
    default:
      u.thinkTimer -= dt;
      if (u.thinkTimer > 0) return;
      u.thinkTimer = 1;
      chooseCreatureActivity(g, u);
  }
}

/**
 * Everything that overrides a creature's daily routine, in priority order: retreating when hurt,
 * the player's attack order, enemies (near the guard post for guards), and the War Banner.
 */
function combat(g: Game, u: Unit, dt: number): boolean {
  const grid = g.grid;
  const cost = walkCost(g);
  const hurt = u.retreat && u.hp < u.maxHp * CONFIG.retreatThreshold;
  if (hurt) {
    if (u.activity !== 'retreat' && u.activity !== 'sleep') startRetreat(g, u);
    if (u.activity === 'retreat') {
      if (u.path.length > 0) moveAlongPath(g, u, dt);
      else u.activity = 'sleep';
      return true;
    }
    return engage(g, u, dt, CONFIG.attackRange, cost);
  }
  if (u.attackTarget >= 0) {
    const target = g.units.find((o) => o.id === u.attackTarget && !o.dead);
    if (target && pursue(g, u, dt, target, cost)) return true;
    u.attackTarget = -1;
    setIdle(u);
  }
  if (u.stance === 'guard' && u.anchor >= 0) {
    const ax = grid.x(u.anchor);
    const ay = grid.y(u.anchor);
    if (engage(g, u, dt, Infinity, cost, (e) => Math.hypot(e.x - ax, e.y - ay) <= CONFIG.guardRadius)) return true;
  } else if (engage(g, u, dt, CONFIG.aggroRange, cost)) {
    return true;
  }
  if (g.banner >= 0 && u.stance === 'aggressive') {
    const far = Math.hypot(grid.x(g.banner) - u.x, grid.y(g.banner) - u.y) > CONFIG.bannerGatherRadius;
    if (u.activity !== 'rally') {
      u.activity = 'rally';
      u.path = [];
      u.thinkTimer = 0;
    }
    u.thinkTimer -= dt;
    if (far && u.path.length === 0 && u.thinkTimer <= 0) {
      u.thinkTimer = CONFIG.repathInterval;
      const banner = g.banner;
      u.path = findPath(grid, g.tileOf(u), (i) => i === banner, cost) ?? [];
    }
    if (!far) u.path = [];
    moveAlongPath(g, u, dt);
    return true;
  }
  if (u.activity === 'rally') setIdle(u);
  return false;
}

function startRetreat(g: Game, u: Unit): void {
  const bed = u.bed;
  const heart = g.heartIdx;
  const goal = bed >= 0 ? (i: number) => i === bed : (i: number) => g.grid.neighbors4(i).includes(heart);
  u.activity = 'retreat';
  u.attackTarget = -1;
  u.path = findPath(g.grid, g.tileOf(u), goal, walkCost(g)) ?? [];
}

function chooseCreatureActivity(g: Game, u: Unit): void {
  const grid = g.grid;
  const start = g.tileOf(u);
  const cost = walkCost(g);
  if (u.hunger >= CONFIG.hungerThreshold && g.countRoom(Room.Hatchery) > 0) {
    const path = findPath(grid, start, (i) => grid.rooms[i] === Room.Hatchery, cost);
    if (path) {
      u.activity = 'eat';
      u.path = path;
      u.timer = CONFIG.eatTime;
      return;
    }
  }
  if (u.energy <= CONFIG.sleepThreshold) {
    const bed = u.bed;
    u.activity = 'sleep';
    u.path = (bed >= 0 && findPath(grid, start, (i) => i === bed, cost)) || [];
    return;
  }
  if (u.stance === 'guard' && u.anchor >= 0) {
    const anchor = u.anchor;
    u.activity = 'guard';
    u.path = findPath(grid, start, (i) => i === anchor, cost) ?? [];
    return;
  }
  if (g.countRoom(Room.Training) > 0) {
    const busy = new Set(g.units.filter((o) => o !== u && o.activity === 'train').map((o) => g.tileOf(o)));
    const path =
      findPath(grid, start, (i) => grid.rooms[i] === Room.Training && !busy.has(i), cost) ??
      findPath(grid, start, (i) => grid.rooms[i] === Room.Training, cost);
    if (path) {
      u.activity = 'train';
      u.path = path;
      return;
    }
  }
  for (let k = 0; k < 6; k++) {
    const x = Math.round(u.x) + Math.floor(g.rng() * 9) - 4;
    const y = Math.round(u.y) + Math.floor(g.rng() * 9) - 4;
    if (!grid.inBounds(x, y)) continue;
    const t = grid.idx(x, y);
    if (grid.tiles[t] !== Tile.Claimed) continue;
    const path = findPath(grid, start, (i) => i === t, cost);
    if (path) {
      u.activity = 'wander';
      u.path = path;
      return;
    }
  }
}

// ---- heroes ----

export function updateHero(g: Game, u: Unit, dt: number): void {
  const grid = g.grid;
  const cost = heroCost(g, u);
  if (engage(g, u, dt, CONFIG.heroAggroRange, cost)) return;
  const heart = g.heartIdx;
  if (Math.hypot(grid.x(heart) - u.x, grid.y(heart) - u.y) <= CONFIG.attackRange) {
    u.path = [];
    if (u.cooldown <= 0) {
      u.cooldown = UNIT_STATS[u.kind].cooldown;
      g.damageHeart(u.damage);
    }
    return;
  }
  u.thinkTimer -= dt;
  if (u.path.length === 0 || u.thinkTimer <= 0) {
    u.thinkTimer = 2;
    u.path = findPath(grid, g.tileOf(u), (i) => grid.neighbors4(i).includes(heart), cost) ?? [];
  }
  moveAlongPath(g, u, dt);
}
