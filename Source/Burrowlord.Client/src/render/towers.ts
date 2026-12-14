import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BUILDINGS } from '../sim/config';
import type { Building, UnitKind } from '../sim/types';
import { basic, geo, mat, type BuildingModel } from './models';

// ---- a small kit with the design studies' signatures, so their mock-ups port almost line for line ----

type V3 = [number, number, number];
/** x, y, z and a turn about y. */
type Slot = [number, number, number, number];

const std = (color: number, options: THREE.MeshStandardMaterialParameters = {}) => mat(color, { roughness: 0.75, metalness: 0, ...options });
const glow = (color: number, intensity = 2, options: THREE.MeshStandardMaterialParameters = {}) => std(color, { emissive: color, emissiveIntensity: intensity, roughness: 0.4, ...options });
const flat = (color: number, additive = false) =>
  basic(additive ? { color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } : { color });

/** The studies' painted textures, as the plain colour they read as from the game camera, tinted like theirs. */
const PAINT = { stone: [[42, 36, 32], [92, 78, 66]], wood: [[58, 36, 22], [120, 78, 44]], iron: [[40, 40, 46], [96, 96, 108]], bone: [[170, 156, 128], [232, 222, 196]], earth: [[48, 32, 22], [110, 80, 56]] };
function tex(kind: keyof typeof PAINT, tint = 0xffffff, options: THREE.MeshStandardMaterialParameters = {}): THREE.Material {
  const [lo, hi] = PAINT[kind];
  const t = [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255];
  const c = lo.map((v, k) => Math.round(((v + (hi[k] - v) * 0.9) * t[k]) / 255));
  return mat((c[0] << 16) | (c[1] << 8) | c[2], { roughness: 0.85, ...options });
}

function place<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, pos: V3 = [0, 0, 0], rot?: V3): T {
  o.position.set(...pos);
  if (rot) o.rotation.set(...rot);
  if (o instanceof THREE.Mesh) o.castShadow = o.material instanceof THREE.MeshStandardMaterial && o.material.emissive.getHex() === 0;
  parent.add(o);
  return o;
}

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);

/** Box centred on pos. */
const cube = (p: THREE.Object3D, m: THREE.Material, [w, h, d]: V3, pos: V3, rot?: V3) => place(p, mesh(geo(THREE.BoxGeometry, w, h, d), m), pos, rot);
/** Cylinder or frustum centred on pos. */
const tube = (p: THREE.Object3D, m: THREE.Material, rTop: number, rBottom: number, h: number, pos: V3, segments = 12, rot?: V3) =>
  place(p, mesh(geo(THREE.CylinderGeometry, rTop, rBottom, h, segments), m), pos, rot);
const cone = (p: THREE.Object3D, m: THREE.Material, r: number, h: number, pos: V3, segments = 10, rot?: V3) => place(p, mesh(geo(THREE.ConeGeometry, r, h, segments), m), pos, rot);
function sphere(p: THREE.Object3D, m: THREE.Material, r: number, pos: V3, segments = 12, scale?: V3): THREE.Mesh {
  const s = place(p, mesh(geo(THREE.SphereGeometry, r, segments, Math.max(6, Math.round(segments * 0.75))), m), pos);
  if (scale) s.scale.set(...scale);
  return s;
}
const torus = (p: THREE.Object3D, m: THREE.Material, r: number, tubeR: number, pos: V3, rot: V3 = [Math.PI / 2, 0, 0], arc = Math.PI * 2) =>
  place(p, mesh(geo(THREE.TorusGeometry, r, tubeR, 6, 24, arc), m), pos, rot);
function crystal(p: THREE.Object3D, m: THREE.Material, r: number, pos: V3, tall = 1.6): THREE.Mesh {
  const g = place(p, mesh(geo(THREE.OctahedronGeometry, r, 0), m), pos);
  g.scale.y = tall;
  return g;
}
/** A rough lump; the seed only turns it, so every lump shares one shape. */
const rock = (p: THREE.Object3D, m: THREE.Material, r: number, pos: V3, seed = 1) => place(p, mesh(geo(THREE.DodecahedronGeometry, r, 0), m), pos, [seed * 1.3, seed * 2.1, seed * 0.7]);

const UP = new THREE.Vector3(0, 1, 0);
/** A cylinder from a to b, tapering to rEnd. */
function rod(p: THREE.Object3D, m: THREE.Material, a: V3, b: V3, r: number, segments = 8, rEnd = r): THREE.Mesh {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const o = place(p, mesh(geo(THREE.CylinderGeometry, rEnd, r, 1, segments), m), [0, 0, 0]);
  o.position.copy(from).addScaledVector(dir, 0.5);
  o.scale.y = dir.length();
  o.quaternion.setFromUnitVectors(UP, dir.normalize());
  return o;
}
/** Turned from a profile of [radius, y] points: vases, domes, bells, drums. */
const lathe = (p: THREE.Object3D, m: THREE.Material, profile: [number, number][], pos: V3 = [0, 0, 0], segments = 16) =>
  place(p, mesh(geo(THREE.LatheGeometry, profile.map(([r, y]) => new THREE.Vector2(r, y)), segments), m), pos);

const slabs = new Map<string, THREE.BufferGeometry>();
/** A flat outline of [x, y] points extruded `depth` thick, centred in z: blades, wings, banners. */
function slab(p: THREE.Object3D, m: THREE.Material, points: [number, number][], depth: number, pos: V3, rot?: V3): THREE.Mesh {
  const key = JSON.stringify([points, depth]);
  let g = slabs.get(key);
  if (!g) {
    g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
    slabs.set(key, g);
  }
  return place(p, mesh(g, m), pos, rot);
}

const group = (p: THREE.Object3D, pos: V3 = [0, 0, 0], rot?: V3) => place(p, new THREE.Group(), pos, rot);

/** Marks a part that moves, turns or shows and hides on its own, so {@link freeze} leaves it whole. */
function live<T extends THREE.Object3D>(o: T): T {
  o.userData.live = true;
  return o;
}

/** A soft additive glow: muzzle flashes, coals, halos. Left out of the solid bounds like mist. */
function halo(p: THREE.Object3D, color: number, size: number, pos: V3 = [0, 0, 0], opacity = 0.8): THREE.Mesh {
  const m = basic({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
  const h = place(p, mesh(geo(THREE.SphereGeometry, size * 0.3, 10, 8), m), pos);
  h.userData.effect = true;
  return h;
}

/** A soft disc lying on the floor: auras and heat pools. */
function decal(p: THREE.Object3D, color: number, radius: number, opacity = 0.5, y = 0.03): THREE.Mesh {
  const m = basic({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
  const d = place(p, mesh(geo(THREE.CircleGeometry, radius, 28), m), [0, y, 0], [-Math.PI / 2, 0, 0]);
  d.userData.effect = true;
  return d;
}

// ---- merging: one mesh per material for every part that never moves on its own ----

const frozen = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material; shadow: boolean }[]>();

/**
 * Merges the still parts under `node` (and, separately, under each live group) into one mesh per material, so a tower
 * of a hundred parts costs a handful of draw calls. The merged geometry is cached by `key`, shared by every copy.
 */
function freeze(node: THREE.Object3D, key: string): void {
  const still: THREE.Mesh[] = [];
  const nested: THREE.Object3D[] = [];
  const walk = (o: THREE.Object3D) => {
    for (const c of o.children) {
      if (c.userData.live) nested.push(c);
      else if (c instanceof THREE.Mesh) {
        if (!c.userData.effect) still.push(c);
      } else walk(c);
    }
  };
  walk(node);
  nested.forEach((n, k) => freeze(n, `${key}/${k}`));
  if (still.length < 2) return;
  let parts = frozen.get(key);
  if (!parts) {
    node.updateMatrixWorld(true);
    const inverse = node.matrixWorld.clone().invert();
    const byMaterial = new Map<string, { material: THREE.Material; shadow: boolean; geometries: THREE.BufferGeometry[] }>();
    for (const m of still) {
      const material = m.material as THREE.Material;
      const indexed = m.geometry.index !== null;
      const id = `${material.uuid}:${indexed}`;
      let entry = byMaterial.get(id);
      if (!entry) byMaterial.set(id, (entry = { material, shadow: m.castShadow, geometries: [] }));
      const g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld));
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      g.clearGroups();
      entry.geometries.push(g);
    }
    parts = [...byMaterial.values()].map(({ material, shadow, geometries }) => ({ geometry: mergeGeometries(geometries)!, material, shadow }));
    frozen.set(key, parts);
  }
  for (const m of still) m.removeFromParent();
  for (const { geometry, material, shadow } of parts) {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = shadow;
    node.add(m);
  }
}

// ---- the shared tower language: plinth per level, rank trophies, crew windows, mastery, Ember Surge, building site ----

const GOLD = () => std(0xf2c94c, { metalness: 0.9, roughness: 0.3, emissive: 0x6a4000, emissiveIntensity: 0.4 });
const CREW = 0x7af0c0;
const HORNED: UnitKind[] = ['gnasher', 'fiend', 'horror'];
const HOODED: UnitKind[] = ['warlock', 'shade'];

/** How a tower's look reacts to its own state, worked out by {@link tower} each frame. */
export interface TowerState {
  /** Seconds since the tower last fired. */
  since: number;
  /** 0 right after a shot, 1 once it is ready again: drives a wind-up. */
  windup: number;
  /** 0..5, Raw to Ancient. */
  rank: number;
  /** Reached its mastery. */
  mastered: boolean;
}

/** What a tower's own body tells the shared frame. */
interface TowerBody {
  /** The top of the tower: shots start here and the health bar floats above it. */
  height: number;
  /** One window per crew slot, lowest first. */
  crew: Slot[];
  /** Where the Scarred rune band wraps: height and radius. */
  band: [number, number];
  /** Pegs for the Dread war banners. */
  banners: Slot[];
  /** Parts only a mastered tower shows. */
  mastered?: THREE.Object3D;
  update?: (t: number, b: Building, s: TowerState) => void;
}

/** Level 1 stands on a timber pallet, later levels on a two-step stone plinth with iron trim that turns gold once mastered. */
function plinth(root: THREE.Group, s: number, stage: number, accent: number): { iron: THREE.Object3D; gold: THREE.Object3D } | undefined {
  if (stage === 0) {
    for (let i = 0; i < 4; i++) cube(root, tex('wood', 0x9a7a5a), [s * 0.9, 0.05, s * 0.2], [0, 0.03, -s * 0.33 + i * s * 0.22]);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) rod(root, tex('wood', 0x7a5a3a), [x * s * 0.44, 0, z * s * 0.44], [x * s * 0.4, 0.28 * s, z * s * 0.4], 0.02);
    torus(root, std(0xa08050), s * 0.42, 0.008, [0, 0.2 * s, 0], [Math.PI / 2, 0, Math.PI / 4]);
    return undefined;
  }
  cube(root, tex('stone', 0x9a8878), [s * 0.94, 0.14, s * 0.94], [0, 0.07, 0]);
  cube(root, tex('stone', 0x8a7868), [s * 0.82, 0.08, s * 0.82], [0, 0.18, 0]);
  const trim = (p: THREE.Object3D, m: THREE.Material) => {
    for (const y of [0.025, 0.13]) {
      for (const [x, z, w, d] of [[0, 0.465, 0.96, 0.02], [0, -0.465, 0.96, 0.02], [0.465, 0, 0.02, 0.96], [-0.465, 0, 0.02, 0.96]]) cube(p, m, [w * s, 0.025, d * s], [x * s, y, z * s]);
    }
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) tube(p, m, 0.025, 0.025, 0.02, [x * s * 0.42, 0.08, z * s * 0.465], 6, [Math.PI / 2, 0, 0]);
  };
  const iron = live(group(root));
  trim(iron, std(0x3a3a42, { metalness: 0.6, roughness: 0.5 }));
  const gold = live(group(root));
  trim(gold, GOLD());
  crystal(gold, glow(accent, 2), 0.04, [0, 0.12, s * 0.47], 1.2);
  return { iron, gold };
}

/** Trophies pile up rank by rank: a skull and tally marks, skulls on pikes, a glowing rune band, war banners and a hero's helmet, an ember crown. */
function trophies(root: THREE.Group, s: number, body: TowerBody): THREE.Object3D[] {
  const bone = tex('bone');
  const pole = tex('wood', 0x6a4a30);
  const skull = (p: THREE.Object3D, pos: V3, rotY = 0) => {
    const g = group(p, pos, [0, rotY, -0.15]);
    sphere(g, bone, 0.05, [0, 0, 0], 10, [1, 0.95, 1.1]);
    cube(g, bone, [0.05, 0.03, 0.04], [0, -0.035, 0.02]);
    for (const x of [-0.018, 0.018]) sphere(g, flat(0x100806), 0.012, [x, 0, 0.045], 6);
  };
  const tiers = [1, 2, 3, 4, 5].map(() => live(group(root)));
  skull(tiers[0], [-s * 0.3, 0.05, s * 0.4], 0.4);
  for (let i = 0; i < 4; i++) cube(tiers[0], std(0xe8d8b0), [0.008, 0.07, 0.004], [s * 0.1 + i * 0.025, 0.08, s * 0.472]);
  cube(tiers[0], std(0xe8d8b0), [0.11, 0.008, 0.004], [s * 0.14, 0.08, s * 0.473], [0, 0, 0.5]);
  // Back left and front left: the front right corner belongs to the rank banner the renderer plants.
  for (const [x, z] of [[-1, -1], [-1, 1]]) {
    rod(tiers[1], pole, [x * s * 0.46, 0, z * s * 0.46], [x * s * 0.45, 0.75, z * s * 0.45], 0.015);
    skull(tiers[1], [x * s * 0.45, 0.8, z * s * 0.45], z > 0 ? 0 : Math.PI);
  }
  const [y, r] = body.band;
  const rune = glow(0xff7a1a, 2.2);
  torus(tiers[2], rune, r, 0.018, [0, y, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    cube(tiers[2], rune, [0.03, 0.05, 0.01], [Math.cos(a) * (r + 0.012), y + 0.045, Math.sin(a) * (r + 0.012)], [0, -a + Math.PI / 2, 0]);
  }
  for (const [x, by, z, ry] of body.banners) {
    const g = group(tiers[3], [x, by, z], [0, ry, 0]);
    rod(g, pole, [-0.12, 0, 0], [0.12, 0, 0], 0.01);
    slab(g, std(0x2f5fb8, { side: THREE.DoubleSide }), [[-0.1, 0], [0.1, 0], [0.1, -0.26], [0.05, -0.2], [0.02, -0.3], [-0.04, -0.22], [-0.1, -0.28]], 0.01, [0, 0, 0]);
    tube(g, glow(0xf2c94c, 0.6), 0.035, 0.035, 0.012, [0, -0.1, 0.008], 10, [Math.PI / 2, 0, 0]);
  }
  const helm = group(tiers[3], [s * 0.45, 0, -s * 0.45]);
  rod(helm, pole, [0, 0, 0], [0, 0.62, 0], 0.014);
  sphere(helm, std(0xa8b0bc, { metalness: 0.8, roughness: 0.4 }), 0.07, [0, 0.66, 0], 12, [1, 1.1, 1]);
  cube(helm, std(0xb02a2a), [0.02, 0.06, 0.1], [0, 0.75, 0]);
  const crown = live(group(tiers[4], [0, body.height + 0.25, 0]));
  const ember = glow(0xff8a20, 3);
  torus(crown, ember, 0.2, 0.012, [0, 0, 0]);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    cone(crown, ember, 0.025, 0.1, [Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2], 5);
  }
  halo(crown, 0xff7a1a, 0.45, [0, 0.02, 0], 0.25);
  return tiers;
}

/** Stones an Ancient tower keeps aloft, circling it. */
function debris(root: THREE.Group, s: number): (t: number, on: boolean) => void {
  const stones = [0, 1, 2, 3, 4].map((i) => live(rock(root, tex('stone', 0x8a7060), 0.04 + (i % 2) * 0.02, [0, 0, 0], i + 7)));
  for (const d of stones) d.userData.effect = true;
  return (t, on) =>
    stones.forEach((d, i) => {
      d.visible = on;
      if (!on) return;
      const a = t * 0.4 + i * 1.26;
      d.position.set(Math.cos(a) * s * 0.42, 0.4 + i * 0.25 + Math.sin(t * 1.3 + i) * 0.06, Math.sin(a) * s * 0.42);
      d.rotation.set(t + i, t * 0.7, 0);
    });
}

/** One window per crew slot: dark while empty, soulfire teal with the creature's silhouette once someone moves in. */
function crewWindows(root: THREE.Group, slots: Slot[]): (b: Building) => void {
  const dark = flat(0x080404);
  const lit = glow(CREW, 2.2);
  const shade = flat(0x0c2a22);
  const windows = slots.map(([x, y, z, ry]) => {
    const g = live(group(root, [x, y, z], [0, ry, 0]));
    const pane = live(cube(g, dark, [0.07, 0.11, 0.012], [0, 0, 0]));
    const horned = live(group(g, [0, 0, 0.012]));
    sphere(horned, shade, 0.025, [0, -0.01, 0], 8);
    for (const sx of [-1, 1]) cone(horned, shade, 0.008, 0.035, [sx * 0.02, 0.02, 0], 4, [0, 0, -sx * 0.6]);
    const hooded = live(group(g, [0, 0, 0.012]));
    cone(hooded, shade, 0.025, 0.06, [0, 0.0, 0], 6);
    const plain = live(group(g, [0, 0, 0.012]));
    sphere(plain, shade, 0.022, [0, -0.012, 0], 8);
    for (const sx of [-1, 1]) cone(plain, shade, 0.01, 0.03, [sx * 0.024, 0.008, 0], 4, [0, 0, -sx * 1.2]);
    return { g, pane, horned, hooded, plain };
  });
  return (b) =>
    windows.forEach((w, k) => {
      w.g.visible = k < b.level;
      const crew = b.garrison[k]?.kind;
      w.pane.material = crew ? lit : dark;
      w.horned.visible = !!crew && HORNED.includes(crew);
      w.hooded.visible = !!crew && HOODED.includes(crew);
      w.plain.visible = !!crew && !w.horned.visible && !w.hooded.visible;
    });
}

