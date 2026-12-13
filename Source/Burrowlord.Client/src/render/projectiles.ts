import * as THREE from 'three';
import { CONFIG } from '../sim/config';
import type { BuildingKind, Shot } from '../sim/types';
import type { Effects } from './effects';

/** Most shots of one look drawn at once; more are skipped for the frame. */
const MAX = 64;
const SPLASH_LIFE = 0.45;
const SPOUT_LIFE = 0.7;
/** Where shots leave units and hit their targets, in world units above the floor. */
const BODY_HEIGHT = 0.7;
const HIT_HEIGHT = 0.5;

type Look = 'shard' | 'orb' | 'ball' | 'blob' | 'beam' | 'spout' | 'plain';

const LOOKS: Partial<Record<BuildingKind, Look>> = { bonetower: 'shard', hextower: 'orb', mortar: 'ball', magma: 'blob', prism: 'beam', eye: 'beam', spear: 'beam', geyser: 'spout' };
const PLAIN_COLORS: Record<Shot['kind'], THREE.Color> = { bolt: new THREE.Color(0xc070ff), arrow: new THREE.Color(0xfff0c0), heal: new THREE.Color(0x60ff90) };
const BEAM_COLORS: Partial<Record<BuildingKind, THREE.Color>> = { prism: new THREE.Color(0.6, 1.6, 2.2), eye: new THREE.Color(2.4, 0.3, 0.6), spear: new THREE.Color(2.2, 1.6, 1) };
const BEAM_WIDTH: Partial<Record<BuildingKind, number>> = { prism: 0.035, eye: 0.075, spear: 0.05 };
/** A Searing Beam is held from one tick to the next, so it reads as one steady beam; past this many seconds without a tick it goes out. */
const HOLD = 0.6;
const SEARING = new THREE.Color(2.6, 0.7, 0.15);
const SPLASH_COLORS: Partial<Record<BuildingKind, THREE.Color>> = { mortar: new THREE.Color(0xd09050), magma: new THREE.Color(0xff6a18), geyser: new THREE.Color(0x60b8ff) };
const SPLASH_DEFAULT = new THREE.Color(0xffd0a0);
const SPOUT_COLOR = new THREE.Color(0.35, 0.75, 1.3);
const WHITE = new THREE.Color(0xffffff);
const EMBER = { count: 1, speed: 0.3, up: 0.4, size: 0.07, life: 0.45, gravity: 1 };

const glowing = (color: THREE.Color | number) => new THREE.MeshBasicMaterial({ color });
const additive = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });

const SPHERE = new THREE.SphereGeometry(1, 10, 8);
const SHARD = new THREE.OctahedronGeometry(1);
/** Unit length along +z from its middle, so `lookAt` plus a z scale stretches it between two points. */
const BEAM = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2);
const SPOUT = new THREE.CylinderGeometry(0.45, 1, 1, 12, 1, true).translate(0, 0.5, 0);
const SPLASH = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);

/** A burst marking a hit, kept in a fixed ring buffer and drawn while `start <= time < start + life`. */
interface Mark {
  x: number;
  y: number;
  r: number;
  start: number;
  color: THREE.Color;
}

interface Pool {
  mesh: THREE.InstancedMesh;
  n: number;
}

/**
 * Tower shots, each family with its own look: pale bone shards, hex orbs, mortar balls on a high arc, magma blobs with
 * ember trails, prism, eye and Ember Spear beams (a Searing Beam held steady between its ticks), geyser spouts, plus a ring where a splash lands. Everything is drawn from a few
 * instanced meshes that never grow, so firing allocates nothing on the GPU.
 */
