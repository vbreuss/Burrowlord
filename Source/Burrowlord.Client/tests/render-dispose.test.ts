import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../src/sim/config';
import type { Building, BuildingKind, Shot, UnitKind } from '../src/sim/types';
import { Atmosphere } from '../src/render/atmosphere';
import { Effects } from '../src/render/effects';
import { SelectionBox } from '../src/render/preview';
import { buildBuildingModel, buildingStage, buildRubbleModel, buildUnitModel, poweredMaterial, unpoweredMaterial } from '../src/render/models';
import { Projectiles } from '../src/render/projectiles';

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

const HEROES: UnitKind[] = ['squire', 'archer', 'priest', 'dwarf', 'paladin', 'knight', 'scout', 'gryphon', 'ram', 'thief', 'shieldbearer', 'standardbearer', 'battlemage', 'salamander', 'plaguedoctor', 'golem'];
const UNITS: UnitKind[] = ['digling', 'gnasher', 'shade', 'warlock', 'horror', 'fiend', ...HEROES];

describe('models', () => {
  it('share every geometry and material between copies, so removed views leave nothing to free', () => {
    for (const kind of UNITS) {
      expect(resources(buildUnitModel(kind, 1).root), kind).toEqual(resources(buildUnitModel(kind, 2).root));
    }
    for (const [kind, stage] of STAGES) {
      expect(resources(buildBuildingModel(kind, stage).root), `${kind} ${stage}`).toEqual(resources(buildBuildingModel(kind, stage).root));
    }
    for (const size of [2, 4]) expect(resources(buildRubbleModel(size).root), `rubble ${size}`).toEqual(resources(buildRubbleModel(size).root));
  });

  it('give every hero its own shapes, so no two kinds differ only in colour and scale', () => {
    const shapes = (kind: UnitKind) => {
      const found = new Set<THREE.BufferGeometry>();
      buildUnitModel(kind).root.traverse((o) => o instanceof THREE.Mesh && found.add(o.geometry));
      return found;
    };
    for (const [k, a] of HEROES.entries()) {
      for (const b of HEROES.slice(k + 1)) expect(shapes(a), `${a} and ${b}`).not.toEqual(shapes(b));
    }
  });

  it('dim unpowered parts through one shared copy per glowing material, and put the original back once powered', () => {
    const model = buildBuildingModel('hextower', 3);
    const lit = resources(model.root);
    model.root.traverse((o) => o instanceof THREE.Mesh && (o.material = unpoweredMaterial(o.material)));
    const dark = resources(model.root);
    expect(dark).not.toEqual(lit);
    const again = buildBuildingModel('hextower', 3);
    again.root.traverse((o) => o instanceof THREE.Mesh && (o.material = unpoweredMaterial(o.material)));
    expect(resources(again.root), 'a second dark tower reuses the same dimmed materials').toEqual(dark);
    model.root.traverse((o) => o instanceof THREE.Mesh && (o.material = poweredMaterial(o.material)));
    expect(resources(model.root)).toEqual(lit);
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
    expect(buildingStage('archive', 1, -1, 4), 'the Archive grows with its upgrades, not the era').toBe(0);
    expect(buildingStage('archive', 3, -1, 4)).toBe(2);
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

  it('light one bone tower window per creature inside and pile up trophies with its rank', () => {
    const model = buildBuildingModel('bonetower', 1);
    const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
    const parts = () => {
      const found: THREE.Mesh[] = [];
      model.root.traverse((o) => o instanceof THREE.Mesh && shown(o) && found.push(o));
      return found;
    };
    const lit = () => parts().filter((m) => (m.material as THREE.MeshStandardMaterial).emissive?.getHex() === 0x7af0c0).length;
    const show = (crew: number, rank: number) =>
      model.update!(0, { level: 2, branch: -1, built: true, cooldown: 0, garrison: Array.from({ length: crew }, () => ({ kind: 'gnasher' })) } as unknown as Building, rank);
    show(0, 0);
    expect(lit()).toBe(0);
    show(2, 0);
    expect(lit()).toBe(2);
    const raw = parts().length;
    show(2, 3);
    expect(parts().length).toBeGreaterThan(raw);
    show(3, 3);
    expect(lit(), 'a level 2 tower has two crew slots').toBe(2);
  });
});

describe('projectiles', () => {
  const FAMILIES: (BuildingKind | undefined)[] = ['bonetower', 'hextower', 'mortar', 'magma', 'prism', 'eye', 'geyser', undefined];
  const volley = (count: number): Shot[] =>
    FAMILIES.flatMap((tower) =>
      Array.from({ length: count }, (_, k) => ({ fromX: 0, fromY: 0, toX: 6 + k, toY: 4, time: 0, kind: 'bolt' as const, tower, source: 1, splash: tower ? 3 : undefined })),
    );
  const meshes = (p: Projectiles) => p.group.children as THREE.InstancedMesh[];

  it('draw every shot from a fixed set of pooled meshes, however many towers fire', () => {
    const projectiles = new Projectiles(new Effects(0.5), 0.5);
    const before = resources(projectiles.group);
    const children = [...projectiles.group.children];
    projectiles.update(volley(200), 0.1, () => 2);
    projectiles.update(volley(200), 0.5, () => 2);
    expect(resources(projectiles.group)).toEqual(before);
    expect(projectiles.group.children).toEqual(children);
    for (const mesh of meshes(projectiles)) expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
  });

  it('show a splash ring once a splashing shot lands, and drop everything on clear', () => {
    const projectiles = new Projectiles(new Effects(0.5), 0.5);
    const shots = volley(1);
    const splash = meshes(projectiles).find((m) => m.geometry instanceof THREE.RingGeometry)!;
    projectiles.update(shots, 0.1, () => 2);
    expect(splash.count, 'only the geyser splashes the moment it fires').toBe(1);
    projectiles.update(shots, 0.5, () => 2);
    expect(splash.count).toBeGreaterThan(1);
    projectiles.clear();
    for (const mesh of meshes(projectiles)) expect(mesh.count).toBe(0);
  });
});

describe('selection box', () => {
  it('hatch a blocked placement and mark it with a ⊘, so it never relies on red alone', () => {
    const box = new SelectionBox(2, 0.5);
    box.show({ x0: 2, y0: 3, x1: 3, y1: 4 }, 0x7af0c0);
    expect(box.group.visible).toBe(true);
    expect(box.hatch.visible || box.blocked.visible, 'a valid placement shows its colour only').toBe(false);
    box.show({ x0: 2, y0: 3, x1: 3, y1: 4 }, 0xff4444, true);
    expect(box.hatch.visible && box.blocked.visible).toBe(true);
    expect(box.hatch.material.map).toBe(box.hatchTexture);
    expect((box.blocked.material as THREE.SpriteMaterial).map).toBe(box.blockedTexture);
    expect(box.hatchTexture.repeat.toArray(), 'stripes keep one density however large the footprint').toEqual([2, 2]);
    box.show(null, 0);
    expect(box.group.visible).toBe(false);
  });

  it('free every geometry, material and texture it made', () => {
    const box = new SelectionBox(2, 0.5);
    const owned = new Set<THREE.EventDispatcher<{ dispose: object }>>([box.hatchTexture, box.blockedTexture, box.blocked.material]);
    box.group.traverse((o) => o instanceof THREE.Mesh && owned.add(o.geometry).add(o.material as THREE.Material));
    const freed = new Set<unknown>();
    for (const r of owned) r.addEventListener('dispose', () => freed.add(r));
    box.dispose();
    expect(owned.size).toBe(7);
    expect(freed).toEqual(owned);
  });
});