import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../sim/config';
import type { BuildingKind, Shot } from '../sim/types';
import type { BurstOptions, Effects } from './effects';
import { additive, GLOW_TEXTURE } from './vfx';

/** Most shots of one look drawn at once; more are skipped for the frame. */
const MAX = 64;
/** Glows (halos and trails) drawn at once: up to two per shot. */
const MAX_GLOWS = 192;
const SPLASH_LIFE = 0.45;
const SPOUT_LIFE = 0.7;
/** Where shots leave units and hit their targets, in world units above the floor. */
const BODY_HEIGHT = 0.7;
const HIT_HEIGHT = 0.5;
/** A landing seen this late (a slow frame, a paused tab) is skipped rather than shown out of place. */
const LAND_LATE = 0.2;
/** Landing bursts stop once the shared particle pool is this full, so steady emitters keep their share. */
const LAND_MAX_LOAD = 0.75;

type Look = 'shard' | 'orb' | 'ball' | 'blob' | 'beam' | 'spout' | Shot['kind'];

const LOOKS: Partial<Record<BuildingKind, Look>> = { bonetower: 'shard', hextower: 'orb', mortar: 'ball', magma: 'blob', prism: 'beam', eye: 'beam', spear: 'beam', geyser: 'spout' };
const lookOf = (s: Shot): Look => (s.tower && LOOKS[s.tower]) || s.kind;
const PLAIN_COLORS: Record<Shot['kind'], THREE.Color> = { bolt: new THREE.Color(0xc070ff), arrow: new THREE.Color(0xfff0c0), heal: new THREE.Color(0x60ff90) };
const BEAM_COLORS: Partial<Record<BuildingKind, THREE.Color>> = { prism: new THREE.Color(0.6, 1.6, 2.2), eye: new THREE.Color(2.4, 0.3, 0.6), spear: new THREE.Color(2.2, 1.6, 1) };
const BEAM_WIDTH: Partial<Record<BuildingKind, number>> = { prism: 0.035, eye: 0.075, spear: 0.05 };
/** The white-hot thread inside a beam, as a share of its width. */
const BEAM_CORE = 0.3;
const BEAM_CORE_COLOR = new THREE.Color(1.1, 1.05, 1);
/** A Searing Beam is held from one tick to the next, so it reads as one steady beam; past this many seconds without a tick it goes out. */
const HOLD = 0.6;
const SEARING = new THREE.Color(2.6, 0.7, 0.15);
const SPLASH_COLORS: Partial<Record<BuildingKind, THREE.Color>> = { mortar: new THREE.Color(0xd09050), magma: new THREE.Color(0xff6a18), geyser: new THREE.Color(0x60b8ff) };
const SPLASH_DEFAULT = new THREE.Color(0xffd0a0);
const SPOUT_COLOR = new THREE.Color(0.35, 0.75, 1.3);
const WHITE = new THREE.Color(0xffffff);
const EMBER: BurstOptions = { count: 1, speed: 0.3, up: 0.4, size: 0.07, life: 0.45, gravity: 1, glow: true };

/** Per look: the glow around the head (colour, size), the streak behind it (colour, seconds of flight it covers, width) and what it throws where it lands. */
interface Style {
  halo?: [THREE.Color, number];
  trail?: [THREE.Color, number, number];
  /** The colour of the flash where it lands and its size in world units. */
  land: [number, number];
  /** Splinters or sparks thrown where it lands. */
  debris?: [number, BurstOptions];
}

