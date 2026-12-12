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

function part(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

function eyes(root: THREE.Group, y: number, z: number, spread: number, size: number, color: number): void {
  const material = new THREE.MeshBasicMaterial({ color });
  for (const side of [-1, 1]) root.add(part(new THREE.SphereGeometry(size, 8, 6), material, side * spread, y, z));
}

export interface UnitPose {
  activity: Activity;
  /** At its job rather than walking there. */
  working: boolean;
  /** Seconds spent with nothing to do. */
  idleTime: number;
  slapped: boolean;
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
  body.add(part(new THREE.ConeGeometry(0.2, 0.42, 10), mat(0xa85a24), 0, 0.21, 0));
  const head = new THREE.Group();
  head.position.y = 0.5;
  body.add(head);
  head.add(part(new THREE.SphereGeometry(0.15, 12, 10), mat(0xd9822b)));
  const ears = [-1, 1].map((side) => {
    const ear = part(new THREE.ConeGeometry(0.05, 0.18, 6), mat(0xd9822b), side * 0.13, 0.12, 0);
    ear.rotation.z = -side * 0.7;
    head.add(ear);
    return ear;
  });
  const eyeGroup = new THREE.Group();
  eyes(eyeGroup, 0.02, 0.13, 0.055, 0.035, 0xff5533);
  head.add(eyeGroup);
  const mouth = part(new THREE.SphereGeometry(0.045, 8, 6), mat(0x2a0a05), 0, -0.06, 0.13);
  mouth.scale.set(1, 0.2, 0.5);
  head.add(mouth);
  const pick = new THREE.Group();
  pick.add(part(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6), mat(0x6b4a2a), 0, 0.17, 0));
  pick.add(part(new THREE.BoxGeometry(0.24, 0.04, 0.04), mat(0x9aa0a8, { metalness: 0.7, roughness: 0.3 }), 0, 0.37, 0));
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
      eyeGroup.scale.set(1, pose.slapped ? 0.3 : 1, 1);
      ears.forEach((ear, k) => {
        ear.rotation.x = pose.slapped ? -0.9 : 0;
        ear.rotation.z = (k === 0 ? 1 : -1) * (pose.slapped ? 1.2 : 0.7);
      });
      mouth.scale.set(1, pose.slapped ? 0.7 : 0.2, 0.5);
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
  root.add(part(new THREE.CapsuleGeometry(0.28, 0.3, 4, 12), mat(0x5f7f25), 0, 0.45, 0));
  const belly = part(new THREE.SphereGeometry(0.22, 12, 10), mat(0x8fa84a), 0, 0.4, 0.12);
  belly.scale.z = 0.6;
  root.add(belly);
  root.add(part(new THREE.SphereGeometry(0.2, 12, 10), mat(0x6f8f2a), 0, 0.82, 0.08));
  for (const side of [-1, 1]) {
    const horn = part(new THREE.ConeGeometry(0.05, 0.24, 6), mat(0xe8dcc0), side * 0.15, 1, 0.04);
    horn.rotation.z = -side * 0.55;
    root.add(horn);
    const arm = part(new THREE.CapsuleGeometry(0.07, 0.25, 4, 8), mat(0x5f7f25), side * 0.33, 0.45, 0.02);
    arm.rotation.z = side * 0.3;
    root.add(arm);
  }
  eyes(root, 0.86, 0.25, 0.075, 0.04, 0xff5533);
  return { root, height: 1.05 };
}

function shade(): UnitModel {
  const root = new THREE.Group();
  const ghost = mat(0x7a4fb0, { emissive: 0x6a3cc8, emissiveIntensity: 0.6, transparent: true, opacity: 0.78 });
  root.add(part(new THREE.CapsuleGeometry(0.2, 0.42, 4, 12), ghost, 0, 0.66, 0));
  const tail = part(new THREE.ConeGeometry(0.2, 0.45, 12), ghost, 0, 0.24, 0);
  tail.rotation.x = Math.PI;
  root.add(tail);
  eyes(root, 0.84, 0.17, 0.07, 0.05, 0xff66ff);
  return { root, height: 1.05 };
}

function knight(scale: number, armor: number, cloth: number, plume: boolean): UnitModel {
  const root = new THREE.Group();
  const metal = mat(armor, { metalness: 0.7, roughness: 0.35 });
  root.add(part(new THREE.CylinderGeometry(0.2, 0.24, 0.55, 12), metal, 0, 0.275, 0));
  root.add(part(new THREE.BoxGeometry(0.3, 0.4, 0.04), mat(cloth), 0, 0.32, 0.215));
  root.add(part(new THREE.SphereGeometry(0.15, 12, 10), mat(0xe0b090), 0, 0.71, 0));
  root.add(part(new THREE.SphereGeometry(0.165, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), metal, 0, 0.73, 0));
  if (plume) root.add(part(new THREE.ConeGeometry(0.05, 0.25, 8), mat(0xcc2222), 0, 0.98, -0.03));
  eyes(root, 0.71, 0.14, 0.05, 0.028, 0x66ccff);
  root.add(part(new THREE.BoxGeometry(0.05, 0.36, 0.28), mat(cloth, { metalness: 0.3 }), -0.27, 0.36, 0.04));
  root.add(part(new THREE.BoxGeometry(0.03, 0.52, 0.06), mat(0xdde4ec, { metalness: 0.9, roughness: 0.2 }), 0.27, 0.42, 0.1));
  root.scale.setScalar(scale);
  return { root, height: 1 * scale };
}

