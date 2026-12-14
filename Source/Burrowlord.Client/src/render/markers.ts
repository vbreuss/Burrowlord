/**
 * The forged markers floating over the dungeon: framed health bars with a damage lag, the range ring with rune ticks and
 * an orbiting glint, the rally pennant and the hover cursor. Keeper = black iron and soulfire, hero = blue enamel and gold.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Height of a bar's fill; the frame around it is a little over twice as tall. */
const FILL_HEIGHT = 0.055;
const FRAME_PAD = 0.035;
const FRAME_HEIGHT = 0.11;
/** How far the frame's pointed ends reach past its straight sides. */
const FRAME_TIP = 0.03;
const RIM = 0.014;
/** Seconds a hit's ember lag holds before draining, and how much of the bar it drains per second. */
const LAG_HOLD = 0.4;
const LAG_DRAIN = 1.2;

/** A vertical sheen, light on top and shaded below, that the fill colours tint. */
const SHEEN = (() => {
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 16;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 16);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.35, '#e0e0e0');
  grd.addColorStop(1, '#707070');
  g.fillStyle = grd;
  g.fillRect(0, 0, 1, 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

const barMaterial = (color: number) => new THREE.MeshBasicMaterial({ color, map: SHEEN, depthTest: false });
/** Fill colours above half health, at half or less, and at a quarter or less. */
const KEEPER_FILLS = [0x3ad8a0, 0xf0c838, 0xff3a2a].map(barMaterial);
const HERO_FILLS = [0xd83a3a, 0xff8c28, 0xff2a1a].map(barMaterial);
/** Construction runs in bronze, so a building going up never reads as a hurt one. */
const BUILD_FILL = barMaterial(0xc8902c);
const LAG_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xffb040, depthTest: false });
const FRAME_MATERIAL = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false });
const FILL_GEOMETRY = new THREE.PlaneGeometry(1, FILL_HEIGHT);

const frames = new Map<string, THREE.BufferGeometry>();

/** A flat shape in one colour, as a geometry with vertex colours so several merge into one draw. */
function tinted(shape: THREE.Shape, color: number): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(shape, 4);
  const c = new THREE.Color(color);
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat(), 3));
  return g;
}

/** Six-sided plate with pointed ends, `w` across its straight sides. */
function plate(w: number, h: number, tip: number): THREE.Shape {
  return new THREE.Shape([
    new THREE.Vector2(-w / 2 - tip, 0),
    new THREE.Vector2(-w / 2, -h / 2),
    new THREE.Vector2(w / 2, -h / 2),
    new THREE.Vector2(w / 2 + tip, 0),
    new THREE.Vector2(w / 2, h / 2),
    new THREE.Vector2(-w / 2, h / 2),
  ]);
}

/** The frame of a bar `width` wide: rim, plate and the dark groove the fill runs in, plus rivets on keeper bars. One per width and side, shared. */
function frameGeometry(width: number, hero: boolean): THREE.BufferGeometry {
  const key = `${width}:${hero}`;
  let g = frames.get(key);
  if (!g) {
    const w = width + 2 * FRAME_PAD;
    const groove = new THREE.Shape();
    groove.moveTo(-width / 2 - 0.005, -FILL_HEIGHT / 2 - 0.005);
    groove.lineTo(width / 2 + 0.005, -FILL_HEIGHT / 2 - 0.005);
    groove.lineTo(width / 2 + 0.005, FILL_HEIGHT / 2 + 0.005);
    groove.lineTo(-width / 2 - 0.005, FILL_HEIGHT / 2 + 0.005);
    const parts = [
      tinted(plate(w + 2 * RIM, FRAME_HEIGHT + 2 * RIM, FRAME_TIP + RIM), hero ? 0xf2c94c : 0x0a0a0c),
      tinted(plate(w, FRAME_HEIGHT, FRAME_TIP), hero ? 0x14285a : 0x3a3a42),
      tinted(groove, 0x050303),
    ];
    if (!hero) {
      for (const side of [-1, 1]) {
        const rivet = new THREE.Shape().absarc(side * (width / 2 + FRAME_PAD * 0.6), 0, 0.012, 0, Math.PI * 2);
        parts.push(tinted(rivet, 0xb8b8c4));
      }
    }
    g = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    frames.set(key, g);
  }
  return g;
}

