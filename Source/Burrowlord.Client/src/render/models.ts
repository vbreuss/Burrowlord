import * as THREE from 'three';
import { BUILDINGS } from '../sim/config';
import type { Activity, Building, BuildingKind, UnitKind } from '../sim/types';
import {
  boneBurstDrum,
  bonePost,
  boneSpire,
  boulderThrower,
  curseSpire,
  deepGloom,
  doomGaze,
  dreadTotem,
  drumPost,
  emberSpear,
  eruption,
  flameJet,
  flueA,
  flueB,
  flueLevel1,
  flueLevel2,
  focusedPrism,
  gloomPost,
  gorgeMaw,
  greaterHex,
  greatGeyser,
  heavyMortar,
  hexStone,
  hushTotem,
  lavaKiln,
  longSpear,
  magmaBattery,
  marrowSniper,
  mawLevel1,
  mawLevel2,
  openEye,
  plagueMortar,
  quakeDrum,
  railspear,
  refractor,
  searingBeam,
  shard,
  soulSiphon,
  spitMaw,
  splinterVolley,
  sporePot,
  spring,
  steamVent,
  stormEye,
  sunLance,
  warDrum,
  watchingMound,
  whirlpool,
} from './towers';
import { buildCreatureModel } from './creatures';
import { buildHeroModel } from './heroes';

const materials = new Map<string, THREE.Material>();

export function mat(color: number, options: THREE.MeshStandardMaterialParameters = {}): THREE.Material {
  const key = `${color}:${JSON.stringify(options)}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...options });
    materials.set(key, m);
  }
  return m;
}

export function basic(options: THREE.MeshBasicMaterialParameters): THREE.Material {
  const key = `basic:${JSON.stringify(options)}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial(options);
    materials.set(key, m);
  }
  return m;
}

const geometries = new Map<unknown, Map<string, THREE.BufferGeometry>>();

/**
 * Shared geometry, so models rebuilt on every spawn, pick-up or garrison change allocate nothing new on the GPU.
 * Never mutate or dispose the result.
 */
export function geo<T extends new (...args: never[]) => THREE.BufferGeometry>(type: T, ...args: ConstructorParameters<T>): InstanceType<T> {
  let byArgs = geometries.get(type);
  if (!byArgs) geometries.set(type, (byArgs = new Map()));
  const key = JSON.stringify(args);
  let g = byArgs.get(key);
  if (!g) {
    g = new type(...args);
    byArgs.set(key, g);
  }
  return g as InstanceType<T>;
}

