import * as THREE from 'three';
import type { UnitKind } from '../sim/types';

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

export interface UnitModel {
  root: THREE.Group;
  height: number;
}

function digling(): UnitModel {
  const root = new THREE.Group();
  root.add(part(new THREE.ConeGeometry(0.2, 0.42, 10), mat(0xa85a24), 0, 0.21, 0));
  root.add(part(new THREE.SphereGeometry(0.15, 12, 10), mat(0xd9822b), 0, 0.5, 0));
  for (const side of [-1, 1]) {
    const ear = part(new THREE.ConeGeometry(0.05, 0.18, 6), mat(0xd9822b), side * 0.13, 0.62, 0);
    ear.rotation.z = -side * 0.7;
    root.add(ear);
  }
  eyes(root, 0.52, 0.13, 0.055, 0.035, 0xff5533);
  const pick = new THREE.Group();
  pick.add(part(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6), mat(0x6b4a2a)));
  pick.add(part(new THREE.BoxGeometry(0.24, 0.04, 0.04), mat(0x9aa0a8, { metalness: 0.7, roughness: 0.3 }), 0, 0.2, 0));
  pick.position.set(0.22, 0.3, 0.06);
  pick.rotation.z = -0.35;
  root.add(pick);
  return { root, height: 0.68 };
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

export function buildUnitModel(kind: UnitKind): UnitModel {
  switch (kind) {
    case 'digling':
      return digling();
    case 'gnasher':
      return gnasher();
    case 'shade':
      return shade();
    case 'squire':
      return knight(1, 0xaab4c0, 0x2a5aa8, false);
    case 'paladin':
      return knight(1.2, 0xe8c860, 0xf0f0f0, true);
  }
}