const STYLES: Record<Exclude<Look, 'beam' | 'spout'>, Style> = {
  shard: { trail: [new THREE.Color(0.55, 0.5, 0.4), 0.03, 0.08], land: [0xf2e8cc, 0.3], debris: [0xe8dcc0, { count: 4, speed: 1.4, up: 1.2, size: 0.04, life: 0.35, gravity: 9 }] },
  orb: {
    halo: [new THREE.Color(0.9, 0.35, 1.5), 0.42],
    trail: [new THREE.Color(0.7, 0.3, 1.3), 0.05, 0.16],
    land: [0xc070ff, 0.45],
    debris: [0xd8a0ff, { count: 5, speed: 1.2, up: 1, size: 0.05, life: 0.4, gravity: 0, glow: true }],
  },
  ball: { halo: [new THREE.Color(1.6, 0.7, 0.2), 0.16], trail: [new THREE.Color(0.45, 0.25, 0.12), 0.06, 0.1], land: [0xffb060, 0.7], debris: [0x6a5040, { count: 6, speed: 1.8, up: 2.4, size: 0.07, life: 0.5, gravity: 9 }] },
  blob: { halo: [new THREE.Color(1.6, 0.55, 0.1), 0.5], trail: [new THREE.Color(1.2, 0.4, 0.06), 0.06, 0.2], land: [0xff7a20, 0.7], debris: [0xffa030, { count: 8, speed: 1.6, up: 2.2, size: 0.06, life: 0.5, gravity: 5, glow: true }] },
  arrow: { land: [0xfff0c0, 0.2], debris: [0xc8a878, { count: 2, speed: 1, up: 1, size: 0.035, life: 0.3, gravity: 9 }] },
  bolt: { halo: [new THREE.Color(0.75, 0.4, 1.3), 0.3], trail: [new THREE.Color(0.6, 0.32, 1.1), 0.05, 0.14], land: [0xc070ff, 0.35], debris: [0xd8a0ff, { count: 3, speed: 1, up: 0.8, size: 0.04, life: 0.3, gravity: 0, glow: true }] },
  heal: { halo: [new THREE.Color(0.35, 1.3, 0.55), 0.3], trail: [new THREE.Color(0.3, 1, 0.45), 0.05, 0.14], land: [0x90ff90, 0.35], debris: [0x90ff90, { count: 5, speed: 0.4, up: 1.4, size: 0.05, life: 0.6, gravity: 0, glow: true }] },
};

const glowing = (color: THREE.Color | number) => new THREE.MeshBasicMaterial({ color });

const SPHERE = new THREE.SphereGeometry(1, 10, 8);
const SHARD = new THREE.OctahedronGeometry(1);
/** A fletched arrow along +z, 0.3 long: shaft, iron head and two feather vanes. */
const ARROW = mergeGeometries([
  new THREE.BoxGeometry(0.014, 0.014, 0.26),
  new THREE.ConeGeometry(0.022, 0.06, 4).rotateX(Math.PI / 2).translate(0, 0, 0.15),
  new THREE.BoxGeometry(0.05, 0.004, 0.06).translate(0, 0, -0.11),
  new THREE.BoxGeometry(0.004, 0.05, 0.06).translate(0, 0, -0.11),
]);
const QUAD = new THREE.PlaneGeometry(1, 1);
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

/** Where and when a shot in flight comes down, so its impact shows the moment it lands. */
interface Landing {
  x: number;
  y: number;
  start: number;
  look: Look;
  done: boolean;
}

interface Pool {
  mesh: THREE.InstancedMesh;
  n: number;
}

/**
 * Tower shots, each family with its own look: pale bone shards, hex orbs trailing violet, mortar balls with a burning fuse on a high arc, magma blobs
 * with ember trails, prism, eye and Ember Spear beams around a white-hot core (a Searing Beam held steady between its ticks), geyser spouts; units
 * shoot fletched arrows, magic comets and healing motes. A shot flashes as it leaves a tower and where it lands, throwing splinters or sparks, plus a
 * ring where a splash lands. Everything is drawn from a few instanced meshes that never grow, so firing allocates nothing on the GPU.
 */