function robed(robe: number, skin: number, eye: number): THREE.Group {
  const root = new THREE.Group();
  root.add(part(new THREE.ConeGeometry(0.26, 0.75, 12), mat(robe), 0, 0.375, 0));
  root.add(part(new THREE.SphereGeometry(0.14, 12, 10), mat(skin), 0, 0.78, 0));
  eyes(root, 0.79, 0.12, 0.05, 0.028, eye);
  return root;
}

function warlock(): UnitModel {
  const root = robed(0x3a1a5a, 0x9ab890, 0xff66ff);
  root.add(part(new THREE.ConeGeometry(0.17, 0.32, 10), mat(0x2a1040), 0, 0.95, -0.02));
  root.add(part(new THREE.CylinderGeometry(0.02, 0.02, 1, 6), mat(0x4a3020), 0.28, 0.5, 0.05));
  root.add(part(new THREE.SphereGeometry(0.07, 10, 8), mat(0xb060ff, { emissive: 0xa040ff, emissiveIntensity: 2 }), 0.28, 1.03, 0.05));
  return { root, height: 1.1 };
}

function horror(): UnitModel {
  const root = new THREE.Group();
  const skin = mat(0x3a2a3a, { roughness: 0.4 });
  const body = part(new THREE.SphereGeometry(0.45, 16, 12), skin, 0, 0.62, 0);
  body.scale.set(1, 0.85, 1.1);
  root.add(body);
  root.add(part(new THREE.SphereGeometry(0.18, 12, 8), mat(0x600010, { emissive: 0xaa0020, emissiveIntensity: 0.8 }), 0, 0.5, 0.36));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const t = part(new THREE.ConeGeometry(0.07, 0.5, 6), skin, Math.cos(a) * 0.32, 0.2, Math.sin(a) * 0.32);
    t.rotation.x = Math.PI;
    root.add(t);
  }
  eyes(root, 0.82, 0.38, 0.12, 0.045, 0xffdd33);
  eyes(root, 0.94, 0.3, 0.2, 0.035, 0xffdd33);
  return { root, height: 1.1 };
}

function fiend(): UnitModel {
  const root = new THREE.Group();
  const red = mat(0xa02018, { roughness: 0.45 });
  root.add(part(new THREE.CapsuleGeometry(0.22, 0.4, 4, 12), red, 0, 0.55, 0));
  root.add(part(new THREE.SphereGeometry(0.17, 12, 10), red, 0, 1.0, 0.04));
  for (const side of [-1, 1]) {
    const horn = part(new THREE.ConeGeometry(0.04, 0.26, 6), mat(0x1a1010), side * 0.12, 1.2, 0);
    horn.rotation.z = -side * 0.4;
    root.add(horn);
    const wing = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.6, 0.35), new THREE.Vector2(0.45, -0.25)]);
    const w = part(new THREE.ShapeGeometry(wing), mat(0x4a0a0a, { side: THREE.DoubleSide }), side * 0.15, 0.75, -0.15);
    w.rotation.y = side > 0 ? -0.5 : Math.PI + 0.5;
    root.add(w);
  }
  eyes(root, 1.02, 0.15, 0.06, 0.035, 0xffee55);
  return { root, height: 1.3 };
}

function priest(): UnitModel {
  const root = robed(0xe8e4d8, 0xe0b090, 0x66ccff);
  root.add(part(new THREE.TorusGeometry(0.13, 0.015, 6, 24), mat(0xffd860, { emissive: 0xffc030, emissiveIntensity: 1.5 }), 0, 1.0, 0));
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
    case 'squire':
      return knight(1, 0xaab4c0, 0x2a5aa8, false);
    case 'archer': {
      const m = knight(0.95, 0x8a6a40, 0x2a7a3a, false);
      const bow = part(new THREE.TorusGeometry(0.3, 0.015, 6, 20, Math.PI), mat(0x6a4a2a), -0.3, 0.45, 0.1);
      bow.rotation.set(0, Math.PI / 2, Math.PI / 2);
      m.root.add(bow);
      return m;
    }
    case 'priest':
      return priest();
    case 'dwarf': {
      const m = knight(0.8, 0x8a8a90, 0xa04020, false);
      m.root.scale.x *= 1.25;
      m.root.add(part(new THREE.ConeGeometry(0.12, 0.3, 8), mat(0xc0601a), 0, 0.52, 0.12));
      return m;
    }
    case 'paladin':
      return knight(1.2, 0xe8c860, 0xf0f0f0, true);
    case 'knight': {
      const m = knight(1.15, 0x4a505a, 0x6a1a1a, true);
      m.root.scale.x *= 1.2;
      return m;
    }
    case 'scout': {
      const m = knight(0.85, 0x9a7a50, 0x30a0a0, false);
      m.root.scale.x *= 0.85;
      return m;
    }
    case 'gryphon':
      return gryphon();
    case 'ram':
      return ram();
  }
}