/** Floating ember runes circling the top of a mastered tower, over a faint aura in its branch colour. */
function masteredRunes(root: THREE.Group, s: number, height: number, accent: number): { group: THREE.Object3D; spin: (t: number) => void } {
  const g = live(group(root));
  decal(g, accent, s * 0.6, 0.2);
  const ring = live(group(g, [0, height - 0.05, 0]));
  const m = glow(0xffb040, 2.5);
  const reach = 0.42 * Math.max(1, s * 0.7);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const r = group(ring, [Math.cos(a) * reach, 0, Math.sin(a) * reach], [0, -a, 0]);
    cube(r, m, [0.012, 0.09, 0.012], [0, 0, 0]);
    cube(r, m, [0.012, 0.05, 0.012], [0.02, 0.02, 0], [0, 0, -0.8]);
    cube(r, m, [0.012, 0.04, 0.012], [-0.015, -0.025, 0], [0, 0, 0.8]);
  }
  return {
    group: g,
    spin: (t) => {
      ring.rotation.y = t * 0.35;
      ring.position.y = height - 0.05 + Math.sin(t * 1.5) * 0.04;
    },
  };
}

/** Poles, planks and a brace around a tower still being built; it rises with the tower. */
function scaffold(root: THREE.Group, s: number, top: number): THREE.Object3D {
  const g = live(group(root));
  const w = s * 0.47;
  const wood = tex('wood', 0xb08860);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) rod(g, wood, [x * w, 0, z * w], [x * w, top * 0.85, z * w], 0.022);
  for (const y of [top * 0.35, top * 0.65]) {
    cube(g, wood, [w * 2, 0.03, 0.08], [0, y, w]);
    cube(g, wood, [0.08, 0.03, w * 2], [w, y, 0]);
  }
  rod(g, wood, [-w, 0.1, w], [w, top * 0.6, w], 0.012);
  return g;
}

/**
 * Wraps a tower's own body in the shared progression language: the plinth for its stage, rank trophies, crew windows,
 * mastery runes, Ember Surge heat and the building site. `stage` is 0 (level 1), 1 (upgraded), 2 or 3 (a specialisation).
 */
function tower(root: THREE.Group, key: string, size: number, stage: number, accent: number, build: (root: THREE.Group) => TowerBody): BuildingModel {
  const trim = plinth(root, size, stage, accent);
  const body = build(root);
  const tiers = trophies(root, size, body);
  const aloft = debris(root, size);
  const crew = crewWindows(root, body.crew);
  const runes = stage >= 2 ? masteredRunes(root, size, body.height, accent) : undefined;
  if (body.mastered) live(body.mastered);
  const heat = live(decal(root, 0xff6a10, size * 0.55, 0.45));
  const site = scaffold(root, size, body.height);
  freeze(root, key);
  const state: TowerState = { since: Infinity, windup: 1, rank: 0, mastered: false };
  let last = 0;
  let firedAt = -Infinity;
  let period = 0;
  return {
    root,
    height: body.height,
    update(t, b, rank = 0) {
      if (b.cooldown > last + 1e-3) {
        firedAt = t;
        period = b.cooldown;
      }
      last = b.cooldown;
      state.since = t - firedAt;
      state.windup = period > 0 ? 1 - b.cooldown / period : 1;
      state.rank = rank;
      state.mastered = b.level >= 4;
      if (trim) {
        trim.gold.visible = state.mastered;
        trim.iron.visible = !state.mastered;
      }
      if (body.mastered) body.mastered.visible = state.mastered;
      if (runes) {
        runes.group.visible = state.mastered;
        if (state.mastered) runes.spin(t);
      }
      tiers.forEach((tier, k) => (tier.visible = rank > k));
      if (rank >= 5) tiers[4].children[0].rotation.y = t * 0.6;
      aloft(t, rank >= 5);
      crew(b);
      heat.visible = !!b.surge;
      if (b.surge) heat.scale.setScalar(1 + Math.sin(t * 12) * 0.08);
      site.visible = !b.built;
      body.update?.(t, b, state);
    },
  };
}

/** A recoil that snaps back over a quarter second after each shot. */
const recoil = (s: TowerState) => Math.max(0, 1 - s.since * 4);

/** Picks one of a few shared materials by a 0..1 heat, so a glow can ramp without a material per tower. */
const ramp = (materials: THREE.Material[], heat: number) => materials[Math.max(0, Math.min(materials.length - 1, Math.floor(heat * materials.length)))];

// ---- Bone Tower: a spine of vertebrae with a skull ballista on top ----

const ACID = 0x9aff40;
const QUILL = 0x8ad8ff;

function boneTower(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? ACID : stage === 3 ? QUILL : 0xff7a1a;
  return tower(root, `bonetower${stage}`, 1, stage, accent, (root) => {
    const bone = tex('bone');
    const boneD = tex('bone', 0xc8b898);
    const iron = std(0x3a3a42, { metalness: 0.6, roughness: 0.45 });
    const wood = tex('wood', 0xb08860);
    const eyeColor = stage === 2 ? ACID : stage === 3 ? QUILL : 0xff3322;
    // Frenzy heats the skull's eyes from their own colour through orange to white.
    const heats = [glow(eyeColor, 2.5), glow(0xff9030, 3.5), glow(0xfff0d0, 4)];
    const eyeMeshes: THREE.Mesh[] = [];
    const vert = (p: THREE.Object3D, y: number, r: number) => {
      tube(p, bone, r * 0.9, r, r * 0.5, [0, y + r * 0.25, 0], 12);
      tube(p, boneD, r * 0.35, r * 0.35, 0.01, [0, y + r * 0.5 + 0.005, 0], 8);
      for (const sx of [-1, 1]) cube(p, boneD, [r * 0.5, r * 0.18, r * 0.25], [sx * r * 1.1, y + r * 0.3, 0], [0, 0, sx * 0.25]);
    };
    const skull = (p: THREE.Object3D, pos: V3, s2: number, horns: boolean) => {
      const g = group(p, pos);
      sphere(g, bone, 0.13 * s2, [0, 0, 0], 14, [1, 0.95, 1.1]);
      cube(g, bone, [0.14 * s2, 0.07 * s2, 0.1 * s2], [0, -0.1 * s2, 0.06 * s2]);
      for (const x of [-0.045, 0.045]) {
        sphere(g, flat(0x0a0606), 0.035 * s2, [x * s2, 0.01 * s2, 0.105 * s2], 8);
        eyeMeshes.push(live(sphere(g, heats[0], 0.018 * s2, [x * s2, 0.01 * s2, 0.12 * s2], 6)));
      }
      if (horns) for (const sx of [-1, 1]) cone(g, std(0x5a4636), 0.03 * s2, 0.25 * s2, [sx * 0.1 * s2, 0.12 * s2, -0.02], 6, [0, 0, -sx * 0.7]);
    };
    const ballista = (p: THREE.Object3D, s2: number) => {
      torus(p, bone, 0.17 * s2, 0.014 * s2, [0, 0, 0.12 * s2], [0, Math.PI / 2, Math.PI / 2 + Math.PI * 0.1], Math.PI * 0.8);
      const bolt = live(group(p, [0, 0, 0.12 * s2]));
      rod(bolt, std(0xefe2c4), [0, 0, -0.08], [0, 0, 0.18 * s2], 0.008);
      cone(bolt, stage === 2 ? glow(ACID, 2) : std(0xffffff), 0.018, 0.05, [0, 0, 0.2 * s2], 6, [Math.PI / 2, 0, 0]);
      return { bolt, rest: 0.12 * s2 };
    };
    let aim: THREE.Group;
    let bow: { bolt: THREE.Object3D; rest: number } | undefined;
    let mastered: THREE.Object3D | undefined;
    let body: Omit<TowerBody, 'update'>;
    if (stage === 0) {
      cube(root, wood, [0.11, 0.75, 0.11], [0, 0.42, 0]);
      for (const sx of [-1, 1]) rod(root, bone, [sx * 0.3, 0.05, 0.2], [sx * 0.04, 0.42, 0.02], 0.02);
      for (const y of [0.18, 0.36]) torus(root, std(0xa08050), 0.065, 0.01, [0, y, 0]);
      aim = live(group(root, [0, 0.81, 0]));
      skull(aim, [0, 0, 0], 0.9, false);
      bow = ballista(aim, 0.9);
      body = { height: 0.95, crew: [[0, 0.3, 0.06, 0]], band: [0.12, 0.09], banners: [[0, 0.55, 0.08, 0]] };
    } else if (stage === 1) {
      for (let i = 0; i < 3; i++) vert(root, 0.2 + i * 0.17, 0.3 - i * 0.025);
      for (const sx of [-1, 1]) rod(root, bone, [sx * 0.42, 0.1, 0.32], [sx * 0.15, 0.78, 0.1], 0.03);
      torus(root, iron, 0.29, 0.015, [0, 0.36, 0]);
      for (let i = 0; i < 3; i++) vert(root, 0.52 + i * 0.17, 0.23 - i * 0.025);
      torus(root, iron, 0.22, 0.015, [0, 0.72, 0]);
      aim = live(group(root, [0, 1.17, 0]));
      skull(aim, [0, 0, 0], 1.25, true);
      bow = ballista(aim, 1.2);
      halo(aim, 0xff5a10, 0.2, [0, -0.09, 0.14], 0.8);
      body = { height: 1.4, crew: [[0.14, 0.4, 0.24, 0.5], [-0.14, 0.72, 0.18, -0.5]], band: [0.55, 0.26], banners: [[0.3, 0.9, 0.12, 0.3], [-0.3, 0.9, 0.12, -0.3]] };
    } else if (stage === 2) {
      for (let i = 0; i < 5; i++) vert(root, 0.2 + i * 0.17, 0.25 - i * 0.012);
      for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) rod(root, bone, [x * 0.42, 0.1, z * 0.42], [x * 0.08, 1.3, z * 0.08], 0.026);
      for (const y of [0.4, 0.75]) torus(root, iron, 0.24, 0.013, [0, y, 0]);
      for (let i = 0; i < 5; i++) vert(root, 1.0 + i * 0.17, 0.19 - i * 0.012);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        rod(root, bone, [Math.cos(a) * 0.08, 1.85, Math.sin(a) * 0.08], [Math.cos(a) * 0.28, 2.15, Math.sin(a) * 0.28], 0.014);
      }
      cube(root, std(0x8a1a14, { side: THREE.DoubleSide }), [0.2, 0.22, 0.01], [0, 1.82, 0.2]);
      for (const [x, z, y] of [[0.22, 0.1, 1.6], [-0.2, 0.15, 1.35]]) {
        rod(root, iron, [x, y + 0.12, z], [x, y + 0.05, z], 0.004);
        tube(root, glow(ACID, 2), 0.03, 0.04, 0.08, [x, y, z], 8);
      }
      aim = live(group(root, [0, 2.02, 0]));
      skull(aim, [0, 0, 0], 1.1, true);
      bow = ballista(aim, 1);
      rod(aim, bone, [0.04, -0.02, 0.05], [0.04, -0.06, 0.45], 0.03);
      sphere(aim, bone, 0.04, [0.04, -0.06, 0.46]);
      tube(aim, std(0x2a3a20), 0.03, 0.03, 0.14, [0.04, 0.05, 0.25], 8, [Math.PI / 2, 0, 0]);
      sphere(aim, glow(ACID, 3), 0.028, [0.04, 0.05, 0.33]);
      mastered = group(aim);
      torus(mastered, GOLD(), 0.12, 0.014, [0, 0.13, -0.02]);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        cone(mastered, GOLD(), 0.02, 0.08, [Math.cos(a) * 0.12, 0.18, Math.sin(a) * 0.12 - 0.02], 4);
      }
      body = { height: 2.35, crew: [[0, 0.45, 0.235, 0], [0.12, 0.75, 0.19, 0.5], [-0.12, 1.1, 0.17, -0.5], [0, 1.4, 0.16, 0]], band: [0.95, 0.22], banners: [[0.2, 1.85, 0.2, 0.6], [-0.2, 1.85, 0.2, -0.6]] };
    } else {
      for (let i = 0; i < 2; i++) vert(root, 0.2 + i * 0.17, 0.36 - i * 0.01);
      torus(root, iron, 0.36, 0.015, [0, 0.3, 0]);
      for (let i = 0; i < 2; i++) vert(root, 0.53 + i * 0.17, 0.34 - i * 0.01);
      tube(root, tex('stone', 0x9a8878), 0.44, 0.4, 0.08, [0, 0.93, 0], 16);
      aim = live(group(root, [0, 1.0, 0]));
      const quills = (p: THREE.Object3D, n: number, tip: THREE.Material, turn: number) => {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + turn;
          const end: V3 = [Math.cos(a) * 0.46, 0.42 + (i % 2) * 0.1 + (turn ? 0.06 : 0), Math.sin(a) * 0.46];
          rod(p, bone, [Math.cos(a) * 0.12, 0.02, Math.sin(a) * 0.12], end, 0.022, 6, 0.008);
          sphere(p, tip, 0.018, end, 6);
        }
      };
      quills(aim, 8, glow(QUILL, 2.5), 0);
      skull(aim, [0, 0.12, 0], 1.3, false);
      // Mastered: a gilded rim and a second ring of gold-tipped quills between the first.
      mastered = group(aim);
      torus(mastered, GOLD(), 0.44, 0.015, [0, -0.03, 0]);
      quills(mastered, 8, glow(0xffd060, 2.5), Math.PI / 8);
      body = { height: 1.55, crew: [[0.2, 0.38, 0.32, 0.55], [-0.2, 0.38, 0.32, -0.55], [0.32, 0.6, 0.1, 1.3], [-0.32, 0.6, 0.1, -1.3]], band: [0.48, 0.35], banners: [[0.38, 0.85, 0.25, 0.8], [-0.38, 0.85, 0.25, -0.8]] };
    }
    const flash = live(halo(aim, stage === 2 ? ACID : 0xffd27a, 0.5, [0, 0, 0.4], 0.9));
    return {
      ...body,
      mastered,
      update(t, b, s) {
        // The sim keeps no aim for single-target towers, so the skull scans, draws its bolt back and kicks as it fires.
        aim.rotation.y = stage === 3 ? t * (s.since < 2 ? 0.9 : 0.25) : Math.sin(t * 0.4) * 0.8 + 0.8;
        const kick = recoil(s);
        aim.position.z = -kick * 0.04;
        if (bow) bow.bolt.position.z = bow.rest - (kick > 0 ? 0 : s.windup * 0.06);
        flash.visible = kick > 0;
        flash.scale.setScalar(0.5 + kick);
        const eye = ramp(heats, (b.frenzy ?? 0) / 12);
        for (const m of eyeMeshes) m.material = eye;
      },
    };
  });
}

export function bonePost(root: THREE.Group): BuildingModel {
  return boneTower(root, 0);
}
export function boneSpire(root: THREE.Group): BuildingModel {
  return boneTower(root, 1);
}
export function marrowSniper(root: THREE.Group): BuildingModel {
  return boneTower(root, 2);
}
export function splinterVolley(root: THREE.Group): BuildingModel {
  return boneTower(root, 3);
}

// ---- Hex Tower, Spore Mortar, Gloom Totem, Quake Drum ----

