import * as THREE from 'three';
import type { UnitKind } from '../sim/types';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildUnitModel, type UnitModel } from './models';

/** Instances each kind starts with; a kind outgrowing it doubles. */
const START_CAPACITY = 8;
/** Room in the culling sphere for a champion's larger body and a strike's lean. */
const CULL_MARGIN = 1.3;

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Which of the kind's nodes the part moves with, and where it sits relative to that node. */
  node: number;
  offset: THREE.Matrix4;
  /** Where the part sits relative to the body it is drawn on, in the template's pose. */
  local: THREE.Matrix4;
  mesh: THREE.InstancedMesh;
  /** Draws the part for bodies that were just hit, in the flash material. */
  flash: THREE.InstancedMesh;
  /** Instances placed so far this frame, lit and flashing. */
  lit: number;
  flashing: number;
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
  /** For a kind that animates, the unit's own posed nodes in the order of the kind's nodes; null when every unit shares the template's pose. */
  posed: THREE.Object3D[] | null;
}

interface Kind {
  template: UnitModel;
  /** Which nodes of a model its parts move with. */
  isNode: (o: THREE.Object3D, root: THREE.Object3D) => boolean;
  nodes: number;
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
 * A kind that animates gives each unit its own model, kept out of the scene and posed by the renderer; the crowd only reads where its parts sit.
 * A model that marks its moving groups as joints (`userData.joint`) is drawn per joint instead of per mesh: the meshes a joint carries
 * that differ only in colour are merged into one part with the colours in its vertices, and must not be hidden one by one.
 */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly kinds = new Map<UnitKind, Kind>();
  private readonly probe = new THREE.Mesh();
  private readonly matrix = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly box = new THREE.Box3();
  private readonly local = new THREE.Matrix4();
  /** Vertex-coloured copies of materials, by look. */
  private readonly tinted = new Map<string, THREE.Material>();

  constructor(private readonly flashMaterial: THREE.Material) {}

  /** The model every unit of this kind is drawn with; if it animates, each unit needs a model of its own to pose. */
  template(kind: UnitKind): { model: UnitModel; bounds: THREE.Box3 } {
    const k = this.kind(kind);
    return { model: k.template, bounds: k.bounds };
  }

  /**
   * Draws `kind` on `body` for as long as `group` stays in the scene.
   * For a kind that animates, `flag` is the root of the unit's own posed model, which must stay out of the scene.
   */
  add(kind: UnitKind, group: THREE.Object3D, body: THREE.Object3D, flag: THREE.Object3D): void {
    const k = this.kind(kind);
    const posed: THREE.Object3D[] | null = k.template.animate ? [] : null;
    if (posed) flag.traverse((o) => k.isNode(o, flag) && posed.push(o));
    // A unit without a model of its own to pose is drawn in the template's pose.
    k.members.push({ group, body, flag, posed: posed?.length === k.nodes ? posed : null });
  }

  /** Call after the bodies have moved and before rendering. */
  update(): void {
    for (const k of this.kinds.values()) {
      k.members = k.members.filter((m) => m.group.parent);
      const shown = k.members.filter((m) => m.group.visible && m.body.visible);
      if (shown.length > k.capacity) this.grow(k, shown.length);
      for (const p of k.parts) p.lit = p.flashing = 0;
      this.box.makeEmpty();
      shown.forEach((m, slot) => {
        m.body.updateWorldMatrix(true, false);
        if (m.posed) m.flag.updateMatrixWorld(true);
        this.box.expandByPoint(this.at.setFromMatrixPosition(m.body.matrixWorld));
        const flash = !!m.flag.userData.flashing;
        for (const p of k.parts) {
          const own = m.posed?.[p.node];
          if (own && !drawn(own, m.flag)) continue;
          const at = flash ? p.flashing++ : p.lit++;
          const local = own ? this.local.multiplyMatrices(own.matrixWorld, p.offset) : p.local;
          (flash ? p.flash : p.mesh).setMatrixAt(at, this.matrix.multiplyMatrices(m.body.matrixWorld, local));
        }
        for (const s of k.shadows) s.mesh.setMatrixAt(slot, m.body.matrixWorld);
      });
      this.box.getBoundingSphere(k.cull);
      k.cull.radius += k.radius * CULL_MARGIN;
      for (const p of k.parts) {
        this.show(p.mesh, p.lit, k.cull);
        this.show(p.flash, p.flashing, k.cull);
      }
      for (const s of k.shadows) this.show(s.mesh, shown.length, k.cull);
    }
  }

  /** Adds `kind`'s parts drawn on `body` that the ray hits to `hits`, using the body's matrix from the last frame drawn. */
  raycast(kind: UnitKind, body: THREE.Object3D, raycaster: THREE.Raycaster, hits: THREE.Intersection[]): void {
    const k = this.kind(kind);
    const m = k.members.find((x) => x.body === body);
    k.parts.forEach((p) => {
      const own = m?.posed?.[p.node];
      if (own && !drawn(own, m!.flag)) return;
      this.probe.geometry = p.geometry;
      this.probe.material = p.material;
      this.probe.matrixWorld.multiplyMatrices(body.matrixWorld, own ? this.local.multiplyMatrices(own.matrixWorld, p.offset) : p.local);
      this.probe.raycast(raycaster, hits);
    });
  }