/** Built hovering above the ground, so it reads as flying over walls. */
function gryphon(): UnitModel {
  const root = new THREE.Group();
  const fur = mat(0xb08040);
  const body = part(new THREE.CapsuleGeometry(0.2, 0.45, 4, 10), fur, 0, 1.5, 0);
  body.rotation.x = Math.PI / 2;
  root.add(body);
  root.add(part(new THREE.SphereGeometry(0.16, 12, 10), mat(0xf0e8d8), 0, 1.65, 0.35));
  root.add(part(new THREE.ConeGeometry(0.05, 0.16, 6), mat(0xe0a020), 0, 1.62, 0.52).rotateX(Math.PI / 2));
  for (const side of [-1, 1]) {
    const wing = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.75, 0.15), new THREE.Vector2(0.55, -0.3)]);
    const w = part(new THREE.ShapeGeometry(wing), mat(0xd8c8a8, { side: THREE.DoubleSide }), side * 0.15, 1.6, 0);
    w.rotation.set(-Math.PI / 2, 0, side > 0 ? 0 : Math.PI);
    root.add(w);
  }
  root.add(part(new THREE.SphereGeometry(0.12, 10, 8), mat(0x2a5aa8), 0, 1.78, -0.05));
  eyes(root, 1.68, 0.1, 0.48, 0.025, 0x66ccff);
  return { root, height: 2 };
}

function ram(): UnitModel {
  const root = new THREE.Group();
  const wood = mat(0x6a4a2a, { roughness: 0.9 });
  root.add(part(new THREE.BoxGeometry(0.6, 0.35, 1), wood, 0, 0.45, 0));
  root.add(part(new THREE.ConeGeometry(0.45, 0.5, 4), mat(0x5a3a20), 0, 0.85, 0).rotateY(Math.PI / 4));
  const beam = part(new THREE.CylinderGeometry(0.09, 0.09, 1.3, 8), wood, 0, 0.5, 0.2);
  beam.rotation.x = Math.PI / 2;
  root.add(beam);
  root.add(part(new THREE.SphereGeometry(0.14, 10, 8), mat(0x9aa0aa, { metalness: 0.8, roughness: 0.3 }), 0, 0.5, 0.85));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const wheel = part(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 12), mat(0x3a2a1a), sx * 0.34, 0.16, sz * 0.32);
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

function base(root: THREE.Group, size: number, color: number): void {
  const slab = part(new THREE.BoxGeometry(size - 0.08, 0.08, size - 0.08), stone(color), 0, 0.04, 0);
  slab.receiveShadow = true;
  root.add(slab);
}

/** A triangular roof lying along the x axis. */
function roof(length: number, width: number, height: number, color: number, y: number): THREE.Mesh {
  const shape = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(0, height)]);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2);
  const mesh = part(geometry, mat(color), 0, y, 0);
  mesh.rotation.y = Math.PI / 2;
  return mesh;
}

function heart(root: THREE.Group): BuildingModel {
  base(root, 3, 0x3a1a1a);
  root.add(part(new THREE.CylinderGeometry(0.7, 0.9, 0.5, 20), stone(0x3a3038), 0, 0.25, 0));
  for (const [x, z] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
    root.add(part(new THREE.BoxGeometry(0.22, 1.3, 0.22), stone(0x2a2028), x, 0.65, z));
    root.add(part(new THREE.OctahedronGeometry(0.12), glow(0xff2233), x, 1.42, z));
  }
  const core = part(new THREE.SphereGeometry(0.5, 32, 24), mat(0x991122, { emissive: 0xff2233, emissiveIntensity: 1.2, roughness: 0.3 }), 0, 1.35, 0);
  const ringMaterial = mat(0x552222, { emissive: 0xff4422, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.3 });
  const rings = [0.75, 0.88].map((r) => part(new THREE.TorusGeometry(r, 0.03, 8, 48), ringMaterial, 0, 1.35, 0));
  const light = new THREE.PointLight(0xff3344, 8, 9, 1.6);
  light.position.y = 2;
  root.add(core, light, ...rings);
  return {
    root,
    height: 2.2,
    update(t, b) {
      const pulse = 1 + Math.sin(t * (2.5 + (1 - b.hp / b.maxHp) * 8)) * 0.07;
      core.scale.setScalar(pulse);
      light.intensity = 6 + pulse * 2;
      rings[0].rotation.set(t * 0.7, t * 0.4, 0);
      rings[1].rotation.set(-t * 0.5, 0, t * 0.6);
    },
  };
}

