import * as THREE from 'three';
import { BUILDINGS } from '../sim/config';
import type { Activity, Building, BuildingKind, UnitKind } from '../sim/types';
import {
  abyssalHeart,
  abyssalVault,
  abyssBeacon,
  abyssFoundry,
  archive,
  boneSanctum,
  brazierPole,
  burrow,
  canopyGrove,
  chainedCore,
  cutFace,
  deepBurrow,
  emberCradle,
  emberShrine,
  farm,
  forbiddenLibrary,
  forge,
  greatForge,
  greatWarren,
  heart,
  hoardYard,
  ironBrazier,
  portal,
  quarry,
  quarryYard,
  relay,
  runeQuarry,
  stockpile,
  storage,
  terracedGrove,
  tieredArchive,
  warren,
  watchPost,
  wildPatch,
} from './buildings';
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
import { pitfall, spikes, sporePod, tar, vent } from './traps';

export { buildRubbleModel } from './buildings';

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

export function eyes(root: THREE.Group, y: number, z: number, spread: number, size: number, color: number): void {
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
}

export interface UnitModel {
  root: THREE.Group;
  height: number;
  /** Poses the model; returns true on the frame a tool strikes, so the renderer can throw chips or dust. */
  animate?: (time: number, pose: UnitPose) => boolean;
}

/** The plain human body every foot hero shares; each hero kind adds its own signature gear so they read apart at a distance. */
function hero(armor: number, cloth: number, helmet = true): THREE.Group {
  const root = new THREE.Group();
  const metal = mat(armor, { metalness: 0.7, roughness: 0.35 });
  root.add(part(geo(THREE.CylinderGeometry, 0.2, 0.24, 0.55, 12), metal, 0, 0.275, 0));
  root.add(part(geo(THREE.BoxGeometry, 0.3, 0.4, 0.04), mat(cloth), 0, 0.32, 0.215));
  root.add(part(geo(THREE.SphereGeometry, 0.15, 12, 10), mat(0xe0b090), 0, 0.71, 0));
  if (helmet) root.add(part(geo(THREE.SphereGeometry, 0.165, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), metal, 0, 0.73, 0));
  eyes(root, 0.71, 0.14, 0.05, 0.028, 0x66ccff);
  return root;
}

const BLADE = () => mat(0xdde4ec, { metalness: 0.9, roughness: 0.2 });
const HAFT = () => mat(0x6b4a2a);

function scaled(root: THREE.Group, x: number, y = x): UnitModel {
  root.scale.set(x, y, x);
  return { root, height: y };
}

function knight(): UnitModel {
  const root = hero(0x4a505a, 0x6a1a1a);
  root.add(part(geo(THREE.ConeGeometry, 0.05, 0.25, 8), mat(0xcc2222), 0, 0.98, -0.03));
  root.add(part(geo(THREE.BoxGeometry, 0.05, 0.36, 0.28), mat(0x6a1a1a, { metalness: 0.3 }), -0.27, 0.36, 0.04));
  root.add(part(geo(THREE.BoxGeometry, 0.03, 0.52, 0.06), BLADE(), 0.27, 0.42, 0.1));
  const m = scaled(root, 1.15);
  root.scale.x *= 1.2;
  return m;
}

function squire(): UnitModel {
  const root = hero(0xaab4c0, 0x2a5aa8);
  const spear = add(root, new THREE.Group());
  spear.position.set(0.27, 0, 0.12);
  spear.rotation.x = 0.25;
  spear.add(part(geo(THREE.CylinderGeometry, 0.02, 0.02, 0.95, 6), HAFT(), 0, 0.5, 0));
  spear.add(part(geo(THREE.ConeGeometry, 0.05, 0.18, 6), BLADE(), 0, 1.05, 0));
  return scaled(root, 1);
}

function archer(): UnitModel {
  const root = hero(0x8a6a40, 0x2a7a3a, false);
  const bow = part(geo(THREE.TorusGeometry, 0.42, 0.022, 6, 20, Math.PI), mat(0x6a4a2a), -0.3, 0.5, 0.1);
  bow.rotation.set(0, Math.PI / 2, Math.PI / 2);
  root.add(bow);
  const quiver = part(geo(THREE.CylinderGeometry, 0.07, 0.06, 0.42, 8), mat(0x5a3418), 0.1, 0.55, -0.22);
  quiver.rotation.z = -0.4;
  root.add(quiver);
  return scaled(root, 0.95);
}