export function part(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

/** Eyes, gems, lamps and rings: too small for their shadow to show, but each would cost the torch's six shadow passes. */
export function shadowless(mesh: THREE.Mesh): THREE.Mesh {
  mesh.castShadow = false;
  return mesh;
}

function eyes(root: THREE.Group, y: number, z: number, spread: number, size: number, color: number): void {
  const material = basic({ color });
  for (const side of [-1, 1]) root.add(shadowless(part(geo(THREE.SphereGeometry, size, 8, 6), material, side * spread, y, z)));
}

export interface UnitPose {
  activity: Activity;
  /** At its job rather than walking there. */
  working: boolean;
  /** Seconds spent with nothing to do. */
  idleTime: number;
  /** Walked this frame. */
  moving: boolean;
  /** Seconds since its last blow landed; Infinity before the first. */
  strikeAge: number;
  /** Seconds before a raised skeleton crumbles; Infinity for everything else. */
  lifeLeft: number;
  /** Forge research tiers its kind wears, 0 to 2: claws add damage, hides add armour. */
  claws: number;
  hide: number;
  /** Carrying spoils or a Core shard home over its head. */
  carrying: boolean;
}

export interface UnitModel {
  root: THREE.Group;
  height: number;
  /** Poses the model; returns true on the frame a tool strikes, so the renderer can throw chips or dust. */
  animate?: (time: number, pose: UnitPose) => boolean;
}

/** `seed` staggers animations so a crowd of the same unit does not move in lockstep. */
export function buildUnitModel(kind: UnitKind, seed = 0): UnitModel {
  switch (kind) {
    case 'digling':
    case 'gnasher':
    case 'shade':
    case 'warlock':
    case 'horror':
    case 'fiend':
    case 'skeleton':
      return buildCreatureModel(kind, seed);
    case 'squire':
    case 'archer':
    case 'priest':
    case 'dwarf':
    case 'paladin':
    case 'knight':
    case 'scout':
    case 'gryphon':
    case 'ram':
    case 'thief':
    case 'shieldbearer':
    case 'standardbearer':
    case 'battlemage':
    case 'salamander':
    case 'plaguedoctor':
    case 'golem':
      return buildHeroModel(kind, seed);
  }
}

// ---- buildings ----

export interface BuildingModel {
  root: THREE.Group;
  height: number;
  /** `rank` is the tower rank, 0..5. */
  update?: (time: number, b: Building, rank?: number) => void;
}

export const glow = (color: number, intensity = 1.5) => mat(color, { emissive: color, emissiveIntensity: intensity });
const stone = (color: number) => mat(color, { roughness: 0.9 });
const metal = (color: number) => mat(color, { metalness: 0.7, roughness: 0.35 });

const BONE = 0xe0d4b4;
const WOOD = 0x4a3020;
const OBSIDIAN = 0x1e141c;
const SOUL = 0xb070ff;
const goldPile = () => mat(0xffc533, { emissive: 0x996600, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3 });
const crystalMat = () => mat(0x80f0ff, { emissive: 0x30d0ff, emissiveIntensity: 1.8, transparent: true, opacity: 0.85 });
const spark = () => basic({ color: 0xc0e0ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });

type V3 = [number, number, number];

const UP = new THREE.Vector3(0, 1, 0);

function add<T extends THREE.Object3D>(root: THREE.Object3D, o: T): T {
  root.add(o);
  return o;
}

/** Stretches a part built one unit tall along y so it runs from a to b. */
export function span(mesh: THREE.Mesh, a: V3, b: V3): THREE.Mesh {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.scale.y = dir.length();
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  return mesh;
}

function rod(root: THREE.Object3D, a: V3, b: V3, r: number, material: THREE.Material): THREE.Mesh {
  return add(root, span(part(geo(THREE.CylinderGeometry, r, r, 1, 8), material), a, b));
}

function spike(root: THREE.Object3D, a: V3, b: V3, r: number, material: THREE.Material): THREE.Mesh {
  return add(root, span(part(geo(THREE.ConeGeometry, r, 1, 8), material), a, b));
}

function boneRod(root: THREE.Object3D, a: V3, b: V3, r: number): void {
  rod(root, a, b, r, mat(BONE));
  for (const p of [a, b]) add(root, part(geo(THREE.SphereGeometry, r * 1.5, 8, 6), mat(BONE), ...p));
}

function cyl(root: THREE.Object3D, x: number, z: number, y0: number, h: number, rb: number, rt: number, material: THREE.Material, segments = 12): THREE.Mesh {
  return add(root, part(geo(THREE.CylinderGeometry, rt, rb, h, segments), material, x, y0 + h / 2, z));
}

function box(root: THREE.Object3D, x: number, z: number, y0: number, w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
  return add(root, part(geo(THREE.BoxGeometry, w, h, d), material, x, y0 + h / 2, z));
}

function ball(root: THREE.Object3D, x: number, y: number, z: number, r: number, material: THREE.Material): THREE.Mesh {
  return add(root, part(geo(THREE.SphereGeometry, r, 16, 12), material, x, y, z));
}

function dome(root: THREE.Object3D, x: number, z: number, y0: number, r: number, h: number, material: THREE.Material): THREE.Mesh {
  const mesh = add(root, part(geo(THREE.SphereGeometry, r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), material, x, y0, z));
  mesh.scale.y = h / r;
  return mesh;
}

function gem(root: THREE.Object3D, x: number, y: number, z: number, r: number, material: THREE.Material, tall = 1.5): THREE.Mesh {
  const mesh = add(root, shadowless(part(geo(THREE.OctahedronGeometry, r), material, x, y, z)));
  mesh.scale.y = tall;
  return mesh;
}

function ring(root: THREE.Object3D, x: number, y: number, z: number, r: number, material: THREE.Material, tube = 0.025): THREE.Mesh {
  const mesh = add(root, part(geo(THREE.TorusGeometry, r, tube, 6, 28), material, x, y, z));
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

function lamp(root: THREE.Object3D, x: number, y: number, z: number, r: number, color: number, intensity = 2.5): THREE.Mesh {
  return shadowless(ball(root, x, y, z, r, glow(color, intensity)));
}

/** Mist, smoke and steam: the only parts allowed to drift past the footprint. */
function haze(root: THREE.Object3D, x: number, y: number, z: number, r: number, color: number, opacity: number): THREE.Mesh {
  const mesh = add(root, part(geo(THREE.SphereGeometry, r, 12, 8), basic({ color, transparent: true, opacity, depthWrite: false }), x, y, z));
  mesh.castShadow = false;
  mesh.userData.effect = true;
  return mesh;
}

/** A crackling bolt between two points, bent once so it reads as lightning. */
function zap(root: THREE.Object3D, a: V3, b: V3): THREE.Group {
  const bolt = add(root, new THREE.Group());
  const mid: V3 = [(a[0] + b[0]) / 2 + 0.05, (a[1] + b[1]) / 2 + 0.08, (a[2] + b[2]) / 2];
  rod(bolt, a, mid, 0.012, spark());
  rod(bolt, mid, b, 0.012, spark());
  return bolt;
}

const flicker = (t: number, k: number) => Math.sin(t * 31 + k * 7) + Math.sin(t * 17 + k) > -0.4;

function around(count: number, radius: number, phase = 0): [number, number][] {
  return Array.from({ length: count }, (_, k) => {
    const a = phase + (k / count) * Math.PI * 2;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });
}

function base(root: THREE.Group, size: number, color: number): void {
  const slab = part(geo(THREE.BoxGeometry, size - 0.08, 0.08, size - 0.08), stone(color), 0, 0.04, 0);
  slab.receiveShadow = true;
  root.add(slab);
}

/** Level and specialisation shown on every tower: a ring once upgraded, coloured by the branch taken. */
function rank(root: THREE.Group, height: number, radius = 0.22): (b: Building) => void {
  const ring = shadowless(part(geo(THREE.TorusGeometry, radius, 0.03, 6, 20), rankMaterial(0xffd060), 0, height, 0));
  ring.rotation.x = Math.PI / 2;
  root.add(ring);
  return (b) => {
    ring.visible = b.level >= 2;
    ring.material = rankMaterial(b.branch === 0 ? 0xff5040 : b.branch === 1 ? 0x40c0ff : 0xffd060);
  };
}

const rankMaterial = (emissive: number) => mat(0xffd060, { emissive, emissiveIntensity: 1.5, roughness: 1 });

/** True for a moment after the trap fired, to show it going off. */
function justFired(b: Building, window: number): boolean {
  const trap = BUILDINGS[b.kind].trap;
  return !!trap && trap.rearm > 0 && b.cooldown > trap.rearm - window;
}

/** A red ring on the floor once heroes know where the trap is. */
function revealMark(root: THREE.Group): (b: Building) => void {
  const ring = part(geo(THREE.TorusGeometry, 0.46, 0.025, 6, 24), glow(0xff3020), 0, 0.03, 0);
  ring.rotation.x = Math.PI / 2;
  root.add(ring);
  return (b) => (ring.visible = !!b.revealed);
}

// ---- Ember Core: grows with each era ----

/** The Core itself: pulses faster as it is hurt, with rings turning around it. */
function emberCore(root: THREE.Group, y: number, radius: number, ringRadii: number[]): (t: number, b: Building) => void {
  const core = add(root, part(geo(THREE.SphereGeometry, radius, 32, 24), mat(0x991122, { emissive: 0xff2233, emissiveIntensity: 1.2, roughness: 0.3 }), 0, y, 0));
  const ringMaterial = mat(0x552222, { emissive: 0xff4422, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.3 });
  const rings = ringRadii.map((r) => add(root, part(geo(THREE.TorusGeometry, r, 0.03, 8, 48), ringMaterial, 0, y, 0)));
  const light = add(root, new THREE.PointLight(0xff3344, 8, 9, 1.6));
  light.position.y = y + 0.65;
  const spin = [[0.7, 0.4, 0], [-0.5, 0, 0.6], [0.3, -0.6, 0.2]];
  return (t, b) => {
    const pulse = 1 + Math.sin(t * (2.5 + (1 - b.hp / b.maxHp) * 8)) * 0.07;
    core.scale.setScalar(pulse);
    light.intensity = 6 + pulse * 2;
    rings.forEach((r, k) => r.rotation.set(t * spin[k][0], t * spin[k][1], t * spin[k][2]));
  };
}

const CORNERS: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

function emberCradle(root: THREE.Group): BuildingModel {
  base(root, 3, 0x2a1a14);
  cyl(root, 0, 0, 0.08, 0.32, 0.8, 0.68, stone(0x5a4030), 16);
  for (const [x, z] of [[-0.75, 0.4], [0.7, 0.45], [0.2, 0.75], [-0.3, -0.75]]) ball(root, x, 0.2, z, 0.12, stone(0x6a5040));
  for (const [x, z] of CORNERS) {
    cyl(root, x * 1.1, z * 1.1, 0.08, 0.8, 0.06, 0.06, mat(WOOD), 6);
    lamp(root, x * 1.1, 0.92, z * 1.1, 0.06, 0xff9030);
  }
  const core = emberCore(root, 0.78, 0.42, []);
  return { root, height: 1.3, update: core };
}

function heart(root: THREE.Group): BuildingModel {
  base(root, 3, 0x3a1a1a);
  root.add(part(geo(THREE.CylinderGeometry, 0.7, 0.9, 0.5, 20), stone(0x3a3038), 0, 0.25, 0));
  for (const [x, z] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
    root.add(part(geo(THREE.BoxGeometry, 0.22, 1.3, 0.22), stone(0x2a2028), x, 0.65, z));
    root.add(part(geo(THREE.OctahedronGeometry, 0.12), glow(0xff2233), x, 1.42, z));
  }
  const core = emberCore(root, 1.35, 0.5, [0.75, 0.88]);
  return { root, height: 2.2, update: core };
}

function chainedCore(root: THREE.Group): BuildingModel {
  base(root, 3, 0x2a1a1a);
  cyl(root, 0, 0, 0.08, 0.3, 1.2, 1.1, stone(0x3a3038), 20);
  cyl(root, 0, 0, 0.38, 0.35, 0.9, 0.78, stone(0x2e2630), 20);
  for (const [x, z] of CORNERS) {
    box(root, x * 1.15, z * 1.15, 0.08, 0.3, 2.0, 0.3, stone(0x2a2028));
    for (const y of [0.6, 1.4]) box(root, x * 1.15, z * 1.15, y, 0.34, 0.08, 0.34, metal(0x4a4a54));
    gem(root, x * 1.15, 2.24, z * 1.15, 0.13, glow(0xff2233), 1.3);
    rod(root, [x * 1.15, 2.0, z * 1.15], [x * 0.42, 1.88, z * 0.42], 0.018, metal(0x7a7080));
  }
  const core = emberCore(root, 1.85, 0.56, [0.75, 0.88, 1.0]);
  return { root, height: 2.7, update: core };
}

function abyssalHeart(root: THREE.Group): BuildingModel {
  base(root, 3, 0x140a10);
  cyl(root, 0, 0, 0.08, 0.3, 1.3, 1.2, stone(OBSIDIAN), 20);
  cyl(root, 0, 0, 0.38, 0.3, 1.0, 0.9, stone(0x2a1a26), 20);
  cyl(root, 0, 0, 0.68, 0.25, 0.7, 0.62, stone(OBSIDIAN), 20);
  for (const [x, z] of CORNERS) spike(root, [x * 1.2, 0.08, z * 1.2], [x * 0.38, 3.15, z * 0.38], 0.2, mat(0x3a2230, { roughness: 0.5 }));
  const souls = add(root, new THREE.Group());
  souls.position.y = 2.2;
  for (const [x, z] of around(7, 1.05)) lamp(souls, x, 0, z, 0.05, SOUL, 3);
  const crown = add(root, new THREE.Group());
  crown.position.y = 3.2;
  for (const [x, z] of around(5, 0.35)) gem(crown, x, 0, z, 0.07, glow(0xff6080, 2), 2);
  const core = emberCore(root, 2.2, 0.64, [0.82, 0.98]);
  return {
    root,
    height: 3.5,
    update(t, b) {
      core(t, b);
      souls.rotation.y = t * 0.6;
      souls.children.forEach((s, k) => (s.position.y = Math.sin(t * 2 + k) * 0.15));
      crown.rotation.y = -t * 0.4;
    },
  };
}

// ---- Burrow: grows with its upgrade level ----

function burrow(root: THREE.Group): BuildingModel {
  base(root, 2, 0x3a2a20);
  const mound = part(geo(THREE.SphereGeometry, 0.8, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), stone(0x5a4030), 0, 0.05, 0);
  mound.scale.y = 0.7;
  root.add(mound);
  root.add(part(geo(THREE.CircleGeometry, 0.22, 16, 0, Math.PI), mat(0x050203, { side: THREE.DoubleSide }), 0, 0.06, 0.74));
  root.add(part(geo(THREE.CylinderGeometry, 0.03, 0.03, 0.5, 6), mat(0x3a2a1a), 0.45, 0.3, 0.62));
  root.add(part(geo(THREE.SphereGeometry, 0.06, 8, 6), glow(0xff9030, 2.5), 0.45, 0.58, 0.62));
  return { root, height: 0.7 };
}

function deepBurrow(root: THREE.Group): BuildingModel {
  base(root, 2, 0x3a2a20);
  cyl(root, 0, 0, 0.06, 0.14, 0.88, 0.85, stone(0x7a6048), 20);
  cyl(root, 0.35, -0.3, 0.6, 0.55, 0.1, 0.09, stone(0x6a5a50), 8);
  const smoke = [0, 1].map((k) => haze(root, 0.35, 1.3, -0.3, 0.12 + k * 0.04, 0xa09080, 0.35));
  dome(root, 0, 0, 0.2, 0.8, 0.8, stone(0x5a4030));
  for (const x of [-1, 1]) box(root, x * 0.22, 0.66, 0.2, 0.06, 0.38, 0.06, mat(WOOD));
  box(root, 0, 0.66, 0.58, 0.54, 0.06, 0.08, mat(WOOD));
  box(root, 0, 0.67, 0.2, 0.36, 0.36, 0.04, mat(0x050203));
  for (const x of [-1, 1]) {
    cyl(root, x * 0.55, 0.66, 0.06, 0.55, 0.03, 0.03, mat(0x3a2a1a), 6);
    lamp(root, x * 0.55, 0.64, 0.66, 0.06, 0xff9030);
  }
  return {
    root,
    height: 1.3,
    update(t) {
      smoke.forEach((s, k) => {
        const rise = (t * 0.25 + k * 0.5) % 1;
        s.position.set(0.35 - rise * 0.1, 1.2 + rise * 0.6, -0.3);
        s.scale.setScalar(0.6 + rise);
      });
    },
  };
}

function warren(root: THREE.Group): BuildingModel {
  base(root, 2, 0x3a2a20);
  cyl(root, 0, 0, 0.06, 0.16, 0.92, 0.9, stone(0x7a6048), 20);
  dome(root, -0.12, -0.1, 0.22, 0.78, 0.9, stone(0x5a4030));
  dome(root, 0.55, -0.45, 0.2, 0.36, 0.42, stone(0x644834));
  dome(root, -0.6, 0.35, 0.2, 0.3, 0.34, stone(0x644834));
  for (const x of [-1, 1]) box(root, -0.12 + x * 0.24, 0.6, 0.22, 0.07, 0.44, 0.07, mat(WOOD));
  box(root, -0.12, 0.6, 0.64, 0.6, 0.07, 0.09, mat(WOOD));
  box(root, -0.12, 0.61, 0.22, 0.4, 0.42, 0.04, mat(0x050203));
  box(root, 0.55, -0.12, 0.22, 0.2, 0.2, 0.03, mat(0x050203));
  cyl(root, 0.35, 0.48, 0.06, 0.12, 0.2, 0.14, goldPile(), 8);
  cyl(root, 0.2, -0.55, 0.7, 0.6, 0.11, 0.1, stone(0x6a5a50), 8);
  const smoke = [0, 1, 2].map((k) => haze(root, 0.2, 1.4, -0.55, 0.12 + k * 0.03, 0xa09080, 0.35));
  for (const [x, z] of [[-0.68, 0.7], [0.7, 0.7]]) {
    cyl(root, x, z, 0.06, 0.6, 0.03, 0.03, mat(0x3a2a1a), 6);
    lamp(root, x, 0.7, z, 0.065, 0xff9030);
  }
  return {
    root,
    height: 1.45,
    update(t) {
      smoke.forEach((s, k) => {
        const rise = (t * 0.25 + k / 3) % 1;
        s.position.set(0.2 - rise * 0.1, 1.35 + rise * 0.6, -0.55);
        s.scale.setScalar(0.6 + rise);
      });
    },
  };
}

function greatWarren(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2e221a);
  const wall = stone(0x6a5a50);
  cyl(root, 0, 0, 0.06, 0.24, 0.95, 0.92, wall, 24);
  for (const [x, z] of CORNERS) cyl(root, x * 0.78, z * 0.78, 0.06, 0.5, 0.13, 0.11, stone(0x4a4048), 8);
  dome(root, 0, -0.05, 0.3, 0.8, 1.05, stone(0x5a4030));
  dome(root, 0, -0.05, 1.05, 0.42, 0.32, stone(0x6a4c36));
  for (const [x, z, yaw] of [[0, 0.68, 0], [-0.68, 0, -Math.PI / 2], [0.68, 0, Math.PI / 2]]) {
    const door = new THREE.Group();
    door.position.set(x, 0, z);
    door.rotation.y = yaw;
    root.add(door);
    for (const side of [-1, 1]) box(door, side * 0.22, 0, 0.3, 0.07, 0.42, 0.07, mat(WOOD));
    box(door, 0, 0, 0.7, 0.54, 0.07, 0.09, mat(WOOD));
    box(door, 0, 0.01, 0.3, 0.36, 0.4, 0.04, mat(0x050203));
  }
  cyl(root, -0.42, 0.62, 0.3, 0.14, 0.18, 0.12, goldPile(), 8);
  cyl(root, 0.45, 0.6, 0.3, 0.12, 0.15, 0.1, goldPile(), 8);
  cyl(root, 0, -0.05, 1.3, 0.35, 0.12, 0.1, stone(0x4a4048), 8);
  const ember = lamp(root, 0, 1.72, -0.05, 0.1, 0xff7020, 3);
  const smoke = [0, 1, 2].map((k) => haze(root, 0, 1.9, -0.05, 0.14 + k * 0.03, 0x908070, 0.35));
  for (const [x, z] of CORNERS) lamp(root, x * 0.78, 0.62, z * 0.78, 0.06, 0xff9030);
  return {
    root,
    height: 1.9,
    update(t) {
      ember.scale.setScalar(1 + Math.sin(t * 3) * 0.15);
      smoke.forEach((s, k) => {
        const rise = (t * 0.25 + k / 3) % 1;
        s.position.set(rise * 0.1, 1.8 + rise * 0.7, -0.05);
        s.scale.setScalar(0.6 + rise);
      });
    },
  };
}

// ---- Economy buildings: grow with each era ----

function stockpile(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2018);
  for (const [w, d, x, z] of [[1.6, 0.06, 0, -0.78], [1.6, 0.06, 0, 0.78], [0.06, 1.5, -0.78, 0], [0.06, 1.5, 0.78, 0]]) box(root, x, z, 0.08, w, 0.2, d, mat(0x5a4030));
  cyl(root, -0.3, -0.2, 0.08, 0.32, 0.32, 0, goldPile(), 8);
  cyl(root, 0.32, 0.1, 0.08, 0.26, 0.28, 0, stone(0x8a8a8a), 7);
  return { root, height: 0.45 };
}