function burrow(root: THREE.Group): BuildingModel {
  base(root, 2, 0x3a2a20);
  const mound = part(new THREE.SphereGeometry(0.8, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), stone(0x5a4030), 0, 0.05, 0);
  mound.scale.y = 0.7;
  root.add(mound);
  root.add(part(new THREE.CircleGeometry(0.22, 16, 0, Math.PI), mat(0x050203, { side: THREE.DoubleSide }), 0, 0.06, 0.74));
  root.add(part(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), mat(0x3a2a1a), 0.45, 0.3, 0.62));
  root.add(part(new THREE.SphereGeometry(0.06, 8, 6), glow(0xff9030, 2.5), 0.45, 0.58, 0.62));
  const deep = new THREE.Group();
  deep.add(part(new THREE.TorusGeometry(0.82, 0.07, 6, 24), stone(0x7a6048), 0, 0.08, 0));
  deep.children[0].rotation.x = Math.PI / 2;
  deep.add(part(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), mat(0x3a2a1a), -0.45, 0.3, 0.62));
  deep.add(part(new THREE.SphereGeometry(0.06, 8, 6), glow(0xff9030, 2.5), -0.45, 0.58, 0.62));
  deep.add(part(new THREE.CircleGeometry(0.16, 16, 0, Math.PI), mat(0x050203, { side: THREE.DoubleSide }), 0.5, 0.06, -0.55));
  root.add(deep);
  return { root, height: 0.7, update: (_t, b) => (deep.visible = b.level >= 2) };
}

function relay(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a1a14);
  root.add(part(new THREE.CylinderGeometry(0.22, 0.3, 0.2, 6), stone(0x3a3030), 0, 0.18, 0));
  root.add(part(new THREE.CylinderGeometry(0.06, 0.12, 0.9, 6), stone(0x2a2028), 0, 0.73, 0));
  const ring = part(new THREE.TorusGeometry(0.2, 0.025, 6, 20), mat(0x6a4a20, { metalness: 0.8, roughness: 0.3 }), 0, 1.1, 0);
  ring.rotation.x = Math.PI / 2;
  root.add(ring);
  const ember = part(new THREE.OctahedronGeometry(0.13), glow(0xffb030, 3), 0, 1.35, 0);
  root.add(ember);
  return {
    root,
    height: 1.5,
    update(t, b) {
      ember.position.y = 1.35 + Math.sin(t * 1.7) * 0.06;
      ember.rotation.y = t * 1.5;
      ember.visible = b.built;
    },
  };
}

function storage(root: THREE.Group): BuildingModel {
  base(root, 2, 0x3a3030);
  const wall = stone(0x6a5a50);
  for (const [w, d, x, z] of [[1.7, 0.15, 0, -0.78], [1.7, 0.15, 0, 0.78], [0.15, 1.4, -0.78, 0], [0.15, 1.4, 0.78, 0]]) {
    root.add(part(new THREE.BoxGeometry(w, 0.35, d), wall, x, 0.25, z));
  }
  root.add(part(new THREE.ConeGeometry(0.35, 0.4, 8), mat(0xffc533, { emissive: 0x996600, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3 }), -0.3, 0.28, -0.2));
  root.add(part(new THREE.ConeGeometry(0.3, 0.32, 7), stone(0x8a8a8a), 0.32, 0.24, 0.1));
  root.add(part(new THREE.BoxGeometry(0.25, 0.22, 0.25), mat(0x9aa8b8, { metalness: 0.8, roughness: 0.3 }), -0.1, 0.19, 0.35));
  return { root, height: 0.6 };
}

function farm(root: THREE.Group): BuildingModel {
  base(root, 2, 0x221a12);
  const cap = glow(0x30d0b0, 1.2);
  const stem = mat(0xd8d0b8);
  const spots = [[-0.5, -0.5], [0.1, -0.55], [0.55, -0.3], [-0.3, 0.05], [0.35, 0.25], [-0.55, 0.5], [0.05, 0.55], [0.6, 0.6]];
  spots.forEach(([x, z], k) => {
    const h = 0.18 + (k % 3) * 0.08;
    root.add(part(new THREE.CylinderGeometry(0.03, 0.04, h, 6), stem, x, 0.08 + h / 2, z));
    root.add(part(new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), cap, x, 0.08 + h, z));
  });
  return { root, height: 0.5 };
}

