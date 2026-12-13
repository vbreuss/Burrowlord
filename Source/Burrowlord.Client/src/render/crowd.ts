import * as THREE from 'three';
import type { UnitKind } from '../sim/types';
import { buildUnitModel, type UnitModel } from './models';

/** Instances each kind starts with; a kind outgrowing it doubles. */
const START_CAPACITY = 8;
/** Room in the culling sphere for a champion's larger body and a strike's lean. */
const CULL_MARGIN = 1.3;

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Where the part sits relative to the body it is drawn on. */
  local: THREE.Matrix4;
  mesh: THREE.InstancedMesh;
  /** Draws the part for bodies that were just hit, in the flash material. */
  flash: THREE.InstancedMesh;
}

/**
 * Every shadow-casting part of a kind baked into one shape, drawn only into shadow maps: the torch's cube shadow draws each
 * instanced mesh up to six times, and a shadow needs only the shape, so one mesh per kind replaces one per part.
 * Parts are grouped by the side they cast from, so the shadow matches the parts' own.
 */
interface Shadow {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  mesh: THREE.InstancedMesh;
}

interface Member {
  group: THREE.Object3D;
  body: THREE.Object3D;
  /** Carries `userData.flashing` while the unit flashes white. */
  flag: THREE.Object3D;
}

interface Kind {
  template: UnitModel;
  /** The model's extent around its own origin, for picking and culling. */
  bounds: THREE.Box3;
  radius: number;
  parts: Part[];
  shadows: Shadow[];
  capacity: number;
  members: Member[];
  cull: THREE.Sphere;
}

/**
 * Draws every unit of a kind with one instanced mesh per model part, instead of a mesh per part per unit:
 * a late wave of eighty heroes costs a few dozen draw calls rather than hundreds.
 * Models that animate their own parts (the Digling) cannot share one pose, so they stay as their own meshes.
 */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly kinds = new Map<UnitKind, Kind | null>();
  private readonly probe = new THREE.Mesh();
  private readonly matrix = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly box = new THREE.Box3();

  constructor(private readonly flashMaterial: THREE.Material) {}

  /** The model every unit of this kind is drawn with, or null if the kind animates and needs its own meshes. */
  template(kind: UnitKind): { model: UnitModel; bounds: THREE.Box3 } | null {
    const k = this.kind(kind);
    return k && { model: k.template, bounds: k.bounds };
  }

  /** Draws `kind` on `body` for as long as `group` stays in the scene. */
  add(kind: UnitKind, group: THREE.Object3D, body: THREE.Object3D, flag: THREE.Object3D): void {
    this.kind(kind)!.members.push({ group, body, flag });
  }

  /** Call after the bodies have moved and before rendering. */
  update(): void {
    for (const k of this.kinds.values()) {
      if (!k) continue;
      k.members = k.members.filter((m) => m.group.parent);
      const shown = k.members.filter((m) => m.group.visible && m.body.visible);
      if (shown.length > k.capacity) this.grow(k, shown.length);
      let lit = 0;
      let flashing = 0;
      this.box.makeEmpty();
      shown.forEach((m, slot) => {
        m.body.updateWorldMatrix(true, false);
        this.box.expandByPoint(this.at.setFromMatrixPosition(m.body.matrixWorld));
        const flash = !!m.flag.userData.flashing;
        const at = flash ? flashing++ : lit++;
        for (const p of k.parts) (flash ? p.flash : p.mesh).setMatrixAt(at, this.matrix.multiplyMatrices(m.body.matrixWorld, p.local));
        for (const s of k.shadows) s.mesh.setMatrixAt(slot, m.body.matrixWorld);
      });
      this.box.getBoundingSphere(k.cull);
      k.cull.radius += k.radius * CULL_MARGIN;
      for (const p of k.parts) {
        this.show(p.mesh, lit, k.cull);
        this.show(p.flash, flashing, k.cull);
      }
      for (const s of k.shadows) this.show(s.mesh, shown.length, k.cull);
    }
  }

  /** Adds `kind`'s parts drawn on `body` that the ray hits to `hits`, using the body's matrix from the last frame drawn. */
  raycast(kind: UnitKind, body: THREE.Object3D, raycaster: THREE.Raycaster, hits: THREE.Intersection[]): void {
    for (const p of this.kind(kind)!.parts) {
      this.probe.geometry = p.geometry;
      this.probe.material = p.material;
      this.probe.matrixWorld.multiplyMatrices(body.matrixWorld, p.local);
      this.probe.raycast(raycaster, hits);
    }
  }

  private show(mesh: THREE.InstancedMesh, count: number, cull: THREE.Sphere): void {
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.boundingSphere = cull;
    if (count > 0) mesh.instanceMatrix.needsUpdate = true;
  }

  private kind(kind: UnitKind): Kind | null {
    if (this.kinds.has(kind)) return this.kinds.get(kind)!;
    const template = buildUnitModel(kind);
    if (template.animate) {
      this.kinds.set(kind, null);
      return null;
    }
    template.root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(template.root);
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const parts: Part[] = [];
    const casters = new Map<THREE.Side, THREE.Mesh[]>();
    template.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.Material;
      parts.push({ geometry: o.geometry, material, local: o.matrixWorld.clone(), mesh: this.mesh(o.geometry, material, false, 0), flash: this.mesh(o.geometry, this.flashMaterial, false, 0) });
      if (o.castShadow) casters.set(material.side, [...(casters.get(material.side) ?? []), o]);
    });
    const shadows = [...casters].map(([side, meshes]): Shadow => {
      const geometry = bake(meshes);
      const material = new THREE.MeshBasicMaterial({ side, colorWrite: false, depthWrite: false });
      return { geometry, material, mesh: this.mesh(geometry, material, true, 0) };
    });
    const k: Kind = { template, bounds, radius: sphere.radius + sphere.center.length(), parts, shadows, capacity: 0, members: [], cull: new THREE.Sphere() };
    this.grow(k, START_CAPACITY);
    this.kinds.set(kind, k);
    return k;
  }

  private grow(k: Kind, needed: number): void {
    let capacity = Math.max(START_CAPACITY, k.capacity);
    while (capacity < needed) capacity *= 2;
    if (capacity === k.capacity) return;
    k.capacity = capacity;
    for (const old of [...k.parts.flatMap((p) => [p.mesh, p.flash]), ...k.shadows.map((s) => s.mesh)]) {
      this.group.remove(old);
      old.dispose();
    }
    for (const p of k.parts) {
      p.mesh = this.mesh(p.geometry, p.material, false, capacity);
      p.flash = this.mesh(p.geometry, this.flashMaterial, false, capacity);
    }
    for (const s of k.shadows) s.mesh = this.mesh(s.geometry, s.material, true, capacity);
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean, capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = castShadow;
    mesh.count = 0;
    mesh.visible = false;
    mesh.raycast = () => {};
    if (capacity > 0) this.group.add(mesh);
    return mesh;
  }
}

/** The meshes' shapes in one geometry, positions only, placed where they sit in the model. */
function bake(meshes: THREE.Mesh[]): THREE.BufferGeometry {
  const arrays = meshes.map((m) => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    return g.applyMatrix4(m.matrixWorld).getAttribute('position').array as Float32Array;
  });
  const positions = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
  arrays.reduce((offset, a) => (positions.set(a, offset), offset + a.length), 0);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3));
}