function scout(): UnitModel {
  const root = hero(0x9a7a50, 0x30a0a0, false);
  root.add(part(geo(THREE.ConeGeometry, 0.2, 0.42, 10), mat(0x1f6a6a), 0, 0.86, -0.02));
  for (const side of [-1, 1]) {
    const dagger = part(geo(THREE.ConeGeometry, 0.03, 0.26, 4), BLADE(), side * 0.27, 0.3, 0.12);
    dagger.rotation.x = Math.PI - 0.5;
    root.add(dagger);
  }
  const m = scaled(root, 0.85);
  root.scale.x *= 0.85;
  return m;
}

function thief(): UnitModel {
  const root = hero(0x2a2a30, 0x1a1a20, false);
  const sack = part(geo(THREE.SphereGeometry, 0.24, 10, 8), mat(0x8a6a3a, { roughness: 0.95 }), 0, 0.55, -0.3);
  sack.scale.set(1, 1.15, 0.85);
  root.add(sack);
  root.add(part(geo(THREE.SphereGeometry, 0.07, 8, 6), goldPile(), 0.05, 0.84, -0.3));
  const m = scaled(root, 0.8);
  root.scale.x *= 0.8;
  return m;
}

function dwarf(): UnitModel {
  const root = hero(0x8a8a90, 0xa04020);
  const beard = part(geo(THREE.ConeGeometry, 0.15, 0.36, 8), mat(0xc0601a), 0, 0.5, 0.14);
  beard.rotation.x = Math.PI;
  root.add(beard);
  const pick = add(root, new THREE.Group());
  pick.position.set(0.28, 0.3, 0.05);
  pick.rotation.z = -0.5;
  pick.add(part(geo(THREE.CylinderGeometry, 0.025, 0.025, 0.7, 6), HAFT(), 0, 0.3, 0));
  const head = part(geo(THREE.ConeGeometry, 0.04, 0.42, 6), BLADE(), 0, 0.62, 0);
  head.rotation.z = Math.PI / 2;
  pick.add(head);
  return scaled(root, 0.95, 0.72);
}

function paladin(): UnitModel {
  const root = hero(0xe8c860, 0xf0f0f0);
  const shield = part(geo(THREE.CylinderGeometry, 0.32, 0.32, 0.05, 20), mat(0xd8d0b8, { metalness: 0.6, roughness: 0.35 }), -0.3, 0.42, 0.08);
  shield.rotation.z = Math.PI / 2;
  root.add(shield);
  const emblem = part(geo(THREE.CylinderGeometry, 0.11, 0.11, 0.06, 12), mat(0xfff0a0, { emissive: 0xffc840, emissiveIntensity: 2.2 }), -0.33, 0.42, 0.08);
  emblem.rotation.z = Math.PI / 2;
  root.add(emblem);
  return scaled(root, 1.2);
}

function robed(robe: number, skin: number, eye: number): THREE.Group {
  const root = new THREE.Group();
  root.add(part(geo(THREE.ConeGeometry, 0.26, 0.75, 12), mat(robe), 0, 0.375, 0));
  root.add(part(geo(THREE.SphereGeometry, 0.14, 12, 10), mat(skin), 0, 0.78, 0));
  eyes(root, 0.79, 0.12, 0.05, 0.028, eye);
  return root;
}

function priest(): UnitModel {
  const root = robed(0xe8e4d8, 0xe0b090, 0x66ccff);
  root.add(part(geo(THREE.TorusGeometry, 0.13, 0.015, 6, 24), mat(0xffd860, { emissive: 0xffc030, emissiveIntensity: 1.5 }), 0, 1.0, 0));
  root.children.at(-1)!.rotation.x = Math.PI / 2;
  return { root, height: 1.05 };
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
      return squire();
    case 'archer':
      return archer();
    case 'priest':
      return priest();
    case 'dwarf':
      return dwarf();
    case 'paladin':
      return paladin();
    case 'knight':
      return knight();
    case 'scout':
      return scout();
    case 'gryphon':
      return gryphon();
    case 'ram':
      return ram();
    case 'thief':
      return thief();
    case 'shieldbearer':
      return shieldbearer();
    case 'standardbearer':
      return standardbearer();
    case 'battlemage':
      return battlemage();
    case 'salamander':
      return salamander();
    case 'plaguedoctor':
      return plaguedoctor();
    case 'golem':
      return golem();
  }
}