/** A flat ring of mist on the floor showing an aura's reach; few segments make its turning visible. */
function aura(p: THREE.Object3D, inner: number, outer: number, color: number, opacity: number, segments = 32): THREE.Mesh {
  const m = new THREE.Mesh(geo(THREE.RingGeometry, inner, outer, segments), basic({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.position.y = 0.05;
  m.rotation.x = -Math.PI / 2;
  m.userData.effect = true;
  p.add(m);
  return live(m);
}

/** The slow turn and breath of an aura ring. */
function breathe(m: THREE.Object3D, t: number, speed: number, k = 0): void {
  m.rotation.z = t * speed;
  m.scale.setScalar(1 + Math.sin(t * 1.5 + k * 2) * 0.1);
}

/** A crackling bolt between two points, bent once so it reads as lightning. */
function crackle(p: THREE.Object3D, a: V3, b: V3, color: number): THREE.Object3D {
  const g = live(group(p));
  const mid: V3 = [(a[0] + b[0]) / 2 + 0.04, (a[1] + b[1]) / 2 + 0.07, (a[2] + b[2]) / 2];
  for (const [from, to] of [[a, mid], [mid, b]]) rod(g, flat(color, true), from, to, 0.01, 4).userData.effect = true;
  return g;
}

const flickers = (t: number, k: number) => Math.sin(t * 31 + k * 7) + Math.sin(t * 17 + k) > -0.4;

// ---- Hex Tower: stacked hexagonal drums with rune rings, a hovering eye-orb on top ----

const HEX = 0xb060ff;
const CURSE = 0x9dff5a;
const MARK = 0x8ad8ff;

function hexTower(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? CURSE : stage === 3 ? MARK : HEX;
  return tower(root, `hextower${stage}`, 1, stage, accent, (root) => {
    const st = tex('stone', 0xb8a0e0);
    const stD = tex('stone', 0x9a84c0);
    const orbColor = stage === 2 ? CURSE : stage === 3 ? 0xa080ff : HEX;
    // An Ancient tower's orb burns brighter.
    const orbs = [glow(orbColor, 2.6), glow(orbColor, 3.6)];
    const rune = glow(stage === 2 ? CURSE : stage === 3 ? MARK : HEX, 2);
    const hexDrum = (p: THREE.Object3D, y: number, h: number, rb: number, rt: number, rot = 0, x = 0, m = st) => tube(p, m, rt, rb, h, [x, y + h / 2, 0], 6, [0, rot, 0]);
    const runeRing = (p: THREE.Object3D, y: number, r: number) => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        cube(p, rune, [0.03, 0.06, 0.008], [Math.cos(a) * r, y, Math.sin(a) * r], [0, -a + Math.PI / 2, 0]);
      }
    };
    const orbMeshes: THREE.Mesh[] = [];
    const eye = (p: THREE.Object3D, pos: V3, r: number) => {
      const g = live(group(p, pos));
      orbMeshes.push(live(sphere(g, orbs[0], r, [0, 0, 0], 16)));
      sphere(g, flat(0x12061e), r * 0.5, [0, 0, r * 0.62], 10, [0.35, 1, 0.3]);
      halo(g, orbColor, r * 4, [0, 0, 0], 0.4);
      return g;
    };
    let orb: THREE.Group;
    let spin: THREE.Object3D | undefined;
    let doll: THREE.Object3D | undefined;
    let mastered: THREE.Object3D | undefined;
    const mists: THREE.Mesh[] = [];
    const bolts: THREE.Object3D[] = [];
    let body: Omit<TowerBody, 'update'>;
    if (stage === 0) {
      hexDrum(root, 0.05, 0.27, 0.22, 0.19, 0.3);
      const top = group(root, [0, 0.32, 0]);
      hexDrum(top, 0, 0.26, 0.19, 0.14, 0.3);
      runeRing(top, 0.12, 0.17);
      for (const sx of [-1, 1]) {
        rod(top, tex('wood', 0x8a6a4a), [sx * 0.05, 0.26, 0], [sx * 0.16, 0.48, 0], 0.016);
        rod(top, tex('wood', 0x8a6a4a), [sx * 0.12, 0.4, 0], [sx * 0.22, 0.46, 0.04], 0.01);
      }
      orb = eye(top, [0, 0.5, 0], 0.07);
      for (const [x, z, h] of [[-0.32, 0.3, 0.12], [0.3, 0.34, 0.08]]) {
        tube(root, std(0xe8dcc0), 0.025, 0.025, h, [x, 0.06 + h / 2, z], 8);
        sphere(root, glow(0xffb040, 3), 0.014, [x, 0.08 + h, z], 6, [1, 1.6, 1]);
      }
      body = { height: 0.95, crew: [[0, 0.28, 0.19, 0]], band: [0.15, 0.21], banners: [[0, 0.45, 0.17, 0]] };
    } else if (stage === 1) {
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        tube(root, stD, 0.04, 0.06, 0.4, [x * 0.38, 0.4, z * 0.38], 4, [0, 0.4, 0]);
        cube(root, rune, [0.03, 0.03, 0.01], [x * 0.38, 0.45, z * 0.38 + 0.06]);
      }
      hexDrum(root, 0.22, 0.4, 0.3, 0.27, 0.3);
      hexDrum(root, 0.58, 0.04, 0.3, 0.3, 0.3, 0, std(0x5a4a6a, { metalness: 0.4 }));
      runeRing(root, 0.42, 0.29);
      const top = group(root, [0, 0.62, 0]);
      hexDrum(top, 0.02, 0.5, 0.23, 0.15, 0.3);
      runeRing(top, 0.3, 0.2);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        rod(top, stD, [Math.cos(a) * 0.08, 0.5, Math.sin(a) * 0.08], [Math.cos(a) * 0.16, 0.72, Math.sin(a) * 0.16], 0.02);
        rod(top, stD, [Math.cos(a) * 0.16, 0.72, Math.sin(a) * 0.16], [Math.cos(a) * 0.08, 0.86, Math.sin(a) * 0.08], 0.015);
      }
      orb = eye(top, [0, 0.78, 0], 0.12);
      spin = live(torus(orb, glow(0xd0a0ff, 1.5), 0.22, 0.008, [0, 0, 0]));
      body = { height: 1.6, crew: [[0.1, 0.38, 0.27, 0.35], [-0.08, 0.9, 0.2, -0.35]], band: [0.5, 0.29], banners: [[0.22, 1.0, 0.16, 0.6], [-0.22, 1.0, 0.16, -0.6]] };
    } else if (stage === 2) {
      mists.push(aura(root, 0.25, 0.48, CURSE, 0.12), aura(root, 0.1, 0.3, CURSE, 0.1));
      mists[1].position.set(-0.2, 0.05, 0.2);
      hexDrum(root, 0.2, 0.5, 0.32, 0.27, 0.1, 0, stD);
      hexDrum(root, 0.7, 0.12, 0.27, 0.26, 0.5, 0.05, stD);
      const top = group(root, [0, 0.8, 0]);
      hexDrum(top, 0, 0.38, 0.26, 0.21, 0.5, 0.05, stD);
      hexDrum(top, 0.38, 0.42, 0.21, 0.15, 0.9, -0.04, stD);
      hexDrum(top, 0.8, 0.36, 0.15, 0.09, 1.3, 0.04, stD);
      for (const y of [0.25, 0.6, 1.0]) runeRing(top, y, 0.2 - y * 0.08);
      for (const sx of [-1, 1]) rod(top, std(0x4a3628), [0.04 + sx * 0.06, 1.12, 0], [sx * 0.26, 1.32, -0.03], 0.04, 6, 0.012);
      for (const [x, z] of [[-1, 1], [1, 1]]) rod(root, std(0x8a8090, { metalness: 0.7 }), [0.04, 1.9, 0.02], [x * 0.4, 0.2, z * 0.4], 0.006);
      doll = live(group(top, [0.2, 0.55, 0.2]));
      sphere(doll, std(0xa08050), 0.035, [0, 0, 0]);
      tube(doll, std(0xa08050), 0.02, 0.035, 0.09, [0, -0.07, 0], 6);
      orb = eye(top, [0.04, 1.4, 0], 0.12);
      mastered = group(top);
      torus(mastered, GOLD(), 0.16, 0.014, [0.04, 1.2, 0]);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        cone(mastered, GOLD(), 0.016, 0.1, [0.04 + Math.cos(a) * 0.16, 1.26, Math.sin(a) * 0.16], 4);
      }
      body = { height: 2.35, crew: [[0, 0.45, 0.3, 0], [0.12, 0.9, 0.22, 0.5], [-0.1, 1.3, 0.18, -0.5], [0.05, 1.7, 0.13, 0]], band: [0.95, 0.27], banners: [[0.22, 1.6, 0.14, 0.7], [-0.22, 1.6, 0.14, -0.7]] };
    } else {
      const copper = std(0xc87533, { metalness: 0.85, roughness: 0.35 });
      const st2 = tex('stone', 0xa0a0d8);
      hexDrum(root, 0.2, 0.56, 0.3, 0.25, 0.3, 0, st2);
      for (const y of [0.35, 0.55]) {
        torus(root, copper, 0.29 - y * 0.08, 0.02, [0, y, 0]);
        torus(root, copper, 0.29 - y * 0.08, 0.012, [0, y + 0.04, 0]);
      }
      const top = group(root, [0, 0.75, 0]);
      hexDrum(top, 0, 0.75, 0.25, 0.16, 0.3, 0, st2);
      torus(top, copper, 0.22, 0.02, [0, 0.15, 0]);
      runeRing(top, 0.5, 0.19);
      const tips: V3[] = [[-0.3, 1.25, 0.05], [0, 1.45, -0.05], [0.3, 1.25, 0.05]];
      for (const p of tips) {
        rod(top, st2, [p[0] * 0.2, 0.72, p[2] * 0.2], [p[0], p[1] - 0.06, p[2]], 0.035, 6, 0.02);
        sphere(top, glow(0xa080ff, 2.6), 0.065, p, 12);
      }
      for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) bolts.push(crackle(top, tips[i], tips[j], 0xb0a0ff));
      mastered = group(top);
      torus(mastered, GOLD(), 0.3, 0.015, [0, 1.12, 0]);
      for (const p of tips) torus(mastered, GOLD(), 0.075, 0.01, p);
      orb = live(group(top, tips[1]));
      body = { height: 2.3, crew: [[0.12, 0.4, 0.27, 0.4], [-0.12, 0.62, 0.25, -0.4], [0.1, 0.95, 0.21, 0.4], [-0.1, 1.2, 0.19, -0.4]], band: [0.68, 0.25], banners: [[0.22, 1.4, 0.15, 0.6], [-0.22, 1.4, 0.15, -0.6]] };
    }
    const rest = orb.position.y;
    return {
      ...body,
      mastered,
      update(t, _b, s) {
        orb.position.y = rest + Math.sin(t * 2) * 0.03;
        orb.rotation.y = Math.sin(t * 0.5);
        const kick = recoil(s);
        const m = orbs[s.rank >= 5 ? 1 : 0];
        for (const o of orbMeshes) {
          o.material = m;
          o.scale.setScalar(1 + kick * 0.3 + Math.sin(t * 3) * 0.04);
        }
        if (spin) spin.rotation.set(Math.PI / 2 + Math.sin(t) * 0.5, t, 0);
        mists.forEach((mist, k) => mist.scale.setScalar(1 + Math.sin(t * 0.8 + k * 2) * 0.25));
        if (doll) doll.rotation.z = Math.sin(t * 2) * 0.3;
        bolts.forEach((bolt, k) => (bolt.visible = kick > 0 || flickers(t, k)));
      },
    };
  });
}

export function hexStone(root: THREE.Group): BuildingModel {
  return hexTower(root, 0);
}
export function greaterHex(root: THREE.Group): BuildingModel {
  return hexTower(root, 1);
}
export function curseSpire(root: THREE.Group): BuildingModel {
  return hexTower(root, 2);
}
export function soulSiphon(root: THREE.Group): BuildingModel {
  return hexTower(root, 3);
}

// ---- Spore Mortar: a squat drum with a tilted barrel; Plague grows a fungal dome, Boulder a granite rampart and crane ----

const ROT = 0x70b030;
const ROT2 = 0xc0f060;
const GRANITE = 0xe0a860;

function mortar(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? ROT2 : stage === 3 ? GRANITE : ROT;
  return tower(root, `mortar${stage}`, 2, stage, accent, (root) => {
    const stone = tex('stone', 0xa89888);
    const iron = std(0x4a5040, { metalness: 0.6, roughness: 0.45 });
    const band = std(0x2a2a30, { metalness: 0.7, roughness: 0.4 });
    const spore = glow(ROT2, 2.5);
    const mush = (p: THREE.Object3D, x: number, z: number, s2: number, cap = 0x3a8a60, light = 0x60ffb0) => {
      tube(p, std(0xd8d0b8), 0.02 * s2, 0.03 * s2, 0.12 * s2, [x, 0.06 * s2, z], 6);
      lathe(p, std(cap, { roughness: 0.6 }), [[0, 0.06], [0.08, 0.03], [0.1, 0], [0.02, 0]].map(([r, y]) => [r * s2, y * s2] as [number, number]), [x, 0.11 * s2, z], 10);
      sphere(p, glow(light, 2), 0.012 * s2, [x + 0.03 * s2, 0.16 * s2, z], 6);
    };
    /** The barrel, standing on the aim group's origin; returns the glowing charge at its mouth, which pulses. */
    const barrel = (p: THREE.Object3D, r: number, len: number, m: THREE.Material, rings: number[], charge = spore) => {
      tube(p, m, r * 0.92, r, len, [0, len / 2, 0], 14);
      for (const f of rings) torus(p, band, r + 0.01, 0.02, [0, len * f, 0]);
      tube(p, flat(0x0a0806), r * 0.8, r * 0.8, 0.01, [0, len + 0.002, 0], 14);
      return live(tube(p, charge, r * 0.5, r * 0.5, 0.01, [0, len - 0.04, 0], 12));
    };
    let aim: THREE.Group;
    let charge: THREE.Mesh;
    let dome: THREE.Mesh | undefined;
    let hung: THREE.Mesh | undefined;
    let mastered: THREE.Object3D | undefined;
    const clouds: THREE.Mesh[] = [];
    let body: Omit<TowerBody, 'update'>;
    if (stage === 0) {
      tube(root, tex('earth', 0xc08a60), 0.5, 0.55, 0.28, [0, 0.18, 0], 16);
      torus(root, std(0xa08050), 0.53, 0.012, [0, 0.2, 0]);
      aim = live(group(root, [0, 0.3, 0]));
      charge = barrel(group(aim, [0, 0, 0], [0.6, 0, 0]), 0.17, 0.6, iron, [0.2, 0.6]);
      for (const [x, z] of [[-0.75, 0.55], [0.72, 0.4], [0.55, 0.75]]) mush(root, x, z, 1);
      body = { height: 0.9, crew: [[-0.3, 0.2, 0.46, -0.6]], band: [0.12, 0.55], banners: [[0.3, 0.3, 0.48, 0.6]] };
    } else if (stage === 1) {
      tube(root, stone, 0.75, 0.8, 0.3, [0, 0.37, 0], 16);
      for (const y of [0.26, 0.45]) torus(root, band, 0.78 - y * 0.05, 0.02, [0, y, 0]);
      for (const sx of [-1, 1]) {
        sphere(root, std(0x3a8a40, { roughness: 0.5 }), 0.16, [sx * 0.62, 0.6, 0.3], 14, [1, 1.15, 1]);
        sphere(root, spore, 0.05, [sx * 0.62, 0.64, 0.44]);
      }
      cube(root, tex('wood', 0x8a6a4a), [0.25, 0.2, 0.06], [-0.3, 0.38, 0.77]);
      aim = live(group(root, [0, 0.48, 0]));
      charge = barrel(group(aim, [0, 0, 0], [0.55, 0, 0]), 0.27, 0.85, iron, [0.15, 0.5, 0.88]);
      body = { height: 1.4, crew: [[-0.35, 0.36, 0.76, -0.4], [0.35, 0.36, 0.76, 0.4]], band: [0.3, 0.78], banners: [[0.55, 0.45, 0.58, 0.8], [-0.55, 0.45, 0.58, -0.8]] };
    } else if (stage === 2) {
      tube(root, tex('bone', 0xe8e0c8), 0.75, 0.8, 0.3, [0, 0.37, 0], 18);
      aura(root, 0.5, 0.98, ROT, 0.12);
      aim = live(group(root, [0, 0.5, 0]));
      dome = live(lathe(aim, std(0x6a9a40, { emissive: 0x3a7a20, emissiveIntensity: 0.35, roughness: 0.6 }), [[0, 0], [0.72, 0], [0.74, 0.2], [0.62, 0.5], [0.38, 0.72], [0.16, 0.8], [0.12, 0.84], [0, 0.84]], [0, 0, 0], 22));
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4;
        const r = 0.3 + (i % 3) * 0.13;
        sphere(aim, spore, 0.02 + (i % 2) * 0.01, [Math.cos(a) * r, 0.76 - r * 0.62, Math.sin(a) * r], 6);
      }
      torus(aim, std(0xc0d890), 0.12, 0.025, [0, 0.84, 0]);
      charge = live(tube(aim, spore, 0.08, 0.08, 0.01, [0, 0.83, 0], 10));
      for (const [x, z, s2] of [[-0.85, 0.6, 1.4], [0.8, 0.7, 1.2], [-0.6, 0.85, 1], [0.85, 0.2, 1.5], [-0.85, -0.1, 1.1], [0.3, 0.85, 0.9], [-0.2, -0.85, 1.2]]) mush(root, x, z, s2, 0x4a7a30, ROT2);
      mastered = group(aim);
      for (const [x, z] of [[-0.4, 0.3], [0.35, 0.35], [0.05, 0.5]]) mush(group(mastered, [0, 0.88 - Math.hypot(x, z) * 0.6, 0]), x, z, 1.4, 0xf2c94c, ROT2);
      for (let k = 0; k < 3; k++) clouds.push(live(halo(root, 0x90c050, 0.9, [0, 1.5, 0], 0.1)));
      body = { height: 1.5, crew: [[-0.45, 0.36, 0.7, -0.55], [-0.15, 0.36, 0.79, -0.2], [0.15, 0.36, 0.79, 0.2], [0.45, 0.36, 0.7, 0.55]], band: [0.28, 0.79], banners: [[0.62, 0.45, 0.5, 0.9], [-0.62, 0.45, 0.5, -0.9]] };
    } else {
      const stoneB = tex('stone', 0xd0c4b4);
      tube(root, stoneB, 0.82, 0.86, 0.45, [0, 0.43, 0], 18);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        cube(root, stoneB, [0.17, 0.15, 0.15], [Math.cos(a) * 0.76, 0.72, Math.sin(a) * 0.76], [0, -a, 0]);
      }
      torus(root, band, 0.85, 0.025, [0, 0.4, 0]);
      aim = live(group(root, [0, 0.62, 0]));
      const tilt = group(aim, [0, 0, 0], [0.45, 0, 0]);
      charge = barrel(tilt, 0.38, 0.7, std(0x585e64, { metalness: 0.6, roughness: 0.45 }), [0.12, 0.85], glow(0xff8a30, 2));
      mastered = group(tilt);
      torus(mastered, GOLD(), 0.41, 0.03, [0, 0.5, 0]);
      const wood = tex('wood', 0x9a7050);
      rod(root, wood, [-0.7, 0.5, -0.5], [-0.7, 1.8, -0.5], 0.05);
      rod(root, wood, [-0.7, 1.75, -0.5], [0.2, 1.85, 0.1], 0.04);
      rod(root, std(0x4a4a54, { metalness: 0.7 }), [0.2, 1.85, 0.1], [0.2, 1.45, 0.1], 0.008);
      hung = live(rock(root, tex('stone', 0x8a8070), 0.17, [0.2, 1.3, 0.1], 3));
      for (const [x, z, r, y] of [[0.72, 0.62, 0.17, 0], [0.84, 0.36, 0.15, 0], [0.74, 0.44, 0.14, 0.22]]) rock(root, tex('stone', 0x8a8070), r, [x, r * 0.9 + y, z], x * 7);
      body = { height: 1.9, crew: [[-0.5, 0.4, 0.73, -0.6], [-0.18, 0.4, 0.84, -0.2], [0.18, 0.4, 0.84, 0.2], [0.5, 0.4, 0.73, 0.6]], band: [0.55, 0.86], banners: [[0.65, 0.65, 0.5, 0.9], [-0.65, 0.65, 0.5, -0.9]] };
    }
    // A mortar lobs at whatever comes, so it faces down the corridor rather than tracking.
    aim.rotation.y = 0.8;
    const rest = aim.position.y;
    return {
      ...body,
      mastered,
      update(t, _b, s) {
        const kick = recoil(s);
        aim.position.y = rest - kick * 0.06;
        charge.scale.setScalar(0.85 + Math.sin(t * 3) * 0.15);
        if (dome) dome.scale.set(1 + Math.sin(t * 1.5) * 0.02 + kick * 0.06, 1 - kick * 0.12, 1 + Math.sin(t * 1.5) * 0.02 + kick * 0.06);
        if (hung) hung.position.y = 1.3 + Math.sin(t * 1.5) * 0.03;
        clouds.forEach((c, k) => {
          const p = (t * 0.15 + k / 3) % 1;
          c.position.set(Math.sin(k * 2.1) * 0.3 * p, 1.4 + p * 0.9, Math.cos(k * 2.1) * 0.2 * p);
          c.scale.setScalar(0.6 + p);
        });
      },
    };
  });
}

export function sporePot(root: THREE.Group): BuildingModel {
  return mortar(root, 0);
}
export function heavyMortar(root: THREE.Group): BuildingModel {
  return mortar(root, 1);
}
export function plagueMortar(root: THREE.Group): BuildingModel {
  return mortar(root, 2);
}
export function boulderThrower(root: THREE.Group): BuildingModel {
  return mortar(root, 3);
}

// ---- Gloom Totem: stacked stone faces in a ring of slowing mist; Dread screams, Hush has its mouths sewn shut ----

const GLOOM = 0x7080ff;
const DREAD = 0xff4a6a;
const HUSH = 0xa0f0ff;

