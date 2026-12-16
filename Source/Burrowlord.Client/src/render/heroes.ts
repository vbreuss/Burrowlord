import * as THREE from 'three';
import { UNIT_STATS } from '../sim/config';
import type { ChampionId, UnitKind } from '../sim/types';
import { geo, mat, part, shadowless, type UnitModel, type UnitPose } from './models';

// The heroes: one jointed body (hips, two legs, torso, two arms) with a signature helm, weapon, off-hand and back piece per kind,
// clean and upright in the sun-and-sword heraldry, each carrying one cold light against the keeper's warm dark.
// Models are built in the design studies' units (a hero is ~0.75 tall) and scaled up to the game's.

type V3 = [number, number, number];
type P2 = [number, number];

const GOLD = 0xf2c94c;
const STEEL = 0xc8d0dc;
const ROYAL = 0x2f5fb8;
const LINEN = 0xe8edf4;
const CRIMSON = 0xb02a2a;
const ICE = 0x66ccff;
const SKIN = 0xe0b090;
/** Design units to game units. */
const SCALE = 1.25;

/** An extruded outline centred on its depth; plain-array arguments, so `geo` can share it. */
class Slab extends THREE.BufferGeometry {
  // `clone()` constructs without arguments, then copies.
  constructor(points?: P2[], depth = 0) {
    super();
    if (points) this.copy(new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2));
  }
}

function place<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, pos: V3 = [0, 0, 0], rot?: V3, scale?: V3): T {
  o.position.set(...pos);
  if (rot) o.rotation.set(...rot);
  if (scale) o.scale.set(...scale);
  parent.add(o);
  return o;
}

const group = (parent: THREE.Object3D, pos?: V3, rot?: V3) => place(parent, new THREE.Group(), pos, rot);

/** A group the crowd poses per unit; parts below it that are not under a deeper joint move with it. */
function joint(parent: THREE.Object3D, pos?: V3, rot?: V3): THREE.Group {
  const g = group(parent, pos, rot);
  g.userData.joint = true;
  return g;
}

const ball = (p: THREE.Object3D, m: THREE.Material, r: number, pos: V3, scale?: V3, seg = 10) =>
  place(p, part(geo(THREE.SphereGeometry, r, seg, Math.max(5, Math.round(seg * 0.7))), m), pos, undefined, scale);
const cyl = (p: THREE.Object3D, m: THREE.Material, rt: number, rb: number, h: number, pos: V3, seg = 10, rot?: V3) =>
  place(p, part(geo(THREE.CylinderGeometry, rt, rb, h, seg), m), pos, rot);
const cone = (p: THREE.Object3D, m: THREE.Material, r: number, h: number, pos: V3, seg = 8, rot?: V3) => place(p, part(geo(THREE.ConeGeometry, r, h, seg), m), pos, rot);
const box = (p: THREE.Object3D, m: THREE.Material, size: V3, pos: V3, rot?: V3) => place(p, part(geo(THREE.BoxGeometry, ...size), m), pos, rot);
const slab = (p: THREE.Object3D, m: THREE.Material, pts: P2[], depth: number, pos: V3, rot?: V3) => place(p, part(geo(Slab, pts, depth), m), pos, rot);
const torus = (p: THREE.Object3D, m: THREE.Material, r: number, tube: number, pos: V3, rot: V3 = [Math.PI / 2, 0, 0], arc = Math.PI * 2) =>
  place(p, shadowless(part(geo(THREE.TorusGeometry, r, tube, 4, 18, arc), m)), pos, rot);
const gem = (p: THREE.Object3D, m: THREE.Material, r: number, pos: V3, tall = 1.6) => place(p, shadowless(part(geo(THREE.OctahedronGeometry, r, 0), m)), pos, undefined, [1, tall, 1]);
const dot = (p: THREE.Object3D, m: THREE.Material, r: number, pos: V3) => place(p, shadowless(part(geo(THREE.SphereGeometry, r, 6, 4), m)), pos);

const UP = new THREE.Vector3(0, 1, 0);

function rod(p: THREE.Object3D, m: THREE.Material, a: V3, b: V3, r: number): THREE.Mesh {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const mesh = part(geo(THREE.CylinderGeometry, r, r, 1, 6), m);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, vb.sub(va).normalize());
  mesh.scale.y = new THREE.Vector3(...a).distanceTo(new THREE.Vector3(...b));
  p.add(mesh);
  return mesh;
}

const glow = (color: number, intensity = 2.2) => mat(color, { emissive: color, emissiveIntensity: intensity });
const isPale = (c: number) => ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11 > 180;
/** Pale cloth and enamel turn salmon under the warm torch; a faint cold glow of their own keeps them white. */
const cloth = (c: number, roughness = 0.8) => mat(c, isPale(c) ? { roughness, emissive: 0x9ab0d8, emissiveIntensity: 0.16 } : { roughness });
const metal = (c: number) => mat(c, isPale(c) ? { metalness: 0.45, roughness: 0.32, emissive: 0x9ab0d8, emissiveIntensity: 0.14 } : { metalness: 0.55, roughness: 0.32 });
const goldTrim = () => mat(GOLD, { metalness: 0.7, roughness: 0.3, emissive: 0x5a4000, emissiveIntensity: 0.6 });
const blade = () => mat(0xe8eef6, { metalness: 0.8, roughness: 0.15, emissive: 0x405870, emissiveIntensity: 0.3 });
const wood = () => mat(0x6b4a2a, { roughness: 0.85 });
const dark = () => mat(0x101418);