export interface HpBar {
  group: THREE.Group;
  fill: THREE.Mesh;
  lag: THREE.Mesh;
  fills: THREE.Material[];
  width: number;
  /** The ratio the ember lag shows, the ratio and time of the last update, and when the latest hit landed. */
  lagRatio: number;
  last: number;
  seen: number;
  hitAt: number;
}

export function createBar(width: number, hero: boolean, y: number): HpBar {
  const group = new THREE.Group();
  group.position.y = y;
  const frame = new THREE.Mesh(frameGeometry(width, hero), FRAME_MATERIAL);
  const lag = new THREE.Mesh(FILL_GEOMETRY, LAG_MATERIAL);
  const fills = hero ? HERO_FILLS : KEEPER_FILLS;
  const fill = new THREE.Mesh(FILL_GEOMETRY, fills[0]);
  frame.renderOrder = 10;
  lag.renderOrder = 11;
  fill.renderOrder = 12;
  group.add(frame, lag, fill);
  return { group, fill, lag, fills, width, lagRatio: 0, last: 1, seen: 0, hitAt: -Infinity };
}

function stretch(mesh: THREE.Mesh, ratio: number, width: number): void {
  mesh.scale.x = Math.max(0.001, ratio) * width;
  mesh.position.x = -(1 - ratio) * width * 0.5;
}

/** `health` colours the fill by how hurt it is and lets a hit's lag drain behind it; construction progress runs plain bronze. */
export function updateBar(bar: HpBar, ratio: number, parent: THREE.Object3D, camera: THREE.Camera, elapsed: number, health = true): void {
  const r = Math.max(0, Math.min(1, ratio));
  bar.group.visible = r < 1;
  if (r < bar.last) bar.hitAt = elapsed;
  if (!health || r >= bar.lagRatio) bar.lagRatio = r;
  else if (elapsed - bar.hitAt > LAG_HOLD) bar.lagRatio = Math.max(r, bar.lagRatio - LAG_DRAIN * (elapsed - bar.seen));
  bar.last = r;
  bar.seen = elapsed;
  bar.fill.material = !health ? BUILD_FILL : bar.fills[r > 0.5 ? 0 : r > 0.25 ? 1 : 2];
  stretch(bar.fill, r, bar.width);
  bar.lag.visible = bar.lagRatio > r;
  stretch(bar.lag, bar.lagRatio, bar.width);
  bar.group.quaternion.copy(parent.quaternion).invert().multiply(camera.quaternion);
}

const RANGE_TICKS = 16;
/** The range ring at radius 1: a gold double line with rune ticks every 22.5°, the cardinal ones longer. */
const RANGE_MARK = (() => {
  const parts: THREE.BufferGeometry[] = [new THREE.RingGeometry(0.975, 1, 72), new THREE.RingGeometry(0.935, 0.945, 72)];
  for (let k = 0; k < RANGE_TICKS; k++) {
    const long = k % 4 === 0;
    const tick = new THREE.PlaneGeometry(long ? 0.075 : 0.045, long ? 0.016 : 0.009).translate(1 + (long ? 0.0375 : 0.0225), 0, 0);
    parts.push(tick.rotateZ((k / RANGE_TICKS) * Math.PI * 2));
  }
  const g = mergeGeometries(parts)!.rotateX(-Math.PI / 2);
  parts.forEach((p) => p.dispose());
  return g;
})();
const RANGE_FILL = new THREE.CircleGeometry(0.97, 72).rotateX(-Math.PI / 2);
/** A short bright arc that orbits the ring, so it reads even on a busy floor. */
const RANGE_GLINT = new THREE.RingGeometry(0.965, 1.01, 12, 1, 0, 0.35).rotateX(-Math.PI / 2);
const GLINT_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
const GLINT_PERIOD = 4;