function warpit(root: THREE.Group): BuildingModel {
  base(root, 3, 0x4a2018);
  const bone = mat(0xe8dcc0);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    root.add(part(new THREE.ConeGeometry(0.07, 0.6, 6), bone, Math.cos(a) * 1.25, 0.38, Math.sin(a) * 1.25));
  }
  root.add(part(new THREE.CylinderGeometry(0.08, 0.1, 1.3, 8), mat(0x3a2a1a), 0, 0.73, 0));
  root.add(part(new THREE.SphereGeometry(0.16, 12, 10), bone, 0, 1.45, 0));
  root.add(part(new THREE.CylinderGeometry(0.35, 0.25, 0.2, 12), stone(0x2a2a2a), 0.7, 0.18, 0.5));
  root.add(part(new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), glow(0xff5a20, 2), 0.7, 0.26, 0.5));
  return { root, height: 1.6 };
}

function archive(root: THREE.Group): BuildingModel {
  base(root, 2, 0x221a2a);
  root.add(part(new THREE.BoxGeometry(1.3, 1, 1.3), stone(0x3a3448), 0, 0.58, 0));
  const top = part(new THREE.ConeGeometry(1.05, 0.7, 4), mat(0x2a1a3a), 0, 1.43, 0);
  top.rotation.y = Math.PI / 4;
  root.add(top);
  for (const x of [-0.35, 0, 0.35]) root.add(part(new THREE.BoxGeometry(0.18, 0.4, 0.02), glow(0x9a5cff, 1), x, 0.65, 0.66));
  const orb = part(new THREE.SphereGeometry(0.17, 16, 12), glow(0xb070ff, 2.5), 0, 2.15, 0);
  root.add(orb);
  return { root, height: 2.3, update: (t) => (orb.position.y = 2.15 + Math.sin(t * 2) * 0.08) };
}

function forge(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2420);
  root.add(part(new THREE.BoxGeometry(1.5, 0.8, 1.1), stone(0x4a3e38), 0, 0.48, -0.2));
  root.add(part(new THREE.CylinderGeometry(0.16, 0.2, 1.7, 10), stone(0x3a302a), 0.5, 0.93, -0.45));
  root.add(part(new THREE.BoxGeometry(0.5, 0.35, 0.02), glow(0xff7020, 3), 0, 0.33, 0.36));
  root.add(part(new THREE.BoxGeometry(0.35, 0.18, 0.18), mat(0x2a2a30, { metalness: 0.9, roughness: 0.35 }), -0.3, 0.27, 0.6));
  const fire = part(new THREE.SphereGeometry(0.1, 8, 6), glow(0xff9030, 3), 0.5, 1.82, -0.45);
  root.add(fire);
  return { root, height: 1.8, update: (t) => fire.scale.setScalar(1 + Math.sin(t * 9) * 0.25) };
}

function spire(root: THREE.Group): BuildingModel {
  base(root, 3, 0x120a18);
  root.add(part(new THREE.CylinderGeometry(0.9, 1.1, 0.4, 6), stone(0x2a2030), 0, 0.28, 0));
  const tower = part(new THREE.ConeGeometry(0.75, 3, 6), mat(0x1a1024, { roughness: 0.4, metalness: 0.4 }), 0, 1.98, 0);
  root.add(tower);
  const crystals = new THREE.Group();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    crystals.add(part(new THREE.OctahedronGeometry(0.16), glow(0xa050ff, 2.5), Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95));
  }
  crystals.position.y = 1.8;
  root.add(crystals);
  return { root, height: 3.4, update: (t) => (crystals.rotation.y = t * 0.8) };
}

function den(root: THREE.Group): BuildingModel {
  base(root, 3, 0x2a2018);
  const bone = mat(0xe0d4b4);
  for (const z of [-0.9, -0.45, 0, 0.45, 0.9]) {
    const rib = part(new THREE.TorusGeometry(1, 0.07, 6, 18, Math.PI), bone, 0, 0.08, z);
    root.add(rib);
  }
  root.add(part(new THREE.CylinderGeometry(0.08, 0.08, 2, 8), bone, 0, 1.05, 0));
  root.children.at(-1)!.rotation.x = Math.PI / 2;
  root.add(part(new THREE.SphereGeometry(0.3, 14, 10), bone, 0, 0.45, 1.2));
  eyes(root, 0.5, 1.45, 0.11, 0.06, 0xff3322);
  return { root, height: 1.2 };
}

