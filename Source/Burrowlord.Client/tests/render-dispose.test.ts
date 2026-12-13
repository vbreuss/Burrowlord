import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../src/sim/config';
import type { Building, BuildingKind, UnitKind } from '../src/sim/types';
import { Atmosphere } from '../src/render/atmosphere';
import { buildBuildingModel, buildingStage, buildUnitModel } from '../src/render/models';

function resources(root: THREE.Object3D): Set<THREE.BufferGeometry | THREE.Material> {
  const found = new Set<THREE.BufferGeometry | THREE.Material>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) found.add(o.geometry).add(o.material as THREE.Material);
  });
  return found;
}

const KINDS = Object.keys(BUILDINGS) as BuildingKind[];
/** The highest level, last specialisation and last era reach every look a building has. */
const stagesOf = (kind: BuildingKind) => Array.from({ length: buildingStage(kind, 3, 1, 4) + 1 }, (_, stage) => stage);
const STAGES = KINDS.flatMap((kind) => stagesOf(kind).map((stage) => [kind, stage] as const));

/** The space a model's solid parts take up; mist, steam and water are left out. */
function solidBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.userData.effect) bounds.union(new THREE.Box3().setFromObject(o, true));
  });
  return bounds;
}

const UNITS: UnitKind[] = ['digling', 'gnasher', 'shade', 'warlock', 'horror', 'fiend', 'squire', 'archer', 'priest', 'dwarf', 'paladin', 'knight', 'scout', 'gryphon', 'ram'];

describe('models', () => {
  it('share every geometry and material between copies, so removed views leave nothing to free', () => {
    for (const kind of UNITS) {
      expect(resources(buildUnitModel(kind, 1).root), kind).toEqual(resources(buildUnitModel(kind, 2).root));
    }
    for (const [kind, stage] of STAGES) {
      expect(resources(buildBuildingModel(kind, stage).root), `${kind} ${stage}`).toEqual(resources(buildBuildingModel(kind, stage).root));
    }
  });

  it('grow taller with every stage, so an upgrade or a new era always looks like a step up', () => {
    for (const kind of KINDS) {
      const heights = stagesOf(kind).map((stage) => solidBounds(buildBuildingModel(kind, stage).root).max.y);
      heights.forEach((h, stage) => {
        if (stage === 0) return;
        const before = BUILDINGS[kind].branches && stage === 3 ? 1 : stage - 1;
        expect(h, `${kind} ${stage}`).toBeGreaterThan(heights[before]);
      });
    }
  });

  it('keep every solid part on the footprint, so growing never takes more space', () => {
    for (const [kind, stage] of STAGES) {
      const bounds = solidBounds(buildBuildingModel(kind, stage).root);
      const half = BUILDINGS[kind].size / 2 + 0.02;
      expect(Math.max(-bounds.min.x, bounds.max.x, -bounds.min.z, bounds.max.z), `${kind} ${stage}`).toBeLessThanOrEqual(half);
    }
  });

  it('pick the look from level and specialisation for towers, and from the era for other buildings', () => {
    expect(buildingStage('bonetower', 1, -1, 4)).toBe(0);
    expect(buildingStage('bonetower', 2, -1, 1)).toBe(1);
    expect(buildingStage('bonetower', 3, 0, 1)).toBe(2);
    expect(buildingStage('bonetower', 3, 1, 1)).toBe(3);
    expect(buildingStage('burrow', 2, -1, 1)).toBe(1);
    expect(buildingStage('heart', 1, -1, 3)).toBe(2);
    expect(buildingStage('archive', 1, -1, 2)).toBe(0);
    expect(buildingStage('archive', 1, -1, 4)).toBe(2);
    expect(buildingStage('spikes', 1, -1, 4)).toBe(0);
  });

  it('free every geometry, material and texture of the floor glow and portal swirl', () => {
    const atmosphere = new Atmosphere(16);
    atmosphere.beginPools();
    atmosphere.addPool(1, 1, 3, 0xff8000, 0.4);
    atmosphere.endPools();
    const owned = new Set<THREE.EventDispatcher<{ dispose: object }>>();
    atmosphere.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.MeshBasicMaterial;
      owned.add(o.geometry).add(material).add(material.map!);
    });
    const freed = new Set<unknown>();
    for (const r of owned) r.addEventListener('dispose', () => freed.add(r));
    atmosphere.dispose();
    expect(owned.size).toBe(6);
    expect(freed).toEqual(owned);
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