function totem(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? DREAD : stage === 3 ? HUSH : GLOOM;
  return tower(root, `totem${stage}`, 1, stage, accent, (root) => {
    const stone = tex('stone', 0xb8b4d8);
    const eyeColor = stage === 2 ? HEX : stage === 3 ? HUSH : 0x8090ff;
    const eyeM = glow(eyeColor, 2.5);
    const topEye = glow(stage === 2 ? DREAD : eyeColor, 3);
    const block = (p: THREE.Object3D, y: number, w: number, h: number, eye: THREE.Material, mood: 'frown' | 'scream' | 'sewn' = 'frown') => {
      cube(p, stone, [w, h, w], [0, y + h / 2, 0], [0, 0.05, 0]);
      for (const sx of [-1, 1]) {
        cube(p, flat(0x0a0808), [w * 0.2, h * 0.16, 0.01], [sx * w * 0.2, y + h * 0.62, w / 2 + 0.003]);
        sphere(p, eye, w * 0.05, [sx * w * 0.2, y + h * 0.62, w / 2 + 0.01], 8);
        cube(p, std(0x2a2830), [w * 0.25, h * 0.06, 0.03], [sx * w * 0.2, y + h * 0.8, w / 2 + 0.01], [0, 0, -sx * 0.3]);
      }
      if (mood === 'scream') {
        sphere(p, flat(0x1a0408), w * 0.16, [0, y + h * 0.25, w / 2], 10, [1, 1.3, 0.3]);
        sphere(p, topEye, w * 0.07, [0, y + h * 0.22, w / 2 + 0.02], 8);
      } else if (mood === 'sewn') {
        cube(p, flat(0x0a0606), [w * 0.4, 0.012, 0.01], [0, y + h * 0.28, w / 2 + 0.004]);
        for (let i = 0; i < 4; i++) cube(p, std(0xc8b898), [0.008, h * 0.12, 0.012], [-w * 0.15 + i * w * 0.1, y + h * 0.28, w / 2 + 0.006]);
      } else cube(p, flat(0x0a0606), [w * 0.4, h * 0.06, 0.01], [0, y + h * 0.26, w / 2 + 0.004]);
    };
    const rag = (p: THREE.Object3D, len: number) =>
      slab(p, std(0x2a2434, { side: THREE.DoubleSide }), [[-0.05, 0], [0.05, 0], [0.06, -len], [0.02, -len * 0.8], [0, -len], [-0.03, -len * 0.85], [-0.06, -len]], 0.01, [0, 0, 0]);
    const swings: THREE.Object3D[] = [];
    const mists: { ring: THREE.Mesh; speed: number }[] = [];
    let mastered: THREE.Object3D | undefined;
    let body: Omit<TowerBody, 'update'>;
    if (stage === 0) {
      block(root, 0.06, 0.4, 0.32, eyeM);
      const top = group(root, [0, 0.38, 0]);
      block(top, 0, 0.34, 0.3, eyeM);
      cone(top, std(0x2a2434), 0.24, 0.24, [0, 0.4, 0], 7);
      mists.push({ ring: aura(root, 0.22, 0.55, 0x6070c0, 0.2), speed: 0.5 });
      body = { height: 0.9, crew: [], band: [0.2, 0.3], banners: [[0, 0.62, 0.2, 0]] };
    } else if (stage === 1) {
      block(root, 0.2, 0.44, 0.34, eyeM);
      const top = group(root, [0, 0.5, 0]);
      block(top, 0.04, 0.38, 0.32, eyeM);
      block(top, 0.36, 0.32, 0.3, topEye);
      cube(top, tex('wood', 0x9a7a5a), [0.9, 0.06, 0.07], [0, 0.72, 0]);
      for (const [x, bone] of [[-0.4, false], [-0.28, true], [0.28, false], [0.4, true]] as [number, boolean][]) {
        const g = live(group(top, [x, 0.69, 0]));
        if (bone) {
          rod(g, std(0xa09080), [0, 0, 0], [0, -0.1, 0], 0.004);
          tube(g, tex('bone'), 0.015, 0.015, 0.1, [0, -0.15, 0], 6);
        } else rag(g, 0.22);
        swings.push(g);
      }
      mists.push({ ring: aura(root, 0.3, 0.9, 0x6070c0, 0.25), speed: 0.5 });
      body = { height: 1.5, crew: [], band: [0.45, 0.31], banners: [[0.3, 1.1, 0.06, 0.2], [-0.3, 1.1, 0.06, -0.2]] };
    } else if (stage === 2) {
      block(root, 0.2, 0.46, 0.36, eyeM);
      cube(root, stone, [0.4, 0.07, 0.4], [0, 0.59, 0]);
      const top = group(root, [0, 0.62, 0]);
      block(top, -0.06, 0.42, 0.34, eyeM);
      block(top, 0.28, 0.38, 0.32, eyeM);
      cube(top, tex('wood', 0x7a5a4a), [0.94, 0.08, 0.1], [0, 0.66, 0]);
      for (const sx of [-1, 1]) {
        const cloth = live(group(top, [sx * 0.36, 0.66, 0.02]));
        rag(cloth, 0.4).scale.x = 1.6;
        swings.push(cloth);
      }
      block(top, 0.7, 0.48, 0.42, topEye, 'scream');
      for (const sx of [-1, 1]) rod(top, std(0x5a4636), [sx * 0.16, 1.05, 0], [sx * 0.42, 1.4, -0.05], 0.05, 6, 0.012);
      mastered = group(top);
      torus(mastered, GOLD(), 0.2, 0.016, [0, 1.15, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        cone(mastered, GOLD(), 0.02, 0.09, [Math.cos(a) * 0.2, 1.2, Math.sin(a) * 0.2], 4);
      }
      mists.push({ ring: aura(root, 0.3, 1.0, 0x8060c0, 0.28), speed: 0.5 }, { ring: aura(root, 1.2, 1.5, HEX, 0.15), speed: -0.3 });
      body = { height: 1.95, crew: [], band: [0.45, 0.33], banners: [[0.32, 1.22, 0.08, 0.2], [-0.32, 1.22, 0.08, -0.2]] };
    } else {
      block(root, 0.2, 0.44, 0.36, eyeM, 'sewn');
      const top = group(root, [0, 0.55, 0]);
      block(top, 0.01, 0.38, 0.34, eyeM, 'sewn');
      lathe(top, std(0x40465e, { roughness: 0.9 }), [[0.26, 0], [0.24, 0.3], [0.16, 0.6], [0.05, 0.85], [0, 0.9]], [0, 0.35, 0], 12);
      sphere(top, flat(0x04060a), 0.11, [0, 0.72, 0.12], 10, [1, 0.9, 0.5]);
      for (const sx of [-1, 1]) cube(top, eyeM, [0.05, 0.012, 0.01], [sx * 0.04, 0.74, 0.17]);
      cube(top, tex('wood', 0x8a6a4a), [0.9, 0.05, 0.06], [0, 0.45, 0.05]);
      const bell = live(group(top, [0.36, 0.43, 0.05]));
      rod(bell, std(0x8a8070), [0, 0, 0], [0, -0.08, 0], 0.005);
      lathe(bell, std(0xc0a050, { metalness: 0.8, roughness: 0.3 }), [[0.02, 0], [0.04, -0.03], [0.05, -0.1], [0.08, -0.15], [0, -0.15]], [0, -0.08, 0], 12);
      torus(bell, std(0xd8d0c0), 0.055, 0.015, [0, -0.17, 0]);
      swings.push(bell);
      mastered = group(top);
      torus(mastered, GOLD(), 0.08, 0.012, [0, 1.25, 0]);
      sphere(mastered, glow(HUSH, 3), 0.03, [0, 1.3, 0]);
      // Runes of silence on the floor: a ten-sided ring, so its slow turn shows.
      mists.push({ ring: aura(root, 0.82, 0.88, HUSH, 0.4, 10), speed: 0.2 });
      body = { height: 1.85, crew: [], band: [0.45, 0.31], banners: [[-0.3, 0.95, 0.1, -0.2]] };
    }
    return {
      ...body,
      mastered,
      update(t) {
        mists.forEach(({ ring, speed }, k) => breathe(ring, t, speed, k));
        swings.forEach((g, k) => (g.rotation.z = Math.sin(t * 1.2 + k * 1.7) * 0.15));
      },
    };
  });
}

export function gloomPost(root: THREE.Group): BuildingModel {
  return totem(root, 0);
}
export function deepGloom(root: THREE.Group): BuildingModel {
  return totem(root, 1);
}
export function dreadTotem(root: THREE.Group): BuildingModel {
  return totem(root, 2);
}
export function hushTotem(root: THREE.Group): BuildingModel {
  return totem(root, 3);
}

// ---- Quake Drum: a hide drum beaten on every pulse; Quake sinks it in cracked granite under a stone hammer, Bone Burst cages it in ribs ----

function drumTower(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? 0xff8a30 : stage === 3 ? 0xff5a4a : 0xd8a060;
  return tower(root, `drum${stage}`, 1, stage, accent, (root) => {
    const hide = std(0xc8a878, { roughness: 0.95 });
    const ironM = std(0x2a2a30, { metalness: 0.7, roughness: 0.4 });
    const granite = tex('stone', 0xb8b8c8);
    const bone = tex('bone');
    /** Returns the hide head, so it can kick on each beat. */
    const drum = (p: THREE.Object3D, y0: number, r: number, h: number, shell: number) => {
      tube(p, tex('wood', shell), r * 0.94, r, h, [0, y0 + h / 2, 0], 16);
      for (const y of [y0 + 0.03, y0 + h - 0.03]) torus(p, ironM, r + 0.008, 0.018, [0, y, 0]);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        rod(p, hide, [Math.cos(a) * (r + 0.004), y0 + 0.05, Math.sin(a) * (r + 0.004)], [Math.cos(a + 0.3) * (r * 0.95), y0 + h - 0.05, Math.sin(a + 0.3) * (r * 0.95)], 0.006);
      }
      return live(tube(p, hide, r * 0.97, r * 0.97, 0.025, [0, y0 + h, 0], 16));
    };
    const mallets: { g: THREE.Object3D; sx: number }[] = [];
    let head: THREE.Mesh;
    let hammer: THREE.Object3D | undefined;
    let cracks: THREE.Object3D | undefined;
    let mastered: THREE.Object3D | undefined;
    let body: Omit<TowerBody, 'update'>;
    if (stage === 0) {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        rock(root, granite, 0.1, [Math.cos(a) * 0.32, 0.08, Math.sin(a) * 0.32], i + 4);
      }
      head = drum(root, 0.12, 0.28, 0.32, 0x9a7050);
      rod(root, tex('wood', 0x7a5a3a), [0.4, 0, 0.1], [0.4, 0.8, 0.1], 0.025);
      rod(root, tex('wood', 0x7a5a3a), [0.4, 0.8, 0.1], [0.05, 0.82, 0.1], 0.02);
      const m = live(group(root, [0.05, 0.82, 0.1]));
      rod(m, std(0xa08050), [0, 0, 0], [0, -0.28, 0], 0.006);
      sphere(m, hide, 0.06, [0, -0.3, 0]);
      mallets.push({ g: m, sx: 1 });
      body = { height: 0.85, crew: [[0.12, 0.2, 0.27, 0.4]], band: [0.24, 0.29], banners: [[0.4, 0.6, 0.12, 1.2]] };
    } else if (stage === 1) {
      tube(root, tex('stone', 0x9a8878), 0.42, 0.44, 0.12, [0, 0.27, 0], 14);
      head = drum(root, 0.33, 0.36, 0.5, 0x7a4a34);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        rod(root, std(0x5a4636), [Math.cos(a) * 0.34, 0.6, Math.sin(a) * 0.34], [Math.cos(a) * 0.46, 0.92, Math.sin(a) * 0.46], 0.04, 6, 0.01);
      }
      for (const sx of [-1, 1]) rod(root, tex('wood', 0x7a5a3a), [sx * 0.42, 0.2, 0], [sx * 0.42, 1.2, 0], 0.025);
      rod(root, tex('wood', 0x7a5a3a), [-0.44, 1.2, 0], [0.44, 1.2, 0], 0.025);
      for (const sx of [-1, 1]) {
        const m = live(group(root, [sx * 0.3, 1.2, 0]));
        rod(m, tex('wood', 0x8a6a4a), [0, 0, 0], [-sx * 0.12, -0.3, 0], 0.016);
        sphere(m, hide, 0.055, [-sx * 0.13, -0.33, 0]);
        mallets.push({ g: m, sx });
      }
      body = { height: 1.3, crew: [[0.15, 0.52, 0.34, 0.4], [-0.15, 0.52, 0.34, -0.4]], band: [0.4, 0.37], banners: [[0.42, 1.0, 0.04, 1.4], [-0.42, 1.0, 0.04, -1.4]] };
    } else if (stage === 2) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        rock(root, granite, 0.13 + (i % 2) * 0.04, [Math.cos(a) * 0.36, 0.14, Math.sin(a) * 0.36], i + 9);
      }
      cracks = live(group(root));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        cube(cracks, CRACKS[0](), [0.4, 0.012, 0.025], [Math.cos(a) * 0.28, 0.11, Math.sin(a) * 0.28], [0, -a, 0]);
      }
      head = drum(root, 0.16, 0.34, 0.4, 0x5a3424);
      for (const sx of [-1, 1]) cube(root, granite, [0.12, 1.3, 0.12], [sx * 0.43, 0.75, 0]);
      cube(root, granite, [1.0, 0.13, 0.17], [0, 1.36, 0]);
      mastered = group(root);
      for (let i = 0; i < 5; i++) cube(mastered, glow(0xffd060, 2), [0.03, 0.06, 0.005], [-0.3 + i * 0.15, 1.36, 0.09]);
      hammer = live(group(root, [0, 1.3, 0]));
      rod(hammer, std(0x4a4a54, { metalness: 0.7 }), [0, 0, 0], [0, -0.4, 0], 0.01);
      cube(hammer, granite, [0.3, 0.2, 0.24], [0, -0.5, 0]);
      body = { height: 1.5, crew: [[0.15, 0.35, 0.33, 0.4], [-0.15, 0.35, 0.33, -0.4], [0.43, 0.9, 0.07, 0], [-0.43, 0.9, 0.07, 0]], band: [0.25, 0.35], banners: [[0.43, 1.1, 0.08, 0], [-0.43, 1.1, 0.08, 0]] };
    } else {
      tube(root, tex('stone', 0x9a8878), 0.42, 0.44, 0.12, [0, 0.27, 0], 14);
      head = drum(root, 0.33, 0.36, 0.5, 0x6a3a28);
      mastered = group(root);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const [cx, cz] = [Math.cos(a), Math.sin(a)];
        rod(root, bone, [cx * 0.42, 0.28, cz * 0.42], [cx * 0.46, 0.6, cz * 0.46], 0.025);
        rod(root, bone, [cx * 0.46, 0.6, cz * 0.46], [cx * 0.38, 1.05, cz * 0.38], 0.022);
        rod(root, bone, [cx * 0.38, 1.05, cz * 0.38], [cx * 0.12, 1.32, cz * 0.12], 0.018);
        sphere(mastered, GOLD(), 0.025, [cx * 0.12, 1.32, cz * 0.12]);
      }
      const sk = group(root, [0, 0.55, 0.38]);
      sphere(sk, bone, 0.1, [0, 0, 0], 12, [1, 0.95, 1]);
      for (const sx of [-1, 1]) sphere(sk, glow(0xff5a4a, 3), 0.022, [sx * 0.035, 0, 0.085], 6);
      for (const sx of [-1, 1]) {
        const m = live(group(root, [sx * 0.34, 1.1, 0.05]));
        rod(m, bone, [0, 0, 0], [-sx * 0.16, -0.32, 0], 0.022);
        sphere(m, bone, 0.04, [-sx * 0.17, -0.34, 0]);
        sphere(m, bone, 0.035, [0, 0, 0]);
        mallets.push({ g: m, sx });
      }
      body = { height: 1.4, crew: [[0.2, 0.5, 0.31, 0.55], [-0.2, 0.5, 0.31, -0.55], [0.32, 0.68, 0.17, 1.1], [-0.32, 0.68, 0.17, -1.1]], band: [0.4, 0.37], banners: [[0.44, 0.95, 0.12, 1.3], [-0.44, 0.95, 0.12, -1.3]] };
    }
    const headY = head.position.y;
    const hammerY = hammer?.position.y ?? 0;
    const glows = CRACKS.map((m) => m());
    return {
      ...body,
      mastered,
      update(t, _b, s) {
        // Every pulse restarts the cooldown: the head kicks down, the mallets swing through, the cracks flare.
        const k = Math.max(0, 1 - s.since / 0.3);
        head.position.y = headY - 0.04 * k;
        mallets.forEach(({ g, sx }, i) => (g.rotation.z = s.since < 3 ? sx * -0.6 * k : Math.sin(t * 1.5 + i) * 0.1));
        if (hammer) hammer.position.y = hammerY + 0.18 * Math.min(1, s.windup);
        if (cracks) for (const m of cracks.children) (m as THREE.Mesh).material = ramp(glows, k + 0.01);
      },
    };
  });
}

const CRACKS = [() => glow(0xff8a30, 1.6), () => glow(0xffa040, 4)];

export function drumPost(root: THREE.Group): BuildingModel {
  return drumTower(root, 0);
}
export function warDrum(root: THREE.Group): BuildingModel {
  return drumTower(root, 1);
}
export function quakeDrum(root: THREE.Group): BuildingModel {
  return drumTower(root, 2);
}
export function boneBurstDrum(root: THREE.Group): BuildingModel {
  return drumTower(root, 3);
}

// ---- Geyser, Magma Cannon, Wyrm Flue, Prism ----

/** The stone plinth of level 2 and up is 0.22 tall, the timber pallet of level 1 barely 0.05: bodies stand on top. */
const lift = (stage: number) => (stage === 0 ? 0.05 : 0.22);
const raised = (slots: Slot[], dy: number): Slot[] => slots.map(([x, y, z, a]) => [x, y + dy, z, a]);
/** Windows around a round body of radius r at height y, facing out. */
const around = (angles: number[], r: number, y: number): Slot[] => angles.map((a) => [Math.sin(a) * r, y, Math.cos(a) * r, a]);
const iron = (c = 0x4a4a54) => std(c, { metalness: 0.4, roughness: 0.5 });
const brass = () => std(0xc89a48, { metalness: 0.45, roughness: 0.4 });

/** The study's frame fields, with every height lifted onto the plinth. */
function frame(stage: number, height: number, windows: Slot[], band: [number, number], bannerY: number, r: number): Omit<TowerBody, 'update' | 'mastered'> {
  const dy = lift(stage);
  return { height: height + dy, crew: raised(windows, dy), band: [band[0] + dy, band[1] + 0.01], banners: [[r * 0.7, bannerY + dy, r * 0.75, 0.6], [-r * 0.7, bannerY + dy, r * 0.75, -0.6]] };
}