function keep(root: THREE.Group): BuildingModel {
  base(root, 3, 0x4a4a52);
  const wall = stone(0x9a9aa4);
  root.add(part(new THREE.BoxGeometry(1.3, 2.2, 1.3), wall, 0, 1.18, 0));
  for (const [x, z] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) root.add(part(new THREE.BoxGeometry(0.25, 0.25, 0.25), wall, x, 2.4, z));
  for (const [x, z] of [[-1.05, -1.05], [1.05, -1.05], [-1.05, 1.05], [1.05, 1.05]]) {
    root.add(part(new THREE.CylinderGeometry(0.3, 0.34, 1.6, 12), wall, x, 0.88, z));
    root.add(part(new THREE.ConeGeometry(0.4, 0.55, 12), mat(0x2a5aa8), x, 1.95, z));
  }
  root.add(part(new THREE.BoxGeometry(0.4, 0.6, 0.05), mat(0x2a1a10), 0, 0.38, 0.66));
  for (const y of [1.2, 1.8]) root.add(part(new THREE.BoxGeometry(0.14, 0.22, 0.02), glow(0xffe0a0, 1.2), 0, y, 0.66));
  const flag = part(new THREE.PlaneGeometry(0.5, 0.3).translate(0.25, 0, 0), mat(0x2a5aa8, { side: THREE.DoubleSide }), 0.02, 2.95, 0);
  root.add(part(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), mat(0x3a2a1a), 0, 2.7, 0), flag);
  return { root, height: 3.1, update: (t) => (flag.rotation.y = Math.sin(t * 2.5) * 0.4) };
}

function barracks(root: THREE.Group): BuildingModel {
  base(root, 3, 0x4a4a52);
  root.add(part(new THREE.BoxGeometry(2.4, 0.9, 1.6), stone(0xb0a890), 0, 0.53, 0));
  root.add(roof(2.6, 1.9, 0.8, 0x2a4a8a, 0.98));
  root.add(part(new THREE.BoxGeometry(0.45, 0.6, 0.05), mat(0x3a2a1a), 0, 0.38, 0.81));
  for (const x of [-0.8, 0.8]) root.add(part(new THREE.BoxGeometry(0.3, 0.45, 0.02), mat(0x2a5aa8), x, 0.6, 0.81));
  return { root, height: 1.8 };
}

function chapel(root: THREE.Group): BuildingModel {
  base(root, 2, 0x5a5a62);
  root.add(part(new THREE.BoxGeometry(1.1, 0.9, 1.4), stone(0xe8e4d8), 0, 0.53, -0.1));
  const r = roof(1.5, 1.3, 0.6, 0x3a5a9a, 0.98);
  r.rotation.y = 0;
  r.position.z = -0.1;
  root.add(r);
  root.add(part(new THREE.BoxGeometry(0.4, 1.5, 0.4), stone(0xe8e4d8), 0, 0.83, 0.5));
  root.add(part(new THREE.ConeGeometry(0.3, 0.6, 4), mat(0x3a5a9a), 0, 1.88, 0.5));
  root.children.at(-1)!.rotation.y = Math.PI / 4;
  root.add(part(new THREE.CircleGeometry(0.12, 16), glow(0xffd860, 2), 0, 1.15, 0.71));
  return { root, height: 2.2 };
}

function tower(root: THREE.Group): BuildingModel {
  base(root, 2, 0x4a4a52);
  root.add(part(new THREE.CylinderGeometry(0.5, 0.62, 2.1, 14), stone(0x9a9aa4), 0, 1.13, 0));
  root.add(part(new THREE.CylinderGeometry(0.72, 0.6, 0.18, 14), stone(0x8a8a94), 0, 2.27, 0));
  root.add(part(new THREE.ConeGeometry(0.7, 0.7, 14), mat(0x2a5aa8), 0, 2.71, 0));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    root.add(part(new THREE.BoxGeometry(0.1, 0.22, 0.02), glow(0xffe0a0, 1.2), Math.sin(a) * 0.52, 1.6, Math.cos(a) * 0.52));
    root.children.at(-1)!.rotation.y = a;
  }
  return { root, height: 3.1 };
}

function bonetower(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a2028);
  const bone = mat(0xe0d4b4);
  [0.3, 0.26, 0.22, 0.19, 0.16].forEach((r, k) => root.add(part(new THREE.CylinderGeometry(r * 0.85, r, 0.24, 10), bone, 0, 0.2 + k * 0.28, 0)));
  root.add(part(new THREE.SphereGeometry(0.2, 14, 10), bone, 0, 1.68, 0));
  const eye = glow(0xff3322, 2);
  for (const side of [-1, 1]) root.add(part(new THREE.SphereGeometry(0.045, 8, 6), eye, side * 0.07, 1.7, 0.17));
  const crown = new THREE.Group();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const horn = part(new THREE.ConeGeometry(0.05, 0.4, 6), mat(0x1a1010), Math.cos(a) * 0.2, 1.85, Math.sin(a) * 0.2);
    horn.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    crown.add(horn);
  }
  crown.add(part(new THREE.OctahedronGeometry(0.1), glow(0xff3322, 2.5), 0, 2.15, 0));
  root.add(crown);
  const souls = [0, 1, 2].map(() => part(new THREE.SphereGeometry(0.06, 8, 6), glow(0xb070ff, 3)));
  root.add(...souls);
  return {
    root,
    height: 2.2,
    update(t, b) {
      crown.visible = b.level >= 2;
      souls.forEach((s, k) => {
        s.visible = k < b.garrison.length;
        const a = t * 1.5 + (k * Math.PI * 2) / 3;
        s.position.set(Math.cos(a) * 0.38, 1.1 + Math.sin(t * 2 + k) * 0.15, Math.sin(a) * 0.38);
      });
    },
  };
}

