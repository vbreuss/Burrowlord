import * as THREE from 'three';
import { bannerSvg, type BannerState } from '../ui/banner';
import { iconUrl, type IconName } from '../ui/icons';
import type { ChampionBuff } from '../sim/types';

const MAX_PARTICLES = 600;
const TEXT_LIFE = 1.4;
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
}

/** Short-lived eye candy: flying chips and dust, rising numbers, progress rings and a thought bubble. */
export class Effects {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly particles: Particle[] = [];
  /** Dead particles kept for reuse, so steady emitters like lava embers allocate nothing. */
  private readonly spare: Particle[] = [];
  private silence: THREE.SpriteMaterial | null = null;
  private readonly poison = new Map<number, THREE.SpriteMaterial>();
  private readonly acid = new Map<number, THREE.SpriteMaterial>();
  private readonly marks = new Map<MarkKind, THREE.SpriteMaterial>();
  private readonly immune = new Map<IconName, THREE.SpriteMaterial>();
  private readonly banners = new Map<string, THREE.SpriteMaterial>();
  private readonly texts: { sprite: THREE.Sprite; age: number }[] = [];
  private readonly rings: { root: THREE.Group; fill: THREE.Mesh }[] = [];
  private ringsUsed = 0;
  private readonly pulses: { mesh: THREE.Mesh; age: number; radius: number; life: number }[] = [];
  private readonly pulseGeometry = new THREE.RingGeometry(0.88, 1, 48);
  private readonly bubble: THREE.Sprite;
  private readonly textures = new Map<string, THREE.CanvasTexture>();
  private readonly matrix = new THREE.Matrix4();