/** The heroes' sun-and-sword badge, facing +z. */
function emblem(parent: THREE.Object3D, r: number, pos: V3, glowing = false): THREE.Group {
  const g = group(parent, pos);
  const gold = glowing ? glow(GOLD, 1.6) : goldTrim();
  const silver = mat(0xf4f6fa, { metalness: 0.6, roughness: 0.2, emissive: 0x8090a0, emissiveIntensity: 0.4 });
  cyl(g, gold, r * 0.5, r * 0.5, 0.008, [0, 0, 0], 10, [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) box(g, gold, [r * 0.16, r * 1.5, 0.006], [0, 0, 0], [0, 0, (i * Math.PI) / 4]);
  box(g, silver, [r * 0.16, r * 1.7, 0.012], [0, r * 0.05, 0.005]);
  box(g, silver, [r * 0.7, r * 0.12, 0.014], [0, -r * 0.4, 0.006]);
  g.traverse((o) => o instanceof THREE.Mesh && shadowless(o));
  return g;
}

type Helm = 'kettle' | 'hood' | 'mitre' | 'dwarf' | 'winged' | 'greathelm' | 'feathercap' | 'sallet' | 'crest' | 'magehood' | 'salamander' | 'beak';
type Weapon = 'spear' | 'sword' | 'longsword' | 'falchion' | 'hammer' | 'mattock' | 'daggers' | 'mace' | 'staffSun' | 'staffRune' | 'cane' | 'banner';
type Off = 'buckler' | 'round' | 'kite' | 'tower' | 'hex' | 'bow' | 'dagger' | 'lantern';
type Attack = 'swing' | 'thrust' | 'bow' | 'cast' | 'stab' | 'bash';

interface Spec {
  build: 'plate' | 'mail' | 'leather' | 'robe';
  cloth: number;
  metal?: number;
  trim?: number;
  legs?: number;
  boots?: number;
  shield?: number;
  helm: Helm;
  weapon?: Weapon;
  off?: Off;
  back?: 'cape' | 'quiver' | 'sack';
  cape?: number;
  plume?: number;
  beard?: number;
  lamp?: number;
  eye?: number;
  mask?: boolean;
  banner?: number;
  lampGlow?: number;
  pauldrons?: boolean;
  bigPauldrons?: boolean;
  size?: number;
  /** Bulk across and height, as factors. */
  w?: number;
  h?: number;
  attack: Attack;
  /** Seconds per stride pair. */
  walk?: number;
  /** Forward lean while walking. */
  lean?: number;
}

interface Mats {
  metal: THREE.Material;
  cloth: THREE.Material;
  shield: THREE.Material;
  trim: THREE.Material;
  skin: THREE.Material;
  legs: THREE.Material;
  boots: THREE.Material;
  eye: THREE.Material;
}

function mats(spec: Spec): Mats {
  return {
    metal: metal(spec.metal ?? STEEL),
    cloth: cloth(spec.cloth),
    shield: cloth(spec.shield ?? spec.cloth, 0.6),
    trim: spec.trim === undefined ? goldTrim() : metal(spec.trim),
    skin: mat(SKIN),
    legs: cloth(spec.legs ?? 0x3a3f4a),
    boots: cloth(spec.boots ?? 0x5a3a22),
    eye: glow(spec.eye ?? ICE, 2.5),
  };
}

function helm(M: Mats, spec: Spec, head: THREE.Object3D): void {
  const m = M.metal;
  let visor = false;
  switch (spec.helm) {
    case 'kettle':
      ball(head, m, 0.08, [0, 0.085, 0], [1, 0.7, 1]);
      cyl(head, m, 0.14, 0.15, 0.012, [0, 0.08, 0], 14);
      break;
    case 'hood':
      ball(head, M.cloth, 0.092, [0, 0.07, -0.012], [1, 1.08, 1.05]);
      cone(head, M.cloth, 0.06, 0.1, [0, 0.12, -0.07], 6, [-0.9, 0, 0]);
      if (spec.mask) box(head, cloth(0x1a1a22), [0.12, 0.04, 0.02], [0, 0.035, 0.07]);
      break;
    case 'mitre':
      slab(head, cloth(LINEN), [[-0.07, 0], [0.07, 0], [0.06, 0.16], [0, 0.22], [-0.06, 0.16]], 0.1, [0, 0.11, 0]);
      box(head, M.trim, [0.02, 0.2, 0.105], [0, 0.2, 0]);
      emblem(head, 0.035, [0, 0.21, 0.052], true);
      break;
    case 'dwarf':
      ball(head, m, 0.085, [0, 0.085, 0], [1, 0.75, 1]);
      cyl(head, M.trim, 0.088, 0.088, 0.018, [0, 0.08, 0], 12);
      gem(head, glow(spec.lamp ?? 0xbfe8ff, 3), 0.024, [0, 0.11, 0.08], 1);
      cone(head, cloth(spec.beard ?? 0xc0601a), 0.085, 0.22, [0, -0.06, 0.05], 8, [Math.PI + 0.25, 0, 0]);
      break;
    case 'winged':
      cyl(head, m, 0.085, 0.09, 0.15, [0, 0.07, 0], 12);
      ball(head, m, 0.085, [0, 0.145, 0], [1, 0.5, 1]);
      for (const sd of [-1, 1]) slab(head, cloth(LINEN), [[0, 0], [0.12, 0.08], [0.1, 0.02], [0.13, 0], [0.04, -0.03]].map(([x, y]) => [x * sd, y] as P2), 0.012, [sd * 0.08, 0.1, -0.01], [0, 0, sd * 0.3]);
      visor = true;
      break;
    case 'greathelm':
      cyl(head, m, 0.088, 0.092, 0.17, [0, 0.075, 0], 12);
      cyl(head, M.trim, 0.09, 0.09, 0.015, [0, 0.16, 0], 12);
      slab(head, cloth(spec.plume ?? CRIMSON), [[-0.02, 0], [0.04, 0.02], [0.1, 0.12], [0.02, 0.18], [-0.08, 0.14], [-0.05, 0.08]], 0.03, [0, 0.16, -0.02], [0, Math.PI / 2, 0]);
      visor = true;
      break;
    case 'feathercap':
      ball(head, M.cloth, 0.08, [0, 0.1, 0], [1.1, 0.55, 1.1]);
      slab(head, cloth(LINEN), [[0, 0], [0.18, 0.1], [0.2, 0.13], [0.02, 0.03]], 0.01, [0.04, 0.12, 0], [0, -0.5, 0]);
      break;
    case 'sallet':
      ball(head, m, 0.088, [0, 0.08, -0.008], [1, 0.85, 1.2]);
      cyl(head, M.trim, 0.09, 0.09, 0.012, [0, 0.11, 0], 12);
      visor = true;
      break;
    case 'crest':
      ball(head, m, 0.08, [0, 0.085, 0], [1, 0.75, 1]);
      slab(head, cloth(spec.plume ?? GOLD), [[-0.06, 0], [0.06, 0], [0.04, 0.08], [-0.05, 0.12]], 0.02, [0, 0.13, 0], [0, Math.PI / 2, 0]);
      break;
    case 'magehood':
      ball(head, M.cloth, 0.092, [0, 0.07, -0.012], [1, 1.1, 1.05]);
      cone(head, M.cloth, 0.07, 0.16, [0, 0.17, -0.04], 8, [-0.35, 0, 0]);
      torus(head, metal(0xdfe6f0), 0.083, 0.008, [0, 0.1, 0], [Math.PI / 2 - 0.15, 0, 0]);
      gem(head, glow(spec.lamp ?? 0x80e0ff, 3), 0.02, [0, 0.11, 0.085]);
      break;
    case 'salamander':
      ball(head, m, 0.085, [0, 0.08, 0], [1, 0.85, 1]);
      visor = true;
      break;
    case 'beak':
      ball(head, cloth(0xe4e2d8), 0.08, [0, 0.07, 0]);
      cone(head, cloth(0xeae8de), 0.032, 0.16, [0, 0.04, 0.14], 8, [Math.PI / 2 + 0.35, 0, 0]);
      for (const sd of [-1, 1]) dot(head, M.eye, 0.018, [sd * 0.035, 0.08, 0.075]);
      cyl(head, cloth(0x141418), 0.17, 0.17, 0.012, [0, 0.13, 0], 16);
      cyl(head, cloth(0x1c1c22), 0.07, 0.075, 0.09, [0, 0.18, 0], 12);
      cyl(head, M.trim, 0.076, 0.076, 0.015, [0, 0.145, 0], 12);
      return;
  }
  if (visor) {
    box(head, dark(), [0.11, 0.015, 0.01], [0, 0.08, 0.088]);
    for (const sd of [-1, 1]) dot(head, M.eye, 0.01, [sd * 0.03, 0.084, 0.094]);
  } else for (const sd of [-1, 1]) dot(head, M.eye, 0.012, [sd * 0.03, 0.075, 0.072]);
}

/** Built along +y from the grip. */
function weapon(M: Mats, spec: Spec, w: THREE.Object3D, extra: Extra): void {
  switch (spec.weapon) {
    case 'spear':
      cyl(w, wood(), 0.012, 0.012, 0.9, [0, 0.3, 0], 6);
      cone(w, blade(), 0.03, 0.12, [0, 0.8, 0], 4);
      box(w, M.cloth, [0.004, 0.06, 0.1], [0, 0.66, 0.05]);
      return;
    case 'sword':
    case 'longsword': {
      const L = spec.weapon === 'longsword' ? 0.42 : 0.32;
      box(w, M.trim, [0.1, 0.018, 0.025], [0, 0.03, 0]);
      box(w, blade(), [0.035, L, 0.008], [0, 0.04 + L / 2, 0]);
      cyl(w, cloth(0x4a2a1a), 0.012, 0.012, 0.07, [0, -0.01, 0], 6);
      return;
    }
    case 'falchion':
      box(w, M.trim, [0.09, 0.018, 0.025], [0, 0.03, 0]);
      slab(w, blade(), [[-0.02, 0.04], [0.02, 0.04], [0.06, 0.3], [0, 0.34], [-0.02, 0.28]], 0.008, [0, 0, 0]);
      return;
    case 'hammer':
      cyl(w, wood(), 0.013, 0.013, 0.42, [0, 0.12, 0], 6);
      box(w, metal(0xe8dcb0), [0.16, 0.08, 0.08], [0, 0.34, 0]);
      emblem(w, 0.03, [0, 0.34, 0.045], true);
      return;
    case 'mattock':
      cyl(w, wood(), 0.014, 0.014, 0.42, [0, 0.12, 0], 6);
      cone(w, blade(), 0.025, 0.16, [-0.08, 0.32, 0], 6, [0, 0, Math.PI / 2]);
      box(w, blade(), [0.08, 0.05, 0.03], [0.05, 0.32, 0]);
      box(w, M.trim, [0.04, 0.07, 0.04], [0, 0.32, 0]);
      return;
    case 'daggers':
      cone(w, blade(), 0.018, 0.16, [0, 0.1, 0], 4);
      box(w, M.trim, [0.06, 0.012, 0.015], [0, 0.02, 0]);
      return;
    case 'mace':
      cyl(w, cloth(0x5a4a3a), 0.012, 0.012, 0.3, [0, 0.1, 0], 6);
      ball(w, blade(), 0.045, [0, 0.27, 0], undefined, 8);
      for (let i = 0; i < 4; i++) box(w, blade(), [0.11, 0.03, 0.008], [0, 0.27, 0], [0, (i * Math.PI) / 4, 0]);
      return;
    case 'staffSun':
      cyl(w, cloth(LINEN), 0.012, 0.012, 0.78, [0, 0.28, 0], 6);
      emblem(w, 0.07, [0, 0.72, 0], true);
      ball(w, glow(0xfff0b0, 2.4), 0.028, [0, 0.72, 0], undefined, 8);
      return;
    case 'staffRune': {
      cyl(w, metal(0xc0c8d8), 0.012, 0.012, 0.76, [0, 0.27, 0], 6);
      const ring = joint(w, [0, 0.72, 0]);
      const rune = glow(spec.lamp ?? 0x80e0ff, 2.2);
      torus(ring, rune, 0.08, 0.008, [0, 0, 0], [0, 0, 0]);
      for (let i = 0; i < 6; i++) shadowless(box(ring, glow(0xe8f8ff, 1.8), [0.012, 0.02, 0.012], [Math.cos((i * Math.PI) / 3) * 0.095, Math.sin((i * Math.PI) / 3) * 0.095, 0]));
      gem(w, glow(0xdff6ff, 2.6), 0.035, [0, 0.72, 0]);
      extra.spin = ring;
      return;
    }
    case 'cane':
      cyl(w, cloth(0x2a2018), 0.01, 0.01, 0.6, [0, 0.2, 0], 6);
      torus(w, cloth(0x2a2018), 0.04, 0.01, [0.04, 0.5, 0], [0, 0, 0], Math.PI);
      return;
    case 'banner': {
      cyl(w, wood(), 0.012, 0.012, 1.15, [0, 0.45, 0], 6);
      box(w, M.trim, [0.02, 0.02, 0.36], [0, 0.98, 0.17]);
      gem(w, glow(GOLD, 2.2), 0.025, [0, 1.05, 0]);
      const flag = joint(w, [0, 0.83, 0.005]);
      box(flag, cloth(spec.banner ?? spec.cloth), [0.006, 0.3, 0.34], [0, 0, 0.17]);
      emblem(flag, 0.06, [0.005, 0, 0.17], false).rotation.y = Math.PI / 2;
      extra.flag = flag;
      return;
    }
  }
}

function offhand(M: Mats, spec: Spec, o: THREE.Object3D): void {
  switch (spec.off) {
    case 'buckler':
      cyl(o, M.metal, 0.07, 0.07, 0.015, [0, 0, 0.03], 12, [Math.PI / 2, 0, 0]);
      emblem(o, 0.04, [0, 0, 0.04]);
      return;
    case 'round':
      cyl(o, cloth(LINEN, 0.5), 0.16, 0.16, 0.02, [0, 0.02, 0.04], 18, [Math.PI / 2, 0, 0]);
      torus(o, M.trim, 0.16, 0.012, [0, 0.02, 0.04], [0, 0, 0]);
      emblem(o, 0.09, [0, 0.02, 0.055], true);
      return;
    case 'kite':
      slab(o, M.shield, [[-0.1, 0.12], [0.1, 0.12], [0.1, 0], [0, -0.16], [-0.1, 0]], 0.02, [0, 0.02, 0.04]);
      box(o, M.trim, [0.2, 0.025, 0.025], [0, 0.13, 0.04]);
      emblem(o, 0.055, [0, 0.03, 0.055]);
      return;
    case 'tower':
      box(o, M.shield, [0.24, 0.5, 0.025], [0, -0.06, 0.05]);
      box(o, M.trim, [0.25, 0.025, 0.03], [0, 0.19, 0.05]);
      box(o, M.trim, [0.25, 0.025, 0.03], [0, -0.31, 0.05]);
      emblem(o, 0.08, [0, -0.02, 0.066], true);
      return;
    case 'hex':
      slab(o, M.shield, Array.from({ length: 6 }, (_, i): P2 => [Math.cos((i / 6) * Math.PI * 2 + Math.PI / 2) * 0.12, Math.sin((i / 6) * Math.PI * 2 + Math.PI / 2) * 0.12]), 0.02, [0, 0, 0.04]);
      torus(o, glow(0xffb040, 1.5), 0.05, 0.01, [0, 0, 0.055], [0, 0, 0], Math.PI * 1.4);
      return;
    case 'bow': {
      const ash = cloth(0xc09060);
      for (const sd of [-1, 1]) {
        rod(o, ash, [0, 0, 0.05], [0, sd * 0.15, 0.03], 0.011);
        rod(o, ash, [0, sd * 0.15, 0.03], [0, sd * 0.3, -0.03], 0.009);
      }
      box(o, M.trim, [0.025, 0.05, 0.025], [0, 0, 0.05]);
      shadowless(rod(o, cloth(0xe8e0d0), [0, 0.3, -0.03], [0, -0.3, -0.03], 0.003));
      return;
    }
    case 'dagger':
      cone(o, blade(), 0.018, 0.16, [0, 0.1, 0], 4);
      box(o, M.trim, [0.06, 0.012, 0.015], [0, 0.02, 0]);
      return;
    case 'lantern': {
      const lit = glow(spec.lampGlow ?? 0xb0ff90, 2.6);
      shadowless(rod(o, dark(), [0, 0, 0], [0, -0.06, 0], 0.004));
      box(o, lit, [0.06, 0.08, 0.06], [0, -0.11, 0]);
      cone(o, dark(), 0.05, 0.04, [0, -0.05, 0], 4);
      return;
    }
  }
}

/** Parts the pose drives beyond the limbs. */
interface Extra {
  flag?: THREE.Object3D;
  spin?: THREE.Object3D;
  flame?: THREE.Object3D;
}

interface Rig {
  root: THREE.Group;
  fig: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  legs: [THREE.Group, THREE.Group] | null;
  armW: THREE.Group;
  armO: THREE.Group;
  handW: THREE.Group;
  weapon: THREE.Group;
  off: THREE.Group;
  extra: Extra;
  grip: number;
}

/**
 * The hero body, facing +z with its weapon hand at -x. `posed` makes the limbs joints the crowd poses per unit;
 * a rider leaves it off so it moves as one piece with its mount.
 */
function rig(spec: Spec, posed = true): Rig {
  const pivot = posed ? joint : group;
  const root = new THREE.Group();
  const M = mats(spec);
  const extra: Extra = {};
  const fig = group(root);
  const sz = (spec.size ?? 1) * 0.95;
  fig.scale.set(sz * (spec.w ?? 1), sz * (spec.h ?? 1), sz * (spec.w ?? 1));
  const hips = group(fig, [0, 0.3, 0]);
  const plate = spec.build === 'plate';
  const robe = spec.build === 'robe';
  const leg = (sd: number) => {
    const l = pivot(hips, [sd * 0.06, 0, 0]);
    cyl(l, plate ? M.metal : M.legs, 0.042, 0.034, 0.27, [0, -0.13, 0], 8);
    if (plate) ball(l, M.metal, 0.038, [0, -0.14, 0.015], undefined, 8);
    box(l, plate ? M.metal : M.boots, [0.075, 0.05, 0.12], [0, -0.275, 0.02]);
    return l;
  };
  // Under a robe the legs never show, so they are not built.
  const legs: Rig['legs'] = robe ? null : [leg(-1), leg(1)];
  const torso = pivot(hips);
  if (robe) {
    cone(torso, M.cloth, 0.2, 0.36, [0, -0.12, 0], 14);
    cyl(torso, M.trim, 0.2, 0.2, 0.02, [0, -0.29, 0], 14);
    cyl(torso, M.cloth, 0.11, 0.1, 0.26, [0, 0.13, 0], 12);
    for (const sd of [-1, 1]) box(torso, M.trim, [0.04, 0.55, 0.01], [sd * 0.04, -0.02, 0.105], [0.15, 0, 0]);
    emblem(torso, 0.045, [0, 0.16, 0.105]);
  } else {
    const top = plate ? M.metal : spec.build === 'mail' ? metal(new THREE.Color(spec.metal ?? STEEL).multiplyScalar(0.8).getHex()) : M.cloth;
    cyl(torso, top, 0.12, 0.095, 0.26, [0, 0.13, 0], 12);
    if (plate) ball(torso, M.metal, 0.115, [0, 0.19, 0.02], [1, 0.7, 0.8]);
    cyl(torso, spec.build === 'leather' ? cloth(new THREE.Color(spec.cloth).multiplyScalar(0.75).getHex()) : M.metal, 0.1, 0.12, 0.1, [0, -0.02, 0], 12);
    cyl(torso, cloth(0x4a3020), 0.1, 0.1, 0.025, [0, 0.01, 0], 12);
    box(torso, M.trim, [0.03, 0.03, 0.02], [0, 0.01, 0.1]);
    if (spec.build !== 'leather') {
      box(torso, M.cloth, [0.13, 0.32, 0.012], [0, 0.04, 0.112], [0.05, 0, 0]);
      box(torso, M.trim, [0.135, 0.012, 0.014], [0, 0.2, 0.108]);
      emblem(torso, 0.04, [0, 0.12, 0.12]);
    } else emblem(torso, 0.025, [-0.05, 0.2, 0.11]);
  }
  if (spec.back === 'cape') slab(torso, cloth(spec.cape ?? ROYAL), [[-0.12, 0.25], [0.12, 0.25], [0.17, -0.25], [-0.17, -0.25]], 0.012, [0, 0, -0.105], [0.1, 0, 0]);
  else if (spec.back === 'quiver') {
    const q = group(torso, [0.05, 0.14, -0.11], [0, 0, -0.35]);
    cyl(q, cloth(0x6a4020), 0.035, 0.03, 0.26, [0, 0, 0], 8);
    for (let i = 0; i < 4; i++) box(q, cloth(0xf4f6fa), [0.012, 0.04, 0.012], [-0.02 + i * 0.013, 0.15, 0]);
  } else if (spec.back === 'sack') ball(torso, cloth(0x8a6a3a, 0.95), 0.12, [0.05, 0.2, -0.13], [1, 1.1, 0.85]);
  const arm = (sd: number) => {
    const a = pivot(torso, [sd * 0.145, 0.22, 0]);
    const armored = plate || spec.build === 'mail';
    cyl(a, armored ? M.metal : M.cloth, 0.032, 0.028, 0.22, [0, -0.11, 0], 8);
    if (robe) cyl(a, M.cloth, 0.04, 0.06, 0.16, [0, -0.13, 0], 8);
    if (armored || spec.pauldrons) ball(a, M.metal, spec.bigPauldrons ? 0.075 : 0.055, [sd * 0.01, 0, 0], [1.1, 0.8, 1.1], 8);
    ball(a, plate ? M.metal : M.skin, 0.03, [0, -0.23, 0], undefined, 6);
    return { a, hand: group(a, [0, -0.23, 0]) };
  };
  const w = arm(-1);
  const o = arm(1);
  const head = group(torso, [0, 0.27, 0]);
  ball(head, M.skin, 0.072, [0, 0.07, 0]);
  helm(M, spec, head);
  if (spec.helm === 'salamander') {
    const flame = (extra.flame = joint(head, [0, 0.13, 0], [0, Math.PI / 2, 0]));
    slab(flame, glow(0xff9030, 2.6), [[-0.07, 0], [0.07, 0], [0.04, 0.1], [0.06, 0.18], [0, 0.12], [-0.03, 0.2], [-0.05, 0.1]], 0.02, [0, 0, 0]);
  }
  // A thrust levels the weapon in the hand and a bow turns to aim, so those hands get their own joint.
  const weaponGroup = (spec.attack === 'thrust' ? pivot : group)(w.hand);
  weapon(M, spec, weaponGroup, extra);
  const offGroup = (spec.attack === 'bow' ? pivot : group)(o.hand);
  offhand(M, spec, offGroup);
  const grip = spec.weapon === 'spear' || spec.weapon === 'staffSun' || spec.weapon === 'staffRune' || spec.weapon === 'banner' ? 0.12 : spec.weapon === 'cane' ? Math.PI - 0.15 : 1;
  weaponGroup.rotation.x = grip;
  if (spec.off === 'dagger') offGroup.rotation.x = 1;
  return { root, fig, hips, torso, legs, armW: w.a, armO: o.a, handW: w.hand, weapon: weaponGroup, off: offGroup, extra, grip };
}

const ease = (t: number) => t * t * (3 - 2 * t);

/** Attack envelope over a cycle: winds up to -1 by `windup`, strikes to +1 by `hit`, then recovers to 0. */
function envelope(f: number, windup = 0.55, hit = 0.65): number {
  if (f < windup) return -Math.sin(((f / windup) * Math.PI) / 2);
  if (f < hit) return -1 + 2 * ((f - windup) / (hit - windup));
  return 1 - (f - hit) / (1 - hit);
}

/** A hero model before `buildHeroModel` hands it the kind's attack cooldown. */
interface Hero {
  root: THREE.Group;
  height: number;
  move: (t: number, pose: UnitPose, cooldown: number) => void;
}

/**
 * Where a fighting unit is in its attack cycle, with the blow landing at 0.65, or -1 when it is not fighting.
 * Strikes come a cooldown apart, so the wind-up can start before the blow; once a blow is overdue the unit holds its wind-up a moment, then lowers its guard.
 */
function attackCycle(pose: UnitPose, cooldown: number): number {
  const a = pose.strikeAge / cooldown;
  if (a < 1) return (a + 0.65) % 1;
  return a < 1.5 ? 0.55 : -1;
}

function poseRig(r: Rig, spec: Spec): Hero['move'] {
  const { fig, hips, torso, legs, armW, armO, weapon: w, off, extra, grip } = r;
  const offGrip = off.rotation.x;
  const walkPeriod = spec.walk ?? 0.8;
  const strikeArms = (f: number, kind: Attack) => {
    const sv = envelope(f);
    const fwd = Math.max(0, sv);
    switch (kind) {
      case 'swing':
      case 'bash':
        armW.rotation.set(-1.5 + sv * 1.25, 0, 0.15 - fwd * 0.3);
        torso.rotation.set(fwd * 0.18, -sv * 0.25, 0);
        armO.rotation.x = kind === 'bash' ? -1.2 - fwd * 0.3 : -0.6;
        return;
      case 'thrust':
        armW.rotation.x = -1.3 - fwd * 0.25;
        w.rotation.x = Math.PI / 2 + 0.1;
        fig.position.z = sv * 0.06;
        armO.rotation.x = -0.8;
        return;
      case 'stab':
        armW.rotation.x = -1.2 + sv * 0.4;
        armO.rotation.x = -1.2 - sv * 0.4;
        fig.position.z = Math.abs(sv) * 0.04;
        return;
      case 'bow': {
        const draw = f < 0.65 ? ease(f / 0.65) : 0;
        armO.rotation.set(-1.55, 0, 0);
        off.rotation.x = Math.PI / 2;
        armW.rotation.set(-1.45 + draw * 0.1, 0, -0.25 - draw * 0.3);
        torso.rotation.y = -0.6 + draw * 0.1;
        return;
      }
      case 'cast':
        armW.rotation.x = -1.2 - Math.max(0, -sv) * 1.4 + fwd * 0.4;
        armO.rotation.x = -1.4 - fwd * 0.2;
        torso.rotation.x = fwd * 0.12;
        return;
    }
  };
  return (t, pose, cooldown) => {
    fig.position.set(0, 0, 0);
    hips.position.y = 0.3;
    torso.rotation.set(0, 0, 0);
    legs?.forEach((l) => l.rotation.set(0, 0, 0));
    armW.rotation.set(0, 0, 0.12);
    armO.rotation.set(0, 0, -0.12);
    w.rotation.x = grip;
    off.rotation.x = offGrip;
    const fight = attackCycle(pose, cooldown);
    const carrying = pose.carrying;
    const period = carrying ? 0.55 : walkPeriod;
    const ph = (t / period) * Math.PI * 2;
    if (pose.moving) {
      const amp = carrying ? 0.65 : 0.55;
      if (legs) {
        legs[0].rotation.x = Math.sin(ph) * amp;
        legs[1].rotation.x = -Math.sin(ph) * amp;
      } else torso.rotation.z = Math.sin(ph) * 0.05;
      hips.position.y = 0.3 + Math.abs(Math.cos(ph)) * 0.025;
      torso.rotation.x = spec.lean ?? 0.08;
    }
    if (pose.working) strikeArms((t / 1.1) % 1, 'swing');
    else if (fight >= 0) strikeArms(fight, spec.attack);
    else if (carrying) {
      armW.rotation.set(-2.9, 0, 0.25);
      armO.rotation.set(-2.9, 0, -0.25);
    } else if (pose.moving) {
      armW.rotation.x = -Math.sin(ph) * 0.4 - 0.4;
      armO.rotation.x = Math.sin(ph) * 0.4 - 0.2;
    } else {
      hips.position.y = 0.3 + Math.sin(t * 2) * 0.004;
      armW.rotation.x = -0.25 + Math.sin(t * 2) * 0.03;
      armO.rotation.x = -0.3;
    }
    if (extra.flag) extra.flag.rotation.y = Math.sin(t * 4) * 0.25;
    if (extra.spin) extra.spin.rotation.y = t * 2;
    if (extra.flame) extra.flame.scale.y = 1 + Math.sin(t * 13) * 0.15;
  };
}

function footHero(spec: Spec, height: number): Hero {
  const r = rig(spec);
  r.root.scale.setScalar(SCALE);
  return { root: r.root, height, move: poseRig(r, spec) };
}

const SPECS = {
  squire: { build: 'mail', metal: 0xaab4c0, cloth: ROYAL, helm: 'kettle', weapon: 'spear', off: 'buckler', attack: 'thrust', legs: 0x4a5060 },
  archer: { build: 'leather', cloth: 0x2a6a3a, legs: 0x5a4a32, helm: 'hood', off: 'bow', back: 'quiver', attack: 'bow', size: 0.97 },
  priest: { build: 'robe', cloth: LINEN, helm: 'mitre', weapon: 'staffSun', attack: 'cast', size: 0.95 },
  dwarf: { build: 'mail', metal: 0x8a8a90, cloth: ROYAL, helm: 'dwarf', beard: 0xc0601a, lamp: 0xbfe8ff, weapon: 'mattock', w: 1.3, h: 0.78, attack: 'swing', legs: 0x4a3a30, walk: 0.6 },
  paladin: { build: 'plate', metal: 0xe2e4e8, cloth: LINEN, helm: 'winged', weapon: 'hammer', off: 'round', back: 'cape', cape: ROYAL, size: 1.1, w: 1.08, attack: 'bash' },
  knight: { build: 'plate', metal: 0x6a7484, cloth: CRIMSON, helm: 'greathelm', plume: CRIMSON, weapon: 'longsword', off: 'kite', shield: ROYAL, back: 'cape', cape: ROYAL, bigPauldrons: true, size: 1.08, w: 1.18, attack: 'swing', walk: 1 },
  scout: { build: 'leather', cloth: 0x30a0a0, legs: 0x6a5a40, boots: 0x4a3020, helm: 'feathercap', weapon: 'daggers', off: 'dagger', attack: 'stab', size: 0.9, w: 0.9, walk: 0.45, lean: 0.35 },
  thief: { build: 'leather', cloth: 0x2c2c36, legs: 0x22222a, boots: 0x1a1a20, helm: 'hood', mask: true, weapon: 'daggers', off: 'lantern', lampGlow: 0xcfe4ff, back: 'sack', size: 0.9, w: 0.92, attack: 'stab', walk: 0.9, lean: 0.3 },
  pillager: { build: 'mail', metal: 0x7a6a5a, cloth: 0x7a2a1a, legs: 0x4a3020, boots: 0x2a1a10, helm: 'kettle', weapon: 'falchion', off: 'buckler', back: 'sack', attack: 'swing', size: 1, w: 1.08 },
  shieldbearer: { build: 'plate', metal: 0x9aa4b4, cloth: ROYAL, helm: 'sallet', weapon: 'mace', off: 'tower', size: 1.08, w: 1.1, attack: 'bash' },
  standardbearer: { build: 'leather', cloth: 0xd8a820, banner: ROYAL, legs: 0x6a5030, helm: 'crest', metal: 0xc8b890, plume: GOLD, weapon: 'banner', attack: 'thrust', size: 0.86, walk: 0.55 },
  battlemage: { build: 'robe', cloth: 0x1f4a90, trim: 0xc8d0dc, metal: 0xc8d0dc, pauldrons: true, helm: 'magehood', lamp: 0x80e0ff, weapon: 'staffRune', attack: 'cast', size: 0.98 },
  salamander: { build: 'mail', metal: 0x9a4424, cloth: 0x1a6a3a, helm: 'salamander', weapon: 'falchion', off: 'hex', size: 1.05, w: 1.06, attack: 'swing', legs: 0x5a2a18 },
  plaguedoctor: { build: 'robe', cloth: 0x22222a, trim: 0x5a5a64, helm: 'beak', eye: 0xc0ff80, weapon: 'cane', off: 'lantern', lampGlow: 0xc8ffb0, attack: 'bash' },
  wraith: { build: 'robe', cloth: 0x8a9cb4, trim: 0xd0e4ff, legs: 0x6a7a90, helm: 'hood', mask: true, off: 'lantern', lampGlow: 0x9fe8ff, attack: 'cast', size: 1.02, h: 1.08, walk: 0.9, lean: 0.15 },
  spellbreaker: { build: 'plate', metal: 0x3a3a48, cloth: 0x6a20a0, trim: 0xb080ff, helm: 'greathelm', plume: 0x6a20a0, weapon: 'hammer', off: 'hex', shield: 0x6a20a0, size: 1.06, w: 1.12, attack: 'bash' },
  disruptor: { build: 'mail', metal: 0xb08a40, cloth: 0x2a4a6a, legs: 0x3a3020, helm: 'dwarf', lamp: 0xffd070, back: 'sack', weapon: 'mace', attack: 'bash', size: 0.98, w: 1.12, walk: 0.7 },
  burrower: { build: 'leather', cloth: 0x6a5030, legs: 0x4a3a28, boots: 0x2a1a10, helm: 'dwarf', lamp: 0xffe0a0, weapon: 'mattock', back: 'sack', attack: 'swing', size: 0.95, w: 1.15, h: 0.9, walk: 0.6, lean: 0.3 },
  berserker: { build: 'leather', cloth: 0x8a2a20, legs: 0x4a3020, boots: 0x2a1a10, helm: 'winged', metal: 0x9a9aa0, weapon: 'falchion', off: 'dagger', attack: 'swing', size: 1.1, w: 1.2, lean: 0.25 },
} satisfies Record<string, Spec>;

/** A gryphon with a seated lancer, built hovering so it reads as flying over walls. */
function gryphon(): Hero {
  const root = new THREE.Group();
  root.scale.setScalar(SCALE * 1.05);
  const g = group(root, [0, 1.05, 0]);
  const fur = cloth(0xb08040);
  const white = cloth(0xeef0f4, 0.7);
  const beak = mat(0xe0a020, { metalness: 0.4, roughness: 0.4 });
  const blue = cloth(ROYAL);
  ball(g, fur, 0.18, [0, 0, -0.14], [0.95, 0.85, 1.5], 12);
  ball(g, white, 0.17, [0, 0.03, 0.14], [0.95, 1, 1.1], 12);
  const head = group(g, [0, 0.2, 0.32]);
  ball(head, white, 0.1, [0, 0, 0]);
  cone(head, beak, 0.035, 0.12, [0, -0.02, 0.12], 6, [Math.PI / 2 + 0.5, 0, 0]);
  for (const sd of [-1, 1]) {
    dot(head, glow(ICE, 2.5), 0.016, [sd * 0.05, 0.03, 0.08]);
    cone(head, white, 0.025, 0.08, [sd * 0.05, 0.1, -0.03], 5, [-0.5, 0, sd * 0.3]);
    rod(g, beak, [sd * 0.08, -0.06, 0.18], [sd * 0.08, -0.28, 0.22], 0.025);
    rod(g, fur, [sd * 0.1, -0.06, -0.3], [sd * 0.1, -0.28, -0.33], 0.035);
  }
  rod(g, fur, [0, 0, -0.38], [0, 0.12, -0.66], 0.022);
  ball(g, cloth(0x6a4a20), 0.04, [0, 0.13, -0.68], undefined, 6);
  box(g, blue, [0.3, 0.12, 0.38], [0, 0.14, -0.04]);
  box(g, goldTrim(), [0.31, 0.02, 0.39], [0, 0.085, -0.04]);
  for (const sd of [-1, 1]) emblem(g, 0.05, [sd * 0.155, 0.13, -0.04]).rotation.y = (sd * Math.PI) / 2;
  const feather: P2[] = [[0, 0.08], [0.25, 0.12], [0.5, 0.06], [0.68, -0.04], [0.56, -0.08], [0.5, -0.04], [0.42, -0.14], [0.32, -0.1], [0.24, -0.2], [0.12, -0.14], [0, -0.1]];
  const wings = [-1, 1].map((sd) => {
    const pivot = joint(g, [sd * 0.13, 0.15, 0.02]);
    slab(pivot, cloth(0xf0e8d8, 0.7), feather.map(([x, y]) => [x * sd, y] as P2), 0.015, [0, 0, 0], [Math.PI / 2, 0, 0]);
    slab(pivot, blue, [[0.5 * sd, 0.06], [0.68 * sd, -0.04], [0.56 * sd, -0.08]], 0.02, [0, 0.003, 0], [Math.PI / 2, 0, 0]);
    return { pivot, sd };
  });
  const rider = rig({ build: 'plate', metal: STEEL, cloth: ROYAL, helm: 'crest', plume: GOLD, attack: 'thrust' }, false);
  rider.root.scale.setScalar(0.6);
  rider.root.position.set(0, 0.04, -0.05);
  g.add(rider.root);
  rider.legs![0].rotation.set(-1.3, 0, -0.5);
  rider.legs![1].rotation.set(-1.3, 0, 0.5);
  rider.armW.rotation.set(-1.2, 0, 0.1);
  const lance = group(rider.handW, [0, 0, 0], [0.35, 0, 0]);
  cyl(lance, wood(), 0.012, 0.012, 1.1, [0, 0.35, 0], 6);
  cone(lance, blade(), 0.03, 0.1, [0, 0.95, 0], 6);
  box(lance, blue, [0.005, 0.1, 0.14], [0, 0.78, 0.07]);
  g.userData.joint = true;
  return {
    root,
    height: 2,
    move(t, pose, cooldown) {
      const flap = pose.moving ? 0.55 : 1.1;
      const beat = Math.sin((t / flap) * Math.PI * 2);
      let y = 1.05 + beat * 0.04;
      let z = 0;
      let tilt = pose.moving ? 0.2 : 0;
      const fight = attackCycle(pose, cooldown);
      if (fight >= 0) {
        // Swoops at the target: up and back on the wind-up, down and in on the blow.
        const sv = envelope(fight);
        y -= Math.max(0, sv) * 0.35 - Math.min(0, sv) * 0.15;
        z = Math.max(0, sv) * 0.35;
        tilt = Math.max(0, sv) * 0.5 + Math.min(0, sv) * 0.4;
      }
      g.position.set(0, y, z);
      g.rotation.x = tilt;
      for (const { pivot, sd } of wings) pivot.rotation.z = sd * beat * 0.7;
    },
  };
}

/** A covered battering ram with a blue hide roof and a swinging iron-headed beam. */
function ram(): Hero {
  const root = new THREE.Group();
  root.scale.setScalar(SCALE * 0.95);
  const body = joint(root);
  const timber = cloth(0x8a6440, 0.9);
  const iron = metal(0x8a929e);
  const hide = cloth(ROYAL, 0.85);
  box(body, timber, [0.56, 0.06, 0.95], [0, 0.24, 0]);
  for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) box(body, timber, [0.05, 0.4, 0.05], [sx * 0.25, 0.46, sz * 0.42]);
  for (const sd of [-1, 1]) box(body, hide, [0.38, 0.02, 1.08], [sd * 0.15, 0.73, 0], [0, 0, -sd * 0.72]);
  box(body, cloth(0x4a2e16), [0.04, 0.04, 1.1], [0, 0.86, 0]);
  emblem(body, 0.09, [0, 0.66, 0.5], true);
  for (const sz of [-0.3, 0, 0.3]) for (const sx of [-1, 1]) {
    cyl(body, cloth(0x4a5060), 0.025, 0.022, 0.18, [sx * 0.1, 0.11, sz], 6);
    box(body, cloth(0x3a2a1a), [0.05, 0.03, 0.08], [sx * 0.1, 0.02, sz + 0.02]);
  }
  const wheels = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => {
    const w = joint(body, [sx * 0.31, 0.15, sz * 0.32]);
    const rim = cloth(0x3a2a1a);
    cyl(w, rim, 0.15, 0.15, 0.05, [0, 0, 0], 12, [0, 0, Math.PI / 2]);
    for (let i = 0; i < 3; i++) box(w, cloth(0x6a4a2a), [0.055, 0.26, 0.03], [0, 0, 0], [(i * Math.PI) / 3, 0, 0]);
    return w;
  }));
  const swing = joint(body, [0, 0.66, 0]);
  for (const z of [-0.3, 0.3]) rod(swing, iron, [0, 0, z], [0, -0.3, z], 0.006);
  cyl(swing, timber, 0.06, 0.06, 1.2, [0, -0.3, 0.05], 10, [Math.PI / 2, 0, 0]);
  ball(swing, iron, 0.09, [0, -0.3, 0.68], [1, 1, 1.3]);
  for (const sd of [-1, 1]) {
    torus(swing, iron, 0.05, 0.017, [sd * 0.08, -0.26, 0.62], [0, Math.PI / 2, 0], Math.PI * 1.5);
    dot(swing, glow(ICE, 2.4), 0.012, [sd * 0.04, -0.27, 0.78]);
  }
  return {
    root,
    height: 1.2,
    move(t, pose, cooldown) {
      for (const w of wheels) w.rotation.x = pose.moving ? t * 3 : 0;
      body.position.y = pose.moving ? Math.abs(Math.sin(t * 8)) * 0.01 : 0;
      const fight = attackCycle(pose, cooldown);
      if (fight >= 0) swing.rotation.x = fight < 0.55 ? (fight / 0.55) * 0.55 : fight < 0.65 ? 0.55 - ((fight - 0.55) / 0.1) * 0.95 : -0.4 + ((fight - 0.65) / 0.35) * 0.4;
      else swing.rotation.x = pose.moving ? Math.sin(t * 4) * 0.08 : 0;
    },
  };
}