function storage(root: THREE.Group): BuildingModel {
  base(root, 2, 0x3a3030);
  const wall = stone(0x6a5a50);
  for (const [w, d, x, z] of [[1.7, 0.15, 0, -0.78], [1.7, 0.15, 0, 0.78], [0.15, 1.4, -0.78, 0], [0.15, 1.4, 0.78, 0]]) {
    root.add(part(geo(THREE.BoxGeometry, w, 0.35, d), wall, x, 0.25, z));
  }
  root.add(part(geo(THREE.ConeGeometry, 0.35, 0.4, 8), goldPile(), -0.3, 0.28, -0.2));
  root.add(part(geo(THREE.ConeGeometry, 0.3, 0.32, 7), stone(0x8a8a8a), 0.32, 0.24, 0.1));
  root.add(part(geo(THREE.BoxGeometry, 0.25, 0.22, 0.25), mat(0x9aa8b8, { metalness: 0.8, roughness: 0.3 }), -0.1, 0.19, 0.35));
  return { root, height: 0.6 };
}

function hoardYard(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2e2a2e);
  for (const [w, d, x, z] of [[1.7, 0.15, 0, -0.78], [1.4, 0.15, 0, 0.78], [0.15, 1.4, -0.78, 0], [0.15, 1.4, 0.78, 0]]) box(root, x, z, 0.08, w, 0.5, d, stone(0x5a5058));
  for (const [x, z] of CORNERS) box(root, x * 0.8, z * 0.8, 0.08, 0.2, 0.8, 0.2, stone(0x4a4048));
  box(root, 0.6, -0.55, 0.08, 0.1, 1.45, 0.1, mat(0x5a4030));
  rod(root, [0.6, 1.5, -0.55], [-0.1, 1.45, -0.1], 0.035, mat(0x6a4a2a));
  const rope = rod(root, [-0.1, 1.45, -0.1], [-0.1, 0.97, -0.1], 0.008, mat(0xaaaaaa));
  const crate = box(root, -0.1, -0.1, 0.75, 0.22, 0.2, 0.22, mat(0x9aa8b8, { metalness: 0.8, roughness: 0.3 }));
  cyl(root, -0.35, -0.25, 0.08, 0.6, 0.45, 0, goldPile(), 8);
  for (const [x, z] of [[0.35, 0.05], [0.5, 0.15], [0.28, 0.25]]) gem(root, x, 0.3, z, 0.08, crystalMat(), 2.4);
  return {
    root,
    height: 1.5,
    update(t) {
      const lift = (Math.sin(t * 0.6) + 1) * 0.15;
      crate.position.y = 0.85 + lift;
      rope.scale.y = 0.48 - lift;
      rope.position.y = 1.45 - rope.scale.y / 2;
    },
  };
}

