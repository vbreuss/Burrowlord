import type * as THREE from 'three';
import { BUILDINGS } from './sim/config';
import type { Game } from './sim/game';
import { Tile, type BuildingKind, type UnitKind } from './sim/types';

/** Frames the overlay averages over: a few seconds at 60 fps. */
const WINDOW = 300;

function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
}
const avg = (values: number[]) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);

export interface PerfSnapshot {
  fps: number;
  frameAvg: number;
  frameP95: number;
  cpuAvg: number;
  cpuP95: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

/** FPS, frame time and the renderer's counters, for `?debug` builds. */
export class PerfOverlay {
  private readonly el = document.createElement('div');
  private readonly frames: number[] = [];
  private readonly cpu: number[] = [];
  private lastFrame = 0;
  private lastShown = 0;
  snapshot: PerfSnapshot | null = null;

  constructor(
    root: HTMLElement,
    private readonly info: THREE.WebGLInfo,
  ) {
    this.el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:1000;padding:4px 8px;font:12px/1.4 monospace;white-space:pre;color:#cfe;background:rgba(0,0,0,.7);pointer-events:none';
    root.appendChild(this.el);
  }

  /** `now` is the animation frame's timestamp, `cpu` the milliseconds the frame's own work took. */
  frame(now: number, cpu: number): void {
    if (this.lastFrame) this.frames.push(now - this.lastFrame);
    this.lastFrame = now;
    this.cpu.push(cpu);
    if (this.frames.length > WINDOW) this.frames.shift();
    if (this.cpu.length > WINDOW) this.cpu.shift();
    if (now - this.lastShown < 500) return;
    this.lastShown = now;
    const r = this.info.render;
    const s: PerfSnapshot = {
      fps: 1000 / avg(this.frames),
      frameAvg: avg(this.frames),
      frameP95: p95(this.frames),
      cpuAvg: avg(this.cpu),
      cpuP95: p95(this.cpu),
      calls: r.calls,
      triangles: r.triangles,
      geometries: this.info.memory.geometries,
      textures: this.info.memory.textures,
    };
    this.snapshot = s;
    this.el.textContent = [
      `fps ${s.fps.toFixed(0)}`,
      `frame ms avg ${s.frameAvg.toFixed(1)}  p95 ${s.frameP95.toFixed(1)}`,
      `cpu ms   avg ${s.cpuAvg.toFixed(1)}  p95 ${s.cpuP95.toFixed(1)}`,
      `calls ${s.calls}  tris ${(s.triangles / 1000).toFixed(0)}k`,
      `geometries ${s.geometries}  textures ${s.textures}`,
    ].join('\n');
  }
}

const STRESS_TOWERS: BuildingKind[] = ['bonetower', 'hextower', 'mortar', 'totem', 'geyser', 'flue', 'magma', 'prism', 'eye', 'shrine'];
const STRESS_HEROES: UnitKind[] = ['squire', 'archer', 'priest', 'dwarf', 'paladin', 'knight', 'scout', 'gryphon', 'shieldbearer', 'standardbearer', 'battlemage', 'salamander', 'plaguedoctor', 'golem', 'ram', 'thief', 'wraith', 'spellbreaker', 'disruptor', 'berserker', 'burrower'];
/** Lattice step between tower sites, in tiles; inside the Core's power radius this leaves room for about 30. */
const SITE_STEP = 4;
const HERO_COUNT = 80;
/** Nothing dies, so the scene stays the same for as long as it is measured. */
const UNDYING = 1e9;

/**
 * `?debug&stress`: clears the ground around the Core, puts up about 30 powered towers of every kind and level,
 * and drops 80 undying heroes among them, so every frame draws a full battle.
 */
export function stressScenario(game: Game): void {
  const g = game.grid;
  const c = game.center(game.heart);
  const reach = game.heartPowerRadius() - 1;
  for (let i = 0; i < g.size; i++) {
    const d = Math.hypot(g.x(i) - c.x, g.y(i) - c.y);
    if (d <= reach + 2 && g.occupant[i] < 0 && g.x(i) > 0 && g.y(i) > 0 && g.x(i) < g.width - 1 && g.y(i) < g.height - 1) g.setTile(i, Tile.Floor);
  }
  let n = 0;
  for (let dy = -reach; dy <= reach; dy += SITE_STEP) {
    for (let dx = -reach; dx <= reach; dx += SITE_STEP) {
      const kind = STRESS_TOWERS[n % STRESS_TOWERS.length];
      const size = BUILDINGS[kind].size;
      const x = Math.round(c.x + dx - size / 2);
      const y = Math.round(c.y + dy - size / 2);
      if (Math.hypot(dx, dy) > reach - size / 2 || game.footprint({ x, y, size }).some((i) => !g.isGround(i) || g.occupant[i] >= 0)) continue;
      const b = game.addBuilding(kind, x, y, true);
      b.level = 1 + (n % 3);
      b.branch = b.level === 3 ? (n >> 1) % 2 : -1;
      n++;
    }
  }
  for (const b of game.buildings) if (b.faction === 'keeper') b.hp = b.maxHp = UNDYING;
  const open: number[] = [];
  for (let i = 0; i < g.size; i++) if (g.tiles[i] === Tile.Floor && g.occupant[i] < 0 && Math.hypot(g.x(i) - c.x, g.y(i) - c.y) > 5) open.push(i);
  for (let k = 0; k < HERO_COUNT && open.length; k++) {
    const u = game.spawnUnit(STRESS_HEROES[k % STRESS_HEROES.length], open[(k * 7919) % open.length]);
    u.hp = u.maxHp = UNDYING;
  }
  game.refreshPower();
}
