import * as THREE from 'three';
import type { Activity, UnitKind } from '../sim/types';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UNIT_STATS } from '../sim/config';
import { buildUnitModel, type UnitModel, type UnitPose } from './models';

/** Instances each kind starts with; a kind outgrowing it doubles. */
const START_CAPACITY = 8;
/**
 * A soft cool light falling on your creatures from the camera's side, as if each carried its own, so they stand out against the dark rock and floor.
 * It scales with the surface's own colour and turns away with the surface, so the creatures look lit rather than glowing.
 */
const FILL = new THREE.Color(0xc8dcff).multiplyScalar(0.6);
const FILL_GLSL = `totalEmissiveRadiance += diffuseColor.rgb * vec3(${FILL.r.toFixed(4)}, ${FILL.g.toFixed(4)}, ${FILL.b.toFixed(4)}) * (0.25 + 0.75 * saturate(dot(normal, normalize(vec3(-0.35, 0.5, 0.8)))));`;
/** Room in the culling sphere for a champion's larger body and a strike's lean. */
const CULL_MARGIN = 1.3;
/** How far a pose must swing something's shadow-casting parts before a shadow left resting would show as a second figure. */
const FAR_SHADOW = 0.25;
/** Below this radius something that swings that far casts no shadow at all: a missing one shows less than one left behind. */
const SMALL_SHADOW = 0.1;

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
 * The shadow-casting parts that move together baked into one shape, drawn only into shadow maps: the torch's cube shadow draws each
 * instanced mesh up to six times, and a shadow needs only the shape, so one mesh per moving group replaces one per part.
 * Parts are also grouped by the side they cast from, so the shadow matches the parts' own.
 */
interface Shadow {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Which of the kind's shadow nodes the shape moves with. */
  node: number;
  local: THREE.Matrix4;
  mesh: THREE.InstancedMesh;
  cast: number;
}