/** True for a moment after the trap fired, to show it going off. */
function justFired(b: Building, window: number): boolean {
  const trap = BUILDINGS[b.kind].trap;
  return !!trap && trap.rearm > 0 && b.cooldown > trap.rearm - window;
}

function spikes(root: THREE.Group): BuildingModel {
  root.add(part(new THREE.BoxGeometry(0.86, 0.05, 0.86), mat(0x3a3a40, { metalness: 0.7, roughness: 0.4 }), 0, 0.025, 0));
  const set = new THREE.Group();
  const steel = mat(0xc8ccd4, { metalness: 0.9, roughness: 0.25 });
  for (const x of [-0.25, 0, 0.25]) for (const z of [-0.25, 0, 0.25]) set.add(part(new THREE.ConeGeometry(0.05, 0.4, 6), steel, x, 0.2, z));
  root.add(set);
  return { root, height: 0.5, update: (_t, b) => (set.position.y = justFired(b, 0.6) ? 0 : -0.3) };
}

function tar(root: THREE.Group): BuildingModel {
  const pool = part(new THREE.CircleGeometry(0.44, 24), mat(0x0a0806, { roughness: 0.08, metalness: 0.3 }), 0, 0.02, 0);
  pool.rotation.x = -Math.PI / 2;
  root.add(pool);
  const bubbles = [0, 1, 2].map((k) => part(new THREE.SphereGeometry(0.05, 8, 6), mat(0x1a1410, { roughness: 0.1 }), -0.15 + k * 0.15, 0.02, 0.1 - k * 0.1));
  root.add(...bubbles);
  return { root, height: 0.2, update: (t) => bubbles.forEach((s, k) => s.scale.setScalar(0.4 + ((t * 0.7 + k * 0.33) % 1))) };
}

function vent(root: THREE.Group): BuildingModel {
  root.add(part(new THREE.CylinderGeometry(0.4, 0.44, 0.06, 16), stone(0x2a2420), 0, 0.03, 0));
  root.add(part(new THREE.CircleGeometry(0.3, 16).rotateX(-Math.PI / 2), glow(0xff5a10, 0.8), 0, 0.065, 0));
  for (const x of [-0.15, 0, 0.15]) root.add(part(new THREE.BoxGeometry(0.04, 0.04, 0.62), mat(0x1a1a1a, { metalness: 0.8 }), x, 0.08, 0));
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 1.1, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff7a20, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  flame.position.y = 0.6;
  root.add(flame);
  return {
    root,
    height: 0.2,
    update(t, b) {
      flame.visible = justFired(b, 0.8);
      flame.scale.set(1 + Math.sin(t * 30) * 0.1, 1, 1 + Math.cos(t * 27) * 0.1);
    },
  };
}

/** Level and specialisation shown on every tower: a ring once upgraded, coloured by the branch taken. */
function rank(root: THREE.Group, height: number): (b: Building) => void {
  const material = new THREE.MeshStandardMaterial({ color: 0xffd060, emissive: 0xffd060, emissiveIntensity: 1.5 });
  const ring = part(new THREE.TorusGeometry(0.22, 0.03, 6, 20), material, 0, height, 0);
  ring.rotation.x = Math.PI / 2;
  root.add(ring);
  return (b) => {
    ring.visible = b.level >= 2;
    material.emissive.setHex(b.branch === 0 ? 0xff5040 : b.branch === 1 ? 0x40c0ff : 0xffd060);
  };
}

function hextower(root: THREE.Group): BuildingModel {
  base(root, 1, 0x241a30);
  root.add(part(new THREE.CylinderGeometry(0.16, 0.3, 1.2, 6), stone(0x3a2a50), 0, 0.6, 0));
  const orb = part(new THREE.IcosahedronGeometry(0.17), glow(0xb060ff, 2.5), 0, 1.45, 0);
  root.add(orb);
  const show = rank(root, 1.15);
  return {
    root,
    height: 1.8,
    update(t, b) {
      orb.position.y = 1.45 + Math.sin(t * 2) * 0.06;
      orb.rotation.y = t;
      show(b);
    },
  };
}

function mortar(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2420);
  root.add(part(new THREE.CylinderGeometry(0.7, 0.8, 0.4, 12), stone(0x4a4038), 0, 0.2, 0));
  const barrel = part(new THREE.CylinderGeometry(0.28, 0.36, 0.8, 12), mat(0x3a5a30, { metalness: 0.3 }), 0, 0.75, 0);
  barrel.rotation.x = -0.4;
  root.add(barrel);
  root.add(part(new THREE.SphereGeometry(0.16, 10, 8), glow(0x60ff80, 1.2), 0, 1.12, -0.18));
  const show = rank(root, 0.45);
  return { root, height: 1.3, update: (_t, b) => show(b) };
}

