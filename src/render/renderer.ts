import * as THREE from 'three';
import { CONFIG } from '../sim/config';
import type { Game } from '../sim/game';
import { Room, Tile, type Unit, type UnitKind } from '../sim/types';

const WALL_HEIGHT = 1.4;
export const MARK_HEX = 0x3ec5ff;
const MARK_COLOR = new THREE.Color(MARK_HEX);
const UNEXPLORED_COLOR = 0x0e0c12;

const TILE_COLORS: Record<Tile, number> = {
  [Tile.Bedrock]: 0x16141c,
  [Tile.Rock]: 0x5b4636,
  [Tile.Gold]: 0xc89a1e,
  [Tile.Floor]: 0x3a332d,
  [Tile.Claimed]: 0x522828,
  [Tile.Heart]: 0x522828,
  [Tile.Portal]: 0x3c2350,
  [Tile.HeroGate]: 0x2b4a63,
};

export const ROOM_COLORS: Record<Room, number> = {
  [Room.None]: 0x522828,
  [Room.Treasury]: 0x7a5e14,
  [Room.Lair]: 0x4a3060,
  [Room.Hatchery]: 0x3f5a22,
  [Room.Training]: 0x23465e,
};

interface UnitLook {
  color: number;
  geometry: THREE.BufferGeometry;
  height: number;
}

const UNIT_LOOKS: Record<UnitKind, UnitLook> = {
  digling: { color: 0xd9822b, geometry: new THREE.ConeGeometry(0.22, 0.55, 8), height: 0.55 },
  gnasher: { color: 0x6f8f2a, geometry: new THREE.CapsuleGeometry(0.28, 0.35, 4, 10), height: 0.91 },
  shade: { color: 0x8a5cc8, geometry: new THREE.CapsuleGeometry(0.18, 0.55, 4, 10), height: 0.91 },
  squire: { color: 0xc4ccd6, geometry: new THREE.CylinderGeometry(0.22, 0.26, 0.75, 10), height: 0.75 },
  paladin: { color: 0xf2e3a0, geometry: new THREE.CylinderGeometry(0.28, 0.32, 0.95, 10), height: 0.95 },
};

const EYE_GEOMETRY = new THREE.SphereGeometry(0.05, 6, 6);
const BAR_GEOMETRY = new THREE.PlaneGeometry(0.6, 0.07);
const GOLD_GEOMETRY = new THREE.SphereGeometry(0.12, 8, 8);
const KEEPER_EYES = new THREE.MeshBasicMaterial({ color: 0xff5533 });
const HERO_EYES = new THREE.MeshBasicMaterial({ color: 0x66ccff });
const BAR_BG = new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: false });
const GOLD_MATERIAL = new THREE.MeshStandardMaterial({ color: 0xffcc33, emissive: 0x664400, metalness: 0.6, roughness: 0.3 });

interface UnitView {
  group: THREE.Group;
  body: THREE.Mesh;
  bar: THREE.Group;
  fill: THREE.Mesh;
  gold: THREE.Mesh;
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
  private readonly raycaster = new THREE.Raycaster();
  private readonly target = new THREE.Vector3();
  private zoom = 1;
  private elapsed = 0;
  private game!: Game;
  private world = new THREE.Group();
  private walls!: THREE.InstancedMesh;
  private floors!: THREE.InstancedMesh;
  private marks!: THREE.InstancedMesh;
  private props = new Map<Room, THREE.InstancedMesh>();
  private wallTiles: number[] = [];
  private floorTiles: number[] = [];
  private tilesKey = '';
  private readonly unitGroup = new THREE.Group();
  private readonly unitViews = new Map<number, UnitView>();
  private heart!: THREE.Mesh;
  private heartLight!: THREE.PointLight;
  private portal: THREE.Mesh | null = null;
  private portalLight: THREE.PointLight | null = null;
  private gate: THREE.Group | null = null;
  private readonly torch = new THREE.PointLight(0xffb066, 18, 9, 1.6);
  private readonly cursor: THREE.LineSegments;
  private readonly selection: THREE.Mesh;