  private show(mesh: THREE.InstancedMesh, count: number, cull: THREE.Sphere): void {
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.boundingSphere = cull;
    if (count > 0) mesh.instanceMatrix.needsUpdate = true;
  }

  private kind(kind: UnitKind): Kind {
    if (this.kinds.has(kind)) return this.kinds.get(kind)!;
    const template = buildUnitModel(kind);
    template.root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(template.root);
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    let jointed = false;
    template.root.traverse((o) => (jointed ||= !!o.userData.joint));
    const isNode = jointed ? (o: THREE.Object3D, root: THREE.Object3D) => o === root || !!o.userData.joint : (o: THREE.Object3D) => o instanceof THREE.Mesh;
    const nodes: THREE.Object3D[] = [];
    template.root.traverse((o) => isNode(o, template.root) && nodes.push(o));
    const batches = new Map<number, Map<string, THREE.Mesh[]>>();
    const casters = new Map<THREE.Side, THREE.Mesh[]>();
    template.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.Material;
      let node: THREE.Object3D = o;
      while (!isNode(node, template.root)) node = node.parent!;
      const byLook = batches.get(nodes.indexOf(node)) ?? new Map<string, THREE.Mesh[]>();
      batches.set(nodes.indexOf(node), byLook);
      // Without joints every mesh is a node of its own, so the look only needs to tell meshes apart under joints.
      const key = jointed ? look(material) : material.uuid;
      byLook.set(key, [...(byLook.get(key) ?? []), o]);
      // A part a pose only shows now and then (Forge gear, a prop) stays out of the shadow, which keeps the resting shape.
      if (o.castShadow && drawn(o, template.root)) casters.set(material.side, [...(casters.get(material.side) ?? []), o]);
    });
    const parts: Part[] = [];
    for (const [node, byLook] of batches) {
      const toNode = nodes[node].matrixWorld.clone().invert();
      for (const [key, meshes] of byLook) {
        const [first] = meshes;
        const single = meshes.length === 1;
        const geometry = single ? first.geometry : merge(meshes, toNode);
        const material = single ? (first.material as THREE.Material) : this.tint(key, first.material as THREE.Material);
        const offset = single ? toNode.clone().multiply(first.matrixWorld) : new THREE.Matrix4();
        const local = nodes[node].matrixWorld.clone().multiply(offset);
        parts.push({ geometry, material, node, offset, local, mesh: this.mesh(geometry, material, false, 0), flash: this.mesh(geometry, this.flashMaterial, false, 0), lit: 0, flashing: 0 });
      }
    }
    const shadows = [...casters].map(([side, meshes]): Shadow => {
      const geometry = bake(meshes);
      const material = new THREE.MeshBasicMaterial({ side, colorWrite: false, depthWrite: false });
      return { geometry, material, mesh: this.mesh(geometry, material, true, 0) };
    });
    const k: Kind = { template, isNode, nodes: nodes.length, bounds, radius: sphere.radius + sphere.center.length(), parts, shadows, capacity: 0, members: [], cull: new THREE.Sphere() };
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

  private tint(key: string, material: THREE.Material): THREE.Material {
    let m = this.tinted.get(key);
    if (!m) {
      m = material.clone();
      (m as THREE.MeshStandardMaterial).color.set(0xffffff);
      m.vertexColors = true;
      this.tinted.set(key, m);
    }
    return m;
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

/** Whether `o` shows, with every group above it up to `root`. */
function drawn(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let x: THREE.Object3D | null = o; x; x = x === root ? null : x.parent) if (!x.visible) return false;
  return true;
}

/** Everything about a material but its colour: parts whose materials look alike can share one, with their colours in the vertices. */
function look(m: THREE.Material): string {
  const s = m as THREE.MeshStandardMaterial;
  return JSON.stringify([m.type, m.transparent, m.opacity, m.side, m.blending, m.depthWrite, s.metalness, s.roughness, s.emissive?.getHex(), s.emissiveIntensity, s.map?.uuid]);
}

/** The meshes in one geometry, placed where they sit relative to their node, each coloured with its material's colour. */
function merge(meshes: THREE.Mesh[], toNode: THREE.Matrix4): THREE.BufferGeometry {
  const matrix = new THREE.Matrix4();
  const names = (meshes[0].material as THREE.MeshStandardMaterial).map ? ['position', 'normal', 'uv'] : ['position', 'normal'];
  const merged = mergeGeometries(meshes.map((m) => {
    const g = new THREE.BufferGeometry();
    const source = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    for (const name of names) g.setAttribute(name, source.getAttribute(name).clone());
    g.applyMatrix4(matrix.multiplyMatrices(toNode, m.matrixWorld));
    // A mirroring placement turns the faces inside out; the renderer flips such meshes itself, a baked one must be flipped here.
    if (matrix.determinant() < 0) flip(g);
    const { r, g: green, b } = (m.material as THREE.MeshStandardMaterial).color;
    const count = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [r, green, b]).flat(), 3));
    return g;
  }));
  return merged!;
}

function flip(g: THREE.BufferGeometry): void {
  for (const a of Object.values(g.attributes)) {
    for (let k = 0; k < a.count; k += 3) {
      for (let c = 0; c < a.itemSize; c++) {
        const v = a.getComponent(k + 1, c);
        a.setComponent(k + 1, c, a.getComponent(k + 2, c));
        a.setComponent(k + 2, c, v);
      }
    }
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
