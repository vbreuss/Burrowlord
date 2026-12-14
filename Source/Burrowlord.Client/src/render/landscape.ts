import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Game } from '../sim/game';
import { Tile } from '../sim/types';
import type { Textures } from './textures';

/** The sizes the dressing is built for, and the colours the ground marks share with the rest of the game. */
export interface LandscapeOptions {
  /** World units per tile. */
  tileSize: number;
  /** A plain wall's height; taller walls stretch their dressing to fit. */
  wallHeight: number;
  markHex: number;
  orderHex: number;
}

const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
/** Share of the faces toward your floor that carry Ember-era timber props, Inferno ember cracks and Abyssal runes. */
const TIMBER_CHANCE = 0.35;
const CRACK_CHANCE = 0.6;
const RUNE_CHANCE = 0.5;
/** Ore bits per face toward open ground, and their size in world units. */
const ORE_BITS: Partial<Record<Tile, { kind: 'nuggets' | 'shards' | 'spears'; count: number; size: number }>> = {
  [Tile.Gold]: { kind: 'nuggets', count: 3, size: 0.035 },
  [Tile.Iron]: { kind: 'shards', count: 2, size: 0.04 },
  [Tile.IronLode]: { kind: 'shards', count: 4, size: 0.055 },
  [Tile.Crystal]: { kind: 'spears', count: 2, size: 0.04 },
  [Tile.CrystalLode]: { kind: 'spears', count: 3, size: 0.055 },
};
const LODES: readonly Tile[] = [Tile.IronLode, Tile.CrystalLode];
/** How deep the sunken ground lies, matching the floor levels the renderer uses. */
const DEPTH: Partial<Record<Tile, number>> = { [Tile.Lava]: 0.08, [Tile.Water]: 0.15, [Tile.Chasm]: 0.9 };
const DIG_CRACK = new THREE.Color(0xd8b890);
/** Heroes tunnelling leave cold, white-blue cracks: alarm on your warm walls. */
const HERO_CRACK = new THREE.Color(0xbfe0ff);
const WHITE = new THREE.Color(0xffffff);

/** A repeatable 0..1 value for a tile, a side and a slot. */
function noise(i: number, k: number): number {
  let h = Math.imul(i * 16 + k + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca77);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** An instanced mesh refilled on every rebuild, which grows its buffers when a map needs more copies than it holds. */
class Batch {
  mesh: THREE.InstancedMesh;
  private n = 0;

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    private readonly lit: boolean,
  ) {
    this.mesh = this.create(64);
  }

  private create(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.raycast = () => {};
    mesh.receiveShadow = this.lit;
    mesh.count = 0;
    mesh.visible = false;
    this.parent.add(mesh);
    return mesh;
  }

  begin(): void {
    this.n = 0;
  }

  add(m: THREE.Matrix4, color?: THREE.Color): void {
    if (this.n === this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      this.mesh = this.create(this.n * 2);
      this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      if (old.instanceColor) {
        this.mesh.setColorAt(0, WHITE);
        this.mesh.instanceColor!.array.set(old.instanceColor.array);
      }
      this.parent.remove(old);
      old.dispose();
    }
    this.mesh.setMatrixAt(this.n, m);
    if (color) this.mesh.setColorAt(this.n, color);
    this.n++;
  }

  end(): void {
    const mesh = this.mesh;
    mesh.count = this.n;
    mesh.visible = this.n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.dispose();
  }
}

/**
 * Everything the tiles wear beyond their own block: the era dressing on wall faces toward your floor, ore bits and their glints,
 * lode frames, lava and water shore lips, chasm walls, dig and wall-order marks, and the cracks of walls about to break.
 * Lives in board coordinates; dressing is built in world units on a wall face (x along it, y up, +z out of it). Owns its geometries and materials.
 */