function abyssalVault(root: THREE.Group): BuildingModel {
  base(root, 2, 0x140e14);
  for (const [w, d, x, z] of [[1.6, 0.2, 0, -0.75], [1.2, 0.2, 0, 0.75], [0.2, 1.3, -0.75, 0], [0.2, 1.3, 0.75, 0]]) box(root, x, z, 0.08, w, 0.7, d, stone(OBSIDIAN));
  for (const [x, z] of CORNERS) {
    cyl(root, x * 0.78, z * 0.78, 0.08, 1.3, 0.17, 0.15, stone(0x2a1a26), 8);
    cyl(root, x * 0.78, z * 0.78, 1.38, 0.42, 0.2, 0, mat(0x3a2230), 8);
    lamp(root, x * 0.78, 1.0, z * 0.78 + z * 0.16, 0.035, SOUL);
  }
  cyl(root, -0.15, -0.15, 0.08, 1.05, 0.55, 0, goldPile(), 10);
  const jars = [[0.4, -0.3], [0.5, 0.05]].map(([x, z]) => {
    cyl(root, x, z, 0.75, 0.3, 0.09, 0.09, mat(0x8050c0, { transparent: true, opacity: 0.5 }), 10);
    return lamp(root, x, 0.9, z, 0.05, SOUL, 3);
  });
  box(root, 0, 0.86, 0.08, 0.42, 0.5, 0.02, mat(0x0a0608));
  for (const x of [-0.12, 0, 0.12]) rod(root, [x, 0.1, 0.88], [x, 0.56, 0.88], 0.012, metal(0x6a6070));
  return { root, height: 1.8, update: (t) => jars.forEach((j, k) => j.scale.setScalar(1 + Math.sin(t * 3 + k * 2) * 0.25)) };
}

/** A glowing fungus: the farm's crop. */
function mushroom(root: THREE.Object3D, x: number, z: number, y0: number, h: number, r: number): void {
  cyl(root, x, z, y0, h, 0.03, 0.03, mat(0xd8d0b8), 6);
  dome(root, x, z, y0 + h, r, r * 0.6, glow(0x30d0b0, 1.2));
}

function wildPatch(root: THREE.Group): BuildingModel {
  base(root, 2, 0x221a12);
  for (const [x, z, h] of [[-0.5, -0.4, 0.12], [0.2, -0.5, 0.1], [0.55, -0.1, 0.14], [-0.3, 0.15, 0.1], [0.3, 0.35, 0.12], [-0.55, 0.55, 0.1]]) mushroom(root, x, z, 0.08, h, 0.09);
  return { root, height: 0.3 };
}

function farm(root: THREE.Group): BuildingModel {
  base(root, 2, 0x221a12);
  for (const z of [-0.55, 0, 0.55]) {
    box(root, 0, z, 0.08, 1.5, 0.1, 0.38, stone(0x3a2a1a));
    [-0.5, -0.15, 0.2, 0.55].forEach((x, k) => mushroom(root, x, z, 0.18, 0.12 + ((k + Math.round(z * 2)) % 3 + 3) % 3 * 0.04, 0.12));
  }
  box(root, 0.85, 0, 0.08, 0.15, 0.14, 1.2, mat(0x4a3a2a));
  box(root, 0.85, 0, 0.2, 0.09, 0.02, 1.1, mat(0x3a80b0, { roughness: 0.1 }));
  return { root, height: 0.5 };
}

function terracedGrove(root: THREE.Group): BuildingModel {
  base(root, 2, 0x221a12);
  box(root, 0, -0.5, 0.08, 1.7, 0.3, 0.7, stone(0x4a3a2a));
  for (const x of [-0.6, -0.25, 0.4, 0.7]) mushroom(root, x, -0.55, 0.38, 0.18, 0.13);
  cyl(root, 0, 0.05, 0.08, 0.7, 0.1, 0.08, mat(0xd8d0b8), 8);
  const cap = dome(root, 0, 0.05, 0.75, 0.38, 0.3, glow(0x30d0b0, 1.4));
  box(root, 0, 0.5, 0.08, 1.5, 0.1, 0.5, stone(0x3a2a1a));
  for (const x of [-0.55, -0.25, 0.3, 0.6]) mushroom(root, x, 0.5, 0.18, 0.16, 0.13);
  for (const x of [-1, 1]) {
    cyl(root, x * 0.85, 0.15, 0.08, 0.5, 0.025, 0.025, mat(0x3a2a1a), 6);
    lamp(root, x * 0.85, 0.6, 0.15, 0.04, 0xff9030);
  }
  return { root, height: 1.2, update: (t) => (cap.scale.x = cap.scale.z = 1 + Math.sin(t * 1.3) * 0.04) };
}

