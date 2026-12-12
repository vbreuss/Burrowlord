import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CONFIG } from '../sim/config';
import type { Game } from '../sim/game';
import { Room, Tile, type Unit } from '../sim/types';
import { buildUnitModel } from './models';
import { createTextures, type Textures } from './textures';

const WALL_HEIGHT = 1.4;
export const MARK_HEX = 0x3ec5ff;
const MARK_COLOR = new THREE.Color(MARK_HEX);
const UNEXPLORED_COLOR = 0x0e0c12;
const DUST_COUNT = 260;
const DUST_RANGE = 15;

const TILE_COLORS: Record<Tile, number> = {
  [Tile.Bedrock]: 0x1c1a24,
  [Tile.Rock]: 0x7a5d46,
  [Tile.Gold]: 0xffffff,
  [Tile.Floor]: 0x4a4038,
  [Tile.Claimed]: 0x6a3030,
  [Tile.Heart]: 0x6a3030,
  [Tile.Portal]: 0x4c2d66,
  [Tile.HeroGate]: 0x35597a,
};

export const ROOM_COLORS: Record<Room, number> = {
  [Room.None]: 0x6a3030,
  [Room.Treasury]: 0x9a7818,
  [Room.Lair]: 0x5e3c7a,
  [Room.Hatchery]: 0x4f7028,
  [Room.Training]: 0x2c5878,
};

const BAR_GEOMETRY = new THREE.PlaneGeometry(0.6, 0.07);
const BAR_BG = new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: false });
const BAR_KEEPER = new THREE.MeshBasicMaterial({ color: 0x55dd55, depthTest: false });
const BAR_HERO = new THREE.MeshBasicMaterial({ color: 0x66bbff, depthTest: false });
const RING_GEOMETRY = new THREE.RingGeometry(0.34, 0.42, 28).rotateX(-Math.PI / 2);
const RING_MATERIAL = new THREE.MeshBasicMaterial({ color: 0x66ff88, transparent: true, opacity: 0.85, depthWrite: false });
const CARRIED_GOLD = new THREE.Mesh(
  new THREE.SphereGeometry(0.12, 10, 8),
  new THREE.MeshStandardMaterial({ color: 0xffcc33, emissive: 0xaa7700, metalness: 0.6, roughness: 0.3 }),
);

interface UnitView {
  group: THREE.Group;
  body: THREE.Group;
  bar: THREE.Group;
  fill: THREE.Mesh;
  gold: THREE.Mesh;
  ring: THREE.Mesh;
  lastX: number;
  lastY: number;
}

export interface Pick {
  tile: number;
  unit: Unit | null;
  point: THREE.Vector3 | null;
}