// ---- Geyser: a spring under pressure, then a boiler of whistles or a nautilus whirlpool ----

const WATER = 0x9ad8ff;

function geyser(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? 0xff6040 : stage === 3 ? 0x3ed0e0 : 0x2f7fd8;
  return tower(root, `geyser${stage}`, 1, stage, accent, (root) => {
    const body = group(root, [0, lift(stage), 0]);
    const pool = tube(body, std(0x1a4a6a, { roughness: 0.08, metalness: 0.3, emissive: 0x0a2a40, emissiveIntensity: 0.6 }), 0.46, 0.46, 0.01, [0, 0.005, 0], 24);
    pool.userData.effect = true;
    const ripple = basicRipple();
    const ripples = [0, 1].map(() => live(torus(body, ripple, 0.2, 0.008, [0, 0.02, 0])));
    for (const r of ripples) r.userData.effect = true;
    const stone = tex('stone', 0x9a9aa0);
    const wood = tex('wood');
    const water = basicWater();
    let mastered: THREE.Object3D | undefined;
    let f: Omit<TowerBody, 'update' | 'mastered'>;
    let tick: (t: number, windup: number, kick: number) => void;
    if (stage === 0) {
      tube(body, stone, 0.28, 0.32, 0.2, [0, 0.1, 0], 9);
      tube(body, std(0x2f7fd8, { roughness: 0.1, emissive: 0x0a3a6a, emissiveIntensity: 0.5 }), 0.22, 0.22, 0.01, [0, 0.2, 0], 16);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        rod(body, wood, [Math.sin(a) * 0.4, 0, Math.cos(a) * 0.4], [Math.sin(a) * 0.2, 0.62, Math.cos(a) * 0.2], 0.022);
        cone(body, wood, 0.022, 0.05, [Math.sin(a) * 0.2, 0.65, Math.cos(a) * 0.2], 5);
      }
      torus(body, std(0xa08050), 0.3, 0.012, [0, 0.32, 0]);
      const top = group(body, [0, 0.2, 0]);
      tube(top, wood, 0.08, 0.14, 0.42, [0, 0.21, 0], 10);
      for (const y of [0.08, 0.22, 0.36]) torus(top, std(0xa08050), 0.14 - y * 0.15, 0.012, [0, y, 0]);
      const lid = live(group(top, [0, 0.44, 0]));
      tube(lid, wood, 0.11, 0.11, 0.03, [0, 0, 0], 12);
      rock(lid, std(0x5a5450), 0.06, [0.01, 0.05, 0], 2);
      const bucket = live(group(body, [0.3, 0.32, 0.2]));
      tube(bucket, wood, 0.05, 0.04, 0.07, [0, 0, 0], 8);
      rod(bucket, std(0xa08050), [0, 0.03, 0], [-0.04, 0.3, -0.1], 0.004);
      const column = spout(top, water, 0.06, 0.47, 0.15);
      // The lid jumps as pressure builds towards the next blast.
      tick = (t, windup) => {
        lid.position.y = 0.44 + (windup > 0.75 ? 0.05 * Math.abs(Math.sin(t * 22)) * (windup - 0.75) * 4 : 0);
        bucket.rotation.z = 0.1 * Math.sin(t * 1.3);
        column(t);
      };
      f = frame(stage, 0.8, [[Math.sin(0.5) * 0.3, 0.1, Math.cos(0.5) * 0.3, 0.5]], [0.42, 0.12], 0.45, 0.36);
    } else if (stage === 1) {
      tube(body, stone, 0.42, 0.45, 0.24, [0, 0.12, 0], 12);
      torus(body, iron(), 0.425, 0.014, [0, 0.22, 0]);
      tube(body, stone, 0.22, 0.29, 0.75, [0, 0.615, 0], 12);
      for (const [y, r] of [[0.42, 0.275], [0.85, 0.235]]) torus(body, iron(), r, 0.018, [0, y, 0]);
      const garg = group(body, [0, 0.62, 0.25]);
      sphere(garg, std(0x4a5a58), 0.11, [0, 0, 0], 12, [1.2, 0.9, 0.8]);
      for (const x of [-1, 1]) sphere(garg, glow(0x7af0ff, 2.5), 0.022, [x * 0.055, 0.04, 0.075], 8);
      cube(garg, std(0x0a1214), [0.12, 0.02, 0.04], [0, -0.03, 0.08]);
      for (const x of [-1, 1]) rod(body, brass(), [x * 0.46, 0.02, 0.35], [x * 0.38, 0.18, 0.18], 0.035);
      const needle = gauge(body, [0.2, 0.9, 0.16], 0x8a1010);
      const top = group(body, [0, 0.99, 0]);
      lathe(top, brass(), [[0.13, 0], [0.15, 0.06], [0.2, 0.18], [0.23, 0.24], [0.2, 0.25]], [0, 0, 0], 18);
      tube(top, std(0x0a1a24), 0.19, 0.19, 0.01, [0, 0.24, 0], 16);
      const column = spout(top, water, 0.12, 0.25, 0.45);
      tick = (t, windup) => {
        needle.rotation.z = -0.6 + 1.2 * windup;
        column(t);
      };
      f = frame(stage, 1.25, around([-0.8, 0.8], 0.26, 0.6), [0.72, 0.255], 0.75, 0.46);
    } else if (stage === 2) {
      tube(body, stone, 0.44, 0.47, 0.22, [0, 0.11, 0], 12);
      cube(body, glow(0xff6a20, 2.5), [0.2, 0.12, 0.02], [0, 0.09, 0.455]);
      cube(body, iron(0x1a1a20), [0.26, 0.03, 0.03], [0, 0.17, 0.46]);
      for (const x of [-0.06, 0, 0.06]) cube(body, iron(0x1a1a20), [0.012, 0.13, 0.03], [x, 0.09, 0.465]);
      lathe(body, iron(0x6a6a76), [[0.3, 0], [0.37, 0.1], [0.4, 0.3], [0.38, 0.5], [0.3, 0.6], [0.2, 0.64]], [0, 0.22, 0], 18);
      for (const [y, r] of [[0.3, 0.385], [0.68, 0.37]]) torus(body, iron(0x1a1a20), r, 0.018, [0, y, 0]);
      const needle = gauge(body, [0.22, 0.6, 0.31], 0x1a1010);
      rod(body, iron(), [0.36, 0.5, 0], [0.44, 0.58, 0], 0.012);
      sphere(body, iron(0x2a2a30), 0.04, [0.45, 0.58, 0]);
      const top = group(body, [0, 0.84, 0]);
      const pipes: [number, number, number, number][] = [[0, 0.08, 0.08, 1.05], [-0.15, -0.08, 0.065, 0.8], [0.15, -0.06, 0.06, 0.7]];
      for (const [x, z, r, h] of pipes) {
        tube(top, iron(0x5a5a66), r, r, h, [x, h / 2, z], 12);
        torus(top, brass(), r + 0.008, 0.01, [x, h * 0.75, z]);
        cube(top, std(0x050303), [r, 0.03, 0.01], [x, h * 0.6, z + r]);
        torus(top, glow(0xff6040, 2.2), r, 0.01, [x, h, z]);
      }
      mastered = group(top);
      lathe(mastered, GOLD(), [[0.06, 0], [0.1, 0.08], [0.16, 0.16], [0.15, 0.17]], [0, 1.05, 0.08], 16);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        cone(mastered, GOLD(), 0.012, 0.07, [Math.cos(a) * 0.14, 1.25, 0.08 + Math.sin(a) * 0.14], 5);
      }
      const steam = pipes.map(([x, z, , h]) => live(halo(top, 0xf0f4ff, 0.4, [x, h + 0.1, z], 0.2)));
      tick = (t, windup, kick) => {
        needle.rotation.z = -0.8 + 1.4 * windup;
        steam.forEach((s, k) => {
          const p = (t * 0.5 + k * 0.33) % 1;
          s.position.y = pipes[k][3] + 0.1 + p * 0.6;
          s.scale.setScalar(0.6 + p * 0.8 + kick);
        });
      };
      f = frame(stage, 1.9, around([-0.9, -0.3, 0.3, 0.9], 0.4, 0.55), [0.22, 0.47], 0.95, 0.47);
    } else {
      // Scaled in so the shell's lip and the curling tentacles stay on the footprint.
      const shellGroup = group(body);
      shellGroup.scale.set(0.9, 1, 0.9);
      tube(shellGroup, stone, 0.46, 0.49, 0.2, [0, 0.1, 0], 12);
      const shell = std(0x4a6a70, { roughness: 0.6 });
      tube(shellGroup, shell, 0.2, 0.36, 0.6, [0, 0.5, 0], 14);
      for (let i = 0; i < 22; i++) {
        const u = i / 21;
        const a = u * Math.PI * 5;
        const r = 0.36 - u * 0.16;
        sphere(shellGroup, std(0x6a8a90), 0.04 - u * 0.012, [Math.cos(a) * r, 0.22 + u * 0.56, Math.sin(a) * r], 8);
      }
      for (let i = 0; i < 6; i++) sphere(shellGroup, std(0xc8b8a0), 0.02, [Math.cos(i * 2.3) * 0.33, 0.3 + (i % 3) * 0.1, Math.sin(i * 2.3) * 0.33], 6);
      const top = group(shellGroup, [0, 0.8, 0]);
      lathe(top, shell, [[0.18, 0], [0.3, 0.06], [0.44, 0.15], [0.52, 0.25], [0.5, 0.28], [0.46, 0.26]], [0, 0, 0], 20);
      tube(top, std(0x1a5a8a, { roughness: 0.05, emissive: 0x0a3a5a, emissiveIntensity: 0.8 }), 0.46, 0.46, 0.01, [0, 0.22, 0], 24);
      const vortex = live(group(top, [0, 0.23, 0]));
      for (let i = 0; i < 4; i++) torus(vortex, ripple, 0.4 - i * 0.09, 0.01, [0, -i * 0.025, 0]);
      for (let i = 0; i < 5; i++) {
        const arm = group(vortex, [0, 0.005, 0], [0, (i / 5) * Math.PI * 2, 0]);
        cube(arm, flatAdd(0x3ed0e0), [0.3, 0.006, 0.02], [0.2, 0, 0], [0, 0.4, 0]);
      }
      tube(vortex, std(0x02080c), 0.05, 0.02, 0.06, [0, -0.02, 0], 10);
      for (const c of vortex.children) c.userData.effect = true;
      const tentacles = [0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2 + 0.5;
        const tg = live(group(top, [Math.cos(a) * 0.4, 0.24, Math.sin(a) * 0.4], [0, -a, 0]));
        tg.scale.setScalar(0.6);
        let p: V3 = [0, 0, 0];
        for (let j = 0; j < 5; j++) {
          const q = [0.08 + j * 0.03 * Math.cos(j * 0.9), 0.1 + j * 0.05 - j * j * 0.012];
          const n: V3 = [p[0] + q[0] * (j < 3 ? 1 : -0.6), p[1] + q[1], 0];
          rod(tg, shell, p, n, 0.045 - j * 0.008);
          p = n;
        }
        sphere(tg, glow(0x3ed0e0, 2.5), 0.025, p, 8);
        return tg;
      });
      mastered = group(top);
      torus(mastered, GOLD(), 0.51, 0.02, [0, 0.27, 0]);
      const crest = live(group(mastered, [0, 0.65, 0]));
      for (let i = 0; i < 5; i++) torus(crest, GOLD(), 0.16 - i * 0.028, 0.02, [i * 0.012, -i * 0.01, 0], [0, 0, 0], Math.PI * 1.6);
      sphere(crest, glow(0x7af0c0, 3), 0.03, [0, 0, 0.03], 8);
      tick = (t, _windup, kick) => {
        vortex.rotation.y = -t * (3 + kick * 4);
        tentacles.forEach((tg, i) => (tg.rotation.z = 0.12 * Math.sin(t * 1.2 + i)));
        crest.position.y = 0.65 + 0.04 * Math.sin(t * 2);
        crest.rotation.y = 0.3 * Math.sin(t * 0.7);
      };
      f = frame(stage, 1.35, around([-0.9, -0.3, 0.3, 0.9], 0.28, 0.45), [0.3, 0.3], 0.75, 0.45);
    }
    return {
      ...f,
      mastered,
      update(t, _b, s) {
        ripples.forEach((r, i) => r.scale.setScalar(1 + ((t * 0.35 + i * 0.5) % 1) * 1.1));
        tick(t, s.windup, recoil(s));
      },
    };
  });
}

const basicRipple = () => flatAdd(WATER, 0.5);
const basicWater = () => flatAdd(WATER, 0.55, THREE.DoubleSide);

/** Unlit additive glow for water, ripples and vortex arms. */
function flatAdd(color: number, opacity = 0.7, side: THREE.Side = THREE.FrontSide): THREE.Material {
  return basic({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side });
}

/** A brass pressure gauge; returns the needle, which a tower turns with its wind-up. */
function gauge(p: THREE.Object3D, pos: V3, needleColor: number): THREE.Mesh {
  const g = group(p, pos, [0, pos[0] > 0 ? 0.9 : -0.9, 0]);
  tube(g, brass(), 0.06, 0.06, 0.02, [0, 0, 0], 14, [Math.PI / 2, 0, 0]);
  tube(g, std(0xe8dcc0), 0.05, 0.05, 0.022, [0, 0, 0.002], 14, [Math.PI / 2, 0, 0]);
  return live(cube(g, std(needleColor), [0.006, 0.04, 0.004], [0, 0.015, 0.015]));
}

/** The idle water column bobbing out of the nozzle, as today's geyser has it. */
function spout(top: THREE.Object3D, water: THREE.Material, r: number, y0: number, range: number): (t: number) => void {
  const column = live(tube(top, water, 0.03, r, 1, [0, y0, 0], 10));
  column.userData.effect = true;
  return (t) => {
    const h = 0.12 + Math.abs(Math.sin(t * 1.3)) * range;
    column.scale.y = h;
    column.position.y = y0 + h / 2;
  };
}

export function spring(root: THREE.Group): BuildingModel {
  return geyser(root, 0);
}
export function greatGeyser(root: THREE.Group): BuildingModel {
  return geyser(root, 1);
}
export function steamVent(root: THREE.Group): BuildingModel {
  return geyser(root, 2);
}
export function whirlpool(root: THREE.Group): BuildingModel {
  return geyser(root, 3);
}

// ---- Magma Cannon: a clay kiln, a twin-barrelled cannon, then a volcano or a tilting crucible ----

