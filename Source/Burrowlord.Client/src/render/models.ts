import * as THREE from 'three';
import { BUILDINGS } from '../sim/config';
import type { Activity, Building, BuildingKind, UnitKind } from '../sim/types';

const materials = new Map<string, THREE.Material>();

function mat(color: number, options: THREE.MeshStandardMaterialParameters = {}): THREE.Material {
  const key = `${color}:${JSON.stringify(options)}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...options });
    materials.set(key, m);
  }
  return m;
}

function basic(options: THREE.MeshBasicMaterialParameters): THREE.Material {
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
function geo<T extends new (...args: never[]) => THREE.BufferGeometry>(type: T, ...args: ConstructorParameters<T>): InstanceType<T> {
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

function part(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

/** Eyes, gems, lamps and rings: too small for their shadow to show, but each would cost the torch's six shadow passes. */
function shadowless(mesh: THREE.Mesh): THREE.Mesh {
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
}

export interface UnitModel {
  root: THREE.Group;
  height: number;
  /** Poses the model; returns true on the frame a tool strikes, so the renderer can throw chips or dust. */
  animate?: (time: number, pose: UnitPose) => boolean;
}

function digling(seed: number): UnitModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.add(part(geo(THREE.ConeGeometry, 0.2, 0.42, 10), mat(0xa85a24), 0, 0.21, 0));
  const head = new THREE.Group();
  head.position.y = 0.5;
  body.add(head);
  head.add(part(geo(THREE.SphereGeometry, 0.15, 12, 10), mat(0xd9822b)));
  [-1, 1].forEach((side) => {
    const ear = part(geo(THREE.ConeGeometry, 0.05, 0.18, 6), mat(0xd9822b), side * 0.13, 0.12, 0);
    ear.rotation.z = -side * 0.7;
    head.add(ear);
  });
  const eyeGroup = new THREE.Group();
  eyes(eyeGroup, 0.02, 0.13, 0.055, 0.035, 0xff5533);
  head.add(eyeGroup);
  const mouth = part(geo(THREE.SphereGeometry, 0.045, 8, 6), mat(0x2a0a05), 0, -0.06, 0.13);
  mouth.scale.set(1, 0.2, 0.5);
  head.add(mouth);
  const pick = new THREE.Group();
  pick.add(part(geo(THREE.CylinderGeometry, 0.018, 0.018, 0.42, 6), mat(0x6b4a2a), 0, 0.17, 0));
  pick.add(part(geo(THREE.BoxGeometry, 0.24, 0.04, 0.04), mat(0x9aa0a8, { metalness: 0.7, roughness: 0.3 }), 0, 0.37, 0));
  pick.position.set(0.2, 0.26, 0.04);
  body.add(pick);

  let lastPhase = 0;
  /** Phase 0..1 of a repeating swing; true once per cycle when it passes the strike point. */
  const cycle = (t: number, rate: number, strike: number) => {
    const phase = (t * rate + seed * 0.37) % 1;
    const struck = lastPhase < strike && phase >= strike;
    lastPhase = phase;
    return { phase, struck };
  };

  return {
    root,
    height: 0.68,
    animate(t, pose) {
      body.position.y = 0;
      body.rotation.set(0, 0, 0);
      head.rotation.x = 0;
      pick.visible = true;
      pick.rotation.set(0, 0, -0.35);
      eyeGroup.scale.set(1, 1, 1);
      mouth.scale.set(1, 0.2, 0.5);
      if (!pose.working) {
        if (pose.activity !== 'idle' || pose.idleTime < 1.5) return false;
        body.position.y = -0.1;
        body.rotation.x = -0.15;
        pick.rotation.set(0.3, 0, -1.3);
        const yawn = (t + seed) % 7 < 0.9;
        if (yawn) {
          mouth.scale.set(1, 1.1, 0.6);
          eyeGroup.scale.y = 0.25;
          head.rotation.x = -0.25;
        } else head.rotation.x = Math.sin(t * 0.8 + seed) * 0.08;
        return false;
      }
      switch (pose.activity) {
        case 'dig': {
          const { phase, struck } = cycle(t, 1.6, 0.75);
          const angle = phase < 0.7 ? -1.7 * (phase / 0.7) : -1.7 + 3 * Math.min(1, (phase - 0.7) / 0.08);
          pick.rotation.set(angle, 0, -0.15);
          body.rotation.x = phase > 0.7 && phase < 0.9 ? 0.25 : -0.05;
          return struck;
        }
        case 'build':
        case 'fill':
        case 'fortify':
        case 'mend':
        case 'repair': {
          const { phase, struck } = cycle(t, 3, 0.8);
          pick.rotation.set(phase < 0.8 ? -1.1 * (phase / 0.8) : -1.1 + 2 * ((phase - 0.8) / 0.2), 0, -0.2);
          body.rotation.x = 0.1;
          return struck;
        }
        case 'farm': {
          const { phase, struck } = cycle(t, 1.2, 0.6);
          body.position.y = -0.08;
          body.rotation.x = 0.35 + Math.sin(phase * Math.PI * 2) * 0.12;
          pick.visible = false;
          return struck;
        }
      }
      return false;
    },
  };
}

function gnasher(): UnitModel {
  const root = new THREE.Group();
  root.add(part(geo(THREE.CapsuleGeometry, 0.28, 0.3, 4, 12), mat(0x5f7f25), 0, 0.45, 0));
  const belly = part(geo(THREE.SphereGeometry, 0.22, 12, 10), mat(0x8fa84a), 0, 0.4, 0.12);
  belly.scale.z = 0.6;
  root.add(belly);
  root.add(part(geo(THREE.SphereGeometry, 0.2, 12, 10), mat(0x6f8f2a), 0, 0.82, 0.08));
  for (const side of [-1, 1]) {
    const horn = part(geo(THREE.ConeGeometry, 0.05, 0.24, 6), mat(0xe8dcc0), side * 0.15, 1, 0.04);
    horn.rotation.z = -side * 0.55;
    root.add(horn);
    const arm = part(geo(THREE.CapsuleGeometry, 0.07, 0.25, 4, 8), mat(0x5f7f25), side * 0.33, 0.45, 0.02);
    arm.rotation.z = side * 0.3;
    root.add(arm);
  }
  eyes(root, 0.86, 0.25, 0.075, 0.04, 0xff5533);
  return { root, height: 1.05 };
}

function shade(): UnitModel {
  const root = new THREE.Group();
  const ghost = mat(0x7a4fb0, { emissive: 0x6a3cc8, emissiveIntensity: 0.6, transparent: true, opacity: 0.78 });
  root.add(part(geo(THREE.CapsuleGeometry, 0.2, 0.42, 4, 12), ghost, 0, 0.66, 0));
  const tail = part(geo(THREE.ConeGeometry, 0.2, 0.45, 12), ghost, 0, 0.24, 0);
  tail.rotation.x = Math.PI;
  root.add(tail);
  eyes(root, 0.84, 0.17, 0.07, 0.05, 0xff66ff);
  return { root, height: 1.05 };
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

function warlock(): UnitModel {
  const root = robed(0x3a1a5a, 0x9ab890, 0xff66ff);
  root.add(part(geo(THREE.ConeGeometry, 0.17, 0.32, 10), mat(0x2a1040), 0, 0.95, -0.02));
  root.add(part(geo(THREE.CylinderGeometry, 0.02, 0.02, 1, 6), mat(0x4a3020), 0.28, 0.5, 0.05));
  root.add(part(geo(THREE.SphereGeometry, 0.07, 10, 8), mat(0xb060ff, { emissive: 0xa040ff, emissiveIntensity: 2 }), 0.28, 1.03, 0.05));
  return { root, height: 1.1 };
}

function horror(): UnitModel {
  const root = new THREE.Group();
  const skin = mat(0x3a2a3a, { roughness: 0.4 });
  const body = part(geo(THREE.SphereGeometry, 0.45, 16, 12), skin, 0, 0.62, 0);
  body.scale.set(1, 0.85, 1.1);
  root.add(body);
  root.add(part(geo(THREE.SphereGeometry, 0.18, 12, 8), mat(0x600010, { emissive: 0xaa0020, emissiveIntensity: 0.8 }), 0, 0.5, 0.36));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const t = part(geo(THREE.ConeGeometry, 0.07, 0.5, 6), skin, Math.cos(a) * 0.32, 0.2, Math.sin(a) * 0.32);
    t.rotation.x = Math.PI;
    root.add(t);
  }
  eyes(root, 0.82, 0.38, 0.12, 0.045, 0xffdd33);
  eyes(root, 0.94, 0.3, 0.2, 0.035, 0xffdd33);
  return { root, height: 1.1 };
}

const FIEND_WING = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.6, 0.35), new THREE.Vector2(0.45, -0.25)]));

function fiend(): UnitModel {
  const root = new THREE.Group();
  const red = mat(0xa02018, { roughness: 0.45 });
  root.add(part(geo(THREE.CapsuleGeometry, 0.22, 0.4, 4, 12), red, 0, 0.55, 0));
  root.add(part(geo(THREE.SphereGeometry, 0.17, 12, 10), red, 0, 1.0, 0.04));
  for (const side of [-1, 1]) {
    const horn = part(geo(THREE.ConeGeometry, 0.04, 0.26, 6), mat(0x1a1010), side * 0.12, 1.2, 0);
    horn.rotation.z = -side * 0.4;
    root.add(horn);
    const w = part(FIEND_WING, mat(0x4a0a0a, { side: THREE.DoubleSide }), side * 0.15, 0.75, -0.15);
    w.rotation.y = side > 0 ? -0.5 : Math.PI + 0.5;
    root.add(w);
  }
  eyes(root, 1.02, 0.15, 0.06, 0.035, 0xffee55);
  return { root, height: 1.3 };
}

function skeleton(): UnitModel {
  const root = new THREE.Group();
  const bone = mat(0xe6dcc4, { roughness: 0.8 });
  root.add(part(geo(THREE.CylinderGeometry, 0.035, 0.035, 0.5, 6), bone, 0, 0.7, 0));
  for (let k = 0; k < 3; k++) root.add(part(geo(THREE.TorusGeometry, 0.15 - k * 0.02, 0.02, 6, 16), bone, 0, 0.85 - k * 0.1, 0).rotateX(Math.PI / 2));
  root.add(part(geo(THREE.SphereGeometry, 0.15, 12, 10), bone, 0, 1.08, 0.02));
  for (const side of [-1, 1]) {
    const leg = part(geo(THREE.CylinderGeometry, 0.03, 0.03, 0.48, 6), bone, side * 0.09, 0.24, 0);
    leg.rotation.z = side * 0.08;
    root.add(leg);
    const arm = part(geo(THREE.CylinderGeometry, 0.025, 0.025, 0.45, 6), bone, side * 0.2, 0.7, 0.03);
    arm.rotation.z = side * 0.25;
    root.add(arm);
  }
  eyes(root, 1.1, 0.13, 0.055, 0.035, 0x66ffcc);
  return { root, height: 1.25 };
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
      return digling(seed);
    case 'gnasher':
      return gnasher();
    case 'shade':
      return shade();
    case 'warlock':
      return warlock();
    case 'horror':
      return horror();
    case 'fiend':
      return fiend();
    case 'skeleton':
      return skeleton();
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
  update?: (time: number, b: Building) => void;
}

const glow = (color: number, intensity = 1.5) => mat(color, { emissive: color, emissiveIntensity: intensity });
const stone = (color: number) => mat(color, { roughness: 0.9 });
const metal = (color: number) => mat(color, { metalness: 0.7, roughness: 0.35 });

const BONE = 0xe0d4b4;
const HORN = 0x4a3430;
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
function span(mesh: THREE.Mesh, a: V3, b: V3): THREE.Mesh {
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

/** A flat ring of mist on the floor, showing an aura's reach. */
function mistRing(root: THREE.Object3D, inner: number, outer: number, color: number, opacity: number): THREE.Mesh {
  const mist = add(root, new THREE.Mesh(geo(THREE.RingGeometry, inner, outer, 32), basic({ color, transparent: true, opacity, depthWrite: false })));
  mist.position.y = 0.06;
  mist.rotation.x = -Math.PI / 2;
  mist.userData.effect = true;
  return mist;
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

const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A barrel from a to b with darker iron bands at the given fractions of its length. */
function barrel(root: THREE.Object3D, a: V3, b: V3, r: number, material: THREE.Material, bands: number[]): void {
  rod(root, a, b, r, material);
  for (const t of bands) rod(root, lerp3(a, b, t), lerp3(a, b, t + 0.08), r * 1.08, metal(0x2a2a30));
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

// ---- Towers: level I, II, then one look per specialisation ----

/** Garrisoned creatures shown as souls circling the tower. */
function garrisonSouls(root: THREE.Group, y: number, radius: number): (t: number, b: Building) => void {
  const souls = [0, 1, 2, 3].map(() => add(root, part(geo(THREE.SphereGeometry, 0.06, 8, 6), glow(0xb070ff, 3))));
  return (t, b) => {
    souls.forEach((s, k) => {
      s.visible = k < b.garrison.length;
      const a = t * 1.5 + (k * Math.PI * 2) / souls.length;
      s.position.set(Math.cos(a) * radius, y + Math.sin(t * 2 + k) * 0.15, Math.sin(a) * radius);
    });
  };
}

function bonePost(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a2028);
  const show = rank(root, 0.6);
  boneRod(root, [-0.36, 0.11, -0.1], [-0.15, 0.11, 0.36], 0.03);
  cyl(root, 0, 0, 0.08, 0.22, 0.3, 0.26, mat(BONE), 10);
  cyl(root, 0, 0, 0.32, 0.2, 0.24, 0.21, mat(BONE), 10);
  cyl(root, 0, 0, 0.52, 0.42, 0.035, 0.035, mat(WOOD), 6);
  ball(root, 0, 1.02, 0, 0.16, mat(BONE));
  eyes(root, 1.03, 0.14, 0.06, 0.03, 0xff3322);
  const souls = garrisonSouls(root, 0.7, 0.36);
  return {
    root,
    height: 1.15,
    update(t, b) {
      show(b);
      souls(t, b);
    },
  };
}

function boneSpire(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a2028);
  const show = rank(root, 1.18);
  const bone = mat(BONE);
  [0.3, 0.26, 0.22, 0.19, 0.16].forEach((r, k) => root.add(part(geo(THREE.CylinderGeometry, r * 0.85, r, 0.24, 10), bone, 0, 0.2 + k * 0.28, 0)));
  for (const x of [-1, 1]) boneRod(root, [x * 0.4, 0.1, 0.38], [x * 0.18, 0.95, 0.12], 0.028);
  root.add(part(geo(THREE.SphereGeometry, 0.2, 14, 10), bone, 0, 1.68, 0));
  eyes(root, 1.7, 0.17, 0.07, 0.045, 0xff3322);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const horn = part(geo(THREE.ConeGeometry, 0.05, 0.4, 6), mat(HORN), Math.cos(a) * 0.2, 1.85, Math.sin(a) * 0.2);
    horn.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    root.add(horn);
  }
  const coal = lamp(root, 0, 2.15, 0, 0.08, 0xff3322);
  const souls = garrisonSouls(root, 1.1, 0.38);
  return {
    root,
    height: 2.2,
    update(t, b) {
      show(b);
      souls(t, b);
      coal.rotation.y = t * 2;
    },
  };
}

function marrowSniper(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a1a1c);
  const show = rank(root, 1.3, 0.2);
  for (const [x, z] of CORNERS) boneRod(root, [x * 0.4, 0.1, z * 0.4], [0, 1.2, z * 0.04], 0.026);
  for (let k = 0; k < 8; k++) {
    const r = 0.27 - k * 0.019;
    cyl(root, 0, 0, 0.08 + k * 0.29, 0.25, r, r * 0.85, mat(BONE), 10);
  }
  box(root, 0, 0.2, 0.85, 0.34, 0.42, 0.02, mat(0x8a1a14, { side: THREE.DoubleSide }));
  for (const x of [-1, 1]) spike(root, [x * 0.08, 2.72, -0.05], [x * 0.3, 3.25, -0.2], 0.05, mat(HORN));
  ball(root, 0, 2.62, 0, 0.2, mat(BONE));
  ball(root, 0, 2.55, 0.15, 0.13, mat(BONE));
  const gun = add(root, new THREE.Group());
  gun.position.set(0, 2.5, 0.1);
  boneRod(gun, [0, 0, 0], [0.26, -0.06, 0.22], 0.035);
  lamp(gun, 0.27, -0.06, 0.23, 0.05, 0xff5040, 3);
  eyes(root, 2.66, 0.17, 0.07, 0.04, 0xff5040);
  const souls = garrisonSouls(root, 1.6, 0.38);
  return {
    root,
    height: 3.3,
    update(t, b) {
      show(b);
      souls(t, b);
      gun.rotation.y = Math.sin(t * 0.4) * 0.5;
    },
  };
}

function splinterVolley(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a2028);
  const show = rank(root, 1.18, 0.26);
  [0.34, 0.3, 0.26, 0.24, 0.22].forEach((r, k) => cyl(root, 0, 0, 0.08 + k * 0.28, 0.24, r, r * 0.88, mat(BONE), 10));
  const crown = add(root, new THREE.Group());
  for (const [x, z] of around(8, 0.4, 0.2)) {
    boneRod(crown, [x * 0.3, 1.5, z * 0.3], [x, 2.2, z], 0.02);
    spike(crown, [x, 2.2, z], [x * 1.1, 2.48, z * 1.1], 0.03, mat(0xd8e8f0));
    lamp(crown, x * 1.1, 2.48, z * 1.1, 0.025, 0x40c0ff, 3);
  }
  ball(root, 0, 1.78, 0, 0.2, mat(BONE));
  eyes(root, 1.8, 0.17, 0.07, 0.04, 0x40c0ff);
  const souls = garrisonSouls(root, 1.0, 0.42);
  return {
    root,
    height: 2.5,
    update(t, b) {
      show(b);
      souls(t, b);
      crown.rotation.y = t * 0.3;
    },
  };
}

/** The Hex Tower's orb: bobs and turns. */
function hexOrb(root: THREE.Group, y: number, r: number, color: number): (t: number) => void {
  const orb = add(root, part(geo(THREE.IcosahedronGeometry, r), glow(color, 2.5), 0, y, 0));
  return (t) => {
    orb.position.y = y + Math.sin(t * 2) * 0.06;
    orb.rotation.y = t;
  };
}

function hexStone(root: THREE.Group): BuildingModel {
  base(root, 1, 0x241a30);
  const show = rank(root, 0.55, 0.24);
  cyl(root, 0, 0, 0.08, 0.5, 0.3, 0.2, stone(0x3a2a50), 6);
  box(root, 0.32, 0.3, 0.08, 0.12, 0.1, 0.12, stone(0x3a2a50));
  const orb = hexOrb(root, 0.78, 0.09, 0xb060ff);
  return {
    root,
    height: 0.95,
    update(t, b) {
      orb(t);
      show(b);
    },
  };
}

function greaterHex(root: THREE.Group): BuildingModel {
  base(root, 1, 0x241a30);
  const show = rank(root, 1.15, 0.2);
  for (const [x, z] of CORNERS) box(root, x * 0.36, z * 0.36, 0.08, 0.12, 0.38, 0.12, stone(0x4a3a60));
  cyl(root, 0, 0, 0.08, 1.3, 0.3, 0.14, stone(0x3a2a50), 6);
  ring(root, 0, 0.45, 0, 0.26, glow(0xb060ff, 2), 0.015);
  ring(root, 0, 0.85, 0, 0.21, glow(0xb060ff, 2), 0.015);
  const halo = ring(root, 0, 1.62, 0, 0.27, glow(0xd0a0ff, 1.5), 0.012);
  const orb = hexOrb(root, 1.62, 0.16, 0xb060ff);
  return {
    root,
    height: 1.9,
    update(t, b) {
      orb(t);
      halo.rotation.set(Math.PI / 2 + Math.sin(t) * 0.4, 0, t);
      show(b);
    },
  };
}

function curseSpire(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a1420);
  const show = rank(root, 1.2, 0.22);
  const mist = [haze(root, -0.3, 0.15, 0.2, 0.25, 0x7aff6a, 0.08), haze(root, 0.3, 0.12, -0.1, 0.22, 0x7aff6a, 0.07)];
  for (const [x, z] of CORNERS) box(root, x * 0.36, z * 0.36, 0.08, 0.12, 0.55, 0.12, stone(0x3a2a40));
  for (const [x, y, h, rb, rt] of [[0, 0.08, 0.6, 0.32, 0.27], [0.05, 0.68, 0.5, 0.27, 0.21], [-0.05, 1.18, 0.5, 0.21, 0.15], [0.04, 1.68, 0.45, 0.15, 0.09]]) {
    cyl(root, x, 0, y, h, rb, rt, stone(0x2e2040), 6).rotation.y = y * 1.3;
  }
  for (const [x, z] of [[-1, 1], [1, 1]]) rod(root, [x * 0.16, 1.85, 0.08], [x * 0.36, 0.63, z * 0.36], 0.01, metal(0x8a8090));
  for (const x of [-1, 1]) spike(root, [x * 0.05, 2.1, 0], [x * 0.34, 2.75, 0], 0.06, mat(HORN));
  const orb = hexOrb(root, 2.42, 0.15, 0x9dff5a);
  return {
    root,
    height: 2.8,
    update(t, b) {
      orb(t);
      mist.forEach((m, k) => m.scale.setScalar(1 + Math.sin(t * 0.8 + k * 2) * 0.25));
      show(b);
    },
  };
}

function soulSiphon(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a1a30);
  const show = rank(root, 1.3, 0.22);
  cyl(root, 0, 0, 0.08, 1.6, 0.32, 0.18, stone(0x2e2a50), 6);
  ring(root, 0, 0.5, 0, 0.27, glow(0x80b0ff, 2), 0.015);
  ring(root, 0, 1.0, 0, 0.23, glow(0x80b0ff, 2), 0.015);
  const tips: V3[] = [[0, 2.4, -0.3], [-0.34, 2.25, 0.1], [0.34, 2.25, 0.1]];
  spike(root, [0, 1.68, -0.05], tips[0], 0.05, stone(0x2e2a50));
  spike(root, [-0.08, 1.68, 0], tips[1], 0.05, stone(0x2e2a50));
  spike(root, [0.08, 1.68, 0], tips[2], 0.05, stone(0x2e2a50));
  const orbs = tips.map((p) => lamp(root, ...p, 0.09, 0xa080ff));
  const bolts = [zap(root, tips[0], tips[1]), zap(root, tips[0], tips[2]), zap(root, tips[1], tips[2])];
  const wisps = [0, 1, 2].map(() => lamp(root, 0, 0, 0, 0.03, 0xc0b0ff, 3));
  return {
    root,
    height: 2.5,
    update(t, b) {
      orbs.forEach((o, k) => o.scale.setScalar(1 + Math.sin(t * 3 + k * 2) * 0.15));
      bolts.forEach((bolt, k) => (bolt.visible = flicker(t, k)));
      wisps.forEach((w, k) => {
        const p = (t * 0.3 + k / 3) % 1;
        const a = p * Math.PI * 4 + k;
        w.position.set(Math.cos(a) * 0.36, 1.6 - p * 1.4, Math.sin(a) * 0.36);
      });
      show(b);
    },
  };
}

/** A spore-glowing mushroom outside the mortar: wild at first, an overgrown carpet once it rots into the Plague Mortar. */
function sporePot(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2420);
  const show = rank(root, 0.4, 0.3);
  cyl(root, 0, 0, 0.08, 0.25, 0.55, 0.55, mat(0x5a4030), 12);
  rod(root, [0, 0.3, 0.1], [0.3, 0.75, -0.15], 0.2, mat(0x3a5a30, { metalness: 0.3 }));
  const spore = lamp(root, 0.3, 0.76, -0.15, 0.08, 0x60ff80, 1.5);
  for (const [x, z] of [[-0.7, 0.5], [0.72, 0.3], [0.5, 0.7]]) mushroom(root, x, z, 0.08, 0.14, 0.1);
  return {
    root,
    height: 0.9,
    update(t, b) {
      spore.scale.setScalar(0.9 + Math.sin(t * 2) * 0.1);
      show(b);
    },
  };
}

function heavyMortar(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2420);
  cyl(root, 0, 0, 0.08, 0.4, 0.8, 0.72, stone(0x4a4038), 12);
  const show = rank(root, 0.5, 0.34);
  barrel(root, [0, 0.4, 0.15], [0.45, 1.25, -0.3], 0.32, mat(0x3a5a30, { metalness: 0.3 }), [0.3, 0.75]);
  const spore = lamp(root, 0.45, 1.27, -0.3, 0.16, 0x60ff80, 1.2);
  for (const x of [-1, 1]) {
    ball(root, x * 0.62, 0.55, 0.35, 0.14, mat(0x3a8a40));
    lamp(root, x * 0.62, 0.55, 0.47, 0.05, 0x60ff80);
  }
  return {
    root,
    height: 1.4,
    update(t, b) {
      spore.scale.setScalar(0.9 + Math.sin(t * 2) * 0.1);
      show(b);
    },
  };
}

function plagueMortar(root: THREE.Group): BuildingModel {
  base(root, 2, 0x22201a);
  cyl(root, 0, 0, 0.08, 0.4, 0.8, 0.72, stone(0x3e3a30), 12);
  cyl(root, 0, 0, 0.48, 0.7, 0.28, 0.22, mat(0xd8d0b8), 12);
  const show = rank(root, 0.55, 0.34);
  dome(root, 0, 0, 1.15, 0.72, 0.45, mat(0x6a9a40, { emissive: 0x3a7a20, emissiveIntensity: 0.4 }));
  for (const [x, y, z] of [[-0.35, 1.35, 0.35], [0.3, 1.45, 0.3], [0, 1.55, 0.2], [0.4, 1.3, 0.45]]) lamp(root, x, y, z, 0.03, 0xc0ff80);
  const clouds = [0, 1, 2].map((k) => haze(root, 0, 1.9, 0, 0.3 + k * 0.04, 0x60ff80, 0.12));
  for (const [x, z] of [[-0.75, 0.6], [0.7, 0.65], [-0.5, 0.8], [0.82, 0.2], [-0.82, 0.1]]) mushroom(root, x, z, 0.08, 0.18, 0.12);
  return {
    root,
    height: 2.1,
    update(t, b) {
      clouds.forEach((c, k) => {
        const p = (t * 0.15 + k / 3) % 1;
        c.position.set(Math.sin(k * 2.1) * 0.3 * p, 1.7 + p * 0.9, Math.cos(k * 2.1) * 0.2 * p);
        c.scale.setScalar(0.6 + p);
      });
      show(b);
    },
  };
}

function boulderThrower(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2622);
  cyl(root, 0, 0, 0.08, 0.6, 0.88, 0.82, stone(0x5a5048), 14);
  for (const [x, z] of around(10, 0.78)) box(root, x, z, 0.68, 0.16, 0.16, 0.16, stone(0x6a6058));
  const show = rank(root, 0.72, 0.45);
  barrel(root, [0, 0.65, 0.2], [-0.4, 1.6, -0.35], 0.42, mat(0x2a3a30, { metalness: 0.3 }), [0.2, 0.5, 0.8]);
  for (const [x, y, z] of [[0.58, 0.85, 0.42], [0.32, 0.85, 0.55], [0.46, 1.1, 0.48]]) ball(root, x, y, z, 0.17, stone(0x8a8070));
  return { root, height: 1.9, update: (_t, b) => show(b) };
}

/** A totem's stacked blocks, each with its own pair of eyes, brighter towards the top. */
function totemBlocks(root: THREE.Group, widths: number[], color: number, eye: number): void {
  widths.forEach((w, k) => {
    box(root, 0, 0, 0.08 + k * 0.42, w, 0.4, w, mat(color, { roughness: 0.9 }));
    eyes(root, 0.3 + k * 0.42, w / 2 + 0.01, 0.09, 0.02 + k * 0.006, eye);
  });
}

/** The slowing aura's mist, slowly turning and breathing. */
function auraMist(mist: THREE.Mesh, speed = 0.5): (t: number) => void {
  return (t) => {
    mist.rotation.z = t * speed;
    mist.scale.setScalar(1 + Math.sin(t * 1.5) * 0.1);
  };
}

function gloomPost(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a1a20);
  const show = rank(root, 0.8);
  box(root, 0, 0, 0.08, 0.38, 0.35, 0.38, mat(0x2a2a3a, { roughness: 0.9 }));
  box(root, 0, 0, 0.43, 0.32, 0.35, 0.32, mat(0x2a2a3a, { roughness: 0.9 }));
  eyes(root, 0.62, 0.17, 0.08, 0.03, 0x80a0ff);
  const mist = auraMist(mistRing(root, 0.2, 0.5, 0x6070c0, 0.2));
  return {
    root,
    height: 0.85,
    update(t, b) {
      mist(t);
      show(b);
    },
  };
}

function deepGloom(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a1a20);
  const show = rank(root, 1.45);
  totemBlocks(root, [0.42, 0.36, 0.3], 0x2a2a3a, 0x80a0ff);
  box(root, 0, 0, 1.0, 0.8, 0.07, 0.08, mat(0x3a3a4a));
  const mist = auraMist(mistRing(root, 0.3, 0.9, 0x6070c0, 0.25));
  return {
    root,
    height: 1.6,
    update(t, b) {
      mist(t);
      show(b);
    },
  };
}

function dreadTotem(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a1420);
  const show = rank(root, 1.3);
  totemBlocks(root, [0.42, 0.38, 0.34, 0.3], 0x2a2238, 0xa080ff);
  box(root, 0, 0, 1.76, 0.9, 0.1, 0.1, mat(0x3a2a3a));
  for (const x of [-1, 1]) spike(root, [x * 0.15, 2.05, 0], [x * 0.44, 2.5, -0.05], 0.06, mat(HORN));
  box(root, 0, 0, 1.76, 0.42, 0.36, 0.3, mat(0x2a2238, { roughness: 0.9 }));
  eyes(root, 1.98, 0.16, 0.1, 0.05, 0xff5060);
  const inner = auraMist(mistRing(root, 0.3, 1.0, 0x8060c0, 0.28));
  const outer = auraMist(mistRing(root, 1.2, 1.5, 0x8060c0, 0.15), -0.3);
  return {
    root,
    height: 2.5,
    update(t, b) {
      inner(t);
      outer(t);
      show(b);
    },
  };
}

function hushTotem(root: THREE.Group): BuildingModel {
  base(root, 1, 0x181c22);
  const show = rank(root, 0.92);
  box(root, 0, 0, 0.08, 0.42, 0.4, 0.42, mat(0x2a2a3a, { roughness: 0.9 }));
  box(root, 0, 0, 0.48, 0.36, 0.38, 0.36, mat(0x2a2a3a, { roughness: 0.9 }));
  cyl(root, 0, 0, 0.86, 1.0, 0.34, 0, mat(0x1e2230), 10);
  box(root, 0, 0, 1.42, 0.85, 0.06, 0.08, mat(0x3a3a4a));
  const bell = add(root, new THREE.Group());
  bell.position.set(0.37, 1.42, 0.04);
  rod(bell, [0, 0, 0], [0, -0.16, 0], 0.008, mat(0x8a8070));
  cyl(bell, 0, 0, -0.32, 0.16, 0.08, 0.03, mat(0xc0a050, { metalness: 0.7, roughness: 0.3 }), 10);
  ball(root, 0, 1.88, 0, 0.2, mat(0x14161f));
  for (const x of [-1, 1]) box(root, x * 0.07, 0.19, 1.85, 0.06, 0.012, 0.01, glow(0xa0f0ff, 2));
  ring(root, 0, 2.18, 0, 0.18, glow(0xa0f0ff, 2), 0.015);
  const runes = auraMist(mistRing(root, 0.85, 0.9, 0x80e0f0, 0.35), 0.2);
  return {
    root,
    height: 2.25,
    update(t, b) {
      runes(t);
      bell.rotation.z = Math.sin(t * 1.2) * 0.15;
      show(b);
    },
  };
}

const HIDE = 0xc8a878;

/** A drum standing at `y0`: a wooden shell with iron hoops, a hide head and lacing down its side. Returns the head, so it can kick. */
function drumShell(root: THREE.Group, y0: number, r: number, h: number, shell: number): THREE.Mesh {
  cyl(root, 0, 0, y0, h, r * 0.92, r, mat(shell, { roughness: 0.8 }), 14);
  for (const y of [y0 + 0.04, y0 + h - 0.04]) ring(root, 0, y, 0, r + 0.01, metal(0x3a3a40), 0.022);
  for (const [x, z] of around(8, r + 0.005)) rod(root, [x, y0 + 0.06, z], [x * 0.94, y0 + h - 0.06, z * 0.94], 0.008, mat(HIDE));
  return cyl(root, 0, 0, y0 + h, 0.03, r * 0.98, r * 0.98, mat(HIDE, { roughness: 0.95 }), 14);
}

/** Kicks the drum head down and back up each time the tower's cooldown restarts, that is on every pulse. */
function drumBeat(head: THREE.Mesh, mallets?: THREE.Object3D): (t: number, b: Building) => void {
  let last = 0;
  let struck = -Infinity;
  const y = head.position.y;
  return (t, b) => {
    if (b.cooldown > last + 0.5) struck = t;
    last = b.cooldown;
    const k = Math.max(0, 1 - (t - struck) / 0.3);
    head.position.y = y - 0.04 * k;
    if (mallets) mallets.rotation.x = -0.5 + 0.5 * (1 - k);
  };
}

function drumPost(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a2622);
  for (const [x, z] of around(3, 0.28, 0.4)) box(root, x, z, 0.08, 0.16, 0.12, 0.16, stone(0x6a6460));
  const head = drumShell(root, 0.2, 0.3, 0.38, WOOD);
  const show = rank(root, 0.72);
  const beat = drumBeat(head);
  return {
    root,
    height: 0.75,
    update(t, b) {
      beat(t, b);
      show(b);
    },
  };
}

function warDrum(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a2622);
  cyl(root, 0, 0, 0.08, 0.2, 0.44, 0.4, stone(0x5a5450), 10);
  const head = drumShell(root, 0.28, 0.38, 0.55, 0x5a3424);
  for (const [x, z] of around(4, 0.36, Math.PI / 4)) spike(root, [x, 0.6, z], [x * 1.3, 0.95, z * 1.3], 0.04, mat(HORN));
  const mallets = add(root, new THREE.Group());
  mallets.position.set(0, 0.95, 0.1);
  for (const x of [-0.15, 0.15]) {
    rod(mallets, [x, 0, 0], [x * 1.4, 0.32, 0.12], 0.018, mat(WOOD));
    ball(mallets, x * 1.4, 0.34, 0.13, 0.05, mat(HIDE));
  }
  const show = rank(root, 1.05, 0.26);
  const beat = drumBeat(head, mallets);
  return {
    root,
    height: 1.35,
    update(t, b) {
      beat(t, b);
      show(b);
    },
  };
}

/** Quake: a heavy drum sunk into cracked granite, glowing where the stone splits, with a stone hammer hung above it. */
function quakeDrum(root: THREE.Group): BuildingModel {
  base(root, 1, 0x221e1c);
  for (const [x, z] of around(6, 0.38)) box(root, x, z, 0.08, 0.2, 0.18 + Math.abs(x) * 0.2, 0.2, stone(0x5a5654));
  for (const a of [0.3, 2.2, 4.1]) rod(root, [0, 0.09, 0], [Math.cos(a) * 0.46, 0.09, Math.sin(a) * 0.46], 0.015, glow(0xff8030, 2));
  const head = drumShell(root, 0.16, 0.36, 0.5, 0x3a2418);
  for (const x of [-0.4, 0.4]) box(root, x, 0, 0.08, 0.1, 1.3, 0.1, stone(0x4a4644));
  box(root, 0, 0, 1.38, 0.92, 0.1, 0.12, stone(0x4a4644));
  const hammer = add(root, new THREE.Group());
  hammer.position.y = 1.38;
  rod(hammer, [0, 0, 0], [0, -0.45, 0], 0.025, mat(WOOD));
  box(hammer, 0, 0, -0.62, 0.3, 0.18, 0.22, stone(0x6a6460));
  const show = rank(root, 1.5, 0.26);
  const beat = drumBeat(head);
  let last = 0;
  let struck = -Infinity;
  return {
    root,
    height: 1.55,
    update(t, b) {
      beat(t, b);
      if (b.cooldown > last + 0.5) struck = t;
      last = b.cooldown;
      hammer.position.y = 1.38 + 0.12 * Math.min(1, (t - struck) / 0.6);
      show(b);
    },
  };
}

/** Bone Burst: a drum caged in ribs, a skull on its front, beaten with thigh bones. */
function boneBurstDrum(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a2622);
  cyl(root, 0, 0, 0.08, 0.16, 0.44, 0.42, stone(0x5a5450), 10);
  const head = drumShell(root, 0.24, 0.36, 0.55, 0x4a2c20);
  for (const [x, z] of around(6, 0.42)) boneRod(root, [x, 0.24, z], [x * 0.6, 1.45, z * 0.6], 0.022);
  ball(root, 0, 0.55, 0.38, 0.11, mat(BONE));
  eyes(root, 0.58, 0.48, 0.04, 0.025, 0xff6040);
  const mallets = add(root, new THREE.Group());
  mallets.position.set(0, 1.0, 0.1);
  for (const x of [-0.16, 0.16]) boneRod(mallets, [x, 0, 0], [x * 1.4, 0.35, 0.12], 0.024);
  const show = rank(root, 1.25, 0.26);
  const beat = drumBeat(head, mallets);
  return {
    root,
    height: 1.55,
    update(t, b) {
      beat(t, b);
      show(b);
    },
  };
}

/** The geyser's water column, surging up and down. */
function spout(root: THREE.Group, y0: number, min: number, range: number, rb: number, rt: number): (t: number) => void {
  const water = add(
    root,
    new THREE.Mesh(geo(THREE.CylinderGeometry, rt, rb, 1, 10, 1, true), basic({ color: 0x9ad8ff, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })),
  );
  water.userData.effect = true;
  return (t) => {
    const h = min + Math.abs(Math.sin(t * 1.3)) * range;
    water.scale.y = h;
    water.position.y = y0 + h / 2;
  };
}

function spring(root: THREE.Group): BuildingModel {
  base(root, 1, 0x20303a);
  const show = rank(root, 0.4, 0.3);
  cyl(root, 0, 0, 0.08, 0.2, 0.38, 0.36, stone(0x506070), 12);
  const pool = add(root, part(geo(THREE.CircleGeometry, 0.28, 16), mat(0x4a90b0, { roughness: 0.1 }), 0, 0.285, 0));
  pool.rotation.x = -Math.PI / 2;
  for (const [x, z] of [[-0.4, 0.38], [0.42, 0.3]]) ball(root, x, 0.12, z, 0.06, stone(0x607080));
  const water = spout(root, 0.28, 0.2, 0.3, 0.1, 0.05);
  return {
    root,
    height: 0.8,
    update(t, b) {
      water(t);
      show(b);
    },
  };
}

function greatGeyser(root: THREE.Group): BuildingModel {
  base(root, 1, 0x20303a);
  cyl(root, 0, 0, 0.08, 0.8, 0.38, 0.3, stone(0x506070), 12);
  const brass = mat(0xc09040, { metalness: 0.7, roughness: 0.35 });
  ring(root, 0, 0.3, 0, 0.36, brass, 0.03);
  ring(root, 0, 0.65, 0, 0.32, brass, 0.03);
  for (const x of [-1, 1]) rod(root, [x * 0.3, 0.6, 0.15], [x * 0.42, 0.12, 0.35], 0.05, brass);
  const show = rank(root, 0.95, 0.22);
  const water = spout(root, 0.88, 0.5, 0.6, 0.2, 0.08);
  return {
    root,
    height: 2.0,
    update(t, b) {
      water(t);
      show(b);
    },
  };
}

function steamVent(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1e2228);
  cyl(root, 0, 0, 0.08, 1.0, 0.42, 0.36, metal(0x3a4450), 12);
  ring(root, 0, 0.4, 0, 0.4, metal(0x806040), 0.03);
  const show = rank(root, 0.75, 0.4);
  const stacks: [number, number][] = [[-0.18, -0.12], [0.18, -0.12], [0, 0.18]];
  const steam = stacks.flatMap(([x, z]) => {
    cyl(root, x, z, 1.08, 0.45, 0.08, 0.07, metal(0x2a2a30), 10);
    ring(root, x, 1.53, z, 0.07, glow(0xff6040, 2.5), 0.015);
    return [0, 1].map(() => haze(root, x, 1.8, z, 0.14, 0xfff0f0, 0.35));
  });
  return {
    root,
    height: 2.4,
    update(t, b) {
      steam.forEach((s, k) => {
        const [x, z] = stacks[Math.floor(k / 2)];
        const p = (t * 0.5 + (k % 2) * 0.5 + k * 0.13) % 1;
        s.position.set(x * (1 + p * 0.5), 1.6 + p * 0.9, z);
        s.scale.setScalar(0.7 + p * 0.9);
      });
      show(b);
    },
  };
}

function whirlpool(root: THREE.Group): BuildingModel {
  base(root, 1, 0x20303a);
  cyl(root, 0, 0, 0.08, 0.85, 0.3, 0.2, stone(0x506070), 12);
  const show = rank(root, 0.6, 0.28);
  cyl(root, 0, 0, 0.9, 0.3, 0.2, 0.48, stone(0x607888), 16);
  const pool = add(root, part(geo(THREE.CircleGeometry, 0.44, 24), mat(0x3a80b0, { roughness: 0.1 }), 0, 1.205, 0));
  pool.rotation.x = -Math.PI / 2;
  const vortex = add(root, new THREE.Group());
  const water = basic({ color: 0x9ad8ff, transparent: true, opacity: 0.6, depthWrite: false });
  const swirls = Array.from({ length: 7 }, (_, k) => ring(vortex, 0, 1.25 + (k / 6) * 1.25, 0, 0.42 - (k / 6) * 0.32, water, 0.02));
  return {
    root,
    height: 2.6,
    update(t, b) {
      vortex.rotation.y = t * 2;
      swirls.forEach((s, k) => (s.position.x = Math.sin(t * 3 + k * 0.9) * 0.05));
      show(b);
    },
  };
}

/** The molten heart of a Magma Cannon, throbbing. */
function magmaCore(root: THREE.Group, x: number, y: number, z: number, r: number): (t: number) => void {
  const core = lamp(root, x, y, z, r, 0xff5a10);
  return (t) => core.scale.setScalar(0.9 + Math.sin(t * 4) * 0.1);
}

function lavaKiln(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a1810);
  const show = rank(root, 0.5, 0.66);
  dome(root, 0, 0, 0.08, 0.62, 0.65, stone(0x6a3a22));
  rod(root, [0, 0.6, 0.05], [0, 0.95, -0.15], 0.14, stone(0x4a2a1a));
  const mouth = ball(root, 0, 0.25, 0.58, 0.16, glow(0xff7020, 2.5));
  mouth.scale.set(1, 0.35, 0.3);
  const core = magmaCore(root, 0, 0.96, -0.15, 0.08);
  return {
    root,
    height: 1.0,
    update(t, b) {
      core(t);
      show(b);
    },
  };
}

function magmaBattery(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a1810);
  cyl(root, 0, 0, 0.08, 0.5, 0.9, 0.75, stone(0x3a2418), 10);
  for (const x of [-1, 1]) rod(root, [x * 0.6, 0.35, 0.55], [x * 0.22, 0.2, 0.72], 0.02, glow(0xff7020, 2.5));
  const show = rank(root, 0.6, 0.4);
  barrel(root, [0, 0.6, -0.1], [0, 1.45, 0.45], 0.36, metal(0x1a1210), [0.25, 0.7]);
  rod(root, [0.55, 0.6, -0.3], [0.25, 1.0, 0], 0.05, metal(0x6a5a50));
  const core = magmaCore(root, 0, 1.46, 0.46, 0.2);
  return {
    root,
    height: 1.7,
    update(t, b) {
      core(t);
      show(b);
    },
  };
}

function eruption(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a1810);
  cyl(root, 0, 0, 0.08, 1.5, 0.95, 0.35, stone(0x3a2418), 10);
  const crater = add(root, part(geo(THREE.CircleGeometry, 0.3, 16), glow(0xff5a10, 2.5), 0, 1.585, 0));
  crater.rotation.x = -Math.PI / 2;
  for (const [x, l] of [[-0.12, 0.7], [0.1, 1.0], [0.25, 0.5], [-0.3, 0.6]]) {
    const top: V3 = [x, 1.55, 0.3];
    const k = l / 1.5;
    rod(root, top, [x * 2.6, 1.55 - l, 0.3 + k * 0.6], 0.02, glow(0xff7020, 2.5));
  }
  const show = rank(root, 1.58, 0.36);
  const core = magmaCore(root, 0, 1.7, 0, 0.16);
  const smoke = [0, 1, 2].map(() => haze(root, 0, 2, 0, 0.28, 0x2a2424, 0.5));
  return {
    root,
    height: 2.4,
    update(t, b) {
      core(t);
      smoke.forEach((s, k) => {
        const p = (t * 0.2 + k / 3) % 1;
        s.position.set(Math.sin(k * 2) * 0.2 * p, 1.9 + p * 1.0, -0.15 * p);
        s.scale.setScalar(0.6 + p * 0.8);
      });
      show(b);
    },
  };
}

function flameJet(root: THREE.Group): BuildingModel {
  base(root, 2, 0x20181a);
  for (const x of [-1, 1]) {
    cyl(root, x * 0.55, -0.45, 0.08, 1.55, 0.24, 0.24, metal(0x2a2a30), 12);
    for (const y of [0.55, 1.05, 1.45]) ring(root, x * 0.55, y, -0.45, 0.245, glow(0xff7020, 1.5), 0.02);
    dome(root, x * 0.55, -0.45, 1.63, 0.24, 0.15, metal(0x2a2a30));
    rod(root, [x * 0.45, 1.2, -0.3], [x * 0.08, 1.05, 0.25], 0.025, metal(0x8a7a70));
  }
  cyl(root, 0, 0.1, 0.08, 0.45, 0.6, 0.5, stone(0x3a2418), 12);
  const show = rank(root, 0.55, 0.4);
  rod(root, [0, 0.55, 0], [0, 1.15, 0.7], 0.18, metal(0x1a1210));
  rod(root, [0, 1.15, 0.7], [0, 1.3, 0.92], 0.1, metal(0x4a4048));
  const pilot = lamp(root, 0, 1.32, 0.94, 0.06, 0x80c0ff, 3);
  return {
    root,
    height: 1.8,
    update(t, b) {
      pilot.scale.setScalar(1 + Math.sin(t * 23) * 0.25);
      show(b);
    },
  };
}

/** A stone chimney over a lava vent, crowned with a wyrm's head that turns to breathe on its target; it grows taller and horned with each stage. */
function wyrmFlue(height: number, breath: number, rock: number, horned: boolean): MakeBuilding {
  return (root) => {
    base(root, 1, 0x2a1810);
    cyl(root, 0, 0, 0.08, height, 0.38, 0.24, stone(rock), 8);
    for (let y = 0.35; y < height; y += 0.45) ring(root, 0, y, 0, 0.38 - (0.14 * y) / height, glow(breath, 1.5), 0.02);
    const show = rank(root, 0.25, 0.42);
    const head = add(root, new THREE.Group());
    head.position.y = 0.08 + height;
    const skin = stone(rock);
    box(head, 0, 0, 0, 0.36, 0.26, 0.36, skin);
    box(head, 0, 0.26, 0.06, 0.24, 0.12, 0.3, skin);
    box(head, 0, 0.24, 0, 0.22, 0.06, 0.28, stone(0x1a1010));
    for (const x of [-1, 1]) {
      lamp(head, x * 0.12, 0.2, 0.16, 0.035, breath);
      if (horned) rod(head, [x * 0.12, 0.24, -0.1], [x * 0.24, 0.48, -0.32], 0.035, mat(HORN));
    }
    const maw = lamp(head, 0, 0.12, 0.42, 0.06, breath, 3);
    return {
      root,
      height: height + 0.4,
      update(t, b) {
        if (b.aim !== undefined) head.rotation.y = b.aim;
        maw.scale.setScalar(1 + Math.sin(t * 9) * 0.2);
        show(b);
      },
    };
  };
}

function shard(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a2a30);
  const show = rank(root, 0.45, 0.28);
  gem(root, -0.3, 0.18, 0.3, 0.06, crystalMat(), 2);
  gem(root, 0.32, 0.16, -0.2, 0.05, crystalMat(), 2);
  cyl(root, 0, 0, 0.08, 0.3, 0.28, 0.24, stone(0x2a3a44), 6);
  const crystal = gem(root, 0, 0.68, 0, 0.13, crystalMat(), 2.2);
  return {
    root,
    height: 1.0,
    update(t, b) {
      crystal.rotation.y = t * 0.5;
      show(b);
    },
  };
}

function focusedPrism(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a2a30);
  cyl(root, 0, 0, 0.08, 0.9, 0.28, 0.12, stone(0x2a3a44), 6);
  const show = rank(root, 0.95, 0.18);
  for (const [x, z] of around(3, 0.22, Math.PI / 2)) spike(root, [x * 0.3, 0.95, z * 0.3], [x, 1.25, z], 0.03, stone(0x5a6a74));
  const crystal = gem(root, 0, 1.38, 0, 0.27, crystalMat(), 1.5);
  return {
    root,
    height: 1.8,
    update(t, b) {
      crystal.rotation.y = t * 0.8;
      show(b);
    },
  };
}

function refractor(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a2a30);
  cyl(root, 0, 0, 0.08, 1.05, 0.3, 0.16, stone(0x2a3a44), 6);
  const show = rank(root, 1.1, 0.22);
  const orbit = add(root, new THREE.Group());
  orbit.position.y = 1.55;
  for (const [x, z] of around(6, 0.4)) {
    gem(orbit, x, 0, z, 0.07, mat(0xff9080, { emissive: 0xff6050, emissiveIntensity: 1.5 }), 1.6);
    rod(orbit, [0, 0, 0], [x, 0, z], 0.006, spark());
  }
  const crystal = gem(root, 0, 1.55, 0, 0.22, crystalMat(), 1.5);
  return {
    root,
    height: 2.0,
    update(t, b) {
      orbit.rotation.y = t * 0.9;
      crystal.rotation.y = -t * 0.6;
      show(b);
    },
  };
}

function sunLance(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a2a30);
  cyl(root, 0, 0, 0.08, 2.25, 0.26, 0.06, stone(0x2a3a44), 6);
  const gold = mat(0xffd060, { metalness: 0.8, roughness: 0.3, emissive: 0x806020, emissiveIntensity: 0.6 });
  ring(root, 0, 0.4, 0, 0.23, gold, 0.03);
  const show = rank(root, 0.8, 0.22);
  const lenses = [[1.25, 0.3], [1.75, 0.24], [2.2, 0.18]].map(([y, r]) => ring(root, 0, y, 0, r, gold, 0.025));
  gem(root, 0, 2.45, 0, 0.12, glow(0xfff4c0, 3), 1.4);
  const beam = rod(root, [0, 2.55, 0], [0, 3.05, 0], 0.02, basic({ color: 0xfff4c0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  return {
    root,
    height: 3.05,
    update(t, b) {
      lenses.forEach((l, k) => (l.rotation.z = t * (k % 2 ? -1 : 1) * (0.6 + k * 0.3)));
      beam.visible = flicker(t * 0.3, 1);
      show(b);
    },
  };
}

/** A long spear on twin rails atop a mast, tipped with an ember and slowly sweeping the corridor ahead. `length` stays within the footprint. */
function spearLauncher(root: THREE.Group, mast: number, length: number): { gun: THREE.Group; show: (b: Building) => void; sweep: (t: number) => void } {
  base(root, 2, 0x221a18);
  cyl(root, 0, 0, 0.08, mast, 0.42, 0.3, stone(0x3a2c26), 8);
  const show = rank(root, mast + 0.06, 0.34);
  const gun = add(root, new THREE.Group());
  gun.position.y = mast + 0.2;
  gun.rotation.x = -0.15;
  const back = -length / 2;
  const front = length / 2;
  box(gun, 0, back + 0.2, -0.12, 0.36, 0.24, 0.36, metal(0x2a2a30));
  for (const x of [-0.1, 0.1]) rod(gun, [x, 0, back], [x, 0, front - 0.1], 0.035, metal(0x3a3438));
  rod(gun, [0, 0.08, back + 0.1], [0, 0.08, front - 0.2], 0.028, mat(WOOD));
  spike(gun, [0, 0.08, front - 0.22], [0, 0.08, front], 0.07, glow(0xff7020, 1.8));
  return { gun, show, sweep: (t) => (gun.rotation.y = Math.sin(t * 0.35) * 0.3) };
}

function emberSpear(root: THREE.Group): BuildingModel {
  const { show, sweep } = spearLauncher(root, 0.55, 1.5);
  return {
    root,
    height: 1.0,
    update(t, b) {
      sweep(t);
      show(b);
    },
  };
}

function longSpear(root: THREE.Group): BuildingModel {
  const { gun, show, sweep } = spearLauncher(root, 0.95, 1.8);
  for (const z of [-0.3, 0.3]) ring(gun, 0, 0, z, 0.16, metal(0x5a4a40), 0.03).rotation.set(0, 0, 0);
  return {
    root,
    height: 1.4,
    update(t, b) {
      sweep(t);
      show(b);
    },
  };
}

/** Coils along the rails that swell as the Railspear charges. */
function railspear(root: THREE.Group): BuildingModel {
  const { gun, show, sweep } = spearLauncher(root, 1.25, 1.85);
  const coils = [-0.45, -0.15, 0.15, 0.45].map((z) => ring(gun, 0, 0.03, z, 0.17, glow(0x80c8ff, 2), 0.035));
  for (const c of coils) c.rotation.set(0, 0, 0);
  return {
    root,
    height: 1.75,
    update(t, b) {
      sweep(t);
      const charge = Math.min(1, (b.charge ?? 0) / (BUILDINGS.spear.branches![0].attack.charge?.time ?? 1));
      coils.forEach((c, k) => c.scale.setScalar(1 + charge * (0.25 + Math.sin(t * 12 + k) * 0.08)));
      show(b);
    },
  };
}

/** A burning lens at the muzzle that focuses the beam. */
function searingBeam(root: THREE.Group): BuildingModel {
  const { gun, show, sweep } = spearLauncher(root, 1.25, 1.85);
  ring(gun, 0, 0.08, 0.6, 0.15, metal(0xffd060), 0.03).rotation.set(0, 0, 0);
  const lens = gem(gun, 0, 0.08, 0.6, 0.11, glow(0xffa040, 3), 1);
  for (const z of [-0.3, 0.1]) ring(gun, 0, 0.03, z, 0.15, glow(0xff6020, 1.5), 0.025).rotation.set(0, 0, 0);
  return {
    root,
    height: 1.75,
    update(t, b) {
      sweep(t);
      lens.rotation.z = t * 2;
      show(b);
    },
  };
}

/** An eyeball that turns to look around. */
function eyeball(root: THREE.Group, y: number, r: number, iris: number, z = 0): THREE.Group {
  const pivot = add(root, new THREE.Group());
  pivot.position.set(0, y, z);
  ball(pivot, 0, 0, 0, r, mat(0xf0e8e0, { roughness: 0.3 }));
  const irisMesh = ball(pivot, 0, 0, r * 0.72, r * 0.44, glow(iris, 2.5));
  irisMesh.scale.z = 0.4;
  ball(pivot, 0, 0, r * 0.92, r * 0.13, mat(0x100005));
  return pivot;
}

function watchingMound(root: THREE.Group): BuildingModel {
  base(root, 2, 0x140a18);
  const show = rank(root, 0.7, 0.3);
  for (const [x, z] of [[-0.75, 0.4], [0.7, 0.55]]) spike(root, [x, 0.08, z], [x * 1.1, 0.38, z * 1.1], 0.06, mat(0x3a1a2a));
  dome(root, 0, 0, 0.08, 0.75, 0.6, mat(0x3a1a2a, { roughness: 0.5 }));
  const lid = ball(root, 0, 0.45, 0.52, 0.22, glow(0xff2040, 2));
  lid.scale.set(1, 0.12, 0.3);
  return {
    root,
    height: 0.8,
    update(t, b) {
      lid.scale.y = 0.08 + Math.max(0, Math.sin(t * 0.7)) * 0.1;
      show(b);
    },
  };
}

function openEye(root: THREE.Group): BuildingModel {
  base(root, 2, 0x140a18);
  root.add(part(geo(THREE.CylinderGeometry, 0.4, 0.75, 1.6, 10), mat(0x3a1a2a, { roughness: 0.5 }), 0, 0.8, 0));
  const pivot = eyeball(root, 2, 0.45, 0xff2040);
  const show = rank(root, 1.65);
  return {
    root,
    height: 2.5,
    update(t, b) {
      pivot.rotation.y = Math.sin(t * 0.4) * 1.2;
      show(b);
    },
  };
}

function doomGaze(root: THREE.Group): BuildingModel {
  base(root, 2, 0x140a18);
  for (const [y, h, rb, rt] of [[0.08, 0.7, 0.8, 0.6], [0.78, 0.7, 0.58, 0.48], [1.48, 0.6, 0.48, 0.42]]) {
    cyl(root, 0, 0, y, h, rb, rt, mat(0x3a1a2a, { roughness: 0.5 }), 12);
    ring(root, 0, y + h, 0, rt * 1.05, mat(0x5a2a3a), 0.04);
  }
  const show = rank(root, 2.05, 0.35);
  for (const [x, z] of around(10, 0.52)) spike(root, [x, 2.1, z], [x * 1.15, 2.62, z * 1.15], 0.06, mat(0xe8dcc0));
  const pivot = eyeball(root, 2.6, 0.58, 0xff2040);
  return {
    root,
    height: 3.2,
    update(t, b) {
      pivot.rotation.y = Math.sin(t * 0.3) * 1.4;
      show(b);
    },
  };
}

function stormEye(root: THREE.Group): BuildingModel {
  base(root, 2, 0x100a18);
  cyl(root, 0, 0, 0.08, 1.1, 0.75, 0.45, mat(0x2e1a34, { roughness: 0.5 }), 12);
  const show = rank(root, 1.0, 0.5);
  const ends: V3[] = [[0, 2.5, -0.3], [-0.6, 2.05, 0.1], [0.6, 2.0, 0.15]];
  const eyesOnStalks = ends.map((e) => {
    rod(root, [0, 1.15, 0], e, 0.1, mat(0x3a1a3a, { roughness: 0.5 }));
    const pivot = eyeball(root, e[1], 0.22, 0x40c0ff, e[2]);
    pivot.position.x = e[0];
    return pivot;
  });
  const bolts = [zap(root, ends[0], ends[1]), zap(root, ends[0], ends[2]), zap(root, ends[1], ends[2])];
  return {
    root,
    height: 2.75,
    update(t, b) {
      eyesOnStalks.forEach((p, k) => (p.rotation.y = Math.sin(t * 0.6 + k * 2) * 1.2));
      bolts.forEach((bolt, k) => (bolt.visible = flicker(t, k)));
      show(b);
    },
  };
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

/** How many heroes the Bog Maw holds at its level and specialisation; it bites shut once that many are inside. */
function mawRoom(b: Building): number {
  const def = BUILDINGS.maw;
  const branch = b.branch >= 0 ? def.branches![b.branch] : undefined;
  return (b.level >= 4 ? branch?.mastery?.attack?.swallow : undefined) ?? branch?.attack.swallow ?? def.attack!.swallow ?? 1;
}

/**
 * A mossy mud mound with a flytrap mouth on top: two toothed jaws gape while it has room and bite shut once it is full,
 * chewing while it digests. Gorge has a fatter belly and a double row of teeth; Spit an acid sac that drools.
 */
function bogMaw({ mound, mouth, gorge = false, spit = false }: { mound: number; mouth: number; gorge?: boolean; spit?: boolean }): MakeBuilding {
  return (root) => {
    base(root, 2, 0x2a2416);
    const belly = dome(root, 0, 0, 0.08, mound, gorge ? 0.6 : 0.5, stone(0x4a3a22));
    const moss = mat(0x3a5a2a, { roughness: 1 });
    for (const [x, z, r] of [[-0.45, 0.3, 0.22], [0.4, -0.35, 0.18], [0.1, 0.55, 0.15], [-0.3, -0.5, 0.16]]) dome(root, x * mound, z * mound, 0.1, r, 0.08, moss);
    for (const [x, z, l] of [[-0.8, 0.6, 0.6], [-0.7, 0.75, 0.45], [0.82, 0.5, 0.5], [0.7, -0.8, 0.55]]) rod(root, [x, 0.08, z], [x * 1.05, 0.08 + l, z * 1.05], 0.015, mat(0x6a7a3a));
    const show = rank(root, 0.22, mound + 0.04);
    const top = (gorge ? 0.6 : 0.5) + 0.02;
    const gullet = lamp(root, 0, top, 0, mouth * 0.4, 0xb03020, 1.6);
    const shell = mat(0x5a4628, { roughness: 0.9, side: THREE.DoubleSide });
    const tooth = mat(BONE);
    const jaws = [1, -1].map((side) => {
      const turn = add(root, new THREE.Group());
      turn.position.set(0, top, 0);
      turn.rotation.y = side > 0 ? 0 : Math.PI;
      const hinge = add(turn, new THREE.Group());
      add(hinge, part(geo(THREE.SphereGeometry, mouth, 16, 8, 0, Math.PI, 0, Math.PI / 2), shell));
      const rows = gorge ? [0.95, 0.75] : [0.95];
      for (const f of rows) {
        for (let k = 1; k < 8; k++) {
          const a = (k / 8) * Math.PI;
          const x = Math.cos(a) * mouth * f;
          const y = Math.sin(a) * mouth * f;
          spike(hinge, [x, y, 0.03], [x * 0.85, y * 0.85, -0.12], 0.035, tooth);
        }
      }
      return hinge;
    });
    const sac = spit ? ball(root, 0, top * 0.75, -mound * 0.75, 0.2, glow(0x8aff30, 1.4)) : undefined;
    const drool = spit ? [0, 1].map(() => haze(root, 0, top, mouth, 0.05, 0x9aff40, 0.7)) : [];
    let open = 0.9;
    let last = 0;
    return {
      root,
      height: top + mouth,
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
        belly.scale.x = belly.scale.z = 1 + (held > 0 ? Math.sin(t * 3) * 0.03 : 0);
        if (sac) sac.scale.setScalar(0.9 + Math.sin(t * 2) * 0.1);
        drool.forEach((d, k) => {
          const p = (t * 0.6 + k / 2) % 1;
          d.position.set(0, top - p * top, mouth * (1 + p * 0.1));
          d.scale.setScalar(1 - p * 0.5);
        });
        show(b);
      },
    };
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
  flue: [wyrmFlue(0.8, 0xff7020, 0x4a3024, false), wyrmFlue(1.2, 0xff7020, 0x4a3024, true), wyrmFlue(1.5, 0xffb030, 0x3a2418, true), wyrmFlue(1.5, 0x90d040, 0x34402a, true)],
  magma: [lavaKiln, magmaBattery, eruption, flameJet],
  prism: [shard, focusedPrism, refractor, sunLance],
  spear: [emberSpear, longSpear, railspear, searingBeam],
  eye: [watchingMound, openEye, doomGaze, stormEye],
  maw: [bogMaw({ mound: 0.8, mouth: 0.42 }), bogMaw({ mound: 0.88, mouth: 0.5 }), bogMaw({ mound: 0.95, mouth: 0.55, gorge: true }), bogMaw({ mound: 0.88, mouth: 0.52, spit: true })],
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
