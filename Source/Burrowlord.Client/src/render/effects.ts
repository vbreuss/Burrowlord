import * as THREE from 'three';
import { bannerSvg, type BannerState } from '../ui/banner';
import { iconUrl, type IconName } from '../ui/icons';
import { drawBadge, type BadgeKind } from './vfx';

const MAX_PARTICLES = 600;
const TEXT_LIFE = 1.4;
/** Seconds a number takes to swell and settle when it appears. */
const TEXT_POP = 0.2;
/** Rising numbers shown at once; past this the oldest is reused, so a big fight never allocates more. */
const MAX_TEXTS = 40;
/** World height of a rising number. */
const TEXT_HEIGHT = 0.4;
/** Impact flashes alive at once, in a ring buffer: a new one replaces the oldest. */
const MAX_IMPACTS = 64;
const FLASH_LIFE = 0.12;
const HALO_LIFE = 0.3;
/** A soft round dot looks smaller than a solid cube of the same size, so glowing particles are drawn larger. */
const GLOW_SCALE = 2.4;
const RING_SEGMENTS = 28;
const PULSE_LIFE = 0.6;
/** Pixels of the banner texture, in the proportions of the banner on its pole. */
export const BANNER_CANVAS = [54, 196];

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  gravity: number;
  glow: boolean;
  color: THREE.Color;
}

interface Impact {
  x: number;
  y: number;
  z: number;
  size: number;
  start: number;
  color: THREE.Color;
}

export interface BurstOptions {
  count: number;
  speed: number;
  /** Extra upward speed. */
  up: number;
  size: number;
  life: number;
  gravity: number;
  /** Soft, additive and glowing (sparks, embers, flame, magic) instead of a solid chip (dust, stone, mud). */
  glow?: boolean;
}

/** Short-lived eye candy: flying chips and dust, glowing sparks, impact flashes, rising numbers, progress rings and a thought bubble. */
export class Effects {
  readonly group = new THREE.Group();
  /** The camera's turn as of the last update, for anything else that draws camera-facing glows. */
  readonly facing = new THREE.Quaternion();
  private readonly mesh: THREE.InstancedMesh;
  private readonly glowMesh: THREE.InstancedMesh;
  private readonly flashMesh: THREE.InstancedMesh;
  private readonly haloMesh: THREE.InstancedMesh;
  private readonly impacts: Impact[] = Array.from({ length: MAX_IMPACTS }, () => ({ x: 0, y: 0, z: 0, size: 0, start: -Infinity, color: new THREE.Color() }));
  private nextImpact = 0;
  private time = 0;
  private readonly particles: Particle[] = [];
  /** Dead particles kept for reuse, so steady emitters like lava embers allocate nothing. */
  private readonly spare: Particle[] = [];
  private silence: THREE.SpriteMaterial | null = null;
  private readonly poison = new Map<number, THREE.SpriteMaterial>();
  private readonly acid = new Map<number, THREE.SpriteMaterial>();
  private readonly marks = new Map<BadgeKind, THREE.SpriteMaterial>();
  private readonly immune = new Map<IconName, THREE.SpriteMaterial>();
  private readonly banners = new Map<string, THREE.SpriteMaterial>();
  private readonly texts: { sprite: THREE.Sprite; age: number; width: number }[] = [];
  private nextText = 0;
  private readonly rings: { root: THREE.Group; fill: THREE.Mesh }[] = [];
  private ringsUsed = 0;
  private readonly pulses: { mesh: THREE.Mesh; age: number; radius: number; life: number }[] = [];
  private readonly pulseGeometry = new THREE.RingGeometry(0.88, 1, 48);
  private readonly bubble: THREE.Sprite;
  private readonly textures = new Map<string, THREE.CanvasTexture>();
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();