function magma(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? 0xffb030 : stage === 3 ? 0xc0281a : 0xff7a1a;
  return tower(root, `magma${stage}`, 2, stage, accent, (root) => {
    const body = group(root, [0, lift(stage), 0]);
    const lava = tube(body, glow(0xd04a0c, 0.9), 0.85, 0.88, 0.02, [0, 0.01, 0], 32);
    lava.userData.effect = true;
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + 0.3;
      const d = 0.6 + (i % 3) * 0.1;
      rock(body, std(0x2a1a14), 0.13 + (i % 2) * 0.05, [Math.cos(a) * d, 0.02, Math.sin(a) * d], i + 2).scale.y = 0.25;
    }
    const stone = tex('stone', 0x9a8a80);
    const wood = tex('wood');
    /** A banded barrel, yawed and pitched; returns the part that slides back on recoil. */
    const barrel = (parent: THREE.Object3D, len: number, r: number, pos: V3, pitch: number, yaw: number) => {
      const inner = group(group(parent, pos, [0, yaw, 0]), [0, 0, 0], [pitch, 0, 0]);
      const slide = live(group(inner));
      tube(slide, iron(0x4a4a54), r, r * 1.15, len, [0, len / 2, 0], 14);
      for (const y of [0.2, 0.55, 0.9]) torus(slide, iron(0x2a2a30), r * 1.12, 0.02, [0, len * y, 0]);
      torus(slide, iron(0x3a3a42), r * 1.05, 0.035, [0, len, 0]);
      tube(slide, glow(0xffa030, 1.3), r * 0.75, r * 0.75, 0.01, [0, len + 0.01, 0], 12);
      return slide;
    };
    let mastered: THREE.Object3D | undefined;
    let f: Omit<TowerBody, 'update' | 'mastered'>;
    let tick: (t: number, kick: number) => void;
    if (stage === 0) {
      lathe(body, tex('earth', 0xc08060), [[0.62, 0], [0.6, 0.15], [0.5, 0.35], [0.3, 0.5], [0.05, 0.56]], [0, 0, 0], 16);
      cube(body, glow(0xff7a20, 2.4), [0.24, 0.14, 0.02], [0, 0.08, 0.6]);
      for (const [a, b] of [[[-0.85, 0, -0.3], [-0.55, 1.1, -0.3]], [[-0.25, 0, -0.3], [-0.55, 1.1, -0.3]], [[-0.55, 1.1, -0.3], [0.45, 1.35, 0.3]]] as [V3, V3][]) rod(body, wood, a, b, 0.035);
      const ladle = live(group(body, [0.45, 0.9, 0.3]));
      rod(ladle, std(0xa08050), [0, 0.45, 0], [0, 0, 0], 0.006);
      lathe(ladle, iron(), [[0.01, -0.08], [0.1, -0.05], [0.12, 0.02]], [0, -0.02, 0], 12);
      tube(ladle, glow(0xffb030, 2.5), 0.1, 0.1, 0.01, [0, 0, 0], 12);
      const slide = barrel(body, 0.5, 0.14, [0.05, 0.48, 0.05], 0.75, 0.6);
      tick = (t, kick) => {
        ladle.rotation.z = 0.15 * Math.sin(t * 1.5);
        slide.position.y = -kick * 0.08;
      };
      f = frame(stage, 1.1, [[Math.sin(0.9) * 0.5, 0.2, Math.cos(0.9) * 0.5, 0.9]], [0.3, 0.62], 0.6, 0.66);
    } else if (stage === 1) {
      tube(body, stone, 0.78, 0.84, 0.42, [0, 0.21, 0], 8);
      for (const y of [0.1, 0.38]) torus(body, iron(), 0.8, 0.02, [0, y, 0]);
      for (const s of [-1, 1]) rod(body, glow(0xff7a1a, 2), [s * 0.9, 0.02, 0.4], [s * 0.7, 0.2, 0.35], 0.06);
      tube(body, iron(0x3a3a42), 0.46, 0.52, 0.3, [0, 0.57, 0], 14);
      cube(body, iron(0x3a3a42), [0.25, 0.22, 0.25], [-0.55, 0.53, -0.35]);
      const skull = group(body, [0, 0.72, 0.42]);
      sphere(skull, tex('bone'), 0.12, [0, 0, 0], 12, [1, 0.9, 0.9]);
      for (const s of [-1, 1]) {
        sphere(skull, glow(0xff7a1a, 2.6), 0.03, [s * 0.045, 0.02, 0.09], 8);
        cone(skull, tex('bone'), 0.035, 0.2, [s * 0.15, 0.1, -0.02], 6, [0, 0, -s * 1.1]);
      }
      const top = group(body, [0, 0.72, -0.05]);
      const slides = [barrel(top, 0.85, 0.15, [-0.2, 0, 0], 0.75, 0.6), barrel(top, 0.85, 0.15, [0.2, 0, -0.1], 0.75, 0.6)];
      // The two barrels fire in turn.
      let shot = 0;
      let was = 0;
      tick = (_t, kick) => {
        if (kick > was + 0.5) shot = 1 - shot;
        was = kick;
        slides.forEach((s, k) => (s.position.y = k === shot ? -kick * 0.1 : 0));
      };
      f = frame(stage, 1.5, around([-0.7, 0.7], 0.52, 0.55), [0.28, 0.8], 0.42, 0.84);
    } else if (stage === 2) {
      lathe(body, tex('stone', 0x5a4a48), [[0.95, 0], [0.9, 0.2], [0.7, 0.55], [0.52, 1.0], [0.38, 1.45], [0.32, 1.55], [0.26, 1.5]], [0, 0, 0], 11);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.4;
        const pts = [[0.3, 1.5], [0.48, 1.05], [0.7, 0.55], [0.9, 0.1]];
        for (let j = 0; j < 3; j++) {
          const [r1, y1] = pts[j];
          const [r2, y2] = pts[j + 1];
          const w = 0.08 * Math.sin(j + i);
          rod(body, glow(0xff8a20, 2.4), [Math.cos(a + w) * (r1 + 0.02), y1, Math.sin(a + w) * (r1 + 0.02)], [Math.cos(a - w) * (r2 + 0.02), y2, Math.sin(a - w) * (r2 + 0.02)], 0.022);
        }
      }
      const top = group(body, [0, 1.5, 0]);
      const crater = live(tube(top, glow(0xffa030, 1.6), 0.24, 0.24, 0.02, [0, 0, 0], 16));
      // Obsidian spikes ring the crater; mastery adds four more between them, all tipped with gold.
      mastered = group(top);
      torus(mastered, GOLD(), 0.62, 0.025, [0, -0.78, 0]);
      const obsidian = std(0x14101a, { roughness: 0.15, metalness: 0.3 });
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        cone(i % 2 ? mastered : top, obsidian, 0.06, 0.32 + (i % 3) * 0.08, [Math.cos(a) * 0.33, 0.12, Math.sin(a) * 0.33], 5, [Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35]);
        cone(mastered, GOLD(), 0.025, 0.08, [Math.cos(a) * 0.38, 0.3 + (i % 3) * 0.06, Math.sin(a) * 0.38], 5);
      }
      const smoke = [0, 1, 2].map(() => live(halo(top, 0x2a2424, 1.0, [0, 0.3, 0], 0.5)));
      for (const s of smoke) s.material = smokeMaterial();
      tick = (t, kick) => {
        crater.scale.setScalar(1 + kick * 0.3);
        smoke.forEach((s, k) => {
          const p = (t * 0.2 + k / 3) % 1;
          s.position.set(Math.sin(k * 2) * 0.2 * p, 0.3 + p * 1.0, -0.15 * p);
          s.scale.setScalar(0.6 + p * 0.8);
        });
      };
      f = frame(stage, 1.7, around([-0.6, -0.2, 0.2, 0.6], 0.86, 0.25), [0.4, 0.82], 0.75, 0.95);
    } else {
      tube(body, stone, 0.74, 0.8, 0.36, [0, 0.18, 0], 12);
      torus(body, iron(), 0.78, 0.02, [0, 0.12, 0]);
      for (const s of [-1, 1]) {
        cube(body, iron(0x3a3a42), [0.12, 1.2, 0.16], [s * 0.6, 0.9, 0], [0, 0, s * 0.08]);
        sphere(body, GOLD(), 0.07, [s * 0.56, 1.52, 0], 10);
      }
      const cru = live(group(body, [0, 1.4, 0]));
      lathe(cru, iron(0x4a4a54), [[0.02, -0.35], [0.3, -0.3], [0.44, -0.1], [0.5, 0.18], [0.52, 0.22]], [0, 0, 0], 20);
      torus(cru, iron(0x2a2a30), 0.51, 0.03, [0, 0.2, 0]);
      tube(cru, glow(0xff8a20, 1.1), 0.47, 0.47, 0.01, [0, 0.17, 0], 20);
      cube(cru, iron(0x3a3a42), [0.14, 0.06, 0.42], [0, 0.18, 0.6], [-0.2, 0, 0]);
      cube(cru, glow(0xffb030, 2.4), [0.08, 0.01, 0.36], [0, 0.215, 0.6], [-0.2, 0, 0]);
      mastered = group(cru);
      torus(mastered, GOLD(), 0.515, 0.032, [0, 0.2, 0]);
      const face = group(mastered, [0, 0, 0.5]);
      sphere(face, GOLD(), 0.13, [0, 0, 0], 12, [1.2, 0.9, 0.5]);
      for (const s of [-1, 1]) {
        cone(face, GOLD(), 0.04, 0.24, [s * 0.15, 0.14, -0.03], 6, [0, 0, -s * 0.8]);
        sphere(face, glow(0x7af0c0, 3), 0.025, [s * 0.05, 0.02, 0.06], 8);
      }
      // It tips its crucible forward to pour each load.
      tick = (t, kick) => (cru.rotation.x = 0.45 * kick + 0.03 * Math.sin(t * 1.2));
      f = frame(stage, 1.8, around([-0.9, -0.3, 0.3, 0.9], 0.76, 0.2), [0.26, 0.76], 0.6, 0.8);
    }
    return { ...f, mastered, update: (t, _b, s) => tick(t, recoil(s)) };
  });
}

/** Dark, not additive: smoke dims what is behind it. */
const smokeMaterial = () => basic({ color: 0x2a2424, transparent: true, opacity: 0.45, depthWrite: false });

export function lavaKiln(root: THREE.Group): BuildingModel {
  return magma(root, 0);
}
export function magmaBattery(root: THREE.Group): BuildingModel {
  return magma(root, 1);
}
export function eruption(root: THREE.Group): BuildingModel {
  return magma(root, 2);
}
export function flameJet(root: THREE.Group): BuildingModel {
  return magma(root, 3);
}

// ---- Wyrm Flue: a wyrm's head on a swivel over a chimney; the neck grows into iron plates or a rotting gut-sac ----

function flue(root: THREE.Group, stage: number): BuildingModel {
  const rot = stage === 3;
  const breath = rot ? 0xa0e050 : 0xffb030;
  return tower(root, `flue${stage}`, 1, stage, rot ? 0x7ac030 : stage === 2 ? 0xfff0a0 : 0xff7a1a, (root) => {
    const body = group(root, [0, lift(stage), 0]);
    const stone = tex('stone', 0x9a8a80);
    const wood = tex('wood');
    const bellows = live(group(body, [-0.2, 0.12, 0.25]));
    slab(bellows, std(0x6a4028), [[0, -0.07], [-0.22, -0.12], [-0.22, 0.12], [0, 0.07]], 0.16, [0, 0, 0]);
    rod(bellows, wood, [-0.22, 0.12, 0], [-0.28, 0.26, 0], 0.012);
    let headY: number;
    let mastered: THREE.Object3D | undefined;
    let f: Omit<TowerBody, 'update' | 'mastered'>;
    const pulse: THREE.Object3D[] = [];
    if (stage === 0) {
      for (let i = 0; i < 5; i++) rock(body, stone, 0.25 - i * 0.03, [0, 0.12 + i * 0.2, 0], i + 4).scale.y = 0.7;
      for (const s of [-1, 1]) rod(body, wood, [s * 0.38, 0, 0.2], [s * 0.15, 1.05, 0.05], 0.025);
      rod(body, wood, [-0.32, 0.4, 0.17], [0.32, 0.4, 0.17], 0.02);
      headY = 1.1;
      f = frame(stage, 1.3, [[Math.sin(0.4) * 0.22, 0.72, Math.cos(0.4) * 0.22, 0.4]], [0.5, 0.24], 0.7, 0.38);
    } else if (stage === 1) {
      tube(body, stone, 0.36, 0.4, 0.2, [0, 0.1, 0], 10);
      tube(body, stone, 0.2, 0.3, 1.05, [0, 0.72, 0], 10);
      for (const [y, r] of [[0.45, 0.28], [0.95, 0.235]]) torus(body, iron(), r, 0.018, [0, y, 0]);
      for (const y of [0.6, 1.0]) cube(body, glow(0xff7a1a, 2), [0.03, 0.09, 0.01], [0, y, 0.27 - (y - 0.6) * 0.1]);
      torus(body, iron(), 0.22, 0.03, [0, 1.26, 0]);
      headY = 1.3;
      f = frame(stage, 1.55, around([-0.6, 0.6], 0.27, 0.65), [1.05, 0.24], 0.8, 0.4);
    } else if (stage === 2) {
      tube(body, stone, 0.4, 0.44, 0.22, [0, 0.11, 0], 12);
      torus(body, iron(), 0.43, 0.02, [0, 0.16, 0]);
      const plate = std(0x6a3a28, { roughness: 0.55, metalness: 0.3 });
      const pts: V3[] = [[0, 0.22, 0], [0.06, 0.5, -0.02], [0.1, 0.8, 0.02], [0.04, 1.08, 0.04], [-0.06, 1.34, 0.02], [-0.02, 1.58, 0]];
      mastered = group(body);
      torus(mastered, GOLD(), 0.435, 0.022, [0, 0.16, 0]);
      pts.forEach(([x, y, z], i) => {
        const r = 0.28 - i * 0.025;
        tube(body, plate, r, r * 1.05, 0.24, [x, y + 0.1, z], 12);
        cube(body, glow(0xffd040, 2.2), [r * 0.9, 0.015, 0.01], [x, y + 0.03, z + r]);
        cone(body, std(0xd8c8a0), 0.04, 0.16, [x, y + 0.14, z - r], 5, [-0.7, 0, 0]);
        cone(mastered!, GOLD(), 0.045, 0.17, [x, y + 0.14, z - r - 0.005], 5, [-0.7, 0, 0]);
      });
      headY = 1.78;
      const windows = [0.5, 0.2, -0.2, 0.4].map((a, i): Slot => {
        const [x, y, z] = pts[i + 1];
        const r = 0.28 - (i + 1) * 0.025;
        return [x + Math.sin(a) * r, y + 0.12, z + Math.cos(a) * r, a];
      });
      f = frame(stage, 2.2, windows, [0.32, 0.31], 0.9, 0.44);
    } else {
      tube(body, stone, 0.42, 0.46, 0.2, [0, 0.1, 0], 12);
      const hide = std(0x4a5a2a, { roughness: 0.6 });
      lathe(body, hide, [[0.3, 0], [0.44, 0.2], [0.47, 0.5], [0.42, 0.85], [0.2, 1.05], [0.12, 1.1]], [0, 0.2, 0], 18);
      tube(body, hide, 0.1, 0.12, 0.3, [0, 1.42, 0], 10);
      for (const [y, r] of [[0.45, 0.47], [0.95, 0.38]]) torus(body, std(0x3a3a2a), r, 0.02, [0, y, 0]);
      mastered = group(body);
      for (const [y, r] of [[0.45, 0.475], [0.95, 0.385]]) torus(mastered, GOLD(), r, 0.024, [0, y, 0]);
      const pustules = live(group(body));
      pulse.push(pustules);
      for (let i = 0; i < 8; i++) {
        const a = i * 0.8;
        const y = 0.35 + (i % 4) * 0.18;
        const r = 0.46 - Math.abs(y - 0.7) * 0.25;
        sphere(pustules, glow(0xa0e050, 2), 0.04, [Math.sin(a) * r, y, Math.cos(a) * r], 8);
      }
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3 + 0.4;
        const y = 0.3 + (i % 3) * 0.25;
        const r = 0.45 - Math.abs(y - 0.7) * 0.25;
        const m = group(body, [Math.sin(a) * r, y, Math.cos(a) * r], [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5]);
        tube(m, std(0xd8d0b0), 0.015, 0.02, 0.08, [0, 0.04, 0], 6);
        lathe(m, std(0x8a5a9a), [[0.07, 0], [0.06, 0.03], [0.02, 0.055], [0, 0.06]], [0, 0.07, 0], 10);
      }
      headY = 1.6;
      f = frame(stage, 1.85, around([-0.8, -0.25, 0.3, 0.85], 0.47, 0.58), [0.7, 0.48], 1.0, 0.5);
    }
    // The head swivels on the neck to breathe where the sim aims; the jaw drops while it breathes.
    const kind = stage === 0 ? 'skull' : stage === 1 ? 'stone' : stage === 2 ? 'inferno' : 'rot';
    const skin = kind === 'skull' ? tex('bone') : kind === 'stone' ? stone : kind === 'inferno' ? std(0x6a3a28, { roughness: 0.55, metalness: 0.3 }) : std(0x4a5a2a);
    const head = live(group(body, [0, headY, 0]));
    head.scale.setScalar(kind === 'inferno' ? 1.25 : kind === 'rot' ? 1.1 : 1);
    const tooth = std(0xf0e6d0);
    cube(head, skin, [0.3, 0.2, 0.28], [0, 0.04, 0]);
    cube(head, skin, [0.2, 0.1, 0.3], [0, 0.07, 0.24]);
    const jaw = live(group(head, [0, -0.03, 0.08]));
    cube(jaw, skin, [0.18, 0.05, 0.36], [0, -0.02, 0.14]);
    for (let i = 0; i < 4; i++) {
      for (const sx of [-1, 1]) {
        cone(head, tooth, 0.012, 0.05, [sx * 0.07, 0, 0.14 + i * 0.07], 4, [Math.PI, 0, 0]);
        cone(jaw, tooth, 0.01, 0.04, [sx * 0.06, 0.02, 0.08 + i * 0.07], 4);
      }
    }
    for (const sx of [-1, 1]) sphere(head, glow(rot ? 0xc0f060 : 0xffd040, 2.6), 0.026, [sx * 0.1, 0.12, 0.12], 8);
    const throat = live(sphere(head, glow(breath, 2.4), 0.06, [0, 0.03, 0.3], 10));
    if (kind !== 'rot') for (const sx of [-1, 1]) rod(head, std(0xd8c8a0), [sx * 0.1, 0.13, -0.08], [sx * 0.22, kind === 'skull' ? 0.24 : 0.36, -0.3], 0.03, 6, 0.006);
    // Gold on the swivelling head turns with it, so it is its own mastered group, shown alongside the frame's.
    const headGold = live(group(head));
    if (kind === 'inferno') {
      for (let i = 0; i < 5; i++) cone(head, glow(0xff7a1a, 1.8), 0.03, 0.18, [0, 0.16 - i * 0.05, -0.1 - i * 0.04], 4, [-0.9 - i * 0.15, 0, 0]);
      for (let i = 0; i < 5; i++) cone(headGold, GOLD(), 0.02, 0.1, [(i - 2) * 0.05, 0.17, -0.02], 5);
    }
    if (kind === 'rot') {
      for (let i = 0; i < 4; i++) sphere(head, glow(0xa0e050, 1.6), 0.02, [(i - 1.5) * 0.06, 0.15, 0.05 + (i % 2) * 0.08], 6);
      torus(headGold, GOLD(), 0.035, 0.008, [0, 0.03, 0.4], [0, 0, 0]);
      for (let i = 0; i < 3; i++) lathe(headGold, glow(0x30d0b0, 1.8), [[0.05, 0], [0.04, 0.02], [0, 0.04]], [(i - 1) * 0.08, 0.16, -0.05], 8);
    }
    return {
      ...f,
      mastered,
      update(t, b, s) {
        headGold.visible = s.mastered;
        head.rotation.y = b.aim ?? 0.6 * Math.sin(t * 0.5);
        const kick = recoil(s);
        jaw.rotation.x = s.since < 0.8 ? 0.5 : 0.05 * Math.sin(t * 2);
        throat.scale.setScalar(1 + (s.windup > 0.8 ? (s.windup - 0.8) * 3 : 0) + kick * 0.5);
        const pump = (t % 3.2) / 3.2;
        bellows.scale.y = pump < 0.25 ? 1 - pump * 1.8 : 0.55 + 0.45 * Math.min(1, (pump - 0.25) / 0.75);
        for (const p of pulse) p.scale.setScalar(1 + 0.04 * Math.sin(t * 2));
      },
    };
  });
}

export function flueLevel1(root: THREE.Group): BuildingModel {
  return flue(root, 0);
}
export function flueLevel2(root: THREE.Group): BuildingModel {
  return flue(root, 1);
}
export function flueA(root: THREE.Group): BuildingModel {
  return flue(root, 2);
}
export function flueB(root: THREE.Group): BuildingModel {
  return flue(root, 3);
}

// ---- Prism: a lashed crystal, an obelisk, then a chandelier of mirrors or a needle of gold lenses ----