function canopyGrove(root: THREE.Group): BuildingModel {
  base(root, 2, 0x1a1410);
  for (const z of [-0.55, 0.55]) for (const x of [-0.6, -0.3, 0.3, 0.6]) mushroom(root, x, z, 0.08, 0.2 + (z > 0 ? 0.02 : 0), 0.12);
  cyl(root, 0, -0.05, 0.08, 1.35, 0.22, 0.14, mat(0xd8d0b8), 12);
  dome(root, 0, -0.05, 1.4, 0.92, 0.5, glow(0x2ab89a, 1.1));
  for (const [x, z] of [[-0.4, 0.3], [0.3, 0.4], [0, 0.6], [0.55, 0.1], [-0.6, 0]]) lamp(root, x, 1.55, z, 0.03, 0xd0fff0, 3);
  const spores = [[-0.5, 0.3], [0.45, 0.2], [-0.2, 0.5], [0.6, 0.5], [-0.7, 0]].map(([x, z]) => lamp(root, x, 1, z, 0.025, 0xa0fff0, 3));
  return {
    root,
    height: 2.0,
    update(t) {
      spores.forEach((s, k) => (s.position.y = 1.3 - ((t * 0.15 + k * 0.23) % 1) * 1.2));
    },
  };
}

function quarry(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2622);
  const rock = stone(0x8a8070);
  const blocks = [[-0.45, -0.4, 0.5], [0.4, -0.45, 0.35], [-0.1, 0.1, 0.7], [0.5, 0.4, 0.45], [-0.5, 0.5, 0.3]];
  for (const [x, z, s] of blocks) root.add(part(geo(THREE.DodecahedronGeometry, s / 2), rock, x, 0.08 + s / 3, z));
  return { root, height: 0.6 };
}

function quarryYard(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2622);
  for (const x of [-1, 1]) box(root, x * 0.7, -0.6, 0.08, 0.08, 0.9, 0.08, mat(0x5a4030));
  box(root, 0, -0.6, 0.9, 1.5, 0.08, 0.08, mat(0x5a4030));
  box(root, -0.35, -0.3, 0.08, 0.38, 0.3, 0.38, stone(0x8a8070));
  box(root, -0.35, -0.3, 0.38, 0.38, 0.3, 0.38, stone(0x9a9080));
  box(root, 0.35, 0.05, 0.08, 0.38, 0.3, 0.38, stone(0x8a8070));
  ball(root, -0.1, 0.2, 0.55, 0.13, stone(0x8a8070));
  ball(root, 0.55, 0.15, 0.6, 0.09, stone(0x8a8070));
  return { root, height: 0.95 };
}

function cutFace(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2622);
  box(root, 0, -0.6, 0.08, 1.8, 1.25, 0.6, stone(0x7a7060));
  box(root, 0, -0.2, 0.08, 1.8, 0.6, 0.25, stone(0x8a8070));
  box(root, 0.7, 0.45, 0.08, 0.1, 1.5, 0.1, mat(0x5a4030));
  rod(root, [0.7, 1.55, 0.45], [-0.05, 1.45, 0.3], 0.035, mat(0x6a4a2a));
  const rope = rod(root, [-0.05, 1.45, 0.3], [-0.05, 0.92, 0.3], 0.008, mat(0xaaaaaa));
  const block = box(root, -0.05, 0.3, 0.7, 0.3, 0.22, 0.3, stone(0x9a9080));
  box(root, -0.5, 0.45, 0.08, 0.38, 0.3, 0.38, stone(0x8a8070));
  box(root, 0.3, 0.6, 0.08, 0.3, 0.25, 0.3, stone(0x8a8070));
  return {
    root,
    height: 1.55,
    update(t) {
      const drop = (Math.sin(t * 0.5) + 1) * 0.2;
      block.position.y = 0.81 - drop;
      rope.scale.y = 0.53 + drop;
      rope.position.y = 1.45 - rope.scale.y / 2;
    },
  };
}

function runeQuarry(root: THREE.Group): BuildingModel {
  base(root, 2, 0x1e1a1c);
  box(root, 0, -0.6, 0.08, 1.85, 1.75, 0.6, stone(0x4a4048));
  const runes = [[-0.6, 1.4], [-0.2, 1.1], [0.5, 1.5], [0.6, 0.8]].map(([x, y]) => box(root, x, -0.29, y, 0.15, 0.04, 0.02, glow(SOUL, 2)));
  for (const [x, y] of [[-0.6, 1.25], [0.5, 1.35]]) box(root, x, -0.29, y, 0.04, 0.3, 0.02, glow(SOUL, 2));
  for (const x of [-0.5, 0]) box(root, x, 0, 0.08, 0.08, 1.7, 0.08, metal(0x3a3a44));
  box(root, -0.25, 0, 1.7, 0.6, 0.1, 0.12, metal(0x3a3a44));
  cyl(root, -0.25, 0, 0.85, 0.5, 0.12, 0.12, metal(0x5a5a66), 10);
  const bit = add(root, part(geo(THREE.ConeGeometry, 0.12, 0.35, 10), metal(0x8a8a96), -0.25, 0.68, 0));
  bit.rotation.x = Math.PI;
  lamp(root, -0.25, 0.48, 0.05, 0.05, 0xff9030);
  for (const z of [0.45, 0.6]) rod(root, [-0.9, 0.1, z], [0.9, 0.1, z], 0.012, metal(0x6a6070));
  box(root, 0.45, 0.52, 0.12, 0.4, 0.2, 0.28, mat(0x3a3030));
  ball(root, 0.4, 0.38, 0.5, 0.1, stone(0x9a9080));
  ball(root, 0.55, 0.38, 0.55, 0.09, stone(0x9a9080));
  return {
    root,
    height: 2.0,
    update(t) {
      bit.rotation.y = t * 8;
      runes.forEach((r, k) => (r.visible = Math.sin(t * 1.5 + k * 1.7) > -0.6));
    },
  };
}

/** The ember every brazier carries: bobs and turns, and only burns once the brazier is built. */
function ember(root: THREE.Group, y: number, r: number): (t: number, b: Building) => void {
  const gemMesh = gem(root, 0, y, 0, r, glow(0xffb030, 3), 1.3);
  return (t, b) => {
    gemMesh.position.y = y + Math.sin(t * 1.7) * 0.06;
    gemMesh.rotation.y = t * 1.5;
    gemMesh.visible = b.built;
  };
}

function brazierPole(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a1a14);
  cyl(root, 0, 0, 0.08, 0.8, 0.05, 0.04, mat(WOOD), 6);
  cyl(root, 0, 0, 0.85, 0.12, 0.08, 0.16, metal(0x3a3030), 10);
  const flame = lamp(root, 0, 1.02, 0, 0.08, 0xffb030, 3);
  return {
    root,
    height: 1.1,
    update(t, b) {
      flame.scale.setScalar(1 + Math.sin(t * 11) * 0.15);
      flame.visible = b.built;
    },
  };
}

function relay(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a1a14);
  root.add(part(geo(THREE.CylinderGeometry, 0.22, 0.3, 0.2, 6), stone(0x3a3030), 0, 0.18, 0));
  root.add(part(geo(THREE.CylinderGeometry, 0.06, 0.12, 0.9, 6), stone(0x2a2028), 0, 0.73, 0));
  const band = part(geo(THREE.TorusGeometry, 0.2, 0.025, 6, 20), mat(0x6a4a20, { metalness: 0.8, roughness: 0.3 }), 0, 1.1, 0);
  band.rotation.x = Math.PI / 2;
  root.add(band);
  return { root, height: 1.5, update: ember(root, 1.35, 0.13) };
}

function ironBrazier(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a1a14);
  cyl(root, 0, 0, 0.08, 0.3, 0.34, 0.28, stone(0x3a3030), 6);
  cyl(root, 0, 0, 0.38, 1.25, 0.14, 0.07, stone(0x2a2028), 6);
  for (const y of [0.7, 1.1]) ring(root, 0, y, 0, 0.12, metal(0x6a6a76), 0.03);
  const brass = mat(0x6a4a20, { metalness: 0.8, roughness: 0.3 });
  const rings = [ring(root, 0, 1.5, 0, 0.26, brass), ring(root, 0, 1.65, 0, 0.2, brass)];
  const show = ember(root, 1.9, 0.17);
  return {
    root,
    height: 2.1,
    update(t, b) {
      show(t, b);
      rings[0].rotation.z = t * 0.8;
      rings[1].rotation.z = -t * 1.1;
    },
  };
}