function hash(i: number): number {
  let h = Math.imul(i + 1, 374761393);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class GameRenderer {
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly scene = new THREE.Scene();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly textures: Textures = createTextures();
  private readonly raycaster = new THREE.Raycaster();
  private readonly target = new THREE.Vector3();
  private zoom = 1;
  private elapsed = 0;
  private game!: Game;
  private world = new THREE.Group();
  private walls!: THREE.InstancedMesh;
  private goldWalls!: THREE.InstancedMesh;
  private floors!: THREE.InstancedMesh;
  private marks!: THREE.InstancedMesh;
  private readonly instanceTiles = new Map<THREE.Object3D, number[]>();
  private props = new Map<Room, THREE.InstancedMesh>();
  private tilesKey = '';
  private readonly unitGroup = new THREE.Group();
  private readonly unitViews = new Map<number, UnitView>();
  private heart!: THREE.Mesh;
  private heartRings: THREE.Mesh[] = [];
  private heartLight!: THREE.PointLight;
  private portal: THREE.Mesh | null = null;
  private portalLight: THREE.PointLight | null = null;
  private gate: THREE.Group | null = null;
  private bannerModel!: THREE.Group;
  private bannerFlag!: THREE.Mesh;
  private readonly torch = new THREE.PointLight(0xffa860, 22, 10, 1.6);
  private readonly cursor: THREE.LineSegments;
  private readonly selection: THREE.Mesh;
  private readonly dust: THREE.Points;
  private readonly dustDrift = new Float32Array(DUST_COUNT * 3);

  constructor(private readonly container: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x040207);
    this.scene.fog = new THREE.Fog(0x040207, 18, 42);
    this.scene.add(new THREE.HemisphereLight(0x8a80b0, 0x2a1810, 0.8));
    const moon = new THREE.DirectionalLight(0xb8b0ff, 0.5);
    moon.position.set(-10, 20, 5);
    this.torch.castShadow = true;
    this.torch.shadow.mapSize.set(1024, 1024);
    this.torch.shadow.bias = -0.003;
    this.torch.shadow.camera.near = 0.2;
    this.torch.shadow.camera.far = 12;
    this.scene.add(moon, this.torch, this.unitGroup);

    this.cursor = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1, 1.02)),
      new THREE.LineBasicMaterial({ color: 0xffe9a8 }),
    );
    this.selection = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: MARK_HEX, transparent: true, opacity: 0.25, depthWrite: false }),
    );
    this.selection.visible = false;
    this.dust = this.createDust();
    this.scene.add(this.cursor, this.selection, this.dust);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.65, 0.5, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  setGame(game: Game): void {
    this.game = game;
    this.scene.remove(this.world);
    this.world = new THREE.Group();
    this.scene.add(this.world);
    for (const view of this.unitViews.values()) this.unitGroup.remove(view.group);
    this.unitViews.clear();
    this.buildTileMeshes();
    this.buildLandmarks();
    this.tilesKey = '';
    this.target.set(game.grid.x(game.heartIdx), 0, game.grid.y(game.heartIdx));
  }

  pan(dx: number, dz: number): void {
    const g = this.game.grid;
    this.target.x = Math.min(g.width, Math.max(0, this.target.x + dx * this.zoom));
    this.target.z = Math.min(g.height, Math.max(0, this.target.z + dz * this.zoom));
  }

  zoomBy(factor: number): void {
    this.zoom = Math.min(2.2, Math.max(0.45, this.zoom * factor));
  }

  pick(clientX: number, clientY: number): Pick {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    let unit: Unit | null = null;
    for (const hit of this.raycaster.intersectObjects(this.unitGroup.children, true)) {
      let o: THREE.Object3D | null = hit.object;
      while (o && o.userData.unitId === undefined) o = o.parent;
      const found = o && this.game.units.find((u) => u.id === o!.userData.unitId && this.isVisible(u));
      if (found) {
        unit = found;
        break;
      }
    }
    const hit = this.raycaster.intersectObjects([this.walls, this.goldWalls, this.floors], false)[0];
    const tile = hit?.instanceId !== undefined ? this.instanceTiles.get(hit.object)![hit.instanceId] : -1;
    return { tile, unit, point: hit?.point ?? null };
  }

  showSelection(rect: { x0: number; y0: number; x1: number; y1: number } | null, color: number): void {
    this.selection.visible = rect !== null;
    if (!rect) return;
    const w = Math.abs(rect.x1 - rect.x0) + 1;
    const d = Math.abs(rect.y1 - rect.y0) + 1;
    this.selection.scale.set(w + 0.04, WALL_HEIGHT + 0.1, d + 0.04);
    this.selection.position.set(Math.min(rect.x0, rect.x1) + (w - 1) / 2, WALL_HEIGHT / 2, Math.min(rect.y0, rect.y1) + (d - 1) / 2);
    (this.selection.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  render(dt: number, hover: Pick, selection: ReadonlySet<number>): void {
    this.elapsed += dt;
    const key = `${this.game.grid.version}/${this.game.visionVersion}`;
    if (this.tilesKey !== key) {
      this.tilesKey = key;
      this.updateTiles();
    }
    (this.marks.material as THREE.MeshBasicMaterial).opacity = 0.3 + Math.sin(this.elapsed * 5) * 0.15;
    this.updateUnits(selection);
    this.updateLandmarks();
    this.updateCursor(hover);
    this.updateDust(dt);

    const offset = new THREE.Vector3(0, 15, 10).multiplyScalar(this.zoom);
    this.camera.position.copy(this.target).add(offset);
    this.camera.lookAt(this.target);
    this.composer.render(dt);
  }

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private buildTileMeshes(): void {
    const n = this.game.grid.size;
    const t = this.textures;
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.walls = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ map: t.rock, bumpMap: t.rock, bumpScale: 2, roughness: 0.95 }), n);
    this.goldWalls = new THREE.InstancedMesh(
      box,
      new THREE.MeshStandardMaterial({
        map: t.gold,
        bumpMap: t.gold,
        bumpScale: 2,
        emissive: 0xffffff,
        emissiveMap: t.goldGlow,
        emissiveIntensity: 0.9,
        metalness: 0.35,
        roughness: 0.55,
      }),
      n,
    );
    const floorGeometry = new THREE.BoxGeometry(1, 0.1, 1).translate(0, -0.05, 0);
    this.floors = new THREE.InstancedMesh(floorGeometry, new THREE.MeshStandardMaterial({ map: t.floor, bumpMap: t.floor, bumpScale: 1.5, roughness: 0.85 }), n);
    const white = new THREE.Color(0xffffff);
    for (const mesh of [this.walls, this.goldWalls, this.floors]) {
      for (let i = 0; i < n; i++) mesh.setColorAt(i, white);
      mesh.receiveShadow = true;
      mesh.castShadow = mesh !== this.floors;
      this.instanceTiles.set(mesh, []);
    }
    this.marks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.06, 1, 1.06),
      new THREE.MeshBasicMaterial({ color: MARK_HEX, transparent: true, opacity: 0.35, depthWrite: false }),
      n,
    );
    this.marks.count = 0;
    this.world.add(this.walls, this.goldWalls, this.floors, this.marks);

    const propSpecs: [Room, THREE.BufferGeometry, THREE.MeshStandardMaterialParameters][] = [
      [Room.Treasury, new THREE.ConeGeometry(0.25, 0.3, 7).translate(0, 0.15, 0), { color: 0xffc533, emissive: 0x996600, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3 }],
      [Room.Lair, new THREE.BoxGeometry(0.55, 0.12, 0.75).translate(0, 0.06, 0), { color: 0x8a6aaa }],
      [Room.Hatchery, new THREE.SphereGeometry(0.12, 10, 8).translate(0.15, 0.12, 0.1), { color: 0xece0b8 }],
      [Room.Training, new THREE.CylinderGeometry(0.07, 0.07, 0.7, 8).translate(0, 0.35, 0), { color: 0x9a7a55 }],
    ];
    this.props.clear();
    for (const [room, geometry, params] of propSpecs) {
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.6, ...params }), n);
      mesh.count = 0;
      mesh.castShadow = true;
      this.props.set(room, mesh);
      this.world.add(mesh);
    }
  }

  private updateTiles(): void {
    const g = this.game.grid;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const propCounts = new Map<Room, number>();
    const counts = new Map<THREE.InstancedMesh, number>([[this.walls, 0], [this.goldWalls, 0], [this.floors, 0]]);
    const place = (mesh: THREE.InstancedMesh, i: number) => {
      const k = counts.get(mesh)!;
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, c);
      this.instanceTiles.get(mesh)![k] = i;
      counts.set(mesh, k + 1);
    };
    let marks = 0;
    for (let i = 0; i < g.size; i++) {
      const t = g.tiles[i] as Tile;
      const x = g.x(i);
      const y = g.y(i);
      const jitter = hash(i);
      const explored = this.game.revealed[i] === 1;
      if (!explored || t === Tile.Rock || t === Tile.Gold || t === Tile.Bedrock) {
        const h = WALL_HEIGHT + (explored && t === Tile.Bedrock ? 0.3 : 0) + jitter * 0.15;
        if (g.marked[i]) {
          m.makeScale(1, h + 0.06, 1).setPosition(x, (h + 0.06) / 2, y);
          this.marks.setMatrixAt(marks++, m);
        }
        m.makeRotationY(Math.floor(jitter * 4) * (Math.PI / 2)).scale(new THREE.Vector3(1, h, 1)).setPosition(x, h / 2, y);
        c.setHex(explored ? TILE_COLORS[t] : UNEXPLORED_COLOR).multiplyScalar(0.85 + jitter * 0.3);
        if (g.marked[i]) c.lerp(MARK_COLOR, 0.35);
        place(explored && t === Tile.Gold ? this.goldWalls : this.walls, i);
      } else {
        const room = g.rooms[i] as Room;
        m.makeRotationY(Math.floor(jitter * 4) * (Math.PI / 2)).setPosition(x, 0, y);
        c.setHex(room !== Room.None ? ROOM_COLORS[room] : TILE_COLORS[t]).multiplyScalar(0.9 + jitter * 0.2);
        place(this.floors, i);
        const props = this.props.get(room);
        if (props) {
          const k = propCounts.get(room) ?? 0;
          m.makeRotationY(jitter * Math.PI * 2).setPosition(x, 0, y);
          props.setMatrixAt(k, m);
          propCounts.set(room, k + 1);
        }
      }
    }
    for (const [mesh, count] of counts) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    this.marks.count = marks;
    this.marks.instanceMatrix.needsUpdate = true;
    for (const [room, mesh] of this.props) {
      mesh.count = propCounts.get(room) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private buildLandmarks(): void {
    const g = this.game.grid;
    const hx = g.x(this.game.heartIdx);
    const hz = g.y(this.game.heartIdx);
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.55, 0.35, 16),
      new THREE.MeshStandardMaterial({ map: this.textures.rock, color: 0x3a3038, roughness: 0.9 }),
    );
    pedestal.position.set(hx, 0.175, hz);
    pedestal.castShadow = pedestal.receiveShadow = true;
    this.heart = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 32, 24),
      new THREE.MeshStandardMaterial({ color: 0x991122, emissive: 0xff2233, emissiveIntensity: 1.2, roughness: 0.3 }),
    );
    this.heart.position.set(hx, 0.88, hz);
    const ringMaterial = new THREE.MeshStandardMaterial({ color: 0x552222, emissive: 0xff4422, emissiveIntensity: 0.6, metalness: 0.8, roughness: 0.3 });
    this.heartRings = [0.58, 0.68].map((r) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 8, 48), ringMaterial);
      ring.position.copy(this.heart.position);
      return ring;
    });
    this.heartLight = new THREE.PointLight(0xff3344, 6, 7, 1.6);
    this.heartLight.position.set(hx, 1.5, hz);
    this.world.add(pedestal, this.heart, this.heartLight, ...this.heartRings);

    this.bannerModel = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.7, 8), new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.8 }));
    pole.position.y = 0.85;
    pole.castShadow = true;
    this.bannerFlag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.6, 0.42).translate(0.3, 0, 0),
      new THREE.MeshStandardMaterial({ color: 0x8a0a12, emissive: 0x550008, emissiveIntensity: 0.8, side: THREE.DoubleSide }),
    );
    this.bannerFlag.position.set(0.03, 1.45, 0);
    this.bannerFlag.castShadow = true;
    const bannerLight = new THREE.PointLight(0xff3322, 4, 5, 1.6);
    bannerLight.position.y = 1.6;
    this.bannerModel.add(pole, this.bannerFlag, bannerLight);
    this.bannerModel.visible = false;
    this.world.add(this.bannerModel);

    this.portal = null;
    this.portalLight = null;
    this.gate = null;
    if (this.game.portalIdx >= 0) {
      this.portal = new THREE.Mesh(
        new THREE.TorusGeometry(0.38, 0.08, 12, 40),
        new THREE.MeshStandardMaterial({ color: 0x8a4fd8, emissive: 0x9a5cff, emissiveIntensity: 0.2 }),
      );
      this.portal.position.set(g.x(this.game.portalIdx), 0.6, g.y(this.game.portalIdx));
      this.portalLight = new THREE.PointLight(0xa070ff, 0, 6, 1.6);
      this.portalLight.position.set(this.portal.position.x, 1.2, this.portal.position.z);
      this.world.add(this.portal, this.portalLight);
    }
    if (this.game.gateIdx >= 0) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.07, 12, 40),
        new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x66bbff, emissiveIntensity: 1.2 }),
      );
      ring.position.y = 0.6;
      const light = new THREE.PointLight(0x88ccff, 4, 6, 1.6);
      light.position.y = 1.2;
      this.gate = new THREE.Group();
      this.gate.position.set(g.x(this.game.gateIdx), 0, g.y(this.game.gateIdx));
      this.gate.add(ring, light);
      this.world.add(this.gate);
    }
  }

  private isVisible(u: Unit): boolean {
    return this.game.revealed[this.game.tileOf(u)] === 1;
  }

  private updateLandmarks(): void {
    const danger = 1 - this.game.heartHp / CONFIG.heartHp;
    const pulse = 1 + Math.sin(this.elapsed * (2.5 + danger * 8)) * 0.07;
    this.heart.scale.setScalar(pulse);
    this.heartLight.intensity = 5 + pulse * 2;
    this.heartRings[0].rotation.set(this.elapsed * 0.7, this.elapsed * 0.4, 0);
    this.heartRings[1].rotation.set(-this.elapsed * 0.5, 0, this.elapsed * 0.6);
    this.torch.intensity = 22 + Math.sin(this.elapsed * 13) * 1.5 + Math.sin(this.elapsed * 7.3) * 1.2;
    const banner = this.game.banner;
    this.bannerModel.visible = banner >= 0;
    if (banner >= 0) {
      this.bannerModel.position.set(this.game.grid.x(banner), 0, this.game.grid.y(banner));
      this.bannerFlag.rotation.y = Math.sin(this.elapsed * 3) * 0.35;
    }
    if (this.gate) this.gate.visible = this.game.revealed[this.game.gateIdx] === 1;
    if (this.portal && this.portalLight) {
      const active = this.game.isPortalActive();
      this.portal.rotation.y += active ? 0.03 : 0.004;
      (this.portal.material as THREE.MeshStandardMaterial).emissiveIntensity = active ? 1.6 : 0.25;
      this.portalLight.intensity = active ? 6 : 0;
    }
  }

  private updateCursor(hover: Pick): void {
    const g = this.game.grid;
    this.cursor.visible = hover.tile >= 0 && !hover.unit;
    if (hover.tile >= 0) {
      const solid = !this.game.revealed[hover.tile] || (!g.isWalkable(hover.tile) && g.tiles[hover.tile] !== Tile.Heart);
      const h = solid ? WALL_HEIGHT + 0.2 : 0.05;
      this.cursor.scale.set(1, h, 1);
      this.cursor.position.set(g.x(hover.tile), h / 2, g.y(hover.tile));
    }
    if (hover.point) this.torch.position.set(hover.point.x, 2.6, hover.point.z);
  }

  private createDust(): THREE.Points {
    const positions = new Float32Array(DUST_COUNT * 3);
    for (let k = 0; k < DUST_COUNT; k++) {
      positions[k * 3] = (Math.random() * 2 - 1) * DUST_RANGE;
      positions[k * 3 + 1] = 0.2 + Math.random() * 2.6;
      positions[k * 3 + 2] = (Math.random() * 2 - 1) * DUST_RANGE;
      this.dustDrift[k * 3] = (Math.random() - 0.5) * 0.15;
      this.dustDrift[k * 3 + 1] = Math.random() * Math.PI * 2;
      this.dustDrift[k * 3 + 2] = (Math.random() - 0.5) * 0.15;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ color: 0xffc890, size: 0.05, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
  }

  private updateDust(dt: number): void {
    const pos = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    const wrap = (v: number, center: number) => (v - center > DUST_RANGE ? v - 2 * DUST_RANGE : v - center < -DUST_RANGE ? v + 2 * DUST_RANGE : v);
    for (let k = 0; k < DUST_COUNT; k++) {
      a[k * 3] = wrap(a[k * 3] + this.dustDrift[k * 3] * dt, this.target.x);
      a[k * 3 + 1] += Math.sin(this.elapsed * 0.6 + this.dustDrift[k * 3 + 1]) * 0.08 * dt;
      a[k * 3 + 2] = wrap(a[k * 3 + 2] + this.dustDrift[k * 3 + 2] * dt, this.target.z);
    }
    pos.needsUpdate = true;
  }

  private updateUnits(selection: ReadonlySet<number>): void {
    const seen = new Set<number>();
    for (const u of this.game.units) {
      seen.add(u.id);
      let view = this.unitViews.get(u.id);
      if (!view) {
        view = this.createView(u);
        this.unitViews.set(u.id, view);
        this.unitGroup.add(view.group);
      }
      view.group.visible = this.isVisible(u);
      const dx = u.x - view.lastX;
      const dy = u.y - view.lastY;
      const moving = dx * dx + dy * dy > 1e-6;
      if (moving) view.group.rotation.y = Math.atan2(dx, dy);
      view.lastX = u.x;
      view.lastY = u.y;
      const ox = (((u.id * 37) % 7) - 3) * 0.05;
      const oz = (((u.id * 53) % 7) - 3) * 0.05;
      const bob = moving ? Math.abs(Math.sin(this.elapsed * 12 + u.id)) * 0.08 : 0;
      const hover = u.kind === 'shade' ? 0.12 + Math.sin(this.elapsed * 2 + u.id) * 0.06 : 0;
      view.group.position.set(u.x + ox, bob + hover, u.y + oz);

      const asleep = u.activity === 'sleep';
      view.body.rotation.x = asleep ? Math.PI / 2 : 0;
      view.body.position.y = asleep ? 0.22 : 0;
      const squash = u.slapTimer > CONFIG.slapDuration - 0.3;
      view.body.scale.set(squash ? 1.3 : 1, squash ? 0.65 : 1, squash ? 1.3 : 1);
      view.gold.visible = u.carrying > 0;
      view.ring.visible = selection.has(u.id);
      view.ring.position.y = 0.03 - view.group.position.y;

      const ratio = Math.max(0, u.hp / u.maxHp);
      view.bar.visible = ratio < 1;
      view.fill.scale.x = Math.max(0.001, ratio);
      view.fill.position.x = -(1 - ratio) * 0.3;
      view.bar.quaternion.copy(view.group.quaternion).invert().multiply(this.camera.quaternion);
    }
    for (const [id, view] of this.unitViews) {
      if (seen.has(id)) continue;
      this.unitGroup.remove(view.group);
      this.unitViews.delete(id);
    }
  }

  private createView(u: Unit): UnitView {
    const model = buildUnitModel(u.kind);
    const group = new THREE.Group();
    group.userData.unitId = u.id;
    const body = new THREE.Group();
    body.add(model.root);
    const bar = new THREE.Group();
    bar.position.y = model.height + 0.25;
    const bg = new THREE.Mesh(BAR_GEOMETRY, BAR_BG);
    const fill = new THREE.Mesh(BAR_GEOMETRY, u.faction === 'hero' ? BAR_HERO : BAR_KEEPER);
    fill.position.z = 0.001;
    bg.renderOrder = 10;
    fill.renderOrder = 11;
    bar.add(bg, fill);
    const gold = CARRIED_GOLD.clone();
    gold.position.y = model.height + 0.08;
    const ring = new THREE.Mesh(RING_GEOMETRY, RING_MATERIAL);
    ring.position.y = 0.03;
    ring.raycast = () => {};
    group.add(body, bar, gold, ring);
    return { group, body, bar, fill, gold, ring, lastX: u.x, lastY: u.y };
  }
}