  /** `tile` is the world width of a tile, to turn tile positions into world positions. */
  constructor(private readonly tile: number) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), MAX_PARTICLES);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.setColorAt(0, new THREE.Color());
    this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
    this.bubble.renderOrder = 10;
    this.bubble.scale.setScalar(0.55);
    this.bubble.visible = false;
    this.bubble.raycast = () => {};
    this.group.add(this.mesh, this.bubble);
  }

  clear(): void {
    this.particles.length = 0;
    for (const t of this.texts) {
      this.group.remove(t.sprite);
      (t.sprite.material as THREE.SpriteMaterial).dispose();
    }
    this.texts.length = 0;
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
      p.color.setHex(color).multiplyScalar(0.8 + Math.random() * 0.4);
      this.particles.push(p);
    }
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
      p.color.setHex(k % 3 === 0 ? core : color).multiplyScalar(0.8 + Math.random() * 0.4);
      this.particles.push(p);
    }
  }

  private take(): Particle {
    return this.spare.pop() ?? { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, size: 0, gravity: 0, color: new THREE.Color() };
  }

  /** One material for every silenced unit's icon: healing crossed out. */
  silenceMaterial(): THREE.SpriteMaterial {
    return (this.silence ??= new THREE.SpriteMaterial({
      map: this.texture('silence', () => drawCrossed('heal', () => (this.textures.get('silence')!.needsUpdate = true))),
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
      m = new THREE.SpriteMaterial({ map: this.texture(`poison:${stacks}`, () => drawPoison(stacks)), depthTest: false, transparent: true });
      this.poison.set(stacks, m);
    }
    return m;
  }

  /** One material per amount of armour lost, shared by every acid-eaten unit's marker. */
  acidMaterial(lost: number): THREE.SpriteMaterial {
    let m = this.acid.get(lost);
    if (!m) {
      m = new THREE.SpriteMaterial({ map: this.texture(`acid:${lost}`, () => drawAcid(lost)), depthTest: false, transparent: true });
      this.acid.set(lost, m);
    }
    return m;
  }

  /** One material per status, shared by every grounded, blind, Marked or Feared unit's marker. */
  markMaterial(kind: MarkKind): THREE.SpriteMaterial {
    let m = this.marks.get(kind);
    if (!m) {
      m = new THREE.SpriteMaterial({ map: this.texture(`mark:${kind}`, () => DRAW_MARK[kind]()), depthTest: false, transparent: true });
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
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture(`t:${text}:${color}`, () => drawText(text, color)), depthTest: false, transparent: true }));
    sprite.renderOrder = 11;
    sprite.scale.set(0.9, 0.45, 1);
    sprite.position.set(x * this.tile, y, z * this.tile);
    sprite.raycast = () => {};
    this.group.add(sprite);
    this.texts.push({ sprite, age: 0 });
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

  update(dt: number): void {
    let n = 0;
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
      this.matrix.makeScale(s, s, s).setPosition(p.x, p.y, p.z);
      this.mesh.setMatrixAt(n, this.matrix);
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    for (let k = this.texts.length - 1; k >= 0; k--) {
      const t = this.texts[k];
      t.age += dt;
      t.sprite.position.y += dt * 0.8;
      (t.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, 2 * (1 - t.age / TEXT_LIFE));
      if (t.age >= TEXT_LIFE) {
        this.group.remove(t.sprite);
        (t.sprite.material as THREE.SpriteMaterial).dispose();
        this.texts.splice(k, 1);
      }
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

function drawText(text: string, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 38px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#1a0c06';
  ctx.strokeText(text, 64, 34);
  ctx.fillStyle = color;
  ctx.fillText(text, 64, 34);
  return c;
}

function drawPoison(stacks: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(30, 60, 10, 0.9)';
  ctx.strokeStyle = '#9aff40';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.font = 'bold 36px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#d8ffb0';
  ctx.fillText(String(stacks), 32, 35);
  return c;
}

function drawAcid(lost: number): HTMLCanvasElement {
  const { c, ctx } = markCanvas('rgba(60, 56, 6, 0.9)', '#e8f040');
  ctx.font = 'bold 30px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f8ffb0';
  ctx.fillText(`-${lost}`, 32, 35);
  return c;
}

function markCanvas(fill: string, stroke: string): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  return { c, ctx };
}

/** An arrow pointing down onto a line of ground. */
function drawGrounded(): HTMLCanvasElement {
  const { c, ctx } = markCanvas('rgba(70, 45, 20, 0.9)', '#e0b070');
  ctx.fillStyle = '#ffe0a8';
  ctx.beginPath();
  ctx.moveTo(26, 12);
  ctx.lineTo(38, 12);
  ctx.lineTo(38, 28);
  ctx.lineTo(46, 28);
  ctx.lineTo(32, 42);
  ctx.lineTo(18, 28);
  ctx.lineTo(26, 28);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(14, 46, 36, 5);
  return c;
}

/** An eye crossed out. */
function drawBlind(): HTMLCanvasElement {
  const { c, ctx } = markCanvas('rgba(60, 50, 10, 0.9)', '#fff2a0');
  ctx.strokeStyle = '#fff8d0';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(12, 32);
  ctx.quadraticCurveTo(32, 14, 52, 32);
  ctx.quadraticCurveTo(32, 50, 12, 32);
  ctx.stroke();
  ctx.fillStyle = '#fff8d0';
  ctx.beginPath();
  ctx.arc(32, 32, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ff5a3a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(15, 15);
  ctx.lineTo(49, 49);
  ctx.stroke();
  return c;
}

/** A crosshair. */
function drawMark(): HTMLCanvasElement {
  const { c, ctx } = markCanvas('rgba(70, 8, 8, 0.9)', '#ff4040');
  ctx.beginPath();
  ctx.arc(32, 32, 12, 0, Math.PI * 2);
  ctx.moveTo(32, 12);
  ctx.lineTo(32, 52);
  ctx.moveTo(12, 32);
  ctx.lineTo(52, 32);
  ctx.stroke();
  return c;
}

/** An exclamation mark. */
function drawFear(): HTMLCanvasElement {
  const { c, ctx } = markCanvas('rgba(40, 16, 60, 0.9)', '#c890ff');
  ctx.font = 'bold 40px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f0e0ff';
  ctx.fillText('!', 32, 35);
  return c;
}

/** A gold-rimmed sigil, so a champion's buff reads apart from the harmful marks. */
function buffCanvas(): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const { c, ctx } = markCanvas('rgba(60, 40, 8, 0.9)', '#ffd060');
  ctx.fillStyle = '#fff0c0';
  ctx.beginPath();
  return { c, ctx };
}

/** A shield, for Aldric's armour. */
function drawBulwark(): HTMLCanvasElement {
  const { c, ctx } = buffCanvas();
  ctx.moveTo(18, 16);
  ctx.lineTo(46, 16);
  ctx.lineTo(46, 30);
  ctx.quadraticCurveTo(46, 44, 32, 52);
  ctx.quadraticCurveTo(18, 44, 18, 30);
  ctx.closePath();
  ctx.fill();
  return c;
}

/** A drop, for Elune's regeneration. */
function drawMending(): HTMLCanvasElement {
  const { c, ctx } = buffCanvas();
  ctx.moveTo(32, 12);
  ctx.quadraticCurveTo(48, 32, 44, 40);
  ctx.arc(32, 40, 12, 0, Math.PI);
  ctx.quadraticCurveTo(16, 32, 32, 12);
  ctx.fill();
  return c;
}

/** A double chevron, for Kestrel's speed. */
function drawSwift(): HTMLCanvasElement {
  const { c, ctx } = buffCanvas();
  for (const x of [16, 30]) {
    ctx.moveTo(x, 18);
    ctx.lineTo(x + 18, 32);
    ctx.lineTo(x, 46);
    ctx.lineTo(x + 6, 32);
    ctx.closePath();
  }
  ctx.fill();
  return c;
}

/** A lightning bolt, for the Stormcaller's stun immunity. */
function drawStormward(): HTMLCanvasElement {
  const { c, ctx } = buffCanvas();
  ctx.moveTo(36, 10);
  ctx.lineTo(20, 34);
  ctx.lineTo(30, 34);
  ctx.lineTo(26, 54);
  ctx.lineTo(44, 28);
  ctx.lineTo(34, 28);
  ctx.closePath();
  ctx.fill();
  return c;
}

/** A cross, for the Hallowed Warden's poison and fire immunity. */
function drawHallowed(): HTMLCanvasElement {
  const { c, ctx } = buffCanvas();
  ctx.rect(28, 12, 8, 40);
  ctx.rect(18, 22, 28, 8);
  ctx.fill();
  return c;
}

/** A wing, for the Beastmaster's flyers. */
function drawSkyborne(): HTMLCanvasElement {
  const { c, ctx } = buffCanvas();
  ctx.moveTo(14, 44);
  ctx.quadraticCurveTo(22, 14, 50, 14);
  ctx.quadraticCurveTo(44, 24, 46, 26);
  ctx.quadraticCurveTo(38, 30, 40, 34);
  ctx.quadraticCurveTo(30, 38, 32, 42);
  ctx.closePath();
  ctx.fill();
  return c;
}

/** A crescent moon, for the Shadow Queen's stealth. */
function drawShroud(): HTMLCanvasElement {
  const { c, ctx } = buffCanvas();
  ctx.arc(32, 32, 18, Math.PI * 0.3, Math.PI * 1.7);
  ctx.arc(40, 32, 14, Math.PI * 1.6, Math.PI * 0.4, true);
  ctx.closePath();
  ctx.fill();
  return c;
}

type MarkKind = 'grounded' | 'blind' | 'mark' | 'fear' | ChampionBuff;

const DRAW_MARK: Record<MarkKind, () => HTMLCanvasElement> = {
  grounded: drawGrounded,
  blind: drawBlind,
  mark: drawMark,
  fear: drawFear,
  bulwark: drawBulwark,
  mending: drawMending,
  swift: drawSwift,
  stormward: drawStormward,
  hallowed: drawHallowed,
  skyborne: drawSkyborne,
  shroud: drawShroud,
};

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