function abyssBeacon(root: THREE.Group): BuildingModel {
  base(root, 1, 0x140a10);
  cyl(root, 0, 0, 0.08, 0.3, 0.38, 0.3, stone(OBSIDIAN), 6);
  cyl(root, 0, 0, 0.38, 1.7, 0.17, 0, mat(0x2a1a24, { roughness: 0.4 }), 6);
  const shards = add(root, new THREE.Group());
  shards.position.y = 2.05;
  const bolts: THREE.Group[] = [];
  for (const [x, z] of around(3, 0.32)) {
    gem(shards, x, 0, z, 0.06, glow(SOUL, 2), 2);
    bolts.push(zap(shards, [0, 0.3, 0], [x, 0, z]));
  }
  const show = ember(root, 2.35, 0.2);
  return {
    root,
    height: 2.6,
    update(t, b) {
      show(t, b);
      shards.rotation.y = -t * 0.9;
      bolts.forEach((bolt, k) => (bolt.visible = b.built && flicker(t, k)));
    },
  };
}

function archive(root: THREE.Group): BuildingModel {
  base(root, 2, 0x221a2a);
  root.add(part(geo(THREE.BoxGeometry, 1.3, 1, 1.3), stone(0x3a3448), 0, 0.58, 0));
  const top = part(geo(THREE.ConeGeometry, 1.05, 0.7, 4), mat(0x2a1a3a), 0, 1.43, 0);
  top.rotation.y = Math.PI / 4;
  root.add(top);
  for (const x of [-0.35, 0, 0.35]) root.add(part(geo(THREE.BoxGeometry, 0.18, 0.4, 0.02), glow(0x9a5cff, 1), x, 0.65, 0.66));
  const orb = part(geo(THREE.SphereGeometry, 0.17, 16, 12), glow(0xb070ff, 2.5), 0, 2.15, 0);
  root.add(orb);
  return { root, height: 2.3, update: (t) => (orb.position.y = 2.15 + Math.sin(t * 2) * 0.08) };
}

/** A pyramid roof, `w` wide at its base. */
function roof(root: THREE.Group, y0: number, w: number, h: number, material: THREE.Material): void {
  const top = add(root, part(geo(THREE.ConeGeometry, (w / 2) * Math.SQRT2, h, 4), material, 0, y0 + h / 2, 0));
  top.rotation.y = Math.PI / 4;
}

function tieredArchive(root: THREE.Group): BuildingModel {
  base(root, 2, 0x221a2a);
  box(root, 0, 0, 0.08, 1.4, 0.9, 1.4, stone(0x3a3448));
  for (const x of [-0.4, 0, 0.4]) box(root, x, 0.71, 0.35, 0.18, 0.4, 0.02, glow(0x9a5cff, 1));
  box(root, 0, 0, 0.98, 1.0, 0.7, 1.0, stone(0x342e42));
  for (const x of [-0.22, 0.22]) box(root, x, 0.51, 1.15, 0.14, 0.35, 0.02, glow(0xb070ff, 1.2));
  roof(root, 1.68, 1.15, 0.85, mat(0x2a1a3a));
  const books = add(root, new THREE.Group());
  books.position.y = 1.4;
  for (const [x, z] of around(5, 0.82)) box(books, x, z, 0, 0.12, 0.04, 0.09, mat(0x8a4a3a));
  const orb = lamp(root, 0, 2.75, 0, 0.16, SOUL);
  return {
    root,
    height: 2.9,
    update(t) {
      orb.position.y = 2.75 + Math.sin(t * 2) * 0.08;
      books.rotation.y = t * 0.5;
      books.children.forEach((book, k) => (book.position.y = Math.sin(t * 2 + k) * 0.1));
    },
  };
}

function forbiddenLibrary(root: THREE.Group): BuildingModel {
  base(root, 2, 0x180f1e);
  box(root, 0, 0, 0.08, 1.45, 0.8, 1.45, stone(0x2e2840));
  for (const x of [-0.42, 0, 0.42]) box(root, x, 0.735, 0.3, 0.18, 0.38, 0.02, glow(0xb070ff, 1.2));
  box(root, 0, 0, 0.88, 1.1, 0.7, 1.1, stone(0x2a2438));
  for (const x of [-0.25, 0.25]) box(root, x, 0.56, 1.03, 0.14, 0.35, 0.02, glow(0xc090ff, 1.4));
  box(root, 0, 0, 1.58, 0.75, 0.6, 0.75, stone(0x262034));
  box(root, 0, 0.385, 1.72, 0.12, 0.3, 0.02, glow(0xe0b0ff, 1.6));
  roof(root, 2.18, 0.85, 0.85, mat(0x2a1a3a));
  const runes = ring(root, 0, 3.15, 0, 0.5, glow(SOUL, 2), 0.02);
  const orb = lamp(root, 0, 3.15, 0, 0.18, SOUL);
  return {
    root,
    height: 3.4,
    update(t) {
      runes.rotation.set(Math.PI / 2 + Math.sin(t * 0.7) * 0.3, Math.cos(t * 0.5) * 0.3, t);
      orb.scale.setScalar(1 + Math.sin(t * 2.5) * 0.08);
    },
  };
}

function forge(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2420);
  root.add(part(geo(THREE.BoxGeometry, 1.5, 0.8, 1.1), stone(0x4a3e38), 0, 0.48, -0.2));
  root.add(part(geo(THREE.CylinderGeometry, 0.16, 0.2, 1.7, 10), stone(0x3a302a), 0.5, 0.93, -0.45));
  root.add(part(geo(THREE.BoxGeometry, 0.5, 0.35, 0.02), glow(0xff7020, 3), 0, 0.33, 0.36));
  root.add(part(geo(THREE.BoxGeometry, 0.35, 0.18, 0.18), mat(0x2a2a30, { metalness: 0.9, roughness: 0.35 }), -0.3, 0.27, 0.6));
  const fire = part(geo(THREE.SphereGeometry, 0.1, 8, 6), glow(0xff9030, 3), 0.5, 1.82, -0.45);
  root.add(fire);
  return { root, height: 1.8, update: (t) => fire.scale.setScalar(1 + Math.sin(t * 9) * 0.25) };
}

function greatForge(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2420);
  const fires = [-1, 1].map((x) => {
    cyl(root, x * 0.5, -0.5, 0.08, 2.2, 0.2, 0.16, stone(0x3a302a), 10);
    return lamp(root, x * 0.5, 2.32, -0.5, 0.1, 0xff9030, 3);
  });
  box(root, 0, -0.2, 0.08, 1.6, 1.0, 1.1, stone(0x4a3e38));
  box(root, 0, 0.36, 0.16, 0.6, 0.45, 0.02, glow(0xff7020, 3));
  box(root, 0.7, 0.55, 0.08, 0.25, 0.3, 0.3, mat(0x6a4a2a));
  box(root, -0.4, 0.6, 0.08, 0.45, 0.24, 0.22, metal(0x2a2a30));
  const sparks = [[-0.5, 0.65], [-0.3, 0.7], [-0.45, 0.6]].map(([x, z]) => lamp(root, x, 0.4, z, 0.02, 0xffd060, 3));
  return {
    root,
    height: 2.4,
    update(t) {
      fires.forEach((f, k) => f.scale.setScalar(1 + Math.sin(t * 9 + k * 2) * 0.25));
      sparks.forEach((s, k) => {
        const p = (t * 1.6 + k * 0.33) % 1;
        s.position.y = 0.36 + p * 0.45;
        s.visible = p < 0.8;
      });
    },
  };
}