function prism(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? 0xff5ac8 : stage === 3 ? 0xfff4c0 : 0xff5ac8;
  return tower(root, `prism${stage}`, 1, stage, accent, (root) => {
    const body = group(root, [0, lift(stage), 0]);
    const cry = (i = 1.4) => std(0xff5ac8, { emissive: 0xc02a90, emissiveIntensity: i, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.92 });
    for (const [x, z, s] of [[-0.36, 0.34, 1], [0.36, -0.34, 0.8], [-0.34, -0.36, 0.7]]) {
      for (let j = 0; j < 3; j++) crystal(body, cry(0.8), 0.05 * s * (1 - j * 0.2), [x + j * 0.04, 0.08 * s, z + (j % 2) * 0.04], 2.6).rotation.z = (j - 1) * 0.3;
    }
    const stone = tex('stone', 0x8a8a9a);
    const wood = tex('wood');
    const obelisk = (h: number, w1: number, w2: number, y0: number) => tube(body, tex('stone', 0xa0a8b8), w1, w2, h, [0, y0 + h / 2, 0], 4, [0, Math.PI / 4, 0]);
    let mastered: THREE.Object3D | undefined;
    let f: Omit<TowerBody, 'update' | 'mastered'>;
    let tick: (t: number, kick: number) => void;
    if (stage === 0) {
      for (const [x, z] of [[-0.35, 0.25], [0.35, 0.25], [0, -0.38]]) rod(body, wood, [x, 0, z], [x * 0.15, 0.95, z * 0.15], 0.022);
      for (const [x, z, r] of [[-0.25, 0.2, 0.1], [0.22, 0.24, 0.08], [0.05, -0.2, 0.12]]) rock(body, std(0x3a3238), r, [x, r * 0.5, z], x * 10 + 3);
      const top = group(body, [0, 0.2, 0]);
      const c1 = live(crystal(top, cry(1.6), 0.12, [0, 0.38, 0], 3.2));
      crystal(top, cry(1.2), 0.06, [0.08, 0.18, 0.04], 2.4).rotation.z = -0.4;
      for (const y of [0.25, 0.4]) torus(top, std(0xa08050), 0.09, 0.012, [0, y, 0]);
      torus(top, iron(), 0.11, 0.02, [0, 0.12, 0]);
      for (const [x, z] of [[-0.25, 0.32], [0.3, 0.3]]) {
        tube(body, std(0xe8dcc0), 0.025, 0.025, 0.12, [x, 0.2, z], 8);
        halo(body, 0xffc060, 0.18, [x, 0.3, z], 0.8);
      }
      rod(body, wood, [0.35, 0, 0.1], [0.4, 0.75, 0.15], 0.01);
      torus(body, brass(), 0.07, 0.008, [0.4, 0.8, 0.15], [0, 0.6, 0]);
      tick = (t, kick) => {
        c1.rotation.y = t * (0.4 + kick * 4);
      };
      f = frame(stage, 1.0, [[0.15, 0.12, 0.25, 0.5]], [0.25, 0.12], 0.6, 0.4);
    } else {
      tube(body, stone, 0.38, 0.42, 0.2, [0, 0.1, 0], 12);
      if (stage === 1) {
        obelisk(0.95, 0.15, 0.26, 0.2);
        for (const [y, r] of [[0.45, 0.245], [0.85, 0.2]]) torus(body, iron(), r, 0.018, [0, y, 0], [Math.PI / 2, 0, Math.PI / 4]);
        sphere(body, glow(0xff5ac8, 2.5), 0.03, [0, 0.65, 0.17], 8);
        const top = group(body, [0, 1.15, 0]);
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          rod(top, iron(), [Math.sin(a) * 0.1, 0, Math.cos(a) * 0.1], [Math.sin(a) * 0.15, 0.35, Math.cos(a) * 0.15], 0.018, 6, 0.008);
        }
        const c = live(crystal(top, cry(1.8), 0.17, [0, 0.3, 0], 1.6));
        torus(top, brass(), 0.1, 0.012, [0.28, 0.3, 0.12], [0, 1.0, 0]);
        tick = (t, kick) => (c.rotation.y = t * (0.7 + kick * 4));
        f = frame(stage, 1.65, around([-0.785, 0.785], 0.19, 0).map(([x, , z, a], i): Slot => [x, i ? 0.95 : 0.55, z, a]), [0.3, 0.4], 0.7, 0.42);
      } else if (stage === 2) {
        obelisk(1.2, 0.12, 0.24, 0.2);
        for (const [y, r] of [[0.5, 0.22], [0.95, 0.16]]) torus(body, iron(), r, 0.018, [0, y, 0], [Math.PI / 2, 0, Math.PI / 4]);
        const top = group(body, [0, 1.4, 0]);
        torus(top, brass(), 0.44, 0.025, [0, 0, 0]);
        const orbit = live(group(top));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          rod(orbit, iron(), [0, 0, 0], [Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42], 0.01);
          crystal(orbit, cry(2), 0.06, [Math.cos(a) * 0.42, 0.03, Math.sin(a) * 0.42], 1.8);
        }
        const c = live(crystal(top, cry(2.2), 0.2, [0, 0.12, 0], 1.7));
        mastered = group(top);
        const crown = live(group(mastered, [0, 0.55, 0]));
        torus(crown, GOLD(), 0.28, 0.02, [0, 0, 0]);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          crystal(crown, glow(0x7af0c0, 2.4), 0.03, [Math.cos(a) * 0.28, 0.04, Math.sin(a) * 0.28], 2);
        }
        tick = (t, kick) => {
          orbit.rotation.y = t * (0.7 + kick * 1.3);
          c.rotation.y = -t * 0.6;
          crown.rotation.y = -t * 0.5;
          crown.position.y = 0.55 + 0.03 * Math.sin(t * 2);
        };
        const windows = [0.4, 0.7, 0.95, 1.2].map((y, i): Slot => {
          const a = i % 2 ? 0.785 : -0.785;
          const r = 0.24 - (y - 0.2) * 0.1;
          return [Math.sin(a) * r * 0.75, y, Math.cos(a) * r * 0.75, a];
        });
        f = frame(stage, 1.8, windows, [0.3, 0.4], 0.8, 0.45);
      } else {
        obelisk(1.9, 0.05, 0.22, 0.2);
        torus(body, brass(), 0.22, 0.02, [0, 0.32, 0]);
        const lenses = [[0.8, 0.26], [1.3, 0.2], [1.75, 0.14]].map(([y, r]) => {
          const l = live(group(body, [0, y, 0]));
          torus(l, GOLD(), r, 0.018, [0, 0, 0]);
          tube(l, flatAdd(0xfff4c0, 0.25, THREE.DoubleSide), r, r, 0.005, [0, 0, 0], 20).userData.effect = true;
          return l;
        });
        const top = group(body, [0, 2.1, 0]);
        const tip = live(crystal(top, glow(0xfff4c0, 3), 0.1, [0, 0.1, 0], 2));
        halo(top, 0xfff4c0, 0.32, [0, 0.12, 0], 0.4);
        mastered = group(top);
        const sun = live(group(mastered, [0, 0.12, -0.08]));
        torus(sun, GOLD(), 0.2, 0.018, [0, 0, 0], [0, 0, 0]);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          cone(sun, GOLD(), 0.025, 0.16, [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0], 4, [0, 0, a - Math.PI / 2]);
        }
        tick = (t, kick) => {
          lenses.forEach((l, i) => {
            l.rotation.x = 0.3 * Math.sin(t * (1 + kick * 3) + i);
            l.rotation.y = t * (i % 2 ? -1 : 1);
          });
          tip.rotation.y = t;
          tip.scale.setScalar(1 + kick * 0.5);
          sun.rotation.z = t * 0.3;
        };
        const windows = [0.5, 0.85, 1.2, 1.5].map((y, i): Slot => {
          const a = i % 2 ? 0.785 : -0.785;
          const r = 0.22 - (y - 0.2) * 0.088;
          return [Math.sin(a) * r * 0.75, y, Math.cos(a) * r * 0.75, a];
        });
        f = frame(stage, 2.4, windows, [0.55, 0.19], 1.0, 0.42);
      }
    }
    return { ...f, mastered, update: (t, _b, s) => tick(t, recoil(s)) };
  });
}

export function shard(root: THREE.Group): BuildingModel {
  return prism(root, 0);
}
export function focusedPrism(root: THREE.Group): BuildingModel {
  return prism(root, 1);
}
export function refractor(root: THREE.Group): BuildingModel {
  return prism(root, 2);
}
export function sunLance(root: THREE.Group): BuildingModel {
  return prism(root, 3);
}


// ---- Ember Spear, Abyssal Eye, Bog Maw ----

/** A slot facing out from the centre at angle `a` (about y, from +z), `r` out and `y` up. */
const facing = (a: number, r: number, y: number): Slot => [Math.sin(a) * r, y, Math.cos(a) * r, a];

/** Half a sphere (or a cap of one) that the kit has no shape for: jaw shells and eyelids. */
function shell(p: THREE.Object3D, m: THREE.Material, r: number, phi: number, theta: number): THREE.Mesh {
  const s = new THREE.Mesh(geo(THREE.SphereGeometry, r, 16, 8, 0, phi, 0, theta), m);
  s.castShadow = true;
  p.add(s);
  return s;
}

// ---- Ember Spear: a horizontal weapon on a vertical mast, always pointing down a corridor ----

const BLUE = 0x8ad8ff;
const AMBER = 0xffa040;

function spear(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? BLUE : stage === 3 ? AMBER : 0xff7a1a;
  return tower(root, `spear${stage}`, 1, stage, accent, (root) => {
    const stone = tex('stone', 0xd0bca8);
    const iron = std(0x3a3a42, { metalness: 0.7, roughness: 0.45 });
    const wood = tex('wood', 0xb08a60);
    const bone = tex('bone');
    let gunY: number;
    let baseY = 0.07;
    let crew: Slot[];
    let band: [number, number];
    if (stage === 0) {
      gunY = 0.58;
      for (const [x, z] of [[-0.3, -0.25], [0.3, -0.25], [-0.3, 0.25], [0.3, 0.25]]) rod(root, wood, [x, 0.06, z], [x * 0.2, gunY - 0.02, z * 0.2], 0.03);
      torus(root, std(0xc8b080), 0.08, 0.015, [0, gunY - 0.08, 0]);
      // The loader's lean-to and the bucket of embers that lights the spear's tip.
      cube(root, wood, [0.22, 0.2, 0.18], [0.3, 0.17, 0.3]);
      cone(root, tex('wood', 0x705030), 0.2, 0.14, [0.3, 0.34, 0.3], 4, [0, Math.PI / 4, 0]);
      tube(root, wood, 0.07, 0.08, 0.16, [-0.32, 0.15, 0.3], 10);
      for (const y of [0.12, 0.2]) torus(root, iron, 0.075, 0.008, [-0.32, y, 0.3]);
      sphere(root, glow(0xff6020, 2), 0.05, [-0.32, 0.23, 0.3], 8, [1, 0.4, 1]);
      crew = [[0.3, 0.17, 0.395, 0]];
      band = [0.22, 0.12];
    } else {
      const ph = stage >= 2 ? 0.34 : 0.28;
      const r = 0.36;
      tube(root, stone, r - 0.06, r + 0.02, ph, [0, 0.07 + ph / 2, 0], 8);
      torus(root, iron, r + 0.005, 0.018, [0, 0.12, 0]);
      if (stage >= 2) torus(root, iron, r - 0.05, 0.018, [0, 0.07 + ph - 0.03, 0]);
      baseY = 0.07 + ph;
      if (stage === 1) {
        gunY = 1.0;
        tube(root, stone, 0.12, 0.14, gunY - baseY - 0.05, [0, (gunY + baseY) / 2 - 0.02, 0], 10);
        torus(root, iron, 0.135, 0.015, [0, 0.7, 0]);
        band = [baseY + 0.12, 0.15];
      } else if (stage === 2) {
        gunY = 1.35;
        tube(root, stone, 0.17, 0.2, 0.42, [0, baseY + 0.21, 0], 8);
        tube(root, stone, 0.12, 0.14, gunY - baseY - 0.47, [0, (gunY + baseY + 0.42) / 2 - 0.02, 0], 8);
        torus(root, iron, 0.2, 0.018, [0, baseY + 0.4, 0]);
        band = [baseY + 0.12, 0.21];
      } else {
        gunY = 1.42;
        tube(root, stone, 0.09, 0.12, gunY - baseY - 0.1, [0, (gunY + baseY) / 2 - 0.05, 0], 8);
        for (let i = 0; i < 14; i++) cube(root, glow(0xf2c94c, 0.4), [0.03, 0.02, 0.02], [Math.sin(i * 0.9) * 0.115, baseY + 0.05 + i * 0.065, Math.cos(i * 0.9) * 0.115], [0, i * 0.9, 0]);
        band = [baseY + 0.12, 0.15];
      }
      const y = baseY - ph / 2;
      crew = [facing(0.15, r - 0.01, y), facing(0.6, r - 0.01, y), facing(1.05, r - 0.01, y), facing(-0.3, r - 0.01, y)];
    }
    const banners: Slot[] = stage === 0 ? [[0, 0.45, 0.12, 0]] : [[0.22, gunY - 0.25, 0.1, 0.6], [-0.22, gunY - 0.25, 0.1, -0.6]];

    // The gun points along its own +x; `gun` turns it, `kick` slides it back on each shot.
    const gun = live(group(root, [0, gunY, 0]));
    const kick = live(group(gun));
    const len = stage === 0 ? 0.9 : stage === 1 ? 0.95 : 1.0;
    const back = -len * 0.5;
    const front = len * 0.5;
    let spearHead: THREE.Object3D | undefined;
    let mastered: THREE.Object3D | undefined;
    const coils: THREE.Mesh[] = [];
    const rings: THREE.Mesh[] = [];
    let lens: THREE.Mesh | undefined;
    let sunburst: THREE.Object3D | undefined;
    const coilDim = glow(BLUE, 0.4);
    const coilLit = glow(BLUE, 3.2);
    const ringDim = glow(0xff6020, 0.5);
    const ringLit = glow(0xff6020, 3);
    const lenses = [glow(0xffb040, 2.2), glow(0xffc860, 3.5), glow(0xfff0c0, 5)];
    if (stage !== 3) {
      cube(kick, iron, [0.26, 0.14, 0.2], [0, 0, 0]);
      for (const z of [-0.05, 0.05]) rod(kick, stage === 0 ? wood : iron, [back, 0.04, z], [front, 0.04, z], stage === 2 ? 0.022 : 0.016);
      spearHead = live(group(kick, [0, 0.09, 0]));
      rod(spearHead, stage === 2 ? std(0x2a2a34, { metalness: 0.8 }) : wood, [back + 0.05, 0, 0], [front - 0.1, 0, 0], stage === 2 ? 0.022 : 0.015);
      cone(spearHead, glow(stage === 2 ? 0xdff4ff : 0xff7020, 2.5), 0.04, 0.14, [front - 0.07, 0, 0], 6, [0, 0, -Math.PI / 2]);
      if (stage === 0) for (const z of [-1, 1]) rod(kick, wood, [front - 0.2, 0.04, 0], [front - 0.28, 0.04, z * 0.28], 0.018);
      if (stage === 1) {
        const sk = group(kick, [front - 0.12, -0.05, 0]);
        sphere(sk, bone, 0.06, [0, 0, 0], 10);
        for (const z of [-1, 1]) cone(sk, bone, 0.02, 0.14, [0, 0.06, z * 0.06], 6, [z * 0.6, 0, 0]);
        for (const z of [-1, 1]) sphere(sk, glow(0xff4010, 3), 0.014, [0.05, 0.01, z * 0.022], 6);
      }
      cube(kick, tex('stone', 0x6a5a50), [0.12, 0.12, 0.12], [back + 0.06, -0.18, 0]);
      if (stage === 2) {
        mastered = group(kick);
        // One coil per step of the charge multiplier: three, and a fourth once mastered.
        for (let i = 0; i < 4; i++) coils.push(live(torus(i < 3 ? kick : mastered, coilDim, 0.09, 0.02, [back + 0.22 + i * ((front - back - 0.4) / 3), 0.06, 0], [0, Math.PI / 2, 0])));
        for (const z of [-0.08, 0.08]) {
          tube(kick, std(0x1a2a3a, { transparent: true, opacity: 0.8 }), 0.04, 0.04, 0.16, [-0.05, 0.17, z], 10);
          tube(kick, glow(BLUE, 2), 0.012, 0.012, 0.14, [-0.05, 0.17, z], 6);
        }
        for (const z of [-1, 1]) cone(mastered, GOLD(), 0.03, 0.26, [-0.1, 0.3, z * 0.08], 8, [z * 0.5, 0, 0.3]);
        sphere(mastered, glow(0x7af0c0, 3), 0.04, [-0.05, 0.3, 0], 8, [1, 1.5, 1]);
      }
    } else {
      // Searing Beam: no spear, a crucible of molten ember feeding heat rings and a gold-rimmed lens.
      lathe(kick, iron, [[0, -0.12], [0.14, -0.1], [0.18, 0.02], [0.16, 0.04], [0, 0.03]], [-0.12, 0, 0], 14);
      tube(kick, glow(0xff6010, 2.5), 0.15, 0.15, 0.01, [-0.12, 0.035, 0], 14);
      tube(kick, iron, 0.06, 0.08, 0.3, [0.08, 0.04, 0], 10, [0, 0, Math.PI / 2]);
      mastered = group(kick);
      for (let i = 0; i < 4; i++) rings.push(live(torus(i < 3 ? kick : mastered, ringDim, 0.085, 0.014, [0.0 + i * 0.07, 0.04, 0], [0, Math.PI / 2, 0])));
      torus(kick, std(0xf2c94c, { metalness: 0.9, roughness: 0.25 }), 0.17, 0.025, [0.3, 0.04, 0], [0, Math.PI / 2, 0]);
      lens = live(sphere(kick, lenses[0], 0.15, [0.3, 0.04, 0], 16, [0.35, 1, 1]));
      sunburst = live(group(mastered, [0.26, 0.04, 0]));
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        cone(sunburst, glow(0xf2c94c, 0.8), 0.03, 0.16, [0, Math.sin(a) * 0.27, Math.cos(a) * 0.27], 4, [a - Math.PI / 2, 0, 0]);
      }
    }
    const flash = live(halo(kick, stage === 2 ? 0xbfe8ff : stage === 3 ? 0xffc060 : 0xff9030, 0.5, [front, 0.06, 0], 0.9));
    const chargeTime = BUILDINGS.spear.branches![0].attack.charge?.time ?? 1;
    const rampTime = BUILDINGS.spear.branches![1].attack.ramp?.time ?? 1;
    let heatFrom = 0;
    const body: TowerBody = {
      height: gunY + 0.25,
      crew,
      band,
      banners,
      mastered,
      update(t, b, s) {
        gun.rotation.y = -0.9 + Math.sin(t * 0.35) * 0.35;
        const k = recoil(s);
        kick.position.x = -k * (stage === 2 ? 0.12 : 0.06);
        flash.visible = k > 0;
        flash.scale.setScalar(0.3 + k * (stage === 2 ? 0.9 : 0.5));
        // The spear leaves with the shot and draws back on the rail as it reloads.
        if (spearHead) {
          spearHead.visible = s.since > 0.25;
          if (stage < 2) spearHead.position.x = -Math.min(1, s.windup) * 0.08;
        }
        if (coils.length) {
          const lit = Math.min(1, (b.charge ?? 0) / chargeTime) * (s.mastered ? 4 : 3);
          coils.forEach((c, i) => {
            c.material = lit > i ? coilLit : coilDim;
            c.scale.setScalar(lit > i ? 1.15 + Math.sin(t * 12 + i) * 0.06 : 1);
          });
        }
        if (lens) {
          // The beam heats up while it keeps firing; a pause cools it again.
          if (s.since > 1) heatFrom = t;
          const heat = Math.min(1, (t - heatFrom) / rampTime);
          lens.material = ramp(lenses, heat);
          rings.forEach((r, i) => (r.material = heat * (s.mastered ? 4 : 3) > i ? ringLit : ringDim));
          if (sunburst) sunburst.rotation.x = t * 0.4;
        }
      },
    };
    return body;
  });
}