function totem(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a1a20);
  const wood = mat(0x2a2a3a, { roughness: 0.9 });
  [0, 1, 2].forEach((k) => root.add(part(new THREE.BoxGeometry(0.42 - k * 0.06, 0.4, 0.42 - k * 0.06), wood, 0, 0.25 + k * 0.42, 0)));
  for (const side of [-1, 1]) root.add(part(new THREE.SphereGeometry(0.05, 8, 6), glow(0x80a0ff, 2.5), side * 0.1, 1.15, 0.18));
  const mist = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.9, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x6070c0, transparent: true, opacity: 0.25, depthWrite: false }),
  );
  mist.position.y = 0.06;
  root.add(mist);
  const show = rank(root, 1.45);
  return {
    root,
    height: 1.5,
    update(t, b) {
      mist.rotation.y = t * 0.5;
      mist.scale.setScalar(1 + Math.sin(t * 1.5) * 0.1);
      show(b);
    },
  };
}

function geyser(root: THREE.Group): BuildingModel {
  base(root, 1, 0x20303a);
  root.add(part(new THREE.CylinderGeometry(0.34, 0.4, 0.5, 12), stone(0x506070), 0, 0.25, 0));
  const spout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.2, 1, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x9ad8ff, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
  );
  root.add(spout);
  const show = rank(root, 0.55);
  return {
    root,
    height: 1.2,
    update(t, b) {
      const h = 0.4 + Math.abs(Math.sin(t * 1.3)) * 0.8;
      spout.scale.y = h;
      spout.position.y = 0.5 + h / 2;
      show(b);
    },
  };
}

function magma(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a1810);
  root.add(part(new THREE.CylinderGeometry(0.75, 0.9, 0.5, 10), stone(0x3a2418), 0, 0.25, 0));
  const barrel = part(new THREE.CylinderGeometry(0.3, 0.42, 1, 10), mat(0x1a1210, { metalness: 0.6, roughness: 0.4 }), 0, 0.95, 0.1);
  barrel.rotation.x = 0.5;
  root.add(barrel);
  const core = part(new THREE.SphereGeometry(0.22, 12, 10), glow(0xff5a10, 2.5), 0, 1.35, 0.35);
  root.add(core);
  const show = rank(root, 0.55);
  return {
    root,
    height: 1.6,
    update(t, b) {
      core.scale.setScalar(0.9 + Math.sin(t * 4) * 0.1);
      show(b);
    },
  };
}

function prism(root: THREE.Group): BuildingModel {
  base(root, 1, 0x1a2a30);
  root.add(part(new THREE.CylinderGeometry(0.12, 0.28, 0.9, 6), stone(0x2a3a44), 0, 0.45, 0));
  const gem = part(new THREE.OctahedronGeometry(0.28), mat(0x80f0ff, { emissive: 0x30d0ff, emissiveIntensity: 1.8, transparent: true, opacity: 0.85 }), 0, 1.35, 0);
  root.add(gem);
  const show = rank(root, 0.95);
  return {
    root,
    height: 1.8,
    update(t, b) {
      gem.rotation.y = t * 0.8;
      show(b);
    },
  };
}

function eye(root: THREE.Group): BuildingModel {
  base(root, 2, 0x140a18);
  const flesh = mat(0x3a1a2a, { roughness: 0.5 });
  root.add(part(new THREE.CylinderGeometry(0.4, 0.75, 1.6, 10), flesh, 0, 0.8, 0));
  const ball = part(new THREE.SphereGeometry(0.45, 18, 14), mat(0xf0e8e0, { roughness: 0.3 }), 0, 2, 0);
  root.add(ball);
  const iris = part(new THREE.SphereGeometry(0.2, 12, 10), glow(0xff2040, 2.5), 0, 2, 0.32);
  iris.scale.z = 0.4;
  const pivot = new THREE.Group();
  pivot.add(ball, iris);
  root.add(pivot);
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

const BUILDING_MODELS: Record<BuildingKind, (root: THREE.Group) => BuildingModel> = {
  bonetower,
  hextower,
  mortar,
  totem,
  geyser,
  magma,
  prism,
  eye,
  spikes,
  tar,
  vent,
  relay,
  heart,
  burrow,
  storage,
  farm,
  warpit,
  archive,
  forge,
  spire,
  den,
  keep,
  barracks,
  chapel,
  tower,
};

/** A model centred on the building's footprint, standing on y = 0. */
export function buildBuildingModel(kind: BuildingKind): BuildingModel {
  return BUILDING_MODELS[kind](new THREE.Group());
}