export class Projectiles {
  readonly group = new THREE.Group();
  private readonly shards = this.pool(SHARD, glowing(0xf2e8cc));
  private readonly orbs = this.pool(SPHERE, glowing(new THREE.Color(1.5, 0.7, 2.4)));
  private readonly balls = this.pool(SPHERE, new THREE.MeshStandardMaterial({ color: 0x2a221e, roughness: 0.55, metalness: 0.3 }));
  private readonly blobs = this.pool(SPHERE, glowing(new THREE.Color(2.4, 1, 0.25)));
  private readonly plain = this.pool(SPHERE, glowing(0xffffff), true);
  private readonly beams = this.pool(BEAM, additive(), true);
  private readonly spouts = this.pool(SPOUT, additive(), true);
  private readonly splashes = this.pool(SPLASH, additive(), true);
  private readonly pools = [this.shards, this.orbs, this.balls, this.blobs, this.plain, this.beams, this.spouts, this.splashes];
  private readonly splashMarks: Mark[] = Array.from({ length: MAX }, () => ({ x: 0, y: 0, r: 0, start: -Infinity, color: new THREE.Color() }));
  private readonly spoutMarks: Mark[] = Array.from({ length: MAX }, () => ({ x: 0, y: 0, r: 0, start: -Infinity, color: SPOUT_COLOR }));
  private nextSplash = 0;
  private nextSpout = 0;
  /** The latest tick of each tower's steady beam, by tower id. */
  private readonly held = new Map<number, Shot>();
  /** The newest shot already seen; every shot after it in the list was fired since the last frame. */
  private newest: Shot | null = null;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly ahead = new THREE.Vector3();

  /** `tile` is the world width of a tile, to turn tile positions into world positions. */
  constructor(
    private readonly effects: Effects,
    private readonly tile: number,
  ) {
    this.group.add(...this.pools.map((p) => p.mesh));
  }

  clear(): void {
    this.newest = null;
    this.held.clear();
    for (const m of this.splashMarks) m.start = -Infinity;
    for (const m of this.spoutMarks) m.start = -Infinity;
    for (const p of this.pools) p.mesh.count = 0;
  }