export interface RangeMark {
  x: number;
  y: number;
  r: number;
  color: number;
  /** Opacity inside the ring. */
  fill?: number;
}

export function createRangeRing(): THREE.Group {
  const ring = new THREE.Group();
  ring.add(
    new THREE.Mesh(RANGE_MARK, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false })),
    new THREE.Mesh(RANGE_FILL, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.1, depthWrite: false })),
    new THREE.Mesh(RANGE_GLINT, GLINT_MATERIAL),
  );
  ring.children.forEach((m) => ((m as THREE.Mesh).raycast = () => {}));
  return ring;
}

export function updateRangeRing(ring: THREE.Group, range: RangeMark | undefined, elapsed: number): void {
  ring.visible = !!range;
  if (!range) return;
  ring.position.set(range.x, 0.04, range.y);
  ring.scale.setScalar(range.r);
  const [mark, fill, glint] = ring.children as THREE.Mesh[];
  (mark.material as THREE.MeshBasicMaterial).color.setHex(range.color);
  (fill.material as THREE.MeshBasicMaterial).color.setHex(range.color);
  (fill.material as THREE.MeshBasicMaterial).opacity = range.fill ?? 0.1;
  glint.rotation.y = (-elapsed / GLINT_PERIOD) * Math.PI * 2;
}

const RALLY_PULSE = 1.6;

export interface RallyMarker {
  group: THREE.Group;
  pennant: THREE.Group;
  pulse: THREE.Mesh;
}

/** A ragged soulfire pennant on a bone-tipped pole, with a pulse ring where it is planted. */
export function createRallyMarker(): RallyMarker {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.9, 6).translate(0, 0.45, 0), new THREE.MeshBasicMaterial({ color: 0x5a3e26 }));
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1, 6).translate(0, 0.95, 0), new THREE.MeshBasicMaterial({ color: 0xe8dcc0 }));
  const cloth = new THREE.Shape([
    new THREE.Vector2(0, 0.1),
    new THREE.Vector2(0.15, 0.13),
    new THREE.Vector2(0.32, 0.1),
    new THREE.Vector2(0.24, 0),
    new THREE.Vector2(0.32, -0.1),
    new THREE.Vector2(0.15, -0.07),
    new THREE.Vector2(0, -0.1),
  ]);
  const edge = new THREE.Mesh(new THREE.ShapeGeometry(cloth).scale(1.08, 1.18, 1), new THREE.MeshBasicMaterial({ color: 0x7af0c0, side: THREE.DoubleSide }));
  const face = new THREE.Mesh(new THREE.ShapeGeometry(cloth), new THREE.MeshBasicMaterial({ color: 0x0e4a3a, side: THREE.DoubleSide }));
  face.position.z = 0.003;
  const back = face.clone();
  back.position.z = -0.003;
  const pennant = new THREE.Group();
  pennant.position.y = 0.76;
  pennant.add(edge, face, back);
  const pulse = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7af0c0, transparent: true, depthWrite: false }));
  pulse.position.y = 0.03;
  group.add(pole, tip, pennant, pulse);
  return { group, pennant, pulse };
}

/** The pennant flutters on its pole and the pulse ring spreads out from the foot and fades. */
export function animateRally(rally: RallyMarker, elapsed: number): void {
  rally.pennant.rotation.y = Math.sin(elapsed * 3.1) * 0.3;
  const c = (elapsed % RALLY_PULSE) / RALLY_PULSE;
  rally.pulse.scale.setScalar(0.4 + c * 1.4);
  (rally.pulse.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - c);
}

/** The hover cursor: gold corner brackets on the top and foot of a unit cube, so the tile under it stays in view. */
export const CURSOR_GEOMETRY = (() => {
  const s = 0.51;
  const arm = 0.18;
  const points: number[] = [];
  for (const y of [-0.5, 0.5]) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = sx * s;
      const z = sz * s;
      points.push(x, y, z, x - sx * arm, y, z, x, y, z, x, y, z - sz * arm, x, y, z, x, y - Math.sign(y) * arm * 2, z);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
})();
