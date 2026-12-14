import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ChampionBuff, RelicKind, WaveModifier } from '../sim/types';

// ---------- badges: a status icon whose frame tells its kind ----------

/** Teardrop = damage over time, hexagon = control, ring = weakness, gold crest = a champion's blessing. */
type Frame = 'drop' | 'hex' | 'ring' | 'crest';
export type BadgeKind = 'poison' | 'acid' | 'grounded' | 'blind' | 'mark' | 'fear' | 'hushed' | ChampionBuff;

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const DROP = 'M12 2.5c3 4.5 6.5 8 6.5 12a6.5 6.5 0 0 1-13 0c0-4 3.5-7.5 6.5-12z';
const EYE = 'M2.5 12C5 7.8 8.2 6 12 6s7 1.8 9.5 6c-2.5 4.2-5.7 6-9.5 6s-7-1.8-9.5-6z';
const SKULL = 'M12 2.5c5 0 8.5 3.4 8.5 8 0 2.6-1.2 4.4-3 5.4V20c0 1-.8 1.5-1.6 1.5H8.1c-.8 0-1.6-.5-1.6-1.5v-4.1c-1.8-1-3-2.8-3-5.4 0-4.6 3.5-8 8.5-8z';

/** 24×24 glyphs, `f` filled (even-odd) and `s` stroked, in the style of the HUD icons. */
const GLYPHS: Record<BadgeKind, { f?: string; s?: string }> = {
  poison: { f: circle(9, 15, 5.2) + circle(16.5, 8, 3.6) + circle(17.5, 17.5, 2.2) + circle(8, 5, 1.8) + circle(7.4, 13.6, 1.4) },
  acid: { f: DROP + circle(10, 14, 1.8) + circle(14.2, 16.6, 1.2) + circle(4, 5, 1.6) + circle(20, 4, 1.3) },
  grounded: { f: 'M9.5 2h5v7.5H19l-7 7.5-7-7.5h4.5zM3 19.5h18V22H3z' },
  blind: { s: EYE + 'M4 4l16 16', f: circle(12, 12, 2.6) },
  mark: { s: circle(12, 12, 7) + 'M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6', f: circle(12, 12, 1.8) },
  fear: { f: SKULL + circle(8.6, 11.5, 2.2) + circle(15.4, 11.5, 2.2) + 'M12 14.2l1.4 2.6h-2.8z' },
  hushed: {
    f: 'M4 8.5c2.5-1.8 5-2.5 8-2.5s5.5.7 8 2.5c-.6 5.5-4 9-8 9s-7.4-3.5-8-9z' + 'M7 11.2c1.6.8 3.3 1.2 5 1.2s3.4-.4 5-1.2c-1 2.7-2.8 4-5 4s-4-1.3-5-4z',
    s: 'M6.5 9.5l2.5 5M9.5 9l2 5.5M12.5 9l1 5.8M15.5 9.5l-.4 5.4',
  },
  bulwark: { f: 'M12 2.5 20 5.5v6c0 5-3.4 8.6-8 10.5-4.6-1.9-8-5.5-8-10.5v-6z' + 'M12 5.5 17.5 7.6v4c0 3.4-2.3 6-5.5 7.4z' },
  mending: { f: 'M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z' },
  swift: { f: 'M21.5 4C14 4 8.5 7 6 13l-3.5 7.5 3-1.2C8 13 13 9 21.5 8z' + 'M20 10c-5 .6-8.6 3-11 7.2l2.6-.4c2.3-2.8 5-4.4 8.4-4.6z', s: 'M2 7h6M1.5 11h4' },
  stormward: { s: circle(12, 12, 9.5), f: 'M13.5 2.8 6.5 13.2h4.7l-1.7 8 8-11h-4.9z' },
  hallowed: { f: star(12, 12, 11, 6.2, 8, 0) + circle(12, 12, 4.4) + circle(12, 12, 2.6) },
  skyborne: { f: 'M12 13c-1.5-4-5-7-10-8 1 3.4 2.8 5.8 5.2 7.2L3.5 12c1.9 1.8 4.3 2.7 7 2.6zM12 13c1.5-4 5-7 10-8-1 3.4-2.8 5.8-5.2 7.2l3.7-.2c-1.9 1.8-4.3 2.7-7 2.6z' + circle(12, 16.5, 2.4) },
  shroud: { f: 'M15.5 2.5A9.5 9.5 0 1 0 21.5 17 8 8 0 0 1 15.5 2.5z', s: 'M4 21c2-1 4 1 6 0s4 1 6 0 4 1 6 0' },
};