/** A walking furnace of riveted iron with a cold rune grate, a hammer fist and a dwarf at the controls. */
function golem(): Hero {
  const root = new THREE.Group();
  root.scale.setScalar(SCALE * 1.05);
  const iron = metal(0x8a909a);
  const plate = mat(0x34383f, { metalness: 0.7, roughness: 0.5 });
  const rune = glow(0x9adcff, 2.6);
  const hips = group(root, [0, 0.36, 0]);
  const legs = [-1, 1].map((sd) => {
    const l = joint(hips, [sd * 0.15, 0, 0]);
    box(l, iron, [0.17, 0.26, 0.2], [0, -0.13, 0]);
    box(l, plate, [0.22, 0.09, 0.28], [0, -0.31, 0.03]);
    return l;
  });
  const torso = joint(hips);
  box(torso, iron, [0.6, 0.48, 0.42], [0, 0.3, 0]);
  box(torso, plate, [0.5, 0.08, 0.38], [0, 0.04, 0]);
  for (const [x, y] of [[-0.26, 0.5], [0.26, 0.5], [-0.26, 0.1], [0.26, 0.1]]) dot(torso, metal(STEEL), 0.018, [x, y, 0.215]);
  box(torso, dark(), [0.3, 0.2, 0.02], [0, 0.26, 0.215]);
  box(torso, rune, [0.25, 0.15, 0.02], [0, 0.26, 0.222]);
  for (let i = 0; i < 4; i++) box(torso, plate, [0.02, 0.17, 0.02], [-0.09 + i * 0.06, 0.26, 0.235]);
  emblem(torso, 0.06, [0, 0.44, 0.215]);
  for (const sd of [-1, 1]) {
    box(torso, plate, [0.18, 0.14, 0.26], [sd * 0.34, 0.5, 0]);
    cyl(torso, plate, 0.03, 0.035, 0.14, [sd * 0.18, 0.6, -0.17], 8);
  }
  box(torso, iron, [0.24, 0.16, 0.2], [0, 0.64, 0.05]);
  box(torso, rune, [0.18, 0.025, 0.01], [0, 0.65, 0.155]);
  const pilot = group(torso, [0, 0.6, -0.12]);
  cyl(pilot, plate, 0.1, 0.1, 0.04, [0, 0, 0], 10);
  ball(pilot, mat(SKIN), 0.05, [0, 0.07, 0], undefined, 8);
  cone(pilot, cloth(0xc0601a), 0.04, 0.09, [0, 0.03, 0.03], 6, [Math.PI + 0.3, 0, 0]);
  for (const sd of [-1, 1]) dot(pilot, glow(0xbfe8ff, 2.5), 0.012, [sd * 0.02, 0.08, 0.045]);
  const arm = (sd: number, hammer: boolean) => {
    const a = joint(torso, [sd * 0.4, 0.46, 0]);
    box(a, iron, [0.14, 0.24, 0.16], [0, -0.12, 0]);
    ball(a, plate, 0.07, [0, -0.25, 0], undefined, 8);
    box(a, iron, [0.16, 0.22, 0.18], [0, -0.37, 0]);
    if (hammer) {
      box(a, plate, [0.26, 0.18, 0.26], [0, -0.56, 0]);
      box(a, goldTrim(), [0.265, 0.03, 0.265], [0, -0.53, 0]);
    } else ball(a, plate, 0.1, [0, -0.54, 0], [1, 0.8, 1], 8);
    return a;
  };
  const fist = arm(-1, true);
  const free = arm(1, false);
  return {
    root,
    height: 1.45,
    move(t, pose, cooldown) {
      hips.position.y = 0.36;
      torso.rotation.set(0, 0, 0);
      legs.forEach((l) => l.rotation.set(0, 0, 0));
      fist.rotation.set(0, 0, 0.1);
      free.rotation.set(0, 0, -0.1);
      if (pose.moving) {
        const ph = (t / 1.4) * Math.PI * 2;
        legs[0].rotation.x = Math.sin(ph) * 0.35;
        legs[1].rotation.x = -Math.sin(ph) * 0.35;
        fist.rotation.x = -Math.sin(ph) * 0.3;
        free.rotation.x = Math.sin(ph) * 0.3;
        torso.rotation.z = Math.sin(ph) * 0.05;
        hips.position.y = 0.36 + Math.abs(Math.cos(ph)) * 0.02;
      } else hips.position.y = 0.36 + Math.sin(t * 1.5) * 0.004;
      const fight = pose.working ? (t / 1.6) % 1 : attackCycle(pose, cooldown);
      if (fight >= 0) {
        fist.rotation.x = fight < 0.55 ? -(fight / 0.55) * 2.9 : fight < 0.65 ? -2.9 + ((fight - 0.55) / 0.1) * 2.3 : -0.6 + ((fight - 0.65) / 0.35) * 0.6;
        torso.rotation.x = fight < 0.55 ? -(fight / 0.55) * 0.1 : fight < 0.7 ? 0.25 : 0.25 * (1 - (fight - 0.7) / 0.3);
      } else if (pose.carrying) fist.rotation.x = -2.9;
    },
  };
}