function abyssFoundry(root: THREE.Group): BuildingModel {
  base(root, 2, 0x140e10);
  const fires = [-1, 1].map((x) => {
    cyl(root, x * 0.55, -0.55, 0.08, 2.6, 0.22, 0.17, stone(0x2a2028), 10);
    return lamp(root, x * 0.55, 2.75, -0.55, 0.14, 0xff5a10, 3);
  });
  box(root, 0, -0.25, 0.08, 1.6, 1.2, 1.0, stone(OBSIDIAN));
  rod(root, [-0.6, 0.15, 0.26], [-0.4, 1.0, 0.26], 0.015, glow(0xff5a10, 2.5));
  rod(root, [0.6, 0.2, 0.26], [0.35, 1.1, 0.26], 0.015, glow(0xff5a10, 2.5));
  box(root, 0, 0.26, 0.08, 0.6, 0.55, 0.02, glow(0xff7020, 3));
  for (const x of [-1, 1]) box(root, x * 0.65, 0.5, 0.08, 0.08, 1.6, 0.08, metal(0x3a3a44));
  box(root, 0, 0.5, 1.6, 1.4, 0.08, 0.08, metal(0x3a3a44));
  const crucible = add(root, new THREE.Group());
  crucible.position.set(0, 1.6, 0.5);
  rod(crucible, [0, 0, 0], [0, -0.4, 0], 0.01, metal(0x8a8090));
  cyl(crucible, 0, 0, -0.72, 0.32, 0.14, 0.24, metal(0x2a2a30), 12);
  const melt = add(crucible, part(geo(THREE.CircleGeometry, 0.22, 16), glow(0xff7020, 3), 0, -0.39, 0));
  melt.rotation.x = -Math.PI / 2;
  rod(root, [0, 0.09, 0.62], [0, 0.09, 0.98], 0.04, glow(0xff5a10, 2.5));
  return {
    root,
    height: 2.9,
    update(t) {
      fires.forEach((f, k) => f.scale.setScalar(1 + Math.sin(t * 9 + k * 2) * 0.3));
      crucible.rotation.z = Math.sin(t * 0.8) * 0.06;
    },
  };
}

/** A crypt of bone where the craft of the physical towers is studied: four rib pillars around a skull. */
function boneSanctum(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2028);
  box(root, 0, 0, 0.08, 1.3, 0.7, 1.3, stone(0x3a3034));
  for (const [x, z] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) boneRod(root, [x, 0.1, z], [x * 0.5, 1.6, z * 0.5], 0.05);
  ball(root, 0, 1.05, 0, 0.26, mat(BONE));
  eyes(root, 1.08, 0.22, 0.09, 0.045, 0xff3322);
  const soul = lamp(root, 0, 1.75, 0, 0.1, SOUL);
  return { root, height: 1.9, update: (t) => (soul.position.y = 1.75 + Math.sin(t * 2) * 0.06) };
}

// ---- unchanging: the heroes' portal and the traps ----

function portal(root: THREE.Group): BuildingModel {
  base(root, 3, 0x3a3a44);
  const rock = stone(0x8a8a96);
  for (const x of [-1, 1]) root.add(part(geo(THREE.BoxGeometry, 0.4, 2, 0.5), rock, x, 1.05, 0));
  const arch = part(geo(THREE.TorusGeometry, 1, 0.22, 8, 20, Math.PI), rock, 0, 2.05, 0);
  root.add(arch);
  const swirl = part(geo(THREE.CircleGeometry, 0.95, 32), mat(0x6aa8ff, { emissive: 0x6aa8ff, emissiveIntensity: 2.2, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }), 0, 1.45, 0);
  swirl.scale.y = 1.3;
  root.add(swirl);
  return { root, height: 3.3, update: (t) => (swirl.rotation.z = t * 1.5) };
}

function spikes(root: THREE.Group): BuildingModel {
  root.add(part(geo(THREE.BoxGeometry, 0.86, 0.05, 0.86), mat(0x3a3a40, { metalness: 0.7, roughness: 0.4 }), 0, 0.025, 0));
  const set = new THREE.Group();
  const steel = mat(0xc8ccd4, { metalness: 0.9, roughness: 0.25 });
  for (const x of [-0.25, 0, 0.25]) for (const z of [-0.25, 0, 0.25]) set.add(part(geo(THREE.ConeGeometry, 0.05, 0.4, 6), steel, x, 0.2, z));
  root.add(set);
  const mark = revealMark(root);
  return {
    root,
    height: 0.5,
    update(_t, b) {
      set.position.y = justFired(b, 0.6) ? 0 : -0.3;
      mark(b);
    },
  };
}

function tar(root: THREE.Group): BuildingModel {
  const pool = part(geo(THREE.CircleGeometry, 0.44, 24), mat(0x0a0806, { roughness: 0.08, metalness: 0.3 }), 0, 0.02, 0);
  pool.rotation.x = -Math.PI / 2;
  root.add(pool);
  const bubbles = [0, 1, 2].map((k) => part(geo(THREE.SphereGeometry, 0.05, 8, 6), mat(0x1a1410, { roughness: 0.1 }), -0.15 + k * 0.15, 0.02, 0.1 - k * 0.1));
  root.add(...bubbles);
  const mark = revealMark(root);
  return {
    root,
    height: 0.2,
    update(t, b) {
      bubbles.forEach((s, k) => s.scale.setScalar(0.4 + ((t * 0.7 + k * 0.33) % 1)));
      mark(b);
    },
  };
}

