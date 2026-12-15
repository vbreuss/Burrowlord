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
  mineHead,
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
import { buildHeroModel } from './heroes';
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
    case 'pillager':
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
  mine: [mineHead],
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