/** Frame, glyph colour and dark fill per badge. */
const BADGES: Record<BadgeKind, [Frame, string, string]> = {
  poison: ['drop', '#9ae040', '#16300a'],
  acid: ['drop', '#c8ff40', '#2a3606'],
  grounded: ['hex', '#e0b070', '#3a2410'],
  fear: ['hex', '#c890ff', '#24103a'],
  blind: ['ring', '#fff2a0', '#3a3008'],
  mark: ['ring', '#ff5a40', '#3a0c08'],
  hushed: ['ring', '#d8d0e8', '#26222e'],
  bulwark: ['crest', '#9fc8ff', '#10243e'],
  mending: ['crest', '#90ff90', '#0e3010'],
  swift: ['crest', '#fff0a0', '#3a3008'],
  stormward: ['crest', '#8ad8ff', '#0a2440'],
  hallowed: ['crest', '#ffe08a', '#3a2a06'],
  skyborne: ['crest', '#f0f4ff', '#1e2a3e'],
  shroud: ['crest', '#a890d8', '#120c20'],
};

const FRAMES: Record<Frame, string> = {
  drop: 'M12 0.5c4.5 5 9.5 9 9.5 14a9.5 9.5 0 0 1-19 0c0-5 5-9 9.5-14z',
  hex: 'M12 1 21.5 6.5v11L12 23l-9.5-5.5v-11z',
  ring: circle(12, 12, 10.8),
  crest: 'M12 .8 22 4v7.5c0 6-4.2 10-10 12.2C6.2 21.5 2 17.5 2 11.5V4z',
};

function star(cx: number, cy: number, outer: number, inner: number, points: number, turn: number): string {
  let d = '';
  for (let k = 0; k < points * 2; k++) {
    const a = turn + (k * Math.PI) / points;
    const r = k % 2 ? inner : outer;
    d += `${k ? 'L' : 'M'}${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`;
  }
  return d + 'Z';
}

/**
 * A status badge: its frame shape says what kind of status it is, its colour and glyph which one. `count` (poison stacks, armour eaten)
 * sits in a bubble on the corner, large enough to read at the default zoom.
 */