export class Projectiles {
  readonly group = new THREE.Group();
  private readonly shards = this.pool(SHARD, glowing(0xf2e8cc));
  private readonly orbs = this.pool(SPHERE, glowing(new THREE.Color(1.5, 0.7, 2.4)));
  private readonly balls = this.pool(SPHERE, new THREE.MeshStandardMaterial({ color: 0x2a221e, roughness: 0.55, metalness: 0.3 }));
  private readonly blobs = this.pool(SPHERE, glowing(new THREE.Color(2.4, 1, 0.25)));
  private readonly plain = this.pool(SPHERE, glowing(0xffffff), true);
  private readonly arrows = this.pool(ARROW, glowing(0xffffff), true);
  private readonly glows = this.pool(QUAD, additive(GLOW_TEXTURE), true, MAX_GLOWS);
  private readonly beams = this.pool(BEAM, additive(), true);
  private readonly spouts = this.pool(SPOUT, additive(), true);
  private readonly splashes = this.pool(SPLASH, additive(), true);
  private readonly pools = [this.shards, this.orbs, this.balls, this.blobs, this.plain, this.arrows, this.glows, this.beams, this.spouts, this.splashes];
  private readonly splashMarks: Mark[] = Array.from({ length: MAX }, () => ({ x: 0, y: 0, r: 0, start: -Infinity, color: new THREE.Color() }));
  private readonly spoutMarks: Mark[] = Array.from({ length: MAX }, () => ({ x: 0, y: 0, r: 0, start: -Infinity, color: SPOUT_COLOR }));
  private readonly landings: Landing[] = Array.from({ length: MAX }, () => ({ x: 0, y: 0, start: -Infinity, look: 'arrow', done: true }));
  private nextSplash = 0;
  private nextSpout = 0;
  private nextLanding = 0;
  /** The latest tick of each tower's steady beam, by tower id. */
  private readonly held = new Map<number, Shot>();
  /** The newest shot already seen; every shot after it in the list was fired since the last frame. */
  private newest: Shot | null = null;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly ahead = new THREE.Vector3();
  private readonly along = new THREE.Vector3();
  private readonly across = new THREE.Vector3();
  private readonly facing = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();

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
    for (const l of this.landings) l.done = true;
    for (const p of this.pools) p.mesh.count = 0;
  }

  /** `heightOf` gives the height of a building's model, so tower shots leave from its top. */
  update(shots: readonly Shot[], time: number, heightOf: (building: number) => number | undefined): void {
    this.launch(shots, heightOf);
    this.land(time);
    for (const p of this.pools) p.n = 0;
    for (const s of shots) {
      const t = Math.min(1, (time - s.time) / CONFIG.shotLifetime);
      const look = lookOf(s);
      const from = (s.source !== undefined && heightOf(s.source)) || BODY_HEIGHT;
      if (look === 'spout' || s.beam) continue;
      if (look === 'beam') {
        this.beam(s, from, BEAM_WIDTH[s.tower!]! * (1 - t * 0.5), this.color.copy(BEAM_COLORS[s.tower!]!).multiplyScalar(1 - t));
        continue;
      }
      const lift = look === 'ball' ? 0.5 + Math.hypot(s.toX - s.fromX, s.toY - s.fromY) * this.tile * 0.4 : look === 'shard' || look === 'arrow' ? 0.15 : 0.4;
      const style = STYLES[look];
      if (style.trail) this.trail(s, t, from, lift, style.trail);
      this.arc(s, t, from, lift, this.dummy.position);
      if (style.halo) this.glow(style.halo[1] * (1 + Math.sin(time * 30 + s.time * 7) * 0.12), style.halo[0]);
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
        case 'arrow':
          this.dummy.lookAt(this.arc(s, t + 0.05, from, lift, this.ahead));
          this.dummy.scale.setScalar(1.2);
          this.put(this.arrows, PLAIN_COLORS.arrow);
          break;
        default:
          this.dummy.scale.setScalar(0.07);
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

  /** Starts what a new shot sets off the moment it is fired: a flash at the tower, spouts and beam hits now, landings and splash rings once it comes down. */
  private launch(shots: readonly Shot[], heightOf: (building: number) => number | undefined): void {
    let k = shots.length;
    while (k > 0 && shots[k - 1] !== this.newest) k--;
    for (; k < shots.length; k++) {
      const s = shots[k];
      const look = lookOf(s);
      if (s.beam && s.source !== undefined) this.held.set(s.source, s);
      const geyser = s.tower === 'geyser';
      if (geyser) {
        this.mark(this.spoutMarks[this.nextSpout++ % MAX], s, 0, s.time);
        this.effects.burst(s.toX, 0.2, s.toY, 0x80c8ff, { count: 10, speed: 1, up: 3.5, size: 0.07, life: 0.6, gravity: 9 });
      }
      const beam = s.tower && BEAM_COLORS[s.tower];
      if (beam) {
        this.effects.burst(s.toX, HIT_HEIGHT, s.toY, beam.getHex(), { count: s.tower === 'eye' ? 8 : 4, speed: 1.2, up: 0.8, size: 0.06, life: 0.3, gravity: 0, glow: true });
        this.effects.impact(s.toX, HIT_HEIGHT, s.toY, beam.getHex(), s.tower === 'eye' ? 0.6 : 0.45);
      }
      if (s.source !== undefined && s.tower && !geyser) {
        const height = heightOf(s.source);
        if (height) this.effects.impact(s.fromX, height, s.fromY, beam ? beam.getHex() : STYLES[look as keyof typeof STYLES]?.land[0] ?? 0xffd0a0, 0.2);
      }
      if (look !== 'beam' && look !== 'spout' && !s.beam) {
        const l = this.landings[this.nextLanding++ % MAX];
        l.x = s.toX;
        l.y = s.toY;
        l.start = s.time + CONFIG.shotLifetime;
        l.look = look;
        l.done = false;
      }
      if (s.splash) {
        const m = this.mark(this.splashMarks[this.nextSplash++ % MAX], s, s.splash, geyser ? s.time : s.time + CONFIG.shotLifetime);
        m.color.copy(SPLASH_COLORS[s.tower!] ?? SPLASH_DEFAULT);
      }
    }
    if (shots.length > 0) this.newest = shots[shots.length - 1];
  }

  /** Flashes and throws debris where shots came down since the last frame. */
  private land(time: number): void {
    for (const l of this.landings) {
      if (l.done || time < l.start) continue;
      l.done = true;
      if (time - l.start > LAND_LATE) continue;
      const style = STYLES[l.look as keyof typeof STYLES];
      this.effects.impact(l.x, HIT_HEIGHT, l.y, style.land[0], style.land[1]);
      if (style.debris && this.effects.load < LAND_MAX_LOAD) this.effects.burst(l.x, HIT_HEIGHT, l.y, style.debris[0], style.debris[1]);
    }
  }

  /** A beam from the shot's tower, `from` high, to where it hits: a coloured glow around a white-hot thread. */
  private beam(s: Shot, from: number, width: number, color: THREE.Color): void {
    this.dummy.position.set(s.fromX * this.tile, from, s.fromY * this.tile);
    this.ahead.set(s.toX * this.tile, HIT_HEIGHT, s.toY * this.tile);
    const length = this.dummy.position.distanceTo(this.ahead);
    this.dummy.position.lerp(this.ahead, 0.5);
    this.dummy.lookAt(this.ahead);
    this.dummy.scale.set(width, width, length);
    this.put(this.beams, color);
    const fade = Math.min(1, Math.max(color.r, color.g, color.b));
    this.dummy.scale.set(width * BEAM_CORE, width * BEAM_CORE, length);
    this.put(this.beams, color.copy(BEAM_CORE_COLOR).multiplyScalar(fade));
  }

  /** A soft streak from where the shot was `seconds` ago to where it is, lying along its path and turned to the camera. */
  private trail(s: Shot, t: number, from: number, lift: number, [color, seconds, width]: [THREE.Color, number, number]): void {
    const tail = this.arc(s, Math.max(0, t - seconds / CONFIG.shotLifetime), from, lift, this.ahead);
    const head = this.arc(s, t, from, lift, this.dummy.position);
    const along = this.along.subVectors(head, tail);
    const length = along.length();
    if (length < 1e-4) return;
    const across = this.across.set(0, 0, -1).applyQuaternion(this.effects.facing).cross(along).normalize();
    const facing = this.facing.crossVectors(along, across).normalize();
    // A little past the head, so the streak's soft end sits under the head's glow.
    this.matrix.makeBasis(along.multiplyScalar(1.3), across.multiplyScalar(width), facing).setPosition(tail.lerp(head, 0.6));
    if (this.glows.n >= MAX_GLOWS) return;
    this.glows.mesh.setMatrixAt(this.glows.n, this.matrix);
    this.glows.mesh.setColorAt(this.glows.n++, color);
  }

  /** A soft glow facing the camera at the dummy's position. */
  private glow(size: number, color: THREE.Color): void {
    this.dummy.quaternion.copy(this.effects.facing);
    this.dummy.scale.setScalar(size);
    this.put(this.glows, color);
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
    if (pool.n >= pool.mesh.instanceMatrix.count) return;
    this.dummy.updateMatrix();
    pool.mesh.setMatrixAt(pool.n, this.dummy.matrix);
    if (color) pool.mesh.setColorAt(pool.n, color);
    pool.n++;
  }

  private pool(geometry: THREE.BufferGeometry, material: THREE.Material, colored = false, size = MAX): Pool {
    const mesh = new THREE.InstancedMesh(geometry, material, size);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    if (colored) mesh.setColorAt(0, WHITE);
    return { mesh, n: 0 };
  }
}