/** A tower shield as tall as the hero, so the aura carrier stands out in a column. */
function shieldbearer(): UnitModel {
  const root = hero(0x7a8494, 0x2a4a8a);
  root.add(part(geo(THREE.BoxGeometry, 0.07, 0.82, 0.5), mat(0x3a5aa0, { metalness: 0.5, roughness: 0.4 }), -0.3, 0.45, 0.12));
  root.add(part(geo(THREE.BoxGeometry, 0.08, 0.6, 0.08), mat(0xe8d070, { metalness: 0.8, roughness: 0.3 }), -0.32, 0.45, 0.12));
  return scaled(root, 1.2);
}

/** A tall pole with a bright banner, above the heads of the column. */
function standardbearer(): UnitModel {
  const root = hero(0xb09060, 0xe0b020, false);
  root.add(part(geo(THREE.CylinderGeometry, 0.02, 0.02, 1.6, 6), HAFT(), 0.26, 0.8, -0.05));
  root.add(part(geo(THREE.BoxGeometry, 0.02, 0.32, 0.46), mat(0xf0c020, { emissive: 0x805000, emissiveIntensity: 0.6, side: THREE.DoubleSide }), 0.26, 1.38, -0.3));
  return scaled(root, 0.9);
}

/** A staff crowned by a glowing rune ring. */
function battlemage(): UnitModel {
  const root = robed(0x1a3a7a, 0xe0b090, 0x80e0ff);
  const rune = mat(0x80e0ff, { emissive: 0x40c0ff, emissiveIntensity: 1.8 });
  root.add(part(geo(THREE.CylinderGeometry, 0.025, 0.025, 1.1, 6), mat(0xc0c8d8, { metalness: 0.7, roughness: 0.3 }), 0.3, 0.55, 0.05));
  root.add(part(geo(THREE.OctahedronGeometry, 0.08), rune, 0.3, 1.16, 0.05));
  root.add(part(geo(THREE.TorusGeometry, 0.16, 0.018, 6, 24), rune, 0.3, 1.16, 0.05));
  return { root, height: 1.25 };
}

/** A burning crest on the helmet: the knight that walks through fire. */
function salamander(): UnitModel {
  const root = hero(0x8a3a20, 0x1a6a3a);
  root.add(part(geo(THREE.ConeGeometry, 0.09, 0.38, 6), mat(0xff8020, { emissive: 0xff5000, emissiveIntensity: 2 }), 0, 1.02, -0.02));
  const shield = part(geo(THREE.CylinderGeometry, 0.26, 0.26, 0.05, 6), mat(0x2a7a3a, { metalness: 0.4 }), -0.29, 0.4, 0.08);
  shield.rotation.z = Math.PI / 2;
  root.add(shield);
  return scaled(root, 1.1);
}

/** A long beaked mask under a wide hat, with a green lantern of cures. */
function plaguedoctor(): UnitModel {
  const root = robed(0x1a1a1e, 0xd8d0c0, 0xc0ff80);
  root.add(part(geo(THREE.ConeGeometry, 0.06, 0.34, 8), mat(0xd8d0c0), 0, 0.74, 0.26).rotateX(Math.PI / 2));
  root.add(part(geo(THREE.CylinderGeometry, 0.3, 0.3, 0.03, 16), mat(0x101012), 0, 0.92, 0));
  root.add(part(geo(THREE.CylinderGeometry, 0.13, 0.15, 0.2, 12), mat(0x101012), 0, 1.03, 0));
  root.add(part(geo(THREE.SphereGeometry, 0.08, 10, 8), mat(0x80ff60, { emissive: 0x40ff20, emissiveIntensity: 2 }), 0.3, 0.3, 0.1));
  return { root, height: 1.15 };
}

/** A walking block of riveted iron with glowing rune eyes and a hammer fist. */
function golem(): UnitModel {
  const root = new THREE.Group();
  const iron = mat(0x5a5e66, { metalness: 0.8, roughness: 0.45 });
  root.add(part(geo(THREE.BoxGeometry, 0.8, 0.62, 0.56), iron, 0, 0.72, 0));
  root.add(part(geo(THREE.BoxGeometry, 0.36, 0.3, 0.34), iron, 0, 1.18, 0.04));
  for (const side of [-1, 1]) {
    root.add(part(geo(THREE.BoxGeometry, 0.2, 0.62, 0.22), iron, side * 0.52, 0.58, 0.04));
    root.add(part(geo(THREE.BoxGeometry, 0.22, 0.42, 0.24), mat(0x3a3e46, { metalness: 0.8, roughness: 0.5 }), side * 0.2, 0.21, 0));
  }
  root.add(part(geo(THREE.BoxGeometry, 0.32, 0.26, 0.32), mat(0x2a2e36, { metalness: 0.9, roughness: 0.3 }), 0.52, 0.2, 0.08));
  root.add(part(geo(THREE.BoxGeometry, 0.26, 0.04, 0.02), mat(0xff9030, { emissive: 0xff6000, emissiveIntensity: 2.4 }), 0, 1.2, 0.22));
  return { root, height: 1.45 };
}