export function drawBadge(kind: BadgeKind, count?: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const ctx = c.getContext('2d')!;
  const [frame, color, dark] = BADGES[kind];
  ctx.scale(96 / 28, 96 / 28);
  ctx.translate(2, 2);
  const outline = new Path2D(FRAMES[frame]);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.stroke(outline);
  ctx.fillStyle = dark;
  ctx.fill(outline);
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = frame === 'crest' ? '#f2c94c' : color;
  ctx.stroke(outline);
  const glyph = GLYPHS[kind];
  const ink = frame === 'crest' ? '#fff4d0' : color;
  ctx.save();
  ctx.translate(frame === 'drop' ? 5 : 4.5, frame === 'drop' ? 7 : 4.5);
  ctx.scale(frame === 'drop' ? 0.58 : 0.625, frame === 'drop' ? 0.58 : 0.625);
  if (glyph.f) {
    ctx.fillStyle = ink;
    ctx.fill(new Path2D(glyph.f), 'evenodd');
  }
  if (glyph.s) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    ctx.stroke(new Path2D(glyph.s));
  }
  ctx.restore();
  if (count) {
    const r = count.length > 2 ? 8 : 7;
    ctx.beginPath();
    ctx.arc(19.5, 19.5, r, 0, Math.PI * 2);
    ctx.fillStyle = '#120a06';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.font = `bold ${count.length > 2 ? 8.5 : 10}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(count, 19.5, 20.2);
  }
  return c;
}

// ---------- statuses on the body ----------

/** The standard height the body parts are built for; views scale them to their own model. */
const BODY = 0.72;
const ICE_HEX = 0xbfe6ff;
const STAR_HEX = 0xffe066;
const CHAIN_HEX = 0xb070ff;
const RETICLE_HEX = 0xff5a40;

/** Paints a vertical gradient into a geometry's vertex colours: `low` at its foot, `high` at its top. */
function shade(g: THREE.BufferGeometry, low: THREE.Color, high: THREE.Color): THREE.BufferGeometry {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k++) {
    c.copy(low).lerp(high, (pos.getY(k) - min.y) / (max.y - min.y || 1));
    colors.set([c.r, c.g, c.b], k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Places a part standing at the origin onto a point, tilted outwards by `lean` radians around the vertical through it. */
const lean = (g: THREE.BufferGeometry, a: number, r: number, y: number, tilt: number) => g.rotateX(tilt).rotateY(-a + Math.PI / 2).translate(Math.cos(a) * r, y, Math.sin(a) * r);

/** Ice crystals jutting from the floor around the feet: the hero is frozen in place to the ankles. */
const FROST_GEOMETRY = mergeGeometries(
  Array.from({ length: 8 }, (_, k) => {
    const h = 0.1 + ((k * 5) % 3) * 0.045;
    return lean(new THREE.ConeGeometry(0.03 + (k % 2) * 0.012, h, 4).translate(0, h / 2, 0), (k / 8) * Math.PI * 2 + (k % 3) * 0.2, 0.17 + (k % 2) * 0.05, 0, 0.35);
  }),
);
const FROST_MATERIAL = new THREE.MeshBasicMaterial({ color: ICE_HEX, transparent: true, opacity: 0.9 });

/** Tongues of flame licking up the body, white-yellow at the root and red at the tip. */
const FLAMES_GEOMETRY = mergeGeometries(
  Array.from({ length: 6 }, (_, k) => {
    const h = 0.26 + (k % 3) * 0.09;
    const cone = shade(new THREE.ConeGeometry(0.075 + (k % 2) * 0.025, h, 6).translate(0, h / 2, 0), new THREE.Color(1.5, 0.7, 0.12), new THREE.Color(0.35, 0.03, 0));
    return lean(cone, (k / 6) * Math.PI * 2, 0.16, 0.04 + (k % 3) * 0.13, -0.3);
  }),
);
const FLAMES_MATERIAL = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

/** Three stars circling the head. */
const STARS_GEOMETRY = mergeGeometries(
  [0, 1, 2].map((k) => {
    const a = (k / 3) * Math.PI * 2;
    return new THREE.OctahedronGeometry(0.065, 0).scale(1, 1, 0.45).rotateY(-a).translate(Math.cos(a) * 0.18, Math.sin(a * 2) * 0.03, Math.sin(a) * 0.18);
  }),
);
const STARS_MATERIAL = new THREE.MeshBasicMaterial({ color: new THREE.Color(STAR_HEX).multiplyScalar(1.4) });

/** A rune circle on the floor with chains rising from it to a band around the waist. */
const CHAINS_GEOMETRY = mergeGeometries([
  new THREE.TorusGeometry(0.34, 0.014, 4, 36).rotateX(Math.PI / 2),
  new THREE.TorusGeometry(0.27, 0.006, 4, 36).rotateX(Math.PI / 2),
  new THREE.TorusGeometry(0.15, 0.014, 4, 20).rotateX(Math.PI / 2).translate(0, 0.3, 0),
  ...[0.4, 2, 3.6, 5.1].map((a) => {
    const from = new THREE.Vector3(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
    const to = new THREE.Vector3(Math.cos(a) * 0.14, 0.3, Math.sin(a) * 0.14);
    const link = new THREE.CylinderGeometry(0.012, 0.012, from.distanceTo(to), 4).translate(0, from.distanceTo(to) / 2, 0);
    link.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    return link.translate(from.x, from.y, from.z);
  }),
]);
const CHAINS_MATERIAL = new THREE.MeshBasicMaterial({ color: new THREE.Color(CHAIN_HEX).multiplyScalar(1.2), transparent: true, opacity: 0.9 });

/** A sniper's reticle on the floor: a ring with four ticks, turning slowly. */
const RETICLE_GEOMETRY = mergeGeometries([
  new THREE.RingGeometry(0.3, 0.33, 32).rotateX(-Math.PI / 2),
  ...[0, 1, 2, 3].map((k) => new THREE.PlaneGeometry(0.03, 0.12).rotateX(-Math.PI / 2).translate(0, 0, 0.36).rotateY((k * Math.PI) / 2)),
]);
const RETICLE_MATERIAL = new THREE.MeshBasicMaterial({ color: new THREE.Color(RETICLE_HEX).multiplyScalar(1.3), transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });

/** The meshes a unit wears while a status lasts; each is one draw call, shared by every unit. */
export interface StatusParts {
  frost: THREE.Mesh;
  flames: THREE.Mesh;
  stars: THREE.Mesh;
  chains: THREE.Mesh;
  reticle: THREE.Mesh;
}

const part = (geometry: THREE.BufferGeometry, material: THREE.Material, height: number, y = 0): THREE.Mesh => {
  const m = new THREE.Mesh(geometry, material);
  m.visible = false;
  m.raycast = () => {};
  m.userData.effect = true;
  m.position.y = y;
  m.scale.setScalar(height / BODY);
  return m;
};

/** Status parts sized to a body `height` tall (champions are bigger). */
export function statusParts(height: number): StatusParts {
  const s = Math.max(0.6, Math.min(1.6, height / BODY));
  return {
    frost: part(FROST_GEOMETRY, FROST_MATERIAL, BODY * s),
    flames: part(FLAMES_GEOMETRY, FLAMES_MATERIAL, height),
    stars: part(STARS_GEOMETRY, STARS_MATERIAL, BODY * s, height + 0.12),
    chains: part(CHAINS_GEOMETRY, CHAINS_MATERIAL, height),
    reticle: part(RETICLE_GEOMETRY, RETICLE_MATERIAL, BODY * s),
  };
}

/** Animates what every unit's parts share: call once a frame before the units. */
export function animateStatusMaterials(time: number): void {
  FROST_MATERIAL.opacity = 0.8 + Math.sin(time * 3) * 0.1;
  CHAINS_MATERIAL.opacity = 0.75 + Math.sin(time * 5) * 0.2;
  RETICLE_MATERIAL.opacity = 0.8 + Math.sin(time * 6) * 0.15;
}

/** Per-unit motion of the parts that are showing; `seed` keeps neighbours out of step. */
export function animateStatusParts(p: StatusParts, time: number, seed: number): void {
  if (p.flames.visible) {
    const f = 1 + Math.sin(time * 23 + seed) * 0.12 + Math.sin(time * 37 + seed * 3) * 0.08;
    p.flames.scale.y = p.flames.scale.x * f;
    p.flames.rotation.y = time * 1.5 + seed;
  }
  if (p.stars.visible) p.stars.rotation.y = time * 5 + seed;
  if (p.chains.visible) p.chains.rotation.y = Math.sin(time * 1.3 + seed) * 0.08;
  if (p.reticle.visible) p.reticle.rotation.y = time * 1.2;
}

// ---------- wave modifiers: a costume the whole wave wears ----------

const STEEL = new THREE.MeshStandardMaterial({ color: 0xc8d0dc, metalness: 0.85, roughness: 0.3, emissive: 0x30343c });
const glowMaterial = (hex: number, strength = 1.2, opacity = 0.85) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(strength), transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });

/** A thin glowing shell, brightest at its rim: the absorbing shield around a Shielded wave. */
const BUBBLE_MATERIAL = new THREE.ShaderMaterial({
  uniforms: { color: { value: new THREE.Color(0xf0e6a0) } },
  vertexShader: `varying vec3 vNormal; varying vec3 vView;
    void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vNormal = normalize(normalMatrix * normal); vView = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
  fragmentShader: `uniform vec3 color; varying vec3 vNormal; varying vec3 vView;
    void main() { float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.5); gl_FragColor = vec4(color * (0.015 + rim * 0.35), 1.0); }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

const chevron = (z: number, w: number) => {
  const s = new THREE.Shape();
  s.moveTo(0, z + 0.1);
  s.lineTo(w, z - 0.02);
  s.lineTo(w * 0.6, z - 0.02);
  s.lineTo(0, z + 0.05);
  s.lineTo(-w * 0.6, z - 0.02);
  s.lineTo(-w, z - 0.02);
  s.closePath();
  return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2);
};

/** Geometry, material and the share of the body's height it sits at, per modifier. */
const MODIFIER_PARTS: Record<WaveModifier, [THREE.BufferGeometry, THREE.Material, number]> = {
  // Defensive modifiers change the silhouette.
  armored: [mergeGeometries([new THREE.TorusGeometry(0.19, 0.04, 6, 20).rotateX(Math.PI / 2), new THREE.TorusGeometry(0.17, 0.03, 6, 20).rotateX(Math.PI / 2).translate(0, 0.09, 0)]), STEEL, 0.4],
  warded: [
    mergeGeometries([
      new THREE.TorusGeometry(0.3, 0.008, 4, 40).rotateX(Math.PI / 2),
      ...[0, 1, 2].map((k) => new THREE.CylinderGeometry(0.05, 0.05, 0.012, 6).rotateX(Math.PI / 2).translate(0, 0, 0.3).rotateY((k * Math.PI * 2) / 3)),
    ]),
    glowMaterial(0x8a7aff, 1.4),
    0.55,
  ],
  shielded: [new THREE.SphereGeometry(0.46, 18, 12), BUBBLE_MATERIAL, 0.5],
  // Movement modifiers mark the ground and the stride.
  hasted: [mergeGeometries([chevron(0.32, 0.16), chevron(0.46, 0.16)]), glowMaterial(0x50d8ff, 1.3), 0],
  unslowable: [
    mergeGeometries([-1, 1].map((side) => new THREE.PlaneGeometry(0.06, 0.4).rotateX(-Math.PI / 2).translate(side * 0.22, 0, -0.2))),
    glowMaterial(0xffb040, 1.3),
    0,
  ],
  // Healing modifiers pulse.
  regenerating: [new THREE.RingGeometry(0.3, 0.35, 32).rotateX(-Math.PI / 2), glowMaterial(0xff6080, 1.3), 0],
  purified: [new THREE.TorusGeometry(0.11, 0.012, 4, 24).rotateX(Math.PI / 2), glowMaterial(0x80f0a0, 1.6, 1), 1.12],
};

/** The parts a hero of a modified wave wears, sized to a body `height` tall; the floor parts sit at 0 and are kept there by the caller. */
export function modifierParts(modifiers: readonly WaveModifier[], height: number): THREE.Group {
  const group = new THREE.Group();
  for (const m of modifiers) {
    const [geometry, material, at] = MODIFIER_PARTS[m];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = m;
    mesh.position.y = at * height;
    mesh.scale.setScalar(at > 0 ? height / BODY : 1);
    mesh.raycast = () => {};
    mesh.userData.effect = true;
    group.add(mesh);
  }
  return group;
}

/** Turns the rune ring, beats the regeneration ring and lifts the floor marks back onto the floor (`floor` is the group's height above it). */
export function animateModifierParts(group: THREE.Group, time: number, floor: number): void {
  for (const mesh of group.children) {
    if (mesh.name === 'warded') mesh.rotation.y = time * 1.4;
    else if (mesh.name === 'regenerating') {
      const beat = Math.max(0, Math.sin(time * 6)) ** 8;
      mesh.scale.setScalar(1 + beat * 0.25);
      mesh.position.y = 0.03 - floor;
    } else if (mesh.name === 'hasted' || mesh.name === 'unslowable') mesh.position.y = 0.03 - floor;
  }
}

// ---------- relics: six shapes, one per relic ----------

const relicMaterial = (color: number, emissive: number) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 1.5, metalness: 0.5, roughness: 0.3 });

/** A shape and colour per relic, so each reads apart on the floor, in a Digling's arms and above the tower it is set in. */
const RELICS: Record<RelicKind, [THREE.BufferGeometry, THREE.Material]> = {
  ember: [new THREE.OctahedronGeometry(0.15).scale(1, 1.35, 1), relicMaterial(0xff6a20, 0xff4a10)],
  hawkeye: [
    mergeGeometries([new THREE.SphereGeometry(0.13, 14, 8).scale(1, 1, 0.35), new THREE.TorusGeometry(0.135, 0.025, 6, 20), new THREE.CylinderGeometry(0.02, 0.02, 0.12, 5).translate(0, -0.18, 0)]),
    relicMaterial(0xf2c94c, 0x7a9a90),
  ],
  quicksilver: [
    mergeGeometries([new THREE.SphereGeometry(0.11, 12, 8).translate(0, -0.06, 0), new THREE.CylinderGeometry(0.04, 0.05, 0.14, 8).translate(0, 0.08, 0), new THREE.CylinderGeometry(0.055, 0.055, 0.03, 8).translate(0, 0.16, 0)]),
    relicMaterial(0xc8d0e0, 0x9098a8),
  ],
  frost: [new THREE.OctahedronGeometry(0.1).scale(0.8, 2.2, 0.8), relicMaterial(0x80d0ff, 0x3090e0)],
  piercer: [new THREE.ConeGeometry(0.07, 0.32, 5).rotateZ(0.35), relicMaterial(0xe8dcc0, 0xa03a20)],
  skyhook: [
    mergeGeometries([
      new THREE.TorusGeometry(0.09, 0.025, 6, 14, Math.PI * 1.3).rotateZ(Math.PI).translate(0, -0.06, 0),
      new THREE.CylinderGeometry(0.022, 0.022, 0.2, 5).translate(0.09, 0.04, 0),
    ]),
    relicMaterial(0x9aa4b8, 0x7080a0),
  ],
};

/** The geometry and material of a relic's shape. */
export function relicLook(kind: RelicKind): [THREE.BufferGeometry, THREE.Material] {
  return RELICS[kind];
}