  /** `tile` is the world width of a tile, to turn tile positions into world positions. */
  constructor(private readonly tile: number) {
    this.mesh = instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), MAX_PARTICLES);
    this.glowMesh = instanced(BILLBOARD, additive(GLOW_TEXTURE), MAX_PARTICLES);
    this.flashMesh = instanced(BILLBOARD, additive(FLASH_TEXTURE), MAX_IMPACTS);
    this.haloMesh = instanced(BILLBOARD, additive(HALO_TEXTURE), MAX_IMPACTS);
    this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
    this.bubble.renderOrder = 10;
    this.bubble.scale.setScalar(0.55);
    this.bubble.visible = false;
    this.bubble.raycast = () => {};
    this.group.add(this.mesh, this.glowMesh, this.flashMesh, this.haloMesh, this.bubble);
  }

  clear(): void {
    this.particles.length = 0;
    for (const m of this.impacts) m.start = -Infinity;
    for (const t of this.texts) t.sprite.visible = false;
    for (const p of this.pulses) this.dropPulse(p.mesh);
    this.pulses.length = 0;
  }

  /** Share of the particle pool in use, 0..1. */
  get load(): number {
    return this.particles.length / MAX_PARTICLES;
  }

  burst(x: number, y: number, z: number, color: number, o: BurstOptions): void {
    for (let k = 0; k < o.count && this.particles.length < MAX_PARTICLES; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = o.speed * (0.4 + Math.random() * 0.6);
      const p = this.take();
      p.x = x * this.tile;
      p.y = y;
      p.z = z * this.tile;
      p.vx = Math.cos(a) * s;
      p.vy = o.up * (0.5 + Math.random() * 0.5);
      p.vz = Math.sin(a) * s;
      p.age = 0;
      p.life = o.life * (0.7 + Math.random() * 0.6);
      p.size = o.size * (0.6 + Math.random() * 0.8);
      p.gravity = o.gravity;
      p.glow = !!o.glow;
      p.color.setHex(color).multiplyScalar(0.8 + Math.random() * 0.4);
      this.particles.push(p);
    }
  }

  /** A hit landing at x/z: a star flash for a blink, then a soft halo opening out; `size` in world units. */
  impact(x: number, y: number, z: number, color: number, size = 0.35): void {
    const m = this.impacts[this.nextImpact++ % MAX_IMPACTS];
    m.x = x * this.tile;
    m.y = y;
    m.z = z * this.tile;
    m.size = size;
    m.start = this.time;
    m.color.setHex(color);
  }

  /** A cone tower's breath: flame or rot fanning out from x/z over `cone` degrees around `aim` (`Math.atan2(dx, dz)`), reaching about `range` tiles. */
  breath(x: number, z: number, aim: number, cone: number, range: number, color: number, core: number): void {
    const half = (cone / 2) * (Math.PI / 180);
    for (let k = 0; k < 24 && this.particles.length < MAX_PARTICLES; k++) {
      const a = aim + (Math.random() * 2 - 1) * half;
      const p = this.take();
      p.life = 0.35 + Math.random() * 0.2;
      const s = (range * this.tile * (0.5 + Math.random() * 0.5)) / p.life;
      p.x = x * this.tile;
      p.y = 0.9;
      p.z = z * this.tile;
      p.vx = Math.sin(a) * s;
      p.vy = -0.6 + Math.random() * 0.8;
      p.vz = Math.cos(a) * s;
      p.age = 0;
      p.size = 0.12 + Math.random() * 0.14;
      p.gravity = -1.5;
      p.glow = true;
      p.color.setHex(k % 3 === 0 ? core : color).multiplyScalar(0.8 + Math.random() * 0.4);
      this.particles.push(p);
    }
  }

  private take(): Particle {
    return this.spare.pop() ?? { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, size: 0, gravity: 0, glow: false, color: new THREE.Color() };
  }

  /** One material for every silenced unit's badge: a sealed mouth. */
  silenceMaterial(): THREE.SpriteMaterial {
    return (this.silence ??= new THREE.SpriteMaterial({
      map: this.texture('silence', () => drawBadge('hushed')),
      depthTest: false,
      transparent: true,
    }));
  }

  /** One material per struck-through status icon, shared by every hero immune to it. */
  immuneMaterial(icon: IconName): THREE.SpriteMaterial {
    let m = this.immune.get(icon);
    if (!m) {
      const key = `immune:${icon}`;
      m = new THREE.SpriteMaterial({ map: this.texture(key, () => drawCrossed(icon, () => (this.textures.get(key)!.needsUpdate = true))), depthTest: false, transparent: true });
      this.immune.set(icon, m);
    }
    return m;
  }

  /** One material per stack count, shared by every poisoned unit's marker. */
  poisonMaterial(stacks: number): THREE.SpriteMaterial {
    let m = this.poison.get(stacks);
    if (!m) {
      m = new THREE.SpriteMaterial({ map: this.texture(`poison:${stacks}`, () => drawBadge('poison', String(stacks))), depthTest: false, transparent: true });
      this.poison.set(stacks, m);
    }
    return m;
  }

  /** One material per amount of armour lost, shared by every acid-eaten unit's marker. */
  acidMaterial(lost: number): THREE.SpriteMaterial {
    let m = this.acid.get(lost);
    if (!m) {
      m = new THREE.SpriteMaterial({ map: this.texture(`acid:${lost}`, () => drawBadge('acid', `-${lost}`)), depthTest: false, transparent: true });
      this.acid.set(lost, m);
    }
    return m;
  }

  /** One material per status, shared by every grounded, blind, Marked or Feared unit's marker. */
  markMaterial(kind: Exclude<BadgeKind, 'poison' | 'acid' | 'hushed'>): THREE.SpriteMaterial {
    let m = this.marks.get(kind);
    if (!m) {
      m = new THREE.SpriteMaterial({ map: this.texture(`mark:${kind}`, () => drawBadge(kind)), depthTest: false, transparent: true });
      this.marks.set(kind, m);
    }
    return m;
  }

  /** An Ancient tower's awakening going off: a wide flat shockwave and a column of sparks. */
  awaken(x: number, z: number, color: number): void {
    this.burst(x, 0.3, z, color, { count: 48, speed: 6, up: 0.3, size: 0.12, life: 0.6, gravity: 0 });
    this.burst(x, 0.8, z, 0xffffff, { count: 20, speed: 0.6, up: 5, size: 0.1, life: 0.8, gravity: 2 });
  }

  /** A Quake Drum's pulse: a ring racing out over the floor to the edge of its reach, with dust kicked up; a Drumroll's double beat is golden and dustier. */
  pulse(x: number, z: number, radius: number, strong: boolean): void {
    this.ripple(x, z, radius, strong ? 0xffd060 : 0xd0a070);
    this.burst(x, 0.1, z, 0x8a7060, { count: strong ? 32 : 14, speed: 2.4, up: 1.5, size: 0.12, life: 0.5, gravity: 4 });
  }

  /** A ring racing out over the floor to `radius` tiles and fading over `life` seconds. */
  ripple(x: number, z: number, radius: number, color: number, life = PULSE_LIFE): void {
    const mesh = new THREE.Mesh(this.pulseGeometry, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x * this.tile, 0.08, z * this.tile);
    mesh.raycast = () => {};
    this.group.add(mesh);
    this.pulses.push({ mesh, age: 0, radius: radius * this.tile, life });
  }

  /** One material per look of the rank banner, shared by every tower showing it. */
  bannerMaterial(state: BannerState): THREE.SpriteMaterial {
    const key = `banner:${state.rank}:${state.fill}:${state.cap}`;
    let m = this.banners.get(key);
    if (!m) {
      m = new THREE.SpriteMaterial({ map: this.texture(key, () => drawBanner(state, () => (this.textures.get(key)!.needsUpdate = true))), transparent: true, depthWrite: false });
      this.banners.set(key, m);
    }
    return m;
  }

  floatText(text: string, color: string, x: number, y: number, z: number): void {
    if (this.texts.length < MAX_TEXTS) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
      sprite.renderOrder = 11;
      sprite.raycast = () => {};
      this.group.add(sprite);
      this.texts.push({ sprite, age: 0, width: 0 });
    }
    const t = this.texts[this.nextText++ % this.texts.length];
    const map = this.texture(`t:${text}:${color}`, () => drawText(text, color));
    const canvas = map.image as HTMLCanvasElement;
    (t.sprite.material as THREE.SpriteMaterial).map = map;
    t.width = (TEXT_HEIGHT * canvas.width) / canvas.height;
    t.sprite.position.set(x * this.tile, y, z * this.tile);
    t.sprite.visible = true;
    t.age = 0;
  }

  /** Call before drawing this frame's rings. */
  beginRings(): void {
    this.ringsUsed = 0;
  }

  ring(x: number, y: number, z: number, progress: number, color: number, camera: THREE.Camera): void {
    if (this.ringsUsed === this.rings.length) this.rings.push(this.createRing());
    const { root, fill } = this.rings[this.ringsUsed++];
    root.visible = true;
    root.position.set(x * this.tile, y, z * this.tile);
    root.quaternion.copy(camera.quaternion);
    fill.geometry.setDrawRange(0, 6 * Math.round(RING_SEGMENTS * Math.min(1, Math.max(0, progress))));
    (fill.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  endRings(): void {
    for (let k = this.ringsUsed; k < this.rings.length; k++) this.rings[k].root.visible = false;
  }

  showBubble(icon: IconName | null, x = 0, y = 0, z = 0): void {
    this.bubble.visible = icon !== null;
    if (!icon) return;
    const key = `b:${icon}`;
    (this.bubble.material as THREE.SpriteMaterial).map = this.texture(key, () => drawBubble(icon, () => (this.textures.get(key)!.needsUpdate = true)));
    this.bubble.position.set(x * this.tile, y, z * this.tile);
  }

  /** `camera` turns the glowing particles and flashes to face the view. */
  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    this.facing.copy(camera.quaternion);
    let n = 0;
    let g = 0;
    for (let k = this.particles.length - 1; k >= 0; k--) {
      const p = this.particles[k];
      p.age += dt;
      if (p.age >= p.life) {
        this.spare.push(p);
        this.particles[k] = this.particles[this.particles.length - 1];
        this.particles.pop();
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.02, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const s = p.size * (1 - p.age / p.life);
      if (p.glow) {
        this.matrix.compose(this.at.set(p.x, p.y, p.z), this.facing, this.size.setScalar(s * GLOW_SCALE));
        this.glowMesh.setMatrixAt(g, this.matrix);
        this.glowMesh.setColorAt(g++, p.color);
        continue;
      }
      this.matrix.makeScale(s, s, s).setPosition(p.x, p.y, p.z);
      this.mesh.setMatrixAt(n, this.matrix);
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    commit(this.mesh, n);
    commit(this.glowMesh, g);

    let f = 0;
    let h = 0;
    for (const m of this.impacts) {
      const age = this.time - m.start;
      if (age >= HALO_LIFE) continue;
      this.at.set(m.x, m.y, m.z);
      if (age < FLASH_LIFE) {
        const q = age / FLASH_LIFE;
        this.matrix.compose(this.at, this.facing, this.size.setScalar(m.size * (0.8 + q * 0.5)));
        this.flashMesh.setMatrixAt(f, this.matrix);
        this.flashMesh.setColorAt(f++, this.color.copy(m.color).multiplyScalar(2.4 * (1 - q)));
      }
      const q = age / HALO_LIFE;
      this.matrix.compose(this.at, this.facing, this.size.setScalar(m.size * (0.4 + 1.2 * (1 - (1 - q) * (1 - q)))));
      this.haloMesh.setMatrixAt(h, this.matrix);
      this.haloMesh.setColorAt(h++, this.color.copy(m.color).multiplyScalar(1.4 * (1 - q)));
    }
    commit(this.flashMesh, f);
    commit(this.haloMesh, h);

    for (const t of this.texts) {
      if (!t.sprite.visible) continue;
      t.age += dt;
      t.sprite.position.y += dt * 0.8;
      const pop = 1 + 0.35 * Math.sin(Math.min(1, t.age / TEXT_POP) * Math.PI);
      t.sprite.scale.set(t.width * pop, TEXT_HEIGHT * pop, 1);
      (t.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, 2 * (1 - t.age / TEXT_LIFE));
      if (t.age >= TEXT_LIFE) t.sprite.visible = false;
    }

    for (let k = this.pulses.length - 1; k >= 0; k--) {
      const p = this.pulses[k];
      p.age += dt;
      const t = Math.min(1, p.age / p.life);
      p.mesh.scale.setScalar(p.radius * (0.15 + 0.85 * (1 - (1 - t) ** 2)));
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - t);
      if (t >= 1) {
        this.dropPulse(p.mesh);
        this.pulses.splice(k, 1);
      }
    }
  }

  private dropPulse(mesh: THREE.Mesh): void {
    this.group.remove(mesh);
    (mesh.material as THREE.Material).dispose();
  }

  private createRing(): { root: THREE.Group; fill: THREE.Mesh } {
    const root = new THREE.Group();
    const back = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.2, RING_SEGMENTS), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthTest: false }));
    const geometry = new THREE.RingGeometry(0.14, 0.19, RING_SEGMENTS, 1, Math.PI / 2, -Math.PI * 2);
    const fill = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ depthTest: false, side: THREE.DoubleSide }));
    back.renderOrder = 9;
    fill.renderOrder = 10;
    back.raycast = fill.raycast = () => {};
    root.add(back, fill);
    this.group.add(root);
    return { root, fill };
  }

  private texture(key: string, draw: () => HTMLCanvasElement): THREE.CanvasTexture {
    let t = this.textures.get(key);
    if (!t) {
      t = new THREE.CanvasTexture(draw());
      t.colorSpace = THREE.SRGBColorSpace;
      this.textures.set(key, t);
    }
    return t;
  }
}