const GRYPHON_WING = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.75, 0.15), new THREE.Vector2(0.55, -0.3)]));

/** Built hovering above the ground, so it reads as flying over walls. */
function gryphon(): UnitModel {
  const root = new THREE.Group();
  const fur = mat(0xb08040);
  const body = part(geo(THREE.CapsuleGeometry, 0.2, 0.45, 4, 10), fur, 0, 1.5, 0);
  body.rotation.x = Math.PI / 2;
  root.add(body);
  root.add(part(geo(THREE.SphereGeometry, 0.16, 12, 10), mat(0xf0e8d8), 0, 1.65, 0.35));
  root.add(part(geo(THREE.ConeGeometry, 0.05, 0.16, 6), mat(0xe0a020), 0, 1.62, 0.52).rotateX(Math.PI / 2));
  for (const side of [-1, 1]) {
    const w = part(GRYPHON_WING, mat(0xd8c8a8, { side: THREE.DoubleSide }), side * 0.15, 1.6, 0);
    w.rotation.set(-Math.PI / 2, 0, side > 0 ? 0 : Math.PI);
    root.add(w);
  }
  root.add(part(geo(THREE.SphereGeometry, 0.12, 10, 8), mat(0x2a5aa8), 0, 1.78, -0.05));
  eyes(root, 1.68, 0.1, 0.48, 0.025, 0x66ccff);
  return { root, height: 2 };
}

function ram(): UnitModel {
  const root = new THREE.Group();
  const wood = mat(0x6a4a2a, { roughness: 0.9 });
  root.add(part(geo(THREE.BoxGeometry, 0.6, 0.35, 1), wood, 0, 0.45, 0));
  root.add(part(geo(THREE.ConeGeometry, 0.45, 0.5, 4), mat(0x5a3a20), 0, 0.85, 0).rotateY(Math.PI / 4));
  const beam = part(geo(THREE.CylinderGeometry, 0.09, 0.09, 1.3, 8), wood, 0, 0.5, 0.2);
  beam.rotation.x = Math.PI / 2;
  root.add(beam);
  root.add(part(geo(THREE.SphereGeometry, 0.14, 10, 8), mat(0x9aa0aa, { metalness: 0.8, roughness: 0.3 }), 0, 0.5, 0.85));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const wheel = part(geo(THREE.CylinderGeometry, 0.16, 0.16, 0.08, 12), mat(0x3a2a1a), sx * 0.34, 0.16, sz * 0.32);
    wheel.rotation.z = Math.PI / 2;
    root.add(wheel);
  }
  return { root, height: 1.2 };
}

// ---- buildings ----

export interface BuildingModel {
  root: THREE.Group;
  height: number;
  /** `rank` is the tower rank, 0..5. */
  update?: (time: number, b: Building, rank?: number) => void;
}

export const glow = (color: number, intensity = 1.5) => mat(color, { emissive: color, emissiveIntensity: intensity });
export const stone = (color: number) => mat(color, { roughness: 0.9 });
export const metal = (color: number) => mat(color, { metalness: 0.7, roughness: 0.35 });

export const BONE = 0xe0d4b4;
export const WOOD = 0x4a3020;
export const OBSIDIAN = 0x1e141c;
export const SOUL = 0xb070ff;
export const goldPile = () => mat(0xffc533, { emissive: 0x996600, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3 });
const spark = () => basic({ color: 0xc0e0ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });

export type V3 = [number, number, number];

const UP = new THREE.Vector3(0, 1, 0);