function vent(root: THREE.Group): BuildingModel {
  root.add(part(geo(THREE.CylinderGeometry, 0.4, 0.44, 0.06, 16), stone(0x2a2420), 0, 0.03, 0));
  root.add(part(geo(THREE.CircleGeometry, 0.3, 16), glow(0xff5a10, 0.8), 0, 0.065, 0).rotateX(-Math.PI / 2));
  for (const x of [-0.15, 0, 0.15]) root.add(part(geo(THREE.BoxGeometry, 0.04, 0.04, 0.62), mat(0x1a1a1a, { metalness: 0.8 }), x, 0.08, 0));
  const flame = new THREE.Mesh(
    geo(THREE.ConeGeometry, 0.32, 1.1, 12, 1, true),
    basic({ color: 0xff7a20, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  flame.position.y = 0.6;
  root.add(flame);
  const mark = revealMark(root);
  return {
    root,
    height: 0.2,
    update(t, b) {
      mark(b);
      flame.visible = justFired(b, 0.8);
      flame.scale.set(1 + Math.sin(t * 30) * 0.1, 1, 1 + Math.cos(t * 27) * 0.1);
    },
  };
}

function sporePod(root: THREE.Group): BuildingModel {
  root.add(part(geo(THREE.CircleGeometry, 0.42, 16), stone(0x2a2218), 0, 0.02, 0).rotateX(-Math.PI / 2));
  const pod = part(geo(THREE.SphereGeometry, 0.2, 12, 8), mat(0x6a7a30, { roughness: 0.6 }), 0, 0.1, 0);
  pod.scale.y = 0.7;
  root.add(pod);
  for (const [x, z] of [[-0.2, 0.15], [0.22, -0.1], [0.05, -0.25]]) root.add(part(geo(THREE.SphereGeometry, 0.04, 6, 4), glow(0x9aff40, 0.8), x, 0.12, z));
  const cloud = new THREE.Mesh(geo(THREE.SphereGeometry, 1, 16, 10), basic({ color: 0x8acc30, transparent: true, opacity: 0.35, depthWrite: false }));
  cloud.userData.effect = true;
  root.add(cloud);
  const { radius, rearm } = BUILDINGS.spore.trap!;
  const mark = revealMark(root);
  return {
    root,
    height: 0.25,
    update(t, b) {
      mark(b);
      cloud.visible = justFired(b, 1.2);
      const grow = radius * (0.5 + Math.min(1, (rearm - b.cooldown) / 1.2) * 0.5);
      cloud.scale.set(grow, grow * 0.4, grow);
      pod.scale.setScalar(1 + Math.sin(t * 2) * 0.05);
      pod.scale.y *= 0.7;
    },
  };
}

/** A covered hole; once a hero has fallen in, the cover is gone until a Digling digs it out again. */
function pitfall(root: THREE.Group): BuildingModel {
  root.add(part(geo(THREE.CircleGeometry, 0.4, 20), mat(0x050403, { roughness: 1 }), 0, 0.015, 0).rotateX(-Math.PI / 2));
  const cover = part(geo(THREE.BoxGeometry, 0.84, 0.04, 0.84), mat(0x6a5030, { roughness: 1 }), 0, 0.03, 0);
  root.add(cover);
  const mark = revealMark(root);
  return {
    root,
    height: 0.2,
    update(_t, b) {
      cover.visible = !b.sprung;
      mark(b);
    },
  };
}

/** A stepped altar with a hovering ember, taller with each level; `flame` tells the specialisations apart. */
function emberShrine(tiers: number, flame: number): MakeBuilding {
  return (root) => {
    base(root, 1, 0x2a1a14);
    for (let k = 0; k < tiers; k++) box(root, 0, 0, 0.08 + k * 0.2, 0.8 - k * 0.18, 0.2, 0.8 - k * 0.18, stone(0x3a2c28));
    const top = 0.08 + tiers * 0.2;
    const show = rank(root, top + 0.02, 0.18);
    const fire = lamp(root, 0, top + 0.3, 0, 0.12, flame, 3);
    return {
      root,
      height: top + 0.5,
      update(t, b) {
        fire.position.y = top + 0.3 + Math.sin(t * 1.7) * 0.05;
        fire.visible = b.built;
        show(b);
      },
    };
  };
}

/** A lookout on stilts with a lantern that swings as it keeps watch. */
function watchPost(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a1a14);
  for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) cyl(root, x, z, 0.08, 1.1, 0.04, 0.04, mat(WOOD), 6);
  box(root, 0, 0, 1.15, 0.8, 0.08, 0.8, mat(WOOD));
  cyl(root, 0, 0, 1.4, 0.4, 0.55, 0, mat(0x3a2418), 4);
  const lantern = lamp(root, 0, 1.3, 0, 0.07, 0xffc060, 2.5);
  return {
    root,
    height: 1.8,
    update(t, b) {
      lantern.position.x = Math.sin(t * 1.3) * 0.08;
      lantern.visible = b.built;
    },
  };
}
type MakeBuilding = (root: THREE.Group) => BuildingModel;

/**
 * Every look a building can take, smallest first. Each one stands on the same footprint;
 * a building grows taller and more imposing, never wider.
 */
const STAGES: Record<BuildingKind, MakeBuilding[]> = {
  bonetower: [bonePost, boneSpire, marrowSniper, splinterVolley],
  hextower: [hexStone, greaterHex, curseSpire, soulSiphon],
  mortar: [sporePot, heavyMortar, plagueMortar, boulderThrower],
  totem: [gloomPost, deepGloom, dreadTotem, hushTotem],
  drum: [drumPost, warDrum, quakeDrum, boneBurstDrum],
  geyser: [spring, greatGeyser, steamVent, whirlpool],
  flue: [flueLevel1, flueLevel2, flueA, flueB],
  magma: [lavaKiln, magmaBattery, eruption, flameJet],
  prism: [shard, focusedPrism, refractor, sunLance],
  spear: [emberSpear, longSpear, railspear, searingBeam],
  eye: [watchingMound, openEye, doomGaze, stormEye],
  maw: [mawLevel1, mawLevel2, gorgeMaw, spitMaw],
  spikes: [spikes],
  tar: [tar],
  vent: [vent],
  spore: [sporePod],
  pitfall: [pitfall],
  relay: [brazierPole, relay, ironBrazier, abyssBeacon],
  heart: [emberCradle, heart, chainedCore, abyssalHeart],
  burrow: [burrow, deepBurrow, warren, greatWarren],
  storage: [stockpile, storage, hoardYard, abyssalVault],
  farm: [wildPatch, farm, terracedGrove, canopyGrove],
  quarry: [quarry, quarryYard, cutFace, runeQuarry],
  archive: [archive, tieredArchive, forbiddenLibrary],
  forge: [forge, greatForge, abyssFoundry],
  sanctum: [boneSanctum],
  portal: [portal],
  shrine: [emberShrine(2, 0xffb030), emberShrine(3, 0xffb030), emberShrine(4, 0x60c0ff), emberShrine(4, 0xffd840)],
  watch: [watchPost],
};

/**
 * Which look a building shows: towers by level and then by the specialisation taken, the Burrow by level,
 * and everything else by the dungeon's era, counted from the era the building unlocks in.
 */
export function buildingStage(kind: BuildingKind, level: number, branch: number, era: number): number {
  const def = BUILDINGS[kind];
  const stage = def.branches ? (level >= 3 ? 2 + Math.max(0, branch) : level - 1) : def.upgrades && !def.farm ? level - 1 : era - def.era;
  return Math.max(0, Math.min(STAGES[kind].length - 1, stage));
}

/** A model centred on the building's footprint, standing on y = 0. */
export function buildBuildingModel(kind: BuildingKind, stage = 0): BuildingModel {
  return STAGES[kind][stage](new THREE.Group());
}

/** A fallen tower: a broken stump, toppled blocks and loose stones, kept low and wide so it never looks like a building site. */
export function buildRubbleModel(size: number): BuildingModel {
  const root = new THREE.Group();
  const s = size / 2;
  base(root, s, 0x2a2420);
  const block = stone(0x6a5a50);
  cyl(root, -0.12 * s, -0.1 * s, 0.08, 0.3 * s, 0.24 * s, 0.19 * s, stone(0x3a302a), 7);
  for (const [x, z, yaw, tilt] of [[0.22, 0.12, 0.6, 0.5], [-0.08, 0.3, -0.4, 1.2], [0.2, -0.28, 1.1, 0.3]]) {
    box(root, x * s, z * s, 0.06, 0.26 * s, 0.14 * s, 0.13 * s, block).rotation.set(0, yaw, tilt);
  }
  for (const [x, z, r] of [[-0.34, 0.3, 0.07], [0.36, 0.34, 0.05], [-0.3, -0.34, 0.06], [0.05, -0.4, 0.05]]) {
    add(root, part(geo(THREE.DodecahedronGeometry, r * s, 0), block, x * s, 0.08 + r * s * 0.5, z * s));
  }
  return { root, height: 0.4 * s };
}

const unlit = new Map<THREE.Material, THREE.Material>();
const lit = new Map<THREE.Material, THREE.Material>();
let unpoweredLevel = 1;

/**
 * The look a part takes while its building has no power. Glowing parts get one dimmed copy shared by every building,
 * so all dark buildings flicker together through {@link setUnpoweredGlow}; parts that do not glow keep their material.
 */
export function unpoweredMaterial(m: THREE.Material): THREE.Material {
  if (lit.has(m)) return m;
  let dim = unlit.get(m);
  if (!dim) {
    const glows = m instanceof THREE.MeshBasicMaterial || (m instanceof THREE.MeshStandardMaterial && m.emissiveIntensity > 0 && m.emissive.getHex() !== 0);
    dim = glows ? m.clone() : m;
    unlit.set(m, dim);
    if (glows) {
      lit.set(dim, m);
      applyGlow(m, dim);
    }
  }
  return dim;
}

/** Undoes {@link unpoweredMaterial}. */
export function poweredMaterial(m: THREE.Material): THREE.Material {
  return lit.get(m) ?? m;
}

/** How much of their glow (0..1) the parts of unpowered buildings keep. */
export function setUnpoweredGlow(level: number): void {
  if (level === unpoweredLevel) return;
  unpoweredLevel = level;
  lit.forEach(applyGlow);
}

function applyGlow(source: THREE.Material, dim: THREE.Material): void {
  if (dim instanceof THREE.MeshStandardMaterial) dim.emissiveIntensity = (source as THREE.MeshStandardMaterial).emissiveIntensity * unpoweredLevel;
  else (dim as THREE.MeshBasicMaterial).color.copy((source as THREE.MeshBasicMaterial).color).multiplyScalar(unpoweredLevel);
}