interface Member {
  group: THREE.Object3D;
  body: THREE.Object3D;
  /** Carries `userData.flashing` while the unit flashes white. */
  flag: THREE.Object3D;
  /** For a kind that animates, the unit's own posed nodes in the order of the kind's nodes; null when every unit shares the template's pose. */
  posed: THREE.Object3D[] | null;
  /** The unit's own posed shadow nodes, in the order of the kind's; null when drawn in the template's pose. */
  casting: THREE.Object3D[] | null;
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
  /** Where in a model's traversal order each group its shadow moves with sits. */
  shadowNodes: number[];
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
  /** Fill-lit copies of materials, by the original's uuid. */
  private readonly filled = new Map<string, THREE.Material>();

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
    const all: THREE.Object3D[] = [];
    if (posed) flag.traverse((o) => all.push(o));
    // A unit without a model of its own to pose is drawn in the template's pose.
    const own = posed?.length === k.nodes;
    k.members.push({ group, body, flag, posed: own ? posed : null, casting: own ? k.shadowNodes.map((i) => all[i]) : null });
  }

  /** Call after the bodies have moved and before rendering. */
  update(): void {
    for (const k of this.kinds.values()) {
      k.members = k.members.filter((m) => m.group.parent);
      const shown = k.members.filter((m) => m.group.visible && m.body.visible);
      if (shown.length > k.capacity) this.grow(k, shown.length);
      for (const p of k.parts) p.lit = p.flashing = 0;
      for (const s of k.shadows) s.cast = 0;
      this.box.makeEmpty();
      shown.forEach((m) => {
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
        for (const s of k.shadows) {
          const own = m.casting?.[s.node];
          if (own && !drawn(own, m.flag)) continue;
          s.mesh.setMatrixAt(s.cast++, this.matrix.multiplyMatrices(m.body.matrixWorld, own ? own.matrixWorld : s.local));
        }
      });
      this.box.getBoundingSphere(k.cull);
      k.cull.radius += k.radius * CULL_MARGIN;
      for (const p of k.parts) {
        this.show(p.mesh, p.lit, k.cull);
        this.show(p.flash, p.flashing, k.cull);
      }
      for (const s of k.shadows) this.show(s.mesh, s.cast, k.cull);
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
    const order = new Map<THREE.Object3D, number>();
    template.root.traverse((o) => order.set(o, order.size));
    // A shadow moves with the nearest thing above its parts that a pose swings far, so everything else shares one shape.
    const { moved, loose } = template.animate ? movers(kind, template.root) : { moved: new Set<number>(), loose: new Set<number>() };
    const caster = (o: THREE.Mesh): THREE.Object3D | null => {
      let g: THREE.Object3D = o;
      while (g !== template.root && !moved.has(order.get(g)!)) {
        if (loose.has(order.get(g)!)) return null;
        g = g.parent!;
      }
      return g;
    };
    const casters = new Map<string, { side: THREE.Side; node: THREE.Object3D; meshes: THREE.Mesh[] }>();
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
      const carrier = o.castShadow && drawn(o, template.root) ? caster(o) : null;
      if (carrier) {
        const key = `${material.side}:${order.get(carrier)}`;
        const batch = casters.get(key) ?? { side: material.side, node: carrier, meshes: [] };
        batch.meshes.push(o);
        casters.set(key, batch);
      }
    });
    const parts: Part[] = [];
    const keeper = UNIT_STATS[kind].faction === 'keeper';
    for (const [node, byLook] of batches) {
      const toNode = nodes[node].matrixWorld.clone().invert();
      for (const [key, meshes] of byLook) {
        const [first] = meshes;
        const single = meshes.length === 1;
        const geometry = single ? first.geometry : merge(meshes, toNode);
        const own = single ? (first.material as THREE.Material) : this.tint(key, first.material as THREE.Material);
        const material = keeper ? this.fill(own) : own;
        const offset = single ? toNode.clone().multiply(first.matrixWorld) : new THREE.Matrix4();
        const local = nodes[node].matrixWorld.clone().multiply(offset);
        parts.push({ geometry, material, node, offset, local, mesh: this.mesh(geometry, material, false, 0), flash: this.mesh(geometry, this.flashMaterial, false, 0), lit: 0, flashing: 0 });
      }
    }
    const shadowNodes = [...new Set([...casters.values()].map((c) => order.get(c.node)!))];
    const shadows = [...casters.values()].map(({ side, node, meshes }): Shadow => {
      const geometry = bake(meshes, node.matrixWorld.clone().invert());
      const material = new THREE.MeshBasicMaterial({ side, colorWrite: false, depthWrite: false });
      return { geometry, material, node: shadowNodes.indexOf(order.get(node)!), local: node.matrixWorld.clone(), mesh: this.mesh(geometry, material, true, 0), cast: 0 };
    });
    const k: Kind = { template, isNode, nodes: nodes.length, bounds, radius: sphere.radius + sphere.center.length(), parts, shadowNodes, shadows, capacity: 0, members: [], cull: new THREE.Sphere() };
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

  /** Glowing materials keep their own: some are animated through the original, which a copy would not follow, and they stand out already. */
  private fill(material: THREE.Material): THREE.Material {
    if (!(material instanceof THREE.MeshStandardMaterial) || material.emissive.getHex() !== 0) return material;
    let m = this.filled.get(material.uuid);
    if (!m) {
      m = material.clone();
      m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FILL_GLSL}`);
      };
      m.customProgramCacheKey = () => 'fill';
      this.filled.set(material.uuid, m);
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

const ACTIVITIES: Activity[] = ['idle', 'dig', 'build', 'farm', 'deliver', 'fight', 'guard', 'retreat', 'recover', 'raid', 'enter', 'repair', 'fill', 'fortify', 'flee', 'mend', 'fetch', 'redig'];

/** Every pose a unit takes, closely enough to catch each thing its animation moves: each activity walking and standing, each phase of a blow, each idle quirk. */
function samplePoses(): UnitPose[] {
  const base: UnitPose = { activity: 'idle', working: false, idleTime: 0, moving: false, strikeAge: Infinity, lifeLeft: Infinity, claws: 0, hide: 0, carrying: false };
  return [
    ...ACTIVITIES.flatMap((activity) => [false, true].flatMap((moving) => [false, true].map((working) => ({ ...base, activity, moving, working })))),
    ...[0.1, 0.6, 1, 1.6, 2.4, 3.2].map((strikeAge) => ({ ...base, activity: 'fight' as const, strikeAge })),
    ...Array.from({ length: 20 }, (_, i) => ({ ...base, idleTime: 1.2 + i * 0.4 })),
    { ...base, moving: true, carrying: true },
    { ...base, carrying: true },
    { ...base, lifeLeft: 0.5 },
  ];
}

/**
 * Where in a model's traversal order the things sit that its poses hide, or whose shadow-casting parts they swing at least
 * {@link FAR_SHADOW} from where they rest on the nearest such thing above them; found by posing a spare copy against the resting `template`.
 * `loose` are those too small to be worth a shadow of their own.
 */
function movers(kind: UnitKind, template: THREE.Object3D): { moved: Set<number>; loose: Set<number> } {
  const model = buildUnitModel(kind);
  const rest: THREE.Object3D[] = [];
  template.traverse((o) => rest.push(o));
  const index = new Map(rest.map((o, i) => [o, i]));
  const corners = rest.map((o) => {
    const box = new THREE.Box3();
    o.traverse((m) => m instanceof THREE.Mesh && m.castShadow && drawn(m, template) && box.expandByObject(m));
    if (box.isEmpty()) return [];
    box.applyMatrix4(o.matrixWorld.clone().invert());
    return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => new THREE.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z));
  });
  const posed: { world: THREE.Matrix4[]; visible: boolean[] }[] = [];
  for (const pose of samplePoses()) {
    for (const t of [0.3, 1.1]) {
      model.animate!(t, pose);
      model.root.updateMatrixWorld(true);
      const world: THREE.Matrix4[] = [];
      const visible: boolean[] = [];
      model.root.traverse((o) => (world.push(o.matrixWorld.clone()), visible.push(o.visible)));
      posed.push({ world, visible });
    }
  }
  const moved = new Set<number>();
  const relative = new THREE.Matrix4();
  const resting = new THREE.Matrix4();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  // Parents come first in traversal order, so what carries each thing is settled before it is measured.
  rest.forEach((o, i) => {
    if (i === 0 || !corners[i].length) return;
    let carrier = index.get(o.parent!)!;
    while (carrier > 0 && !moved.has(carrier)) carrier = index.get(rest[carrier].parent!)!;
    resting.copy(rest[carrier].matrixWorld).invert().multiply(o.matrixWorld);
    const swings = posed.some(({ world, visible }) => {
      if (visible[i] !== o.visible) return true;
      relative.copy(world[carrier]).invert().multiply(world[i]);
      return corners[i].some((c) => a.copy(c).applyMatrix4(relative).distanceTo(b.copy(c).applyMatrix4(resting)) >= FAR_SHADOW);
    });
    if (swings) moved.add(i);
  });
  const loose = new Set([...moved].filter((i) => corners[i][0].distanceTo(corners[i][7]) / 2 < SMALL_SHADOW));
  return { moved: new Set([...moved].filter((i) => !loose.has(i))), loose };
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

/** The meshes' shapes in one geometry, positions only, placed where they sit relative to their node. */
function bake(meshes: THREE.Mesh[], toNode: THREE.Matrix4): THREE.BufferGeometry {
  const matrix = new THREE.Matrix4();
  const arrays = meshes.map((m) => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    return g.applyMatrix4(matrix.multiplyMatrices(toNode, m.matrixWorld)).getAttribute('position').array as Float32Array;
  });
  const positions = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
  arrays.reduce((offset, a) => (positions.set(a, offset), offset + a.length), 0);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3));
}