export type HeroKind = Extract<UnitKind, 'squire' | 'archer' | 'priest' | 'dwarf' | 'paladin' | 'knight' | 'scout' | 'gryphon' | 'ram' | 'thief' | 'pillager' | 'shieldbearer' | 'standardbearer' | 'battlemage' | 'salamander' | 'plaguedoctor' | 'golem' | 'wraith' | 'spellbreaker' | 'disruptor' | 'berserker' | 'burrower'>;

function hero(kind: HeroKind): Hero {
  switch (kind) {
    case 'squire':
      return footHero(SPECS.squire, 1);
    case 'archer':
      return footHero(SPECS.archer, 0.95);
    case 'priest':
      return footHero(SPECS.priest, 1.05);
    case 'dwarf':
      return footHero(SPECS.dwarf, 0.75);
    case 'paladin':
      return footHero(SPECS.paladin, 1.15);
    case 'knight':
      return footHero(SPECS.knight, 1.1);
    case 'scout':
      return footHero(SPECS.scout, 0.9);
    case 'thief':
      return footHero(SPECS.thief, 0.85);
    case 'pillager':
      return footHero(SPECS.pillager, 1);
    case 'shieldbearer':
      return footHero(SPECS.shieldbearer, 1.1);
    case 'standardbearer':
      return footHero(SPECS.standardbearer, 0.9);
    case 'battlemage':
      return footHero(SPECS.battlemage, 1.1);
    case 'salamander':
      return footHero(SPECS.salamander, 1.1);
    case 'plaguedoctor':
      return footHero(SPECS.plaguedoctor, 1.05);
    case 'gryphon':
      return gryphon();
    case 'ram':
      return ram();
    case 'golem':
      return golem();
    case 'wraith':
      return footHero(SPECS.wraith, 1);
    case 'spellbreaker':
      return footHero(SPECS.spellbreaker, 1.05);
    case 'disruptor':
      return footHero(SPECS.disruptor, 1);
    case 'berserker':
      return footHero(SPECS.berserker, 1.05);
    case 'burrower':
      return footHero(SPECS.burrower, 1);
  }
}