export function add<T extends THREE.Object3D>(root: THREE.Object3D, o: T): T {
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

export function rod(root: THREE.Object3D, a: V3, b: V3, r: number, material: THREE.Material): THREE.Mesh {
  return add(root, span(part(geo(THREE.CylinderGeometry, r, r, 1, 8), material), a, b));
}

export function spike(root: THREE.Object3D, a: V3, b: V3, r: number, material: THREE.Material): THREE.Mesh {
  return add(root, span(part(geo(THREE.ConeGeometry, r, 1, 8), material), a, b));
}

export function cyl(root: THREE.Object3D, x: number, z: number, y0: number, h: number, rb: number, rt: number, material: THREE.Material, segments = 12): THREE.Mesh {
  return add(root, part(geo(THREE.CylinderGeometry, rt, rb, h, segments), material, x, y0 + h / 2, z));
}

export function box(root: THREE.Object3D, x: number, z: number, y0: number, w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
  return add(root, part(geo(THREE.BoxGeometry, w, h, d), material, x, y0 + h / 2, z));
}

export function ball(root: THREE.Object3D, x: number, y: number, z: number, r: number, material: THREE.Material): THREE.Mesh {
  return add(root, part(geo(THREE.SphereGeometry, r, 16, 12), material, x, y, z));
}

export function dome(root: THREE.Object3D, x: number, z: number, y0: number, r: number, h: number, material: THREE.Material): THREE.Mesh {
  const mesh = add(root, part(geo(THREE.SphereGeometry, r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), material, x, y0, z));
  mesh.scale.y = h / r;
  return mesh;
}

export function gem(root: THREE.Object3D, x: number, y: number, z: number, r: number, material: THREE.Material, tall = 1.5): THREE.Mesh {
  const mesh = add(root, shadowless(part(geo(THREE.OctahedronGeometry, r), material, x, y, z)));
  mesh.scale.y = tall;
  return mesh;
}

export function ring(root: THREE.Object3D, x: number, y: number, z: number, r: number, material: THREE.Material, tube = 0.025): THREE.Mesh {
  const mesh = add(root, part(geo(THREE.TorusGeometry, r, tube, 6, 28), material, x, y, z));
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

export function lamp(root: THREE.Object3D, x: number, y: number, z: number, r: number, color: number, intensity = 2.5): THREE.Mesh {
  return shadowless(ball(root, x, y, z, r, glow(color, intensity)));
}

/** Mist, smoke and steam: the only parts allowed to drift past the footprint. */
export function haze(root: THREE.Object3D, x: number, y: number, z: number, r: number, color: number, opacity: number): THREE.Mesh {
  const mesh = add(root, part(geo(THREE.SphereGeometry, r, 12, 8), basic({ color, transparent: true, opacity, depthWrite: false }), x, y, z));
  mesh.castShadow = false;
  mesh.userData.effect = true;
  return mesh;
}

/** A crackling bolt between two points, bent once so it reads as lightning. */
export function zap(root: THREE.Object3D, a: V3, b: V3): THREE.Group {
  const bolt = add(root, new THREE.Group());
  const mid: V3 = [(a[0] + b[0]) / 2 + 0.05, (a[1] + b[1]) / 2 + 0.08, (a[2] + b[2]) / 2];
  rod(bolt, a, mid, 0.012, spark());
  rod(bolt, mid, b, 0.012, spark());
  return bolt;
}

export const flicker = (t: number, k: number) => Math.sin(t * 31 + k * 7) + Math.sin(t * 17 + k) > -0.4;

export function around(count: number, radius: number, phase = 0): [number, number][] {
  return Array.from({ length: count }, (_, k) => {
    const a = phase + (k / count) * Math.PI * 2;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });
}

export function base(root: THREE.Group, size: number, color: number): void {
  const slab = part(geo(THREE.BoxGeometry, size - 0.08, 0.08, size - 0.08), stone(color), 0, 0.04, 0);
  slab.receiveShadow = true;
  root.add(slab);
}

/** Level and specialisation shown on every tower: a ring once upgraded, coloured by the branch taken. */
export function rank(root: THREE.Group, height: number, radius = 0.22): (b: Building) => void {
  const ring = shadowless(part(geo(THREE.TorusGeometry, radius, 0.03, 6, 20), rankMaterial(0xffd060), 0, height, 0));
  ring.rotation.x = Math.PI / 2;
  root.add(ring);
  return (b) => {
    ring.visible = b.level >= 2;
    ring.material = rankMaterial(b.branch === 0 ? 0xff5040 : b.branch === 1 ? 0x40c0ff : 0xffd060);
  };
}

const rankMaterial = (emissive: number) => mat(0xffd060, { emissive, emissiveIntensity: 1.5, roughness: 1 });

export const CORNERS: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

export type MakeBuilding = (root: THREE.Group) => BuildingModel;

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
  shrine: [emberShrine(2, 'haste'), emberShrine(3, 'haste'), emberShrine(4, 'reach'), emberShrine(4, 'plunder')],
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