export class Landscape {
  readonly group = new THREE.Group();
  /** A set, since some batches share a geometry. */
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials: THREE.Material[] = [];
  private readonly batches: Batch[] = [];
  private readonly timber: Batch;
  private readonly lamps: Batch;
  private readonly skirts: Batch;
  private readonly bands: Batch;
  private readonly emberCracks: Batch;
  private readonly trims: Batch;
  private readonly plinths: Batch;
  private readonly runes: Batch;
  private readonly nuggets: Batch;
  private readonly shards: Batch;
  private readonly spears: Batch;
  private readonly lavaLips: Batch;
  private readonly waterLips: Batch;
  private readonly chasmWalls: Batch;
  private readonly markEdges: Batch;
  private readonly markGlyphs: Batch;
  private readonly orderEdges: Batch;
  private readonly orderGlyphs: Batch;
  private readonly orderGhosts: Batch;
  private readonly cracks: Batch;
  private readonly glints: THREE.Points;
  private glintPhases: number[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly face = new THREE.Matrix4();
  private readonly oreFace = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  private readonly c = new THREE.Color();

  constructor(t: Textures, private readonly o: LandscapeOptions) {
    const w = o.tileSize;
    const H = o.wallHeight;
    const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
    const batch = (geometry: THREE.BufferGeometry, material: THREE.Material, lit = false) => {
      this.geometries.add(geometry);
      this.materials.push(material);
      const b = new Batch(this.group, geometry, material, lit);
      this.batches.push(b);
      return b;
    };
    const iron = { color: 0x5a5a66, metalness: 0.6, roughness: 0.4 };

    this.timber = batch(
      mergeGeometries([box(0.04, 0.9, 0.04, -w * 0.4, 0.45, 0.02), box(0.04, 0.9, 0.04, w * 0.4, 0.45, 0.02), box(w, 0.05, 0.06, 0, 0.92, 0.03)]),
      new THREE.MeshStandardMaterial({ color: 0x6a4626, roughness: 0.9 }),
      true,
    );
    this.lamps = batch(new THREE.SphereGeometry(0.025, 8, 6).translate(0, 0.86, 0.07), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd27a).multiplyScalar(2) }));
    this.skirts = batch(box(w, 0.38, 0.04, 0, 0.19, 0.02), new THREE.MeshStandardMaterial({ map: t.stoneBlocks, roughness: 0.85 }), true);
    this.bands = batch(
      mergeGeometries([box(w, 0.05, 0.02, 0, 0.85, 0.01), ...[-0.17, 0, 0.17].map((u) => box(0.03, 0.03, 0.03, u * w * 2, 0.85, 0.02))]),
      new THREE.MeshStandardMaterial(iron),
      true,
    );
    this.emberCracks = batch(new THREE.PlaneGeometry(0.3, 1.2).translate(0, 0.62, 0.003), new THREE.MeshBasicMaterial({ map: t.crack, color: 0xff6a14, ...additive }));
    this.trims = batch(box(w, 0.025, 0.025, 0, H - 0.0125, 0.0125), new THREE.MeshStandardMaterial({ color: 0xf2c94c, metalness: 0.8, roughness: 0.3 }), true);
    this.plinths = batch(box(w, 0.08, 0.05, 0, 0.04, 0.025), new THREE.MeshStandardMaterial({ color: 0x16121e, metalness: 0.4, roughness: 0.3 }), true);
    this.runes = batch(new THREE.PlaneGeometry(0.26, 0.26).translate(0, 0.75, 0.004), new THREE.MeshBasicMaterial({ map: t.rune, color: 0xb060ff, ...additive }));

    this.nuggets = batch(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffcc33, metalness: 0.9, roughness: 0.25, emissive: 0xffaa00, emissiveIntensity: 0.5 }), true);
    this.shards = batch(new THREE.OctahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xc8d4e4, metalness: 0.85, roughness: 0.3, emissive: 0x3a6aa8, emissiveIntensity: 0.35 }), true);
    this.spears = batch(
      new THREE.OctahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0xff7ad0, emissive: 0xff3cb8, emissiveIntensity: 1.1, roughness: 0.15, transparent: true, opacity: 0.9 }),
    );

    // Lips and chasm walls are in tile units: one tile long, one unit tall before their depth scales them.
    const lip = new THREE.BoxGeometry(1, 1, 0.06).translate(0, -0.5, 0);
    lip.setAttribute('color', gradient(lip, [1.2, 0.35, 0.06], [0.12, 0.04, 0.02]));
    this.lavaLips = batch(lip, new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.waterLips = batch(lip, new THREE.MeshStandardMaterial({ color: 0x1a1612, metalness: 0.2, roughness: 0.25 }), true);
    const wall = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0);
    wall.setAttribute('color', gradient(wall, [0.05, 0.03, 0.06], [1, 1, 1]));
    this.chasmWalls = batch(wall, new THREE.MeshStandardMaterial({ map: t.rock, color: 0x6a5048, roughness: 1, vertexColors: true }), true);

    // Marks span a unit box around a wall's centre, stretched to its height like the wall itself.
    const r = 0.52;
    const bars: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) bars.push(box(0.05, 1, 0.05, sx * r, 0, sz * r));
    for (const sy of [-0.5, 0.5]) {
      for (const s of [-1, 1]) bars.push(box(2 * r + 0.05, 0.02, 0.05, 0, sy, s * r), box(0.05, 0.02, 2 * r + 0.05, s * r, sy, 0));
    }
    const edges = mergeGeometries(bars);
    const glyphs = mergeGeometries([
      new THREE.PlaneGeometry(0.7, 0.7).rotateX(-Math.PI / 2).translate(0, 0.503, 0),
      ...[0, 1, 2, 3].map((k) => new THREE.PlaneGeometry(0.6, 0.28).translate(0, 0.05, 0.531).rotateY((k * Math.PI) / 2)),
    ]);
    const line = (color: number) => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
    this.markEdges = batch(edges, line(o.markHex));
    this.markGlyphs = batch(glyphs, new THREE.MeshBasicMaterial({ map: t.cross, color: o.markHex, ...additive }));
    this.orderEdges = batch(edges, line(o.orderHex));
    this.orderGlyphs = batch(glyphs, new THREE.MeshBasicMaterial({ map: t.brick, color: o.orderHex, ...additive }));
    this.orderGhosts = batch(new THREE.BoxGeometry(1.06, 1, 1.06), new THREE.MeshBasicMaterial({ color: o.orderHex, transparent: true, opacity: 0.2, depthWrite: false }));
    this.cracks = batch(new THREE.BoxGeometry(1.03, 1.005, 1.03), new THREE.MeshBasicMaterial({ map: t.fracture, ...additive }));

    this.glints = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: t.star, size: 0.3, vertexColors: true, ...additive }));
    this.materials.push(this.glints.material as THREE.Material);
    this.glints.raycast = () => {};
    this.group.add(this.glints);
  }

  /** Lays everything out again from the tiles; call whenever the tiles, your domain or the Core's era change. */
  rebuild(game: Game, wallHeight: (i: number) => number): void {
    const g = game.grid;
    const era = game.era();
    const H = this.o.wallHeight;
    const m = this.m;
    for (const b of this.batches) if (b !== this.cracks) b.begin();
    const glints: number[] = [];
    this.glintPhases = [];
    for (let i = 0; i < g.size; i++) {
      const t = g.tiles[i] as Tile;
      const x = g.x(i);
      const y = g.y(i);
      const open = g.isOpen(i);
      if (g.walled[i]) {
        const h = open ? H : wallHeight(i) + 0.06;
        m.makeScale(1, h, 1).setPosition(x, h / 2, y);
        this.orderEdges.add(m);
        (open ? this.orderGhosts : this.orderGlyphs).add(m);
      }
      if (open) {
        this.ground(g, t, x, y);
        continue;
      }
      const h = wallHeight(i);
      if (g.marked[i]) {
        m.makeScale(1, h + 0.06, 1).setPosition(x, (h + 0.06) / 2, y);
        this.markEdges.add(m);
        this.markGlyphs.add(m);
      }
      if (t === Tile.Bedrock) continue;
      const ore = ORE_BITS[t];
      let first = true;
      SIDES.forEach(([dx, dy], side) => {
        if (!g.inBounds(x + dx, y + dy)) return;
        const nb = g.idx(x + dx, y + dy);
        if (!g.isOpen(nb)) return;
        if (ore) this.oreBits(ore, i, side, x, y, dx, dy, h, first, glints);
        const face = this.faceFrame(this.face, x, y, dx, dy, h / H);
        if (first && LODES.includes(t)) {
          this.timber.add(face);
          this.lamps.add(face);
        }
        first = false;
        if (t === Tile.Fortified || !game.isBuildable(nb)) return;
        const roll = noise(i, side);
        if (era === 1) {
          if (t === Tile.Rock && roll < TIMBER_CHANCE) this.timber.add(face);
        } else if (era === 2) {
          this.skirts.add(face);
          this.bands.add(face);
        } else if (era === 3) {
          this.trims.add(face);
          if (roll < CRACK_CHANCE) this.emberCracks.add(face);
        } else {
          this.plinths.add(face);
          if (roll < RUNE_CHANCE) this.runes.add(face);
        }
      });
    }
    for (const b of this.batches) if (b !== this.cracks) b.end();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(glints, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(glints.length), 3));
    this.glints.geometry.dispose();
    this.glints.geometry = geometry;
  }

  /** Writes a wall face's frame into `out`: from world units on the face to the board, stretched by `stretch` in height. */
  private faceFrame(out: THREE.Matrix4, x: number, y: number, dx: number, dy: number, stretch: number): THREE.Matrix4 {
    const s = 1 / this.o.tileSize;
    return out.makeRotationY(Math.atan2(dx, dy)).scale(this.v.set(s, stretch, s)).setPosition(x + dx * 0.5, 0, y + dy * 0.5);
  }

  /** Nuggets, shards or crystal spears sticking out of one face; gold sends a glint from its first nugget, and crystal grows a spear on the crown. */
  private oreBits(ore: NonNullable<(typeof ORE_BITS)[Tile]>, i: number, side: number, x: number, y: number, dx: number, dy: number, h: number, crown: boolean, glints: number[]): void {
    const w = this.o.tileSize;
    const face = this.faceFrame(this.oreFace, x, y, dx, dy, 1);
    const target = this[ore.kind];
    for (let k = 0; k < ore.count; k++) {
      const n = (j: number) => noise(i, side * 16 + k * 4 + j);
      const s = ore.size * (0.7 + n(0) * 0.6);
      if (ore.kind === 'spears') {
        // Leaning out of the face and up.
        this.e.set(0.6 + n(3) * 0.5, 0, (n(4) - 0.5) * 0.8);
        this.v.set(s, s * 2.6, s);
      } else {
        this.e.set(n(3) * 6, n(4) * 6, n(5) * 6);
        this.v.set(s, s * (ore.kind === 'shards' ? 1.5 : 0.85), s * 0.8);
      }
      this.m.makeRotationFromEuler(this.e).scale(this.v).setPosition((n(1) - 0.5) * w * 0.75, 0.18 + n(2) * (h - 0.4), s * 0.3).premultiply(face);
      target.add(this.m);
      if (ore.kind === 'nuggets' && k === 0) {
        const p = this.v.setFromMatrixPosition(this.m);
        glints.push(p.x + dx * 0.06, p.y, p.z + dy * 0.06);
        this.glintPhases.push(noise(i, side) * 40);
      }
    }
    if (ore.kind === 'spears' && crown) {
      this.e.set((noise(i, 90) - 0.5) * 0.6, 0, (noise(i, 91) - 0.5) * 0.6);
      this.v.set(ore.size, ore.size * 3, ore.size);
      this.m.makeRotationFromEuler(this.e).scale(this.v).setPosition((noise(i, 92) - 0.5) * w * 0.5, h + 0.04, -w * 0.5).premultiply(face);
      this.spears.add(this.m);
    }
  }

  /** Glowing or wet lips where lava and water meet other ground, and walls down into a chasm. */
  private ground(g: Game['grid'], t: Tile, x: number, y: number): void {
    const depth = DEPTH[t];
    if (depth === undefined) return;
    for (const [dx, dy] of SIDES) {
      const inside = g.inBounds(x + dx, y + dy);
      const nb = inside ? g.idx(x + dx, y + dy) : -1;
      if (nb >= 0 && g.tiles[nb] === t) continue;
      if (t === Tile.Chasm) {
        this.m.makeRotationY(Math.atan2(-dx, -dy)).scale(this.v.set(1, depth, 1)).setPosition(x + dx * 0.5, 0, y + dy * 0.5);
        this.chasmWalls.add(this.m);
        continue;
      }
      if (nb < 0 || !g.isOpen(nb)) continue;
      this.m.makeRotationY(dx ? Math.PI / 2 : 0).scale(this.v.set(1, depth + 0.02, 1)).setPosition(x + dx * 0.47, 0.02, y + dy * 0.47);
      (t === Tile.Lava ? this.lavaLips : this.waterLips).add(this.m);
    }
  }

  /** Shows cracks over the walls about to break, each drawn with its wall's (shaken) matrix; `strength` 0..1. */
  beginCracks(): void {
    this.cracks.begin();
  }

  addCrack(m: THREE.Matrix4, strength: number, byHeroes: boolean): void {
    this.cracks.add(m, this.c.copy(byHeroes ? HERO_CRACK : DIG_CRACK).multiplyScalar(strength));
  }

  endCracks(): void {
    this.cracks.end();
  }

  update(elapsed: number): void {
    const breath = 0.5 + 0.5 * Math.sin(elapsed * 4.4);
    for (const [b, base, swing] of [[this.markEdges, 0.45, 0.4], [this.markGlyphs, 0.5, 0.4], [this.orderEdges, 0.35, 0.3], [this.orderGlyphs, 0.4, 0.3]] as const) {
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = base + swing * breath;
    }
    (this.orderGhosts.mesh.material as THREE.MeshBasicMaterial).opacity = 0.14 + Math.sin(elapsed * 3) * 0.06;
    (this.emberCracks.mesh.material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(elapsed * 1.3) * 0.25;
    (this.runes.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(elapsed * 2) * 0.35;
    const colors = this.glints.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!colors) return;
    for (let k = 0; k < this.glintPhases.length; k++) {
      const b = Math.max(0, Math.sin(elapsed * 0.9 + this.glintPhases[k])) ** 24 * 1.6;
      colors.setXYZ(k, b, b * 0.94, b * 0.6);
    }
    colors.needsUpdate = true;
  }

  dispose(): void {
    for (const b of this.batches) b.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.glints.geometry.dispose();
  }
}

/** Vertex colours fading from `bottom` at the geometry's lowest point to `top` at its highest. */
function gradient(geometry: THREE.BufferGeometry, bottom: readonly number[], top: readonly number[]): THREE.BufferAttribute {
  const p = geometry.getAttribute('position');
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const colors = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) {
    const f = (p.getY(k) - min.y) / (max.y - min.y);
    for (let c = 0; c < 3; c++) colors[k * 3 + c] = bottom[c] + (top[c] - bottom[c]) * f;
  }
  return new THREE.BufferAttribute(colors, 3);
}