/** A white mask painted pixel by pixel from `alpha(u, v)` over -1..1, premultiplied so it can be added onto the scene. */
export function paintMask(size: number, alpha: (u: number, v: number) => number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = Math.round(255 * Math.max(0, Math.min(1, alpha(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1))));
      data.set([a, a, a, a], (y * size + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** A soft round dot, hot in the middle. */
export const GLOW_TEXTURE = paintMask(32, (u, v) => (1 - Math.hypot(u, v)) ** 2 * 1.3);
/** A four-pointed star with faint diagonals: the blink of a hit. */
const FLASH_TEXTURE = paintMask(64, (u, v) => {
  const r = Math.hypot(u, v);
  const a = Math.atan2(v, u);
  return Math.exp(-r * r * 30) + (Math.abs(Math.cos(2 * a)) ** 40 + 0.5 * Math.abs(Math.sin(2 * a)) ** 60) * (1 - r) ** 1.5;
});
/** A soft thin ring, opening out after a hit. */
export const HALO_TEXTURE = paintMask(64, (u, v) => (Math.hypot(u, v) < 1 ? Math.exp(-(((Math.hypot(u, v) - 0.78) / 0.1) ** 2)) : 0));
/** A unit quad facing +z, turned to the camera per instance. */
const BILLBOARD = new THREE.PlaneGeometry(1, 1);

/** Glows add light onto the scene: they never darken it and need no sorting. */
export function additive(map: THREE.Texture | null = null): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.setColorAt(0, new THREE.Color());
  return mesh;
}

function commit(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor!.needsUpdate = true;
}

const TEXT_FONT = "bold 38px 'Palatino Linotype', 'Book Antiqua', Georgia, serif";

/** Chunky serif with a dark outline and a light top, as wide as the text needs, so long words are never clipped. */
function drawText(text: string, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const measure = c.getContext('2d')!;
  measure.font = TEXT_FONT;
  c.width = Math.max(128, Math.ceil(measure.measureText(text).width + 24));
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.font = TEXT_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#1a0806';
  ctx.strokeText(text, c.width / 2, 34);
  const fill = ctx.createLinearGradient(0, 14, 0, 52);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.5, color);
  fill.addColorStop(1, color);
  ctx.fillStyle = fill;
  ctx.fillText(text, c.width / 2, 34);
  return c;
}

/** The icon on a dark disc, ringed and struck through in red: something the unit cannot do or cannot suffer. */
function drawCrossed(icon: IconName, loaded: () => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(40, 16, 60, 0.9)';
  ctx.beginPath();
  ctx.arc(32, 32, 28, 0, Math.PI * 2);
  ctx.fill();
  const image = new Image();
  image.onload = () => {
    ctx.drawImage(image, 14, 14, 36, 36);
    ctx.strokeStyle = '#ff4a4a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(32, 32, 25, 0, Math.PI * 2);
    ctx.moveTo(14, 14);
    ctx.lineTo(50, 50);
    ctx.stroke();
    loaded();
  };
  image.src = iconUrl(icon, '#c8f0d0');
  return c;
}

/** The banner is an SVG image that loads after the canvas is made, so `loaded` must refresh the texture. */
function drawBanner(state: BannerState, loaded: () => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = BANNER_CANVAS[0];
  c.height = BANNER_CANVAS[1];
  const image = new Image();
  image.onload = () => {
    c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height);
    loaded();
  };
  image.src = `data:image/svg+xml,${encodeURIComponent(bannerSvg(state, c.width, true))}`;
  return c;
}

/** The icon is an SVG image that loads after the bubble is drawn, so `loaded` must refresh the texture. */
function drawBubble(icon: IconName, loaded: () => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(245, 230, 200, 0.92)';
  ctx.strokeStyle = '#5a3a1a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(48, 42, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(30, 84, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const image = new Image();
  image.onload = () => {
    ctx.drawImage(image, 26, 20, 44, 44);
    loaded();
  };
  image.src = iconUrl(icon, '#5a3a1a');
  return c;
}
