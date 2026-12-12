import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../src/sim/config';
import type { Building, BuildingKind, UnitKind } from '../src/sim/types';
import { buildBuildingModel, buildUnitModel } from '../src/render/models';

function resources(root: THREE.Object3D): Set<THREE.BufferGeometry | THREE.Material> {
  const found = new Set<THREE.BufferGeometry | THREE.Material>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) found.add(o.geometry).add(o.material as THREE.Material);
  });
  return found;
}

const UNITS: UnitKind[] = ['digling', 'gnasher', 'shade', 'warlock', 'horror', 'fiend', 'squire', 'archer', 'priest', 'dwarf', 'paladin', 'knight', 'scout', 'gryphon', 'ram'];

describe('models', () => {
  it('share every geometry and material between copies, so removed views leave nothing to free', () => {
    for (const kind of UNITS) {
      expect(resources(buildUnitModel(kind, 1).root), kind).toEqual(resources(buildUnitModel(kind, 2).root));
    }
    for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
      expect(resources(buildBuildingModel(kind).root), kind).toEqual(resources(buildBuildingModel(kind).root));
    }
  });

  it('show the bone tower rank ring once upgraded, coloured by branch', () => {
    const model = buildBuildingModel('bonetower');
    const ring = model.root.children.find((o) => o instanceof THREE.Mesh && o.geometry instanceof THREE.TorusGeometry) as THREE.Mesh;
    const emissive = () => (ring.material as THREE.MeshStandardMaterial).emissive.getHex();
    const show = (level: number, branch: number) => model.update!(0, { level, branch, garrison: [] } as unknown as Building);
    show(1, -1);
    expect(ring.visible).toBe(false);
    show(2, -1);
    expect(ring.visible).toBe(true);
    expect(emissive()).toBe(0xffd060);
    show(2, 0);
    expect(emissive()).toBe(0xff5040);
    show(2, 1);
    expect(emissive()).toBe(0x40c0ff);
  });
});