  constructor(private readonly container: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x050308);
    this.scene.fog = new THREE.Fog(0x050308, 18, 42);
    this.scene.add(new THREE.HemisphereLight(0x9a8fb8, 0x2a1810, 0.9));
    const moon = new THREE.DirectionalLight(0xc8c0ff, 0.6);
    moon.position.set(-10, 20, 5);
    this.scene.add(moon, this.torch, this.unitGroup);

    this.cursor = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1, 1.02)),
      new THREE.LineBasicMaterial({ color: 0xffe9a8 }),
    );
    this.selection = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.25, depthWrite: false }),
    );
    this.selection.visible = false;
    this.scene.add(this.cursor, this.selection);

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
    for (const view of this.unitViews.values()) this.disposeView(view);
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
    const hit = this.raycaster.intersectObjects([this.walls, this.floors], false)[0];
    let tile = -1;
    if (hit?.instanceId !== undefined) tile = hit.object === this.walls ? this.wallTiles[hit.instanceId] : this.floorTiles[hit.instanceId];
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

  render(dt: number, hover: Pick): void {
    this.elapsed += dt;
    const key = `${this.game.grid.version}/${this.game.visionVersion}`;
    if (this.tilesKey !== key) {
      this.tilesKey = key;
      this.updateTiles();
    }
    (this.marks.material as THREE.MeshBasicMaterial).opacity = 0.3 + Math.sin(this.elapsed * 5) * 0.15;
    this.updateUnits();
    this.updateLandmarks();
    this.updateCursor(hover);

    const offset = new THREE.Vector3(0, 15, 10).multiplyScalar(this.zoom);
    this.camera.position.copy(this.target).add(offset);
    this.camera.lookAt(this.target);
    this.renderer.render(this.scene, this.camera);
  }

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private buildTileMeshes(): void {
    const n = this.game.grid.size;
    this.walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.9 }), n);
    const floorGeometry = new THREE.BoxGeometry(1, 0.1, 1).translate(0, -0.05, 0);
    this.floors = new THREE.InstancedMesh(floorGeometry, new THREE.MeshStandardMaterial({ roughness: 0.8 }), n);
    const white = new THREE.Color(0xffffff);
    for (let i = 0; i < n; i++) {
      this.walls.setColorAt(i, white);
      this.floors.setColorAt(i, white);
    }
    this.marks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.06, 1, 1.06),
      new THREE.MeshBasicMaterial({ color: MARK_HEX, transparent: true, opacity: 0.35, depthWrite: false }),
      n,
    );
    this.marks.count = 0;
    this.world.add(this.walls, this.floors, this.marks);

    const propSpecs: [Room, THREE.BufferGeometry, number][] = [
      [Room.Treasury, new THREE.ConeGeometry(0.25, 0.3, 6).translate(0, 0.15, 0), 0xffc533],
      [Room.Lair, new THREE.BoxGeometry(0.55, 0.12, 0.75).translate(0, 0.06, 0), 0x7a5a9a],
      [Room.Hatchery, new THREE.SphereGeometry(0.12, 8, 6).translate(0.15, 0.12, 0.1), 0xece0b8],
      [Room.Training, new THREE.CylinderGeometry(0.07, 0.07, 0.7, 6).translate(0, 0.35, 0), 0x9a7a55],
    ];
    this.props.clear();
    for (const [room, geometry, color] of propSpecs) {
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.6 }), n);
      mesh.count = 0;
      this.props.set(room, mesh);
      this.world.add(mesh);
    }
  }

  private updateTiles(): void {
    const g = this.game.grid;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const propCounts = new Map<Room, number>();
    let w = 0;
    let f = 0;
    let marks = 0;
    for (let i = 0; i < g.size; i++) {
      const t = g.tiles[i] as Tile;
      const x = g.x(i);
      const y = g.y(i);
      const jitter = hash(i);
      const explored = this.game.revealed[i] === 1;
      if (!explored || t === Tile.Rock || t === Tile.Gold || t === Tile.Bedrock) {
        const h = WALL_HEIGHT + (explored && t === Tile.Bedrock ? 0.3 : 0) + jitter * 0.15;
        m.makeScale(1, h, 1).setPosition(x, h / 2, y);
        c.setHex(explored ? TILE_COLORS[t] : UNEXPLORED_COLOR).multiplyScalar(0.8 + jitter * 0.35);
        if (explored && g.marked[i]) {
          c.lerp(MARK_COLOR, 0.35);
          m.makeScale(1, h + 0.06, 1).setPosition(x, (h + 0.06) / 2, y);
          this.marks.setMatrixAt(marks++, m);
          m.makeScale(1, h, 1).setPosition(x, h / 2, y);
        }
        this.walls.setMatrixAt(w, m);
        this.walls.setColorAt(w, c);
        this.wallTiles[w++] = i;
      } else {
        const room = g.rooms[i] as Room;
        m.makeTranslation(x, 0, y);
        c.setHex(room !== Room.None ? ROOM_COLORS[room] : TILE_COLORS[t]).multiplyScalar((x + y) % 2 ? 1 : 0.85);
        this.floors.setMatrixAt(f, m);
        this.floors.setColorAt(f, c);
        this.floorTiles[f++] = i;
        const props = this.props.get(room);
        if (props) {
          const k = propCounts.get(room) ?? 0;
          m.makeRotationY(jitter * Math.PI * 2).setPosition(x, 0, y);
          props.setMatrixAt(k, m);
          propCounts.set(room, k + 1);
        }
      }
    }
    this.walls.count = w;
    this.floors.count = f;
    this.marks.count = marks;
    this.marks.instanceMatrix.needsUpdate = true;
    for (const mesh of [this.walls, this.floors]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    for (const [room, mesh] of this.props) {
      mesh.count = propCounts.get(room) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private buildLandmarks(): void {
    const g = this.game.grid;
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.35, 12), new THREE.MeshStandardMaterial({ color: 0x2a2228 }));
    pedestal.position.set(g.x(this.game.heartIdx), 0.175, g.y(this.game.heartIdx));
    this.heart = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 24, 16),
      new THREE.MeshStandardMaterial({ color: 0x991122, emissive: 0xff2233, emissiveIntensity: 0.8 }),
    );
    this.heart.position.set(pedestal.position.x, 0.85, pedestal.position.z);
    this.heartLight = new THREE.PointLight(0xff3344, 6, 7, 1.6);
    this.heartLight.position.set(pedestal.position.x, 1.4, pedestal.position.z);
    this.world.add(pedestal, this.heart, this.heartLight);

    this.portal = null;
    this.portalLight = null;
    this.gate = null;
    if (this.game.portalIdx >= 0) {
      this.portal = new THREE.Mesh(
        new THREE.TorusGeometry(0.38, 0.08, 10, 32),
        new THREE.MeshStandardMaterial({ color: 0x8a4fd8, emissive: 0x9a5cff, emissiveIntensity: 0.2 }),
      );
      this.portal.position.set(g.x(this.game.portalIdx), 0.6, g.y(this.game.portalIdx));
      this.portalLight = new THREE.PointLight(0xa070ff, 0, 6, 1.6);
      this.portalLight.position.set(this.portal.position.x, 1.2, this.portal.position.z);
      this.world.add(this.portal, this.portalLight);
    }
    if (this.game.gateIdx >= 0) {
      const gate = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.07, 10, 32),
        new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x66bbff, emissiveIntensity: 0.9 }),
      );
      gate.position.y = 0.6;
      const light = new THREE.PointLight(0x88ccff, 4, 6, 1.6);
      light.position.y = 1.2;
      this.gate = new THREE.Group();
      this.gate.position.set(g.x(this.game.gateIdx), 0, g.y(this.game.gateIdx));
      this.gate.add(gate, light);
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
    if (this.gate) this.gate.visible = this.game.revealed[this.game.gateIdx] === 1;
    if (this.portal && this.portalLight) {
      const active = this.game.isPortalActive();
      this.portal.rotation.y += active ? 0.03 : 0.004;
      (this.portal.material as THREE.MeshStandardMaterial).emissiveIntensity = active ? 1.4 : 0.2;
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

  private updateUnits(): void {
    const seen = new Set<number>();
    for (const u of this.game.units) {
      seen.add(u.id);
      let view = this.unitViews.get(u.id);
      if (!view) {
        view = this.createView(u);
        this.unitViews.set(u.id, view);
        this.unitGroup.add(view.group);
      }
      const dx = u.x - view.lastX;
      const dy = u.y - view.lastY;
      const moving = dx * dx + dy * dy > 1e-6;
      if (moving) view.group.rotation.y = Math.atan2(dx, dy);
      view.lastX = u.x;
      view.lastY = u.y;
      view.group.visible = this.isVisible(u);
      const ox = (((u.id * 37) % 7) - 3) * 0.05;
      const oz = (((u.id * 53) % 7) - 3) * 0.05;
      const bob = moving ? Math.abs(Math.sin(this.elapsed * 12 + u.id)) * 0.08 : 0;
      view.group.position.set(u.x + ox, bob, u.y + oz);

      const look = UNIT_LOOKS[u.kind];
      view.body.rotation.x = u.activity === 'sleep' ? Math.PI / 2 : 0;
      view.body.position.y = u.activity === 'sleep' ? 0.2 : look.height / 2;
      const squash = u.slapTimer > CONFIG.slapDuration - 0.3;
      view.body.scale.set(squash ? 1.3 : 1, squash ? 0.65 : 1, squash ? 1.3 : 1);
      view.gold.visible = u.carrying > 0;

      const ratio = Math.max(0, u.hp / u.maxHp);
      view.bar.visible = ratio < 1;
      view.fill.scale.x = Math.max(0.001, ratio);
      view.fill.position.x = -(1 - ratio) * 0.3;
      view.bar.quaternion.copy(view.group.quaternion).invert().multiply(this.camera.quaternion);
    }
    for (const [id, view] of this.unitViews) {
      if (seen.has(id)) continue;
      this.disposeView(view);
      this.unitViews.delete(id);
    }
  }

  private createView(u: Unit): UnitView {
    const look = UNIT_LOOKS[u.kind];
    const group = new THREE.Group();
    group.userData.unitId = u.id;
    const body = new THREE.Mesh(
      look.geometry,
      new THREE.MeshStandardMaterial({ color: look.color, emissive: look.color, emissiveIntensity: 0.15, roughness: 0.6 }),
    );
    body.position.y = look.height / 2;
    const eyes = u.faction === 'hero' ? HERO_EYES : KEEPER_EYES;
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(EYE_GEOMETRY, eyes);
      eye.position.set(side * 0.08, look.height * 0.25, 0.2);
      body.add(eye);
    }
    const bar = new THREE.Group();
    bar.position.y = look.height + 0.3;
    const bg = new THREE.Mesh(BAR_GEOMETRY, BAR_BG);
    const fill = new THREE.Mesh(
      BAR_GEOMETRY,
      new THREE.MeshBasicMaterial({ color: u.faction === 'hero' ? 0x66bbff : 0x55dd55, depthTest: false }),
    );
    fill.position.z = 0.001;
    bg.renderOrder = 10;
    fill.renderOrder = 11;
    bar.add(bg, fill);
    const gold = new THREE.Mesh(GOLD_GEOMETRY, GOLD_MATERIAL);
    gold.position.y = look.height + 0.15;
    group.add(body, bar, gold);
    return { group, body, bar, fill, gold, lastX: u.x, lastY: u.y };
  }

  private disposeView(view: UnitView): void {
    this.unitGroup.remove(view.group);
    (view.body.material as THREE.Material).dispose();
    (view.fill.material as THREE.Material).dispose();
  }
}