/** `seed` staggers the heroes' idle breathing and walk, so a column does not move as one. */
export function buildHeroModel(kind: HeroKind, seed: number): UnitModel {
  const { root, height, move } = hero(kind);
  const cooldown = UNIT_STATS[kind].cooldown;
  const lag = (seed % 5) * 0.13;
  return {
    root,
    height,
    animate(time, pose) {
      move(time + lag, pose, cooldown);
      return false;
    },
  };
}

// ---- champions ----

const ESCUTCHEON: P2[] = [[-0.85, 0.95], [0.85, 0.95], [0.85, 0.15], [0.55, -0.55], [0, -1], [-0.55, -0.55], [-0.85, 0.15]];

const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n: number) =>
  Array.from({ length: n + 1 }, (_, i): P2 => [cx + Math.cos(a0 + ((a1 - a0) * i) / n) * r, cy + Math.sin(a0 + ((a1 - a0) * i) / n) * r]);

/** A crescent opening to the right: an outer circle less an offset inner one. */
function crescent(cx: number, cy: number, r: number, off: number, rot = 0): P2[] {
  const outer = arc(0, 0, r, Math.PI * 0.32, Math.PI * 1.68, 18);
  const inner = arc(off, 0, r * 0.82, Math.PI * 1.5, Math.PI * 0.5, 18).filter(([x, y]) => Math.hypot(x, y) <= r * 1.001);
  return [...outer, ...inner].map(([x, y]): P2 => [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
}

const star4 = (cx: number, cy: number, r: number, w = 0.28): P2[] => [[cx, cy + r], [cx + r * w, cy + r * w], [cx + r, cy], [cx + r * w, cy - r * w], [cx, cy - r], [cx - r * w, cy - r * w], [cx - r, cy], [cx - r * w, cy + r * w]];

const rays = (n: number, r0: number, r1: number, w: number, rot = 0) =>
  Array.from({ length: n }, (_, i): P2[] => {
    const a = rot + (i / n) * Math.PI * 2;
    const p = (r: number, d: number): P2 => [Math.cos(a + d) * r, Math.sin(a + d) * r];
    return [p(r0, -w), p(r1, 0), p(r0, w)];
  });

type Tone = 'gold' | 'steel' | 'light' | 'own';

/** Each champion's colour and the devices on its crest. */
const CHAMPIONS: Record<ChampionId, { color: number; crest: { tone: Tone; pts: P2[] }[] }> = {
  aldric: {
    color: 0xe8504a,
    crest: [
      { tone: 'steel', pts: [[-0.42, -0.62], [0.42, -0.62], [0.42, 0.2], [0.52, 0.2], [0.52, 0.5], [0.32, 0.5], [0.32, 0.34], [0.12, 0.34], [0.12, 0.5], [-0.12, 0.5], [-0.12, 0.34], [-0.32, 0.34], [-0.32, 0.5], [-0.52, 0.5], [-0.52, 0.2], [-0.42, 0.2]] },
      { tone: 'gold', pts: [[-0.05, 0.78], [0.6, 0.18], [0.78, 0.38], [0.14, 0.96]] },
      { tone: 'gold', pts: [[0.42, 0.42], [0.52, 0.32], [-0.38, -0.62], [-0.48, -0.52]] },
    ],
  },
  elune: {
    color: 0x8ef0a8,
    crest: [
      { tone: 'light', pts: crescent(-0.1, 0.08, 0.72, 0.36) },
      { tone: 'own', pts: [[0.22, 0.5], [0.4, 0.1], [0.42, -0.08], [0.33, -0.25], [0.2, -0.3], [0.08, -0.25], [0.01, -0.08], [0.04, 0.1]] },
    ],
  },
  kestrel: {
    color: 0x3ee0d0,
    crest: [
      { tone: 'gold', pts: [[0, 0.82], [0.14, 0.38], [0.86, 0.62], [0.36, 0.06], [0.62, 0.02], [0.2, -0.2], [0.14, -0.78], [0, -0.5], [-0.14, -0.78], [-0.2, -0.2], [-0.62, 0.02], [-0.36, 0.06], [-0.86, 0.62], [-0.14, 0.38]] },
      { tone: 'own', pts: [[-0.5, -0.5], [-0.3, -0.62], [-0.2, -0.5], [-0.42, -0.4]] },
      { tone: 'own', pts: [[0.5, -0.5], [0.3, -0.62], [0.2, -0.5], [0.42, -0.4]] },
    ],
  },
  stormcaller: {
    color: 0x6ab4ff,
    crest: [
      { tone: 'light', pts: [[0.12, 0.88], [-0.36, 0.02], [-0.04, 0.02], [-0.22, -0.86], [0.38, 0.12], [0.06, 0.12], [0.34, 0.88]] },
      ...rays(6, 0.62, 0.86, 0.16, Math.PI / 6).map((pts) => ({ tone: 'own' as const, pts })),
    ],
  },
  warden: {
    color: 0xffe08a,
    crest: [
      ...rays(8, 0.34, 0.82, 0.13, Math.PI / 8).map((pts) => ({ tone: 'own' as const, pts })),
      { tone: 'gold', pts: [[-0.1, 0.62], [0.1, 0.62], [0.1, 0.22], [0.42, 0.22], [0.42, 0.04], [0.1, 0.04], [0.1, -0.7], [-0.1, -0.7], [-0.1, 0.04], [-0.42, 0.04], [-0.42, 0.22], [-0.1, 0.22]] },
    ],
  },
  beastmaster: {
    color: 0xe8945a,
    crest: [
      { tone: 'gold', pts: [[-0.46, -0.78], [-0.3, -0.1], [-0.6, 0.3], [-0.34, 0.26], [-0.46, 0.66], [-0.14, 0.4], [0.04, 0.72], [0.18, 0.44], [0.5, 0.42], [0.8, 0.12], [0.56, 0.06], [0.66, -0.14], [0.3, -0.02], [0.18, -0.3], [0.34, -0.78]] },
      { tone: 'own', pts: [[0.18, 0.3], [0.3, 0.3], [0.3, 0.2], [0.18, 0.2]] },
    ],
  },
  shadow: {
    color: 0xb49cff,
    crest: [
      { tone: 'own', pts: crescent(-0.08, 0, 0.74, 0.4, 0.5) },
      { tone: 'light', pts: star4(0.36, 0.3, 0.3) },
      { tone: 'light', pts: star4(0.5, -0.32, 0.16) },
    ],
  },
};

/** What marks a champion beyond its larger body: a heraldic crest over its head and a pool of its colour at its feet. */
export interface Regalia {
  root: THREE.Group;
  /** Keeps the crest turned to the camera whatever way the unit faces, bobbing, and pulses the pool. */
  animate(time: number, facing: number): void;
}

/** The crest sits `height` above the unit's feet. */
export function buildRegalia(champion: ChampionId, height: number): Regalia {
  const { color, crest } = CHAMPIONS[champion];
  const root = new THREE.Group();
  const holder = group(root, [0, height, 0]);
  // Tipped back towards the camera, which looks down at the board from the south.
  const shield = group(holder, [0, 0, 0], [-0.55, 0, 0]);
  shield.scale.setScalar(0.2);
  const tones: Record<Tone, THREE.Material> = {
    gold: glow(GOLD, 1.1),
    steel: glow(STEEL, 0.6),
    light: glow(0xeef4ff, 1.4),
    own: glow(color, 2),
  };
  shadowless(slab(shield, glow(color, 1.6), ESCUTCHEON.map(([x, y]) => [x * 1.13, y * 1.13] as P2), 0.08, [0, 0, 0]));
  shadowless(slab(shield, mat(ROYAL, { metalness: 0.3, roughness: 0.4, emissive: 0x15306a, emissiveIntensity: 0.6 }), ESCUTCHEON, 0.14, [0, 0, 0]));
  for (const d of crest) for (const z of [0.09, -0.09]) shadowless(slab(shield, tones[d.tone], d.pts.map(([x, y]) => [x * 0.62, y * 0.62 + 0.04] as P2), 0.05, [0, 0, z]));
  const pool = new THREE.Mesh(geo(THREE.CircleGeometry, 0.55, 24), mat(color, { emissive: color, emissiveIntensity: 1, transparent: true, opacity: 0.15, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.025;
  const ring = new THREE.Mesh(geo(THREE.RingGeometry, 0.5, 0.56, 32), mat(color, { emissive: color, emissiveIntensity: 2, transparent: true, opacity: 0.7, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  for (const m of [pool, ring]) {
    m.raycast = () => {};
    root.add(m);
  }
  shield.traverse((o) => (o.raycast = () => {}));
  return {
    root,
    animate(time, facing) {
      holder.rotation.y = -facing;
      holder.position.y = height + Math.sin(time * 2.4) * 0.04;
      ring.scale.setScalar(1 + 0.06 * Math.sin(time * 2.6));
    },
  };
}