  /** `heightOf` gives the height of a building's model, so tower shots leave from its top. */
  update(shots: readonly Shot[], time: number, heightOf: (building: number) => number | undefined): void {
    this.launch(shots);
    for (const p of this.pools) p.n = 0;
    for (const s of shots) {
      const t = Math.min(1, (time - s.time) / CONFIG.shotLifetime);
      const look = (s.tower && LOOKS[s.tower]) || 'plain';
      const from = (s.source !== undefined && heightOf(s.source)) || BODY_HEIGHT;
      if (look === 'spout' || s.beam) continue;
      if (look === 'beam') {
        this.beam(s, from, BEAM_WIDTH[s.tower!]! * (1 - t * 0.5), this.color.copy(BEAM_COLORS[s.tower!]!).multiplyScalar(1 - t));
        continue;
      }
      const lift = look === 'ball' ? 0.5 + Math.hypot(s.toX - s.fromX, s.toY - s.fromY) * this.tile * 0.4 : look === 'shard' ? 0.15 : 0.4;
      this.arc(s, t, from, lift, this.dummy.position);
      this.dummy.rotation.set(0, 0, 0);
      switch (look) {
        case 'shard':
          this.dummy.lookAt(this.arc(s, t + 0.05, from, lift, this.ahead));
          this.dummy.scale.set(0.045, 0.045, 0.22);
          this.put(this.shards);
          break;
        case 'orb':
          this.dummy.scale.setScalar(0.1 + Math.sin(time * 30) * 0.015);
          this.put(this.orbs);
          break;
        case 'ball':
          this.dummy.scale.setScalar(0.12);
          this.put(this.balls);
          break;
        case 'blob': {
          this.dummy.scale.setScalar(0.14);
          this.put(this.blobs);
          const p = this.dummy.position;
          this.effects.burst(p.x / this.tile, p.y, p.z / this.tile, 0xff7a20, EMBER);
          break;
        }
        default:
          this.dummy.scale.setScalar(0.08);
          this.put(this.plain, PLAIN_COLORS[s.kind]);
      }
    }
    for (const [source, s] of this.held) {
      if (time - s.time > HOLD) this.held.delete(source);
      else this.beam(s, heightOf(source) || BODY_HEIGHT, BEAM_WIDTH.spear! * (1 + Math.sin(time * 40) * 0.15), this.color.copy(SEARING));
    }
    this.drawMarks(this.spoutMarks, this.spouts, time, SPOUT_LIFE, this.spoutShape);
    this.drawMarks(this.splashMarks, this.splashes, time, SPLASH_LIFE, this.splashShape);
    for (const p of this.pools) {
      p.mesh.count = p.n;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Starts what a new shot sets off the moment it is fired: spouts and beam flashes now, splash rings once it lands. */
  private launch(shots: readonly Shot[]): void {
    let k = shots.length;
    while (k > 0 && shots[k - 1] !== this.newest) k--;
    for (; k < shots.length; k++) {
      const s = shots[k];
      if (s.beam && s.source !== undefined) this.held.set(s.source, s);
      const geyser = s.tower === 'geyser';
      if (geyser) {
        this.mark(this.spoutMarks[this.nextSpout++ % MAX], s, 0, s.time);
        this.effects.burst(s.toX, 0.2, s.toY, 0x80c8ff, { count: 10, speed: 1, up: 3.5, size: 0.07, life: 0.6, gravity: 9 });
      }
      if (s.tower && BEAM_COLORS[s.tower]) {
        this.effects.burst(s.toX, HIT_HEIGHT, s.toY, BEAM_COLORS[s.tower]!.getHex(), { count: s.tower === 'eye' ? 8 : 4, speed: 1.2, up: 0.8, size: 0.06, life: 0.3, gravity: 0 });
      }
      if (s.splash) {
        const m = this.mark(this.splashMarks[this.nextSplash++ % MAX], s, s.splash, geyser ? s.time : s.time + CONFIG.shotLifetime);
        m.color.copy(SPLASH_COLORS[s.tower!] ?? SPLASH_DEFAULT);
      }
    }
    if (shots.length > 0) this.newest = shots[shots.length - 1];
  }

  /** A beam from the shot's tower, `from` high, to where it hits. */
  private beam(s: Shot, from: number, width: number, color: THREE.Color): void {
    this.dummy.position.set(s.fromX * this.tile, from, s.fromY * this.tile);
    this.ahead.set(s.toX * this.tile, HIT_HEIGHT, s.toY * this.tile);
    const length = this.dummy.position.distanceTo(this.ahead);
    this.dummy.position.lerp(this.ahead, 0.5);
    this.dummy.lookAt(this.ahead);
    this.dummy.scale.set(width, width, length);
    this.put(this.beams, color);
  }

  private readonly spoutShape = (_m: Mark, f: number): number => {
    const width = 0.22 + f * 0.08;
    this.dummy.scale.set(width, Math.max(0.001, Math.sin(f * Math.PI) * 1.5), width);
    return 1 - f * f;
  };

  /** Eases out from a third of the splash radius to all of it while fading. */
  private readonly splashShape = (m: Mark, f: number): number => {
    this.dummy.scale.setScalar(m.r * this.tile * (0.35 + 0.65 * (1 - (1 - f) * (1 - f))));
    return 0.9 * (1 - f);
  };

  private mark(m: Mark, s: Shot, r: number, start: number): Mark {
    m.x = s.toX;
    m.y = s.toY;
    m.r = r;
    m.start = start;
    return m;
  }

  /** Draws the live marks; `shape` sizes the dummy for a mark at fraction `f` of its life and returns its brightness. */
  private drawMarks(marks: Mark[], pool: Pool, time: number, life: number, shape: (m: Mark, f: number) => number): void {
    for (const m of marks) {
      const age = time - m.start;
      if (age < 0 || age >= life) continue;
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.position.set(m.x * this.tile, 0.05, m.y * this.tile);
      const brightness = shape(m, age / life);
      this.put(pool, this.color.copy(m.color).multiplyScalar(brightness));
    }
  }

  /** Where a shot is at fraction `t` of its flight: a straight line from `from` height to the hit, lifted by a sine arc. */
  private arc(s: Shot, t: number, from: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
    const k = Math.min(1, t);
    return out.set(
      (s.fromX + (s.toX - s.fromX) * k) * this.tile,
      from + (HIT_HEIGHT - from) * k + Math.sin(k * Math.PI) * lift,
      (s.fromY + (s.toY - s.fromY) * k) * this.tile,
    );
  }

  private put(pool: Pool, color?: THREE.Color): void {
    if (pool.n >= MAX) return;
    this.dummy.updateMatrix();
    pool.mesh.setMatrixAt(pool.n, this.dummy.matrix);
    if (color) pool.mesh.setColorAt(pool.n, color);
    pool.n++;
  }

  private pool(geometry: THREE.BufferGeometry, material: THREE.Material, colored = false): Pool {
    const mesh = new THREE.InstancedMesh(geometry, material, MAX);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    if (colored) mesh.setColorAt(0, WHITE);
    return { mesh, n: 0 };
  }
}