export function emberSpear(root: THREE.Group): BuildingModel {
  return spear(root, 0);
}
export function longSpear(root: THREE.Group): BuildingModel {
  return spear(root, 1);
}
export function railspear(root: THREE.Group): BuildingModel {
  return spear(root, 2);
}
export function searingBeam(root: THREE.Group): BuildingModel {
  return spear(root, 3);
}

// ---- Abyssal Eye: a living thing grown out of the chasm edge, flesh and stalks and pale veined eyes ----

const RED = 0xff2040;
const STORM = 0x40c0ff;

interface Eye {
  pivot: THREE.Group;
  iris: THREE.Mesh;
  lid: THREE.Mesh;
}

function eyeball(p: THREE.Object3D, pos: V3, r: number, iris: THREE.Material): Eye {
  const pivot = live(group(p, pos));
  sphere(pivot, std(0xf0e0d8, { roughness: 0.25 }), r, [0, 0, 0], 18);
  const irisMesh = live(sphere(pivot, iris, r * 0.5, [0, 0, r * 0.78], 14, [1, 1, 0.4]));
  sphere(pivot, flat(0x0a0004), r * 0.2, [0, 0, r * 0.95], 8, [0.4, 1.6, 0.3]);
  const lid = live(shell(pivot, std(0x4a1a30, { roughness: 0.6, side: THREE.DoubleSide }), r * 1.06, Math.PI * 2, Math.PI * 0.3));
  lid.rotation.x = -0.2;
  return { pivot, iris: irisMesh, lid };
}

function abyssalEye(root: THREE.Group, stage: number): BuildingModel {
  const accent = stage === 2 ? RED : stage === 3 ? STORM : 0xb060ff;
  return tower(root, `eye${stage}`, 2, stage, accent, (root) => {
    const flesh = std(0x3a1a34, { roughness: 0.5 });
    const fleshL = std(0x6a2a50, { roughness: 0.45 });
    const irisColor = stage === 3 ? STORM : RED;
    const irises = [glow(irisColor, 2.5), glow(irisColor, 5)];
    const eyes: Eye[] = [];
    let mastered: THREE.Object3D | undefined;
    let height: number;
    let crew: Slot[];
    let runes: THREE.Object3D | undefined;
    const arcs: THREE.Mesh[] = [];
    // Tendrils dangling back towards the chasm.
    for (const [x, z] of [[-0.7, -0.6], [0.6, -0.7], [0.1, -0.8]]) rod(root, flesh, [x, 0.1, z], [x * 1.2, 0.05, z - 0.15], 0.04, 6, 0.015);
    if (stage === 0) {
      lathe(root, flesh, [[0, 0.06], [0.85, 0.06], [0.8, 0.25], [0.6, 0.5], [0.3, 0.66], [0, 0.7]], [0, 0, 0], 16);
      for (let i = 0; i < 5; i++) rock(root, tex('stone', 0x4a3a40), 0.12, [Math.sin(i * 1.3) * 0.7, 0.1, Math.cos(i * 1.3) * 0.7], i + 1);
      eyes.push(eyeball(root, [0, 0.62, 0.18], 0.2, irises[0]));
      height = 0.85;
      crew = [facing(0.3, 0.81, 0.22)];
    } else {
      const baseR = 0.8;
      tube(root, tex('stone', 0x6a5a60), baseR - 0.15, baseR, 0.3, [0, 0.21, 0], 10);
      torus(root, std(0x3a3a42, { metalness: 0.7, roughness: 0.45 }), baseR - 0.07, 0.02, [0, 0.22, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        cone(root, tex('stone', 0x6a5a60), 0.07, 0.35, [Math.sin(a) * (baseR - 0.1), 0.5, Math.cos(a) * (baseR - 0.1)], 5);
      }
      crew = [facing(0.1, 0.74, 0.22), facing(0.43, 0.74, 0.22), facing(0.77, 0.74, 0.22), facing(1.1, 0.74, 0.22)];
      if (stage === 1) {
        lathe(root, flesh, [[0.35, 0.36], [0.3, 0.8], [0.22, 1.3], [0.2, 1.6], [0, 1.6]], [0, 0, 0], 14);
        for (let y = 0.55; y < 1.5; y += 0.18) torus(root, fleshL, 0.3 - (y - 0.36) * 0.1, 0.02, [0, y, 0]);
        eyes.push(eyeball(root, [0, 1.85, 0], 0.32, irises[0]));
        height = 2.2;
      } else if (stage === 2) {
        lathe(root, flesh, [[0.45, 0.36], [0.36, 1.0], [0.26, 1.6], [0.24, 1.95], [0, 1.95]], [0, 0, 0], 14);
        for (let y = 0.6; y < 1.9; y += 0.2) torus(root, fleshL, 0.38 - (y - 0.36) * 0.09, 0.022, [0, y, 0]);
        // A crown of bone teeth around the one great eye.
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          cone(root, tex('bone'), 0.04, 0.4 + (i % 2) * 0.15, [Math.sin(a) * 0.42, 2.3, Math.cos(a) * 0.42], 6, [Math.cos(a) * 0.6, 0, -Math.sin(a) * 0.6]);
        }
        mastered = group(root);
        torus(mastered, GOLD(), 0.46, 0.03, [0, 2.3, 0], [Math.PI / 2 + 0.3, 0, 0]);
        runes = live(group(mastered, [0, 2.95, 0]));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          cube(runes, glow(0xffd060, 3), [0.05, 0.08, 0.01], [Math.sin(a) * 0.55, 0, Math.cos(a) * 0.55], [0, a, 0]);
        }
        eyes.push(eyeball(root, [0, 2.3, 0], 0.4, irises[0]));
        height = 2.75;
      } else {
        lathe(root, flesh, [[0.4, 0.36], [0.3, 0.9], [0.25, 1.2], [0, 1.25]], [0, 0, 0], 14);
        mastered = group(root);
        const ends: V3[] = [[0, 2.15, -0.15], [-0.6, 1.8, 0.1], [0.6, 1.75, 0.15], [0.15, 1.9, 0.45]];
        const arc = flat(0xbfe8ff, true);
        ends.forEach((e, i) => {
          // The fourth stalk and its arcs only grow once mastered.
          const p = i < 3 ? root : mastered!;
          rod(p, flesh, [0, 1.15, 0], e, 0.11, 8, 0.06);
          eyes.push(eyeball(p, e, 0.19, irises[0]));
        });
        for (const [a, b] of [[0, 1], [1, 2], [2, 0], [3, 1], [3, 2]]) {
          const bolt = live(rod(a === 3 ? mastered : root, arc, ends[a], ends[b], 0.012, 4));
          bolt.userData.effect = true;
          bolt.castShadow = false;
          arcs.push(bolt);
        }
        for (let i = 0; i < 5; i++) sphere(mastered, std(0x2a3448, { transparent: true, opacity: 0.85 }), 0.3, [(i - 2) * 0.22, 2.7, Math.sin(i) * 0.15], 10, [1.2, 0.5, 1]);
        height = 2.5;
      }
    }
    // Doom Gaze fires a red beam straight up before its doom falls on the target.
    const sky = stage === 2 ? live(tube(root, flat(RED, true), 0.08, 0.08, 1.6, [0, 2.3 + 1.2, 0], 8)) : undefined;
    if (sky) sky.userData.effect = true;
    const banners: Slot[] = stage === 0 ? [[0.35, 0.75, 0.5, 0.4]] : [facing(0.8, 0.85, 0.75), facing(-0.6, 0.85, 0.75)];
    return {
      height,
      crew,
      band: stage === 0 ? [0.25, 0.8] : [0.4, 0.68],
      banners,
      mastered,
      update(t, _b, s) {
        const firing = s.since < 0.6;
        const iris = irises[s.rank >= 5 ? 1 : 0];
        eyes.forEach((e, i) => {
          e.pivot.rotation.set(0.35 + Math.sin(t * 0.3 + i) * 0.15, Math.sin(t * 0.4 + i * 2) * 0.8, 0);
          const blink = (t + i * 1.3) % 4.5 < 0.15;
          e.lid.rotation.x = blink ? 1.5 : firing ? -0.7 : stage === 0 ? 0.5 : -0.45;
          e.iris.material = iris;
        });
        arcs.forEach((a, i) => (a.visible = Math.sin(t * 23 + i * 7) > (firing ? -0.6 : 0.2)));
        if (runes) runes.rotation.y = t * 0.5;
        if (sky) sky.visible = s.since < 0.5;
      },
    };
  });
}

export function watchingMound(root: THREE.Group): BuildingModel {
  return abyssalEye(root, 0);
}
export function openEye(root: THREE.Group): BuildingModel {
  return abyssalEye(root, 1);
}
export function doomGaze(root: THREE.Group): BuildingModel {
  return abyssalEye(root, 2);
}
export function stormEye(root: THREE.Group): BuildingModel {
  return abyssalEye(root, 3);
}

// ---- Bog Maw: a bog plant that is mostly gut, with a see-through belly and a flytrap mouth ----

const BILE = 0xe89a30;
const MAW_ACID = 0x9aff40;

/** How many heroes the Bog Maw holds at its level and specialisation; it bites shut once that many are inside. */
function mawRoom(b: Building): number {
  const def = BUILDINGS.maw;
  const branch = b.branch >= 0 ? def.branches![b.branch] : undefined;
  return (b.level >= 4 ? branch?.mastery?.attack?.swallow : undefined) ?? branch?.attack.swallow ?? def.attack!.swallow ?? 1;
}

/**
 * A mud mound with a flytrap mouth on top: the jaws gape while it has room and bite shut once it is full, chewing while it
 * digests, and the swallowed heroes show curled up in the glowing belly at its front. Gorge is low and fat with two rows
 * of teeth; Spit lifts its mouth on a ribbed neck, with an acid sac that pulses and drools.
 */
function bogMaw(root: THREE.Group, stage: number): BuildingModel {
  const gorge = stage === 2;
  const spit = stage === 3;
  const accent = gorge ? BILE : spit ? MAW_ACID : 0x9a7a40;
  return tower(root, `maw${stage}`, 2, stage, accent, (root) => {
    const [R, H] = [[0.8, 0.5], [0.85, 0.58], [0.88, 0.66], [0.82, 0.56]][stage];
    const widen = gorge ? 1.05 : 1;
    const earth = tex('earth', 0xe0b888);
    const mound = lathe(root, earth, [[0, 0.02], [R, 0.02], [R * 0.95, H * 0.35], [R * 0.75, H * 0.75], [R * 0.4, H * 0.98], [0, H]], [0, 0, 0], 20);
    mound.scale.set(widen, 1, widen);
    const moss = std(0x3a5a2a, { roughness: 1 });
    for (const [x, z, r] of [[-0.45, 0.3, 0.2], [0.4, -0.35, 0.16], [0.1, 0.55, 0.14], [-0.3, -0.5, 0.15]]) sphere(root, moss, r, [x * R, H * 0.45, z * R], 10, [1, 0.35, 1]);
    for (const [x, z, l] of [[-0.8, 0.6, 0.5], [-0.7, 0.75, 0.4], [0.82, 0.5, 0.45], [0.7, -0.72, 0.5]]) rod(root, std(0x6a7a3a), [x, 0.08, z], [x * 1.05, 0.08 + l, z * 1.05], 0.012);
    if (stage > 0) {
      // A fence of bones stuck in the mud: the first ornament.
      const fence = Math.min(R * widen + 0.08, 0.95);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.2;
        rod(root, tex('bone'), [Math.sin(a) * fence, 0.1, Math.cos(a) * fence], [Math.sin(a) * fence, 0.36, Math.cos(a) * fence], 0.02);
        sphere(root, tex('bone'), 0.035, [Math.sin(a) * fence, 0.38, Math.cos(a) * fence], 8);
      }
    }

    // The belly: a see-through membrane at the front with glowing juice and the swallowed heroes inside.
    const yaw = 0.6;
    const belly = live(group(root, [Math.sin(yaw) * R * 0.62, H * 0.42, Math.cos(yaw) * R * 0.62], [0, yaw, 0]));
    const capsR = gorge ? 0.4 : 0.34;
    const juiceDark = std(0x3a2a14, { roughness: 0.6 });
    const juiceLit = glow(spit ? MAW_ACID : BILE, 1.5);
    const juice = live(sphere(belly, juiceDark, capsR * 0.92, [0, -0.06, 0], 14, [1.2, 0.5, 0.8]));
    const cloth = [std(0x2f5fb8), std(0xb8b8c8, { metalness: 0.6 }), std(0xe8e0d0), std(0x6a8a3a)];
    const inside = [0, 1, 2, 3].map((i) => {
      const h = live(group(belly, [(i - 1.5) * 0.14, -0.12, 0], [0, 0, -0.5 + i * 0.35]));
      tube(h, cloth[i], 0.035, 0.045, 0.14, [0, 0, 0], 8);
      sphere(h, std(0xe0b090), 0.035, [0, 0.1, 0], 8);
      return h;
    });
    const membrane = live(sphere(belly, std(0xc09060, { transparent: true, opacity: 0.3, roughness: 0.2, depthWrite: false }), capsR, [0, 0, 0], 18, [1.25, 0.85, 0.9]));
    membrane.castShadow = false;

    const mouth = [0.42, 0.5, 0.55, 0.45][stage];
    let top: V3 = [0, H, 0];
    let sac: THREE.Mesh | undefined;
    let mastered: THREE.Object3D | undefined;
    if (spit) {
      top = [0.22, H + 0.85, 0.12];
      rod(root, earth, [-0.1, H * 0.8, 0], top, 0.22, 10, 0.15);
      for (let i = 0; i < 5; i++) torus(root, std(0x2a1a08), 0.2 - i * 0.012, 0.012, [-0.1 + 0.064 * i, H * 0.8 + i * 0.17, 0.024 * i], [Math.PI / 2 - 0.3, 0, 0]);
      sac = live(sphere(root, glow(MAW_ACID, 1.4), 0.24, [-0.35, H * 0.9, -0.35], 14));
      mastered = group(root);
      torus(mastered, GOLD(), mouth + 0.03, 0.025, top);
    } else if (gorge) {
      mastered = group(root);
      torus(mastered, GOLD(), mouth + 0.03, 0.025, top);
      for (const sx of [-1, 1]) cone(mastered, glow(0x30d0b0, 1.5), 0.06, 0.35, [sx * 0.45, H + 0.1, -0.2], 8, [0, 0, -sx * 0.3]);
    }
    const gullet = live(tube(root, glow(0xb03020, 1.6), mouth * 0.7, mouth * 0.5, 0.02, top, 16));
    const shellMat = std(spit ? 0x4a5a2a : 0x5a4628, { roughness: 0.9, side: THREE.DoubleSide });
    const tooth = tex('bone');
    const jaws = [1, -1].map((side) => {
      const turn = live(group(root, top, [0, side > 0 ? 0 : Math.PI, 0]));
      const hinge = live(group(turn));
      shell(hinge, shellMat, mouth, Math.PI, Math.PI / 2);
      for (const f of gorge ? [0.95, 0.75] : [0.95]) {
        for (let i = 1; i < 8; i++) {
          const a = (i / 8) * Math.PI;
          const x = Math.cos(a) * mouth * f;
          const y = Math.sin(a) * mouth * f;
          rod(hinge, tooth, [x, y, 0.03], [x * 0.85, y * 0.85, -0.13], 0.035, 6, 0.004);
        }
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI + 0.25;
        rod(hinge, std(0x3a4a1a), [Math.cos(a) * mouth, Math.sin(a) * mouth, 0], [Math.cos(a) * mouth * 1.2, Math.sin(a) * mouth * 1.2, 0.05], 0.008);
      }
      return hinge;
    });
    const drool = spit ? [0, 1].map(() => live(halo(root, MAW_ACID, 0.25, top, 0.7))) : [];
    const crew: Slot[] = [0, 1, 2, 3].map((i) => {
      const y = 0.12 + Math.floor(i / 2) * 0.12;
      return facing(yaw + 1.2 + (i % 2) * 0.3, R * widen * (y < 0.2 ? 0.96 : 0.92) + 0.01, y);
    });
    let open = 0.9;
    let last = 0;
    return {
      height: spit ? top[1] + 0.3 : H + mouth,
      crew,
      band: [0.2, R * widen * 0.97],
      banners: [facing(-0.9, 0.86, 0.55), facing(2.6, 0.86, 0.55)],
      mastered,
      update(t, b) {
        const dt = Math.min(0.1, Math.max(0, t - last));
        last = t;
        const held = b.belly?.length ?? 0;
        const room = mawRoom(b);
        const chew = held > 0 ? Math.max(0, Math.sin(t * 6)) * 0.08 : 0;
        const goal = held >= room ? chew : 0.9 - 0.35 * (held / room) + Math.sin(t * 1.5) * 0.05 + chew;
        open += (goal - open) * Math.min(1, dt * 8);
        for (const j of jaws) j.rotation.x = open;
        gullet.visible = open > 0.15;
        juice.material = held > 0 ? juiceLit : juiceDark;
        const churn = held > 0 ? Math.sin(t * 3) * 0.04 : 0;
        membrane.scale.set(1.25 + churn, 0.85 - churn, 0.9 + churn);
        inside.forEach((h, i) => {
          h.visible = i < held;
          h.rotation.y = t * 0.6 + i;
          h.position.y = -0.12 + Math.sin(t * 2 + i) * 0.03;
        });
        if (sac) sac.scale.setScalar(0.9 + Math.sin(t * 2) * 0.1);
        drool.forEach((d, k) => {
          const p = (t * 0.6 + k / 2) % 1;
          d.position.set(top[0] + mouth * 0.6, top[1] - p * top[1] * 0.8, top[2]);
          d.scale.setScalar(1 - p * 0.5);
        });
      },
    };
  });
}

export function mawLevel1(root: THREE.Group): BuildingModel {
  return bogMaw(root, 0);
}
export function mawLevel2(root: THREE.Group): BuildingModel {
  return bogMaw(root, 1);
}
export function gorgeMaw(root: THREE.Group): BuildingModel {
  return bogMaw(root, 2);
}
export function spitMaw(root: THREE.Group): BuildingModel {
  return bogMaw(root, 3);
}
