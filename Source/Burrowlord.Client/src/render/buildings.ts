import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG, UNIT_STATS } from '../sim/config';
import type { Building } from '../sim/types';
import {
  add,
  around,
  ball,
  base,
  basic,
  BONE,
  box,
  type BuildingModel,
  CORNERS,
  cyl,
  dome,
  eyes,
  flicker,
  gem,
  geo,
  glow,
  goldPile,
  haze,
  lamp,
  type MakeBuilding,
  mat,
  metal,
  OBSIDIAN,
  part,
  rank,
  ring,
  rod,
  shadowless,
  SOUL,
  span,
  spike,
  stone,
  type V3,
  WOOD,
  zap,
} from './models';

// models.ts and this module import each other, and whichever loads second is not ready while the first one runs:
// so every builder models.ts lists is a function declaration, and nothing here calls into models.ts at import.

const shapes = new Map<string, THREE.BufferGeometry>();

/** A geometry built once and shared by every copy; never mutate or dispose it. */
function shape(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = shapes.get(key);
  if (!g) shapes.set(key, (g = make()));
  return g;
}

/** Many small parts of one material merged into a single mesh, so they cost one draw call. */
export function merged(key: string, parts: () => THREE.BufferGeometry[]): THREE.BufferGeometry {
  return shape(key, () => mergeGeometries(parts().map((g) => g.toNonIndexed())));
}

/** A flat cut-out of cloth or parchment from its outline. */
function flatShape(key: string, outline: [number, number][]): THREE.BufferGeometry {
  return shape(key, () => new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))));
}

/** Cheap tileable value noise in 0..1. */
function noise(x: number, y: number, period: number, seed: number): number {
  const h = (i: number, j: number) => {
    i = ((i % period) + period) % period;
    j = ((j % period) + period) % period;
    const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = (x - xi) * (x - xi) * (3 - 2 * (x - xi));
  const v = (y - yi) * (y - yi) * (3 - 2 * (y - yi));
  const a = h(xi, yi);
  const b = h(xi + 1, yi);
  const c = h(xi, yi + 1);
  const d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(u: number, v: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let f = 4;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(u * f, v * f, f, seed + o);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** A colour texture painted per texel from `paint(u, v)` → [r, g, b] in 0..255; a DataTexture, so it needs no canvas. */
function paint(size: number, fn: (u: number, v: number) => number[]): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = fn(x / size, y / size);
      const k = (y * size + x) * 4;
      data[k] = Math.min(255, r);
      data[k + 1] = Math.min(255, g);
      data[k + 2] = Math.min(255, b);
      data[k + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** A segment tapering from radius r0 at a to r1 at b. */
function taper(root: THREE.Object3D, a: V3, b: V3, r0: number, r1: number, material: THREE.Material): THREE.Mesh {
  return add(root, span(part(geo(THREE.CylinderGeometry, r1, r0, 1, 8), material), a, b));
}

/** Points along a claw that rises from a footprint corner and curls in over the centre. */
function clawPoints(x: number, z: number, height: number, from: number, to: number): V3[] {
  return Array.from({ length: 6 }, (_, i) => {
    const f = i / 5;
    const r = from - (from - to) * f * f;
    return [x * r, 0.06 + height * Math.sin((f * Math.PI) / 2), z * r];
  });
}

/** Puffs of smoke rising from a chimney or a wound, drawn only while `on`. */
function smoke(root: THREE.Object3D, x: number, y: number, z: number, color: number, count = 3): (t: number, on?: boolean) => void {
  const puffs = Array.from({ length: count }, (_, k) => haze(root, x, y, z, 0.12 + k * 0.03, color, 0.35));
  return (t, on = true) =>
    puffs.forEach((s, k) => {
      const rise = (t * 0.25 + k / count) % 1;
      s.visible = on;
      s.position.set(x - rise * 0.1, y + rise * 0.6, z);
      s.scale.setScalar(0.6 + rise);
    });
}

const HURT_AT = [0.7, 0.4, 0.15];

/** Fire licking from cracks and black smoke, one more spot each time the building drops below 70%, 40% and 15% HP. */
function wounds(root: THREE.Object3D, spots: V3[]): (t: number, b: Building) => void {
  const fires = spots.map(([x, y, z]) => {
    const flame = add(root, shadowless(part(geo(THREE.ConeGeometry, 0.07, 0.22, 6), basic({ color: 0xff8a20, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), x, y + 0.1, z)));
    return { flame, smoke: smoke(root, x, y + 0.2, z, 0x2a2224, 2) };
  });
  return (t, b) => {
    const share = b.hp / b.maxHp;
    fires.forEach((f, k) => {
      const on = b.built && share < HURT_AT[k];
      f.flame.visible = on;
      f.flame.scale.set(1, 1 + Math.sin(t * 13 + k * 2) * 0.25, 1);
      f.smoke(t, on);
    });
  };
}

/**
 * Timber scaffolding around a building still under construction. The renderer squashes the model's height while it
 * rises, so the frame is stretched back to stand at full height around it.
 */
function scaffold(root: THREE.Group, half: number, h: number): (b: Building) => void {
  const frame = add(root, new THREE.Group());
  const wood = mat(0x7a5634, { roughness: 1 });
  for (const [x, z] of CORNERS) cyl(frame, x * half, z * half, 0, h, 0.03, 0.025, wood, 5);
  for (const y of [h * 0.45, h * 0.92]) {
    for (const z of [-half, half]) box(frame, 0, z, y, half * 2 + 0.08, 0.03, 0.08, wood);
    box(frame, half, 0, y, 0.08, 0.03, half * 2 + 0.08, wood);
  }
  rod(frame, [-half, h * 0.92, half], [half, h * 0.45, half], 0.015, wood);
  return (b) => {
    frame.visible = !b.built;
    if (!b.built) frame.scale.y = 1 / Math.max(0.05, root.scale.y);
  };
}

/** A lantern on a crooked pole, hanging from an arm so it can swing. */
function lanternPole(root: THREE.Object3D, x: number, z: number, h = 0.62): THREE.Group {
  const wood = mat(0x4a3018);
  cyl(root, x, z, 0.06, h, 0.025, 0.02, wood, 6);
  box(root, x + 0.06, z, h, 0.14, 0.02, 0.02, wood);
  const hang = add(root, new THREE.Group());
  hang.position.set(x + 0.12, h, z);
  box(hang, 0, 0, -0.12, 0.07, 0.09, 0.07, mat(0x2a1a10));
  lamp(hang, 0, -0.075, 0, 0.03, 0xffa040, 3);
  return hang;
}

/** The keeper's red claim flag, `h` tall, with a gold ring on the floor, standing while the building has priority. */
function claimFlag(root: THREE.Group, x: number, z: number, h: number): (t: number, b: Building) => void {
  const flag = add(root, new THREE.Group());
  flag.position.set(x, 0, z);
  cyl(flag, 0, 0, 0.06, h - 0.06, 0.025, 0.02, mat(0x3a2412), 6);
  ball(flag, 0, h + 0.03, 0, 0.035, metal(0xf2c94c));
  const cloth = add(
    flag,
    part(
      flatShape('claimCloth', [[0, 0], [0.32, -0.04], [0.22, -0.12], [0.32, -0.22], [0, -0.2]]),
      mat(0xb02a1a, { emissive: 0x400800, emissiveIntensity: 1, side: THREE.DoubleSide }),
      0,
      h - 0.04,
      0,
    ),
  );
  const glint = add(root, new THREE.Mesh(geo(THREE.RingGeometry, 0.26, 0.32, 24), basic({ color: 0xf2c94c, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })));
  glint.position.set(x, 0.07, z);
  glint.rotation.x = -Math.PI / 2;
  glint.userData.effect = true;
  return (t, b) => {
    flag.visible = glint.visible = !!b.priority;
    cloth.rotation.y = Math.sin(t * 4) * 0.25;
  };
}

// ---- Ember Core: grows with each era ----

/** Lub-dub: a full beat at 10% of the period, a softer one at 30%, then rest. */
function beat(phase: number): number {
  const f = phase % 1;
  const bump = (c: number, w: number) => Math.max(0, 1 - Math.abs(f - c) / w);
  return bump(0.1, 0.1) + bump(0.3, 0.1) * 0.6;
}

const orbMaterials = new Map<string, THREE.MeshStandardMaterial>();

/** The Core's crust: dark rock broken by glowing veins, split by black cracks once it is badly hurt. */
function orbMaterial(abyssal: boolean, cracked: boolean): THREE.MeshStandardMaterial {
  const key = `${abyssal}:${cracked}`;
  let m = orbMaterials.get(key);
  if (!m) {
    const hot = abyssal ? [255, 90, 160] : [255, 190, 80];
    const crust = cracked ? 0.52 : 0.4;
    const veins = paint(128, (u, v) => {
      const n = fbm(u, v, 4, abyssal ? 10 : 7);
      const vein = 1 - Math.min(1, Math.abs(n - 0.5) * 9);
      const crack = cracked ? Math.max(0, 1 - Math.abs(fbm(u, v, 3, 31) - 0.5) * 30) : 0;
      const g = Math.max(vein, n > crust ? 0.75 : 0.35) * (1 - crack * 0.95);
      return [hot[0] * g, hot[1] * g * (0.6 + 0.4 * vein), hot[2] * g * 0.7];
    });
    m = new THREE.MeshStandardMaterial({ color: 0x220806, emissive: abyssal ? 0xff60a0 : 0xff6020, emissiveMap: veins, emissiveIntensity: 2, roughness: 0.35 });
    orbMaterials.set(key, m);
  }
  return m;
}

/** The ring of short rune blocks the Core turns while it researches the next era. */
function runeRing(radius: number): THREE.BufferGeometry {
  return merged(`runes:${radius}`, () =>
    around(10, radius).map(([x, z], k) => new THREE.BoxGeometry(0.08, 0.12, 0.015).rotateY(-(k / 10) * Math.PI * 2 + Math.PI / 2).translate(x, 0, z)),
  );
}

/**
 * The Core itself, a heart rather than a ball: a veined orb beating lub-dub, faster the more it is hurt, cracked and
 * smoking once badly hurt and stuttering when nearly dead. `pulse` are the frame's glowing parts that beat along.
 * While it trains a creature, a cocoon glows hotter on the front step; while it researches the next era, rune rings turn.
 */
function emberCore(root: THREE.Group, era: number, y: number, radius: number, ringCount: number, pulse: THREE.Material[]): (t: number, b: Building) => void {
  const abyssal = era === 3;
  const orb = add(root, part(geo(THREE.SphereGeometry, radius, 32, 24), orbMaterial(abyssal, false), 0, y, 0));
  const ringMaterial = mat(0x552222, { emissive: abyssal ? 0xb040ff : 0xff4422, emissiveIntensity: 0.9, metalness: 0.8, roughness: 0.3 });
  const rings = Array.from({ length: ringCount }, (_, k) => add(root, part(geo(THREE.TorusGeometry, radius * (1.45 + k * 0.2), 0.025, 8, 48), ringMaterial, 0, y, 0)));
  const light = add(root, new THREE.PointLight(abyssal ? 0xff5aa0 : 0xff3344, 8, 9, 1.6));
  light.position.y = y + 0.65;
  const motes = Array.from({ length: 5 }, () => lamp(root, 0, y, 0, 0.025, abyssal ? 0xff90d0 : 0xffb040, 3));
  const fumes = smoke(root, radius * 0.5, y + radius * 0.6, radius * 0.3, 0x3a1a14);
  const cocoon = add(root, new THREE.Group());
  cocoon.position.set(0, COCOON[1], COCOON[2]);
  const shell = add(cocoon, part(geo(THREE.SphereGeometry, 0.2, 16, 12), mat(0x3a1408, { emissive: 0xff6a20, emissiveIntensity: 0.6, roughness: 0.6 }), 0, 0.24, 0));
  const shellMaterial = shell.material as THREE.MeshStandardMaterial;
  const thread = rod(root, [0, y - radius * 0.6, radius * 0.6], [0, COCOON[1] + 0.35, COCOON[2]], 0.012, basic({ color: 0x7af0c0, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
  const runes = [0, 1].map((k) => add(root, shadowless(part(runeRing(radius * 1.9 + k * 0.2), glow(k ? 0x7af0c0 : 0xffd27a, 3), 0, y - 0.2 + k * 0.5, 0))));
  thread.castShadow = false;
  const pulsing = pulse as THREE.MeshStandardMaterial[];
  const rest = pulsing.map((m) => m.emissiveIntensity);
  const spin = [[0.5, 0.3, 0], [0.8, 0.1, 0.2], [1.1, -0.1, 0.4]];
  let phase = 0;
  let last = 0;
  return (t, b) => {
    const dt = Math.min(0.1, Math.max(0, t - last));
    last = t;
    const share = Math.max(0, b.hp / b.maxHp);
    phase += dt / Math.max(0.5, 1.6 * (0.3 + 0.7 * share));
    const critical = share < 0.3;
    const lub = beat(phase);
    const stutter = critical && Math.sin(t * 23) < 0 ? 0.3 : 1;
    const material = orbMaterial(abyssal, share < 0.6);
    orb.material = material;
    orb.scale.setScalar(1 + lub * (critical ? 0.1 : 0.06));
    material.emissiveIntensity = (1.6 + lub * 1.6) * stutter;
    light.intensity = 6 + lub * 2.5 * stutter;
    rings.forEach((r, k) => r.rotation.set(Math.PI / 2 + t * spin[k][0], t * spin[k][1], t * spin[k][2]));
    pulsing.forEach((m, k) => (m.emissiveIntensity = rest[k] * (0.6 + lub * 0.6)));
    motes.forEach((m, k) => {
      const p = (t * 0.35 + k / motes.length) % 1;
      const a = k * 2.4 + t * 0.3;
      m.position.set(Math.cos(a) * radius * 0.9, y + radius * 0.2 + p * 1.1, Math.sin(a) * radius * 0.9);
      m.visible = p < 0.85;
    });
    fumes(t, share < 0.6);
    const training = b.queue[0]?.type === 'unit' ? b.queue[0] : null;
    cocoon.visible = thread.visible = !!training;
    if (training) {
      const done = 1 - training.remaining / UNIT_STATS[training.unit].trainTime;
      shellMaterial.emissiveIntensity = 0.4 + done * 4;
      shell.scale.set(1 + Math.sin(t * 9) * 0.04 * done, 1.3, 1);
      thread.visible = flicker(t, 3);
    }
    const awakening = !!b.levelUp;
    runes.forEach((r, k) => {
      r.visible = awakening;
      r.rotation.y = k ? -t * 0.9 : t * 0.6;
    });
  };
}

/** Where a creature in training grows: on the lowest step at the front. */
const COCOON: V3 = [0, 0.22, 1.08];

const CORE_STEPS = [
  [1.25, 0.16],
  [0.95, 0.14],
  [0.66, 0.12],
  [0.45, 0.1],
];

/** The Core's stepped dais: two steps in the first era, up to four later. Returns the top. */
function dais(root: THREE.Group, era: number, colors: number[]): number {
  let y = 0.06;
  CORE_STEPS.slice(0, 2 + Math.min(2, era)).forEach(([r, h], k) => {
    cyl(root, 0, 0, y, h, r, r * 0.96, stone(colors[k % 2]), 24);
    y += h;
  });
  return y;
}

/** Glowing runnels fanning out across the dais, beating with the Core. */
function lavaRunnels(root: THREE.Group, material: THREE.Material): void {
  const runnels = merged('runnels', () => around(8, 1.3, 0.2).map(([x, z], k) => new THREE.BoxGeometry(0.06, 0.02, 0.3).rotateY(-(0.2 + (k / 8) * Math.PI * 2) + Math.PI / 2).translate(x, 0.085, z)));
  add(root, shadowless(part(runnels, material)));
}

/** A raw glowing lump in a nest of fire-cracked rocks, four crooked timber posts with lanterns. */
export function emberCradle(root: THREE.Group): BuildingModel {
  base(root, 3, 0x2a1a14);
  const top = dais(root, 0, [0x5a4030, 0x4a3426]);
  for (const [x, z] of around(9, 0.62, 0.3)) add(root, part(geo(THREE.DodecahedronGeometry, 0.1 + Math.abs(x * z) * 0.12), stone(0x6a5040), x, top + 0.04, z));
  const lantern = mat(0xff9030, { emissive: 0xff9030, emissiveIntensity: 3, roughness: 0.5 });
  for (const [x, z] of CORNERS) {
    cyl(root, x * 1.1, z * 1.1, 0.06, 1.0, 0.05, 0.04, mat(WOOD), 6);
    box(root, x * 1.1, z * 1.1, 0.94, 0.22, 0.04, 0.04, mat(WOOD));
    box(root, x * 1.1, z * 1.1, 0.8, 0.09, 0.12, 0.09, mat(0x2a1a10));
    add(root, shadowless(part(geo(THREE.SphereGeometry, 0.035, 8, 6), lantern, x * 1.1, 0.86, z * 1.1)));
  }
  const core = emberCore(root, 0, top + 0.61, 0.36, 0, [lantern]);
  return { root, height: 1.4, update: core };
}

/** Lifted onto a dais; four horn-like stone claws curve in over it, red gems at their tips. */
export function heart(root: THREE.Group): BuildingModel {
  base(root, 3, 0x3a1a1a);
  const top = dais(root, 1, [0x3a3038, 0x4a3e46]);
  const tip = mat(0xff2233, { emissive: 0xff2233, emissiveIntensity: 2.5, roughness: 0.4 });
  for (const [x, z] of CORNERS) {
    const pts = clawPoints(x, z, 2.3, 1.15, 0.4);
    for (let i = 0; i < 5; i++) taper(root, pts[i], pts[i + 1], 0.13 * (1 - i / 5.5), 0.13 * (1 - (i + 1) / 5.5), stone(0x4a3e46));
    gem(root, ...pts[5], 0.07, tip, 1.6);
  }
  const core = emberCore(root, 1, top + 0.99, 0.44, 2, [tip]);
  return { root, height: 2.5, update: core };
}

/** The sagging chains from the four pillars to the Inferno Core, links merged into one mesh. */
function chains(orbY: number, radius: number): THREE.BufferGeometry {
  return merged(`chains:${orbY}`, () =>
    CORNERS.flatMap(([x, z]) => {
      const a: V3 = [x * 1.1, 2.25, z * 1.1];
      const b: V3 = [x * radius * 0.7, orbY + 0.1, z * radius * 0.7];
      return Array.from({ length: 10 }, (_, i) => {
        const f = i / 9;
        return new THREE.TorusGeometry(0.045, 0.012, 6, 10)
          .rotateX(i % 2 ? 0 : Math.PI / 2)
          .rotateY(Math.atan2(x, z))
          .translate(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - Math.sin(f * Math.PI) * 0.35, a[2] + (b[2] - a[2]) * f);
      });
    }),
  );
}

/** Bigger and hotter, held by four sagging chains from banded pillars as if it would break free; lava runnels beat across the dais. */
export function chainedCore(root: THREE.Group): BuildingModel {
  base(root, 3, 0x2a1a1a);
  const top = dais(root, 2, [0x2e2630, 0x3a3038]);
  const tip = mat(0xff2233, { emissive: 0xff2233, emissiveIntensity: 2.5, roughness: 0.41 });
  const lava = mat(0xff5a10, { emissive: 0xff5a10, emissiveIntensity: 2.2, roughness: 0.5 });
  lavaRunnels(root, lava);
  for (const [x, z] of CORNERS) {
    box(root, x * 1.15, z * 1.15, 0.06, 0.3, 2.3, 0.3, stone(0x3a3038));
    for (const y of [0.6, 1.5]) box(root, x * 1.15, z * 1.15, y, 0.34, 0.08, 0.34, metal(0x4a4a54));
    gem(root, x * 1.15, 2.45, z * 1.15, 0.12, tip, 1.4);
  }
  const orbY = top + 1.25;
  add(root, part(chains(orbY, 0.5), metal(0x7a7080)));
  const core = emberCore(root, 2, orbY, 0.5, 3, [tip, lava]);
  return { root, height: 2.7, update: core };
}

/** An obsidian ziggurat with huge black horns; the fire turns violet, soulfire wisps circle and a crown of gems turns above. */
export function abyssalHeart(root: THREE.Group): BuildingModel {
  base(root, 3, 0x140a10);
  const top = dais(root, 3, [OBSIDIAN, 0x2a1a26]);
  const lava = mat(0xb040ff, { emissive: 0xb040ff, emissiveIntensity: 2.2, roughness: 0.5 });
  lavaRunnels(root, lava);
  const horn = mat(0x3a2232, { roughness: 0.3, metalness: 0.4 });
  const tip = mat(0xff6080, { emissive: 0xff6080, emissiveIntensity: 2.5, roughness: 0.4 });
  for (const [x, z] of CORNERS) {
    const pts = clawPoints(x, z, 3.2, 1.2, 0.45);
    for (let i = 0; i < 5; i++) taper(root, pts[i], pts[i + 1], 0.16 * (1 - i / 5.5), 0.16 * (1 - (i + 1) / 5.5), horn);
    gem(root, ...pts[5], 0.08, tip, 1.6);
  }
  const orbY = top + 1.46;
  const souls = add(root, new THREE.Group());
  souls.position.y = orbY;
  for (const [x, z] of around(7, 1.1)) lamp(souls, x, 0, z, 0.05, 0x7af0c0, 3);
  const crown = add(root, new THREE.Group());
  crown.position.y = orbY + 0.91;
  for (const [x, z] of around(5, 0.3)) gem(crown, x, 0, z, 0.07, glow(0xff6080, 2.5), 2.2);
  const core = emberCore(root, 3, orbY, 0.56, 2, [tip, lava]);
  return {
    root,
    height: 3.4,
    update(t, b) {
      core(t, b);
      souls.rotation.y = t * 0.6;
      souls.children.forEach((s, k) => (s.position.y = Math.sin(t * 2 + k) * 0.15));
      crown.rotation.y = -t * 0.4;
    },
  };
}

// ---- the heroes' portal ----

/** Arch width, height, depth and how far it stands back; the swirl the renderer lays over it is sized to the opening (`PORTAL_OPENING`). */
const ARCH_W = 2.1;
const ARCH_H = 2.7;
const ARCH_Z = -0.3;
const ARCH_DEPTH = 0.4;
/** Width, height and centre of the arch's opening, for the renderer's swirl. */
export const PORTAL_OPENING = { width: ARCH_W - 0.6, height: ARCH_H - 0.4, y: 0.06 + (ARCH_H - 0.4) * 0.5, z: ARCH_Z };

function archShape(w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(-w / 2, h - w * 0.5);
  s.quadraticCurveTo(-w / 2, h - w * 0.05, 0, h);
  s.quadraticCurveTo(w / 2, h - w * 0.05, w / 2, h - w * 0.5);
  s.lineTo(w / 2, 0);
  s.lineTo(-w / 2, 0);
  return s;
}

let swirl: { texture: THREE.DataTexture; material: THREE.MeshBasicMaterial } | undefined;

/** The hero light turning in the arch: one texture and material, turned and faded by the one portal there is. */
function portalSwirl(): NonNullable<typeof swirl> {
  if (swirl) return swirl;
  const texture = paint(128, (u, v) => {
    const x = u - 0.5;
    const y = v - 0.5;
    const r = Math.hypot(x, y);
    const c = Math.max(0, 1 - r * 1.9);
    const g = Math.min(1, c * 0.6 + (0.5 + 0.5 * Math.sin(Math.atan2(y, x) * 3 + r * 22)) * c * 0.8);
    return [150 + 105 * g, 190 + 65 * g, 255].map((k) => k * (0.35 + g * 0.65));
  });
  texture.center.set(0.5, 0.5);
  swirl = { texture, material: new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }) };
  return swirl;
}

/** How the heroes' next wave stands, set by the renderer every frame. */
const portalWave = { strength: 0, charge: 0, calm: true };

/**
 * Tells the portal about the waves: `sent` waves so far (it grows more ornate as they get stronger), `charge` 0..1 as
 * the next one draws near (its runes light up one by one and its swirl speeds up), and `calm` before the first wave and in
 * the breaks between waves, until the next one draws near.
 */
export function setPortalWave(sent: number, charge: number, calm: boolean): void {
  portalWave.strength = sent >= 14 ? 2 : sent >= 6 ? 1 : 0;
  portalWave.charge = charge;
  portalWave.calm = calm && charge === 0;
}

/**
 * A clean pale pointed arch of the heroes: blue banners with the sun-and-sword, a keystone emblem and runes that count
 * down to the next wave; cold braziers from the middle waves on, and a gold sun disc over the siege waves.
 */
export function portal(root: THREE.Group): BuildingModel {
  base(root, 3, 0x3a3a44);
  const pale = mat(0xd0d6e0, { roughness: 0.45, metalness: 0.1 });
  const gold = metal(0xf2c94c);
  add(root, part(merged('flags', () => Array.from({ length: 9 }, (_, i) => new THREE.BoxGeometry(0.56, 0.03, 0.56).translate(-0.6 + (i % 3) * 0.6, 0.075, 0.3 + Math.floor(i / 3) * 0.38))), mat(0x9aa0ac, { roughness: 0.5 }))).receiveShadow = true;
  const arch = add(
    root,
    part(
      shape('arch', () => {
        const outer = archShape(ARCH_W, ARCH_H);
        outer.holes.push(archShape(ARCH_W - 0.6, ARCH_H - 0.4));
        return new THREE.ExtrudeGeometry(outer, { depth: ARCH_DEPTH, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 }).translate(0, 0.06, -ARCH_DEPTH / 2);
      }),
      pale,
      0,
      0,
      ARCH_Z,
    ),
  );
  arch.receiveShadow = true;
  for (const x of [-1, 1]) box(root, x * (ARCH_W / 2 - 0.15), ARCH_Z, 0.06, 0.5, 0.25, 0.6, mat(0xa8b0bc, { roughness: 0.5 }));
  const { texture, material: surface } = portalSwirl();
  const opening = shape('opening', () => {
    const g = new THREE.ShapeGeometry(archShape(ARCH_W - 0.6, ARCH_H - 0.4), 24);
    const uv = g.attributes.uv;
    const pos = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / (ARCH_W - 0.6) + 0.5, pos.getY(i) / (ARCH_H - 0.4));
    return g;
  });
  add(root, shadowless(part(opening, surface, 0, 0.06, ARCH_Z)));
  const emblem = add(root, new THREE.Group());
  emblem.position.set(0, ARCH_H - 0.25, ARCH_Z + ARCH_DEPTH / 2 + 0.04);
  emblem.rotation.x = Math.PI / 2;
  cyl(emblem, 0, 0, -0.02, 0.04, 0.2, 0.2, mat(0x2f5fb8), 20);
  cyl(emblem, 0, 0, -0.01, 0.05, 0.09, 0.09, glow(0xf2c94c, 1.6), 16);
  box(emblem, 0, 0, 0.02, 0.03, 0.02, 0.36, metal(0xe8eef8));
  const cloth = flatShape('pennon', [[0, 0], [0.34, 0], [0.34, -0.7], [0.17, -0.58], [0, -0.7]]);
  const banners = [-1, 1].map((x) => {
    const pole = add(root, new THREE.Group());
    pole.position.set(x * (ARCH_W / 2 + 0.3), 0, 0.1);
    cyl(pole, 0, 0, 0.06, 1.9, 0.025, 0.025, mat(0x8a7a60), 6);
    ball(pole, 0, 1.96, 0, 0.04, gold);
    const flag = add(pole, part(cloth, mat(0x2f5fb8, { side: THREE.DoubleSide }), -0.17, 1.85, 0.03));
    ball(pole, 0, 1.55, 0.05, 0.06, gold).scale.z = 0.2;
    return flag;
  });
  const trim = add(
    root,
    part(
      shape('archTrim', () => {
        const points = archShape(ARCH_W - 0.12, ARCH_H - 0.08)
          .getPoints(24)
          .slice(1, -1)
          .map((p) => new THREE.Vector3(p.x, p.y + 0.06, 0));
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 40, 0.02, 5);
      }),
      gold,
      0,
      0,
      ARCH_Z + ARCH_DEPTH / 2 + 0.03,
    ),
  );
  const braziers = [-1, 1].map((x) => {
    const stand = add(root, new THREE.Group());
    stand.position.set(x * (ARCH_W / 2 + 0.3), 0, 0.9);
    cyl(stand, 0, 0, 0.06, 0.4, 0.13, 0.1, mat(0xa8b0bc), 8);
    cyl(stand, 0, 0, 0.46, 0.08, 0.1, 0.16, metal(0xc8a040), 10);
    const fire = add(stand, shadowless(part(geo(THREE.ConeGeometry, 0.1, 0.32, 8), basic({ color: 0xbfe0ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0.7, 0)));
    return { stand, fire };
  });
  const sun = add(root, new THREE.Group());
  sun.position.set(0, ARCH_H + 0.3, ARCH_Z - 0.1);
  add(sun, part(geo(THREE.TorusGeometry, 0.45, 0.03, 6, 28), mat(0xf2c94c, { metalness: 0.9, roughness: 0.3, emissive: 0xf2c94c, emissiveIntensity: 0.6 })));
  add(sun, part(merged('sunRays', () => around(12, 0.62).map(([x, y], i) => new THREE.BoxGeometry(0.04, i % 2 ? 0.25 : 0.4, 0.02).rotateZ(Math.atan2(y, x) - Math.PI / 2).translate(x, y, 0))), gold));
  const runeOn = glow(0xbfe0ff, 2.5);
  const runeOff = glow(0xbfe0ff, 0.15);
  const runes = Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI - (i / 8) * Math.PI;
    return add(root, shadowless(part(geo(THREE.BoxGeometry, 0.1, 0.1, 0.03), runeOff, Math.cos(a) * (ARCH_W / 2 + 0.1), 0.06 + ARCH_H * 0.5 + Math.sin(a) * ARCH_H * 0.5, ARCH_Z + ARCH_DEPTH / 2 + 0.05)));
  });
  let spinAt = 0;
  let last = 0;
  return {
    root,
    height: ARCH_H + 0.7,
    update(t) {
      const dt = Math.min(0.1, Math.max(0, t - last));
      last = t;
      const { strength, charge, calm } = portalWave;
      const charging = charge > 0;
      spinAt += dt * (calm ? 0.2 : charging ? 0.8 + charge * 1.7 : 0.8);
      texture.rotation = -spinAt;
      surface.opacity = calm ? 0.25 + 0.05 * Math.sin(t) : charging ? 0.8 + 0.2 * Math.sin(t * 8) * charge : 0.92;
      banners.forEach((b, i) => (b.rotation.y = Math.sin(t * 1.6 + i) * (calm ? 0.03 : 0.15)));
      runes.forEach((r, i) => (r.material = charge * 9 > i + 0.5 ? runeOn : runeOff));
      trim.visible = strength >= 1;
      for (const { stand, fire } of braziers) {
        stand.visible = strength >= 1;
        fire.visible = !calm;
        fire.scale.set(1, 1 + Math.sin(t * 14 + stand.position.x) * 0.2, 1);
      }
      sun.visible = strength >= 2;
      sun.rotation.z = t * 0.15;
    },
  };
}

// ---- Burrow: grows with its upgrade level ----

/** A dark door in a timber frame with an ember glow inside it, turned to face `yaw`. */
function door(root: THREE.Object3D, x: number, z: number, yaw: number, w: number, h: number): void {
  const g = add(root, new THREE.Group());
  g.position.set(x, 0.08, z);
  g.rotation.y = yaw;
  box(g, 0, 0, 0, w, h, 0.04, mat(0x050203));
  add(g, shadowless(part(geo(THREE.BoxGeometry, w * 0.7, h * 0.5, 0.01), glow(0xff8030, 0.6), 0, h * 0.25, 0.022)));
  for (const s of [-1, 1]) box(g, s * (w / 2 + 0.03), 0.02, 0, 0.06, h + 0.05, 0.07, mat(WOOD));
  box(g, 0, 0.02, h, w + 0.22, 0.07, 0.09, mat(WOOD)).rotation.z = 0.05;
}

const EARTH = 0x6a4a34;

/**
 * An earthen mound with a framed door, lanterns and a rent pot whose gold grows until the Burrow pays out.
 * Each level adds a stone ring, chimneys, side mounds and finally turrets and a central keep.
 */
function burrowLevel(root: THREE.Group, level: number): BuildingModel {
  base(root, 2, [0x3a2a20, 0x3a2a20, 0x3a2a20, 0x2e221a][level]);
  const R = [0.72, 0.78, 0.74, 0.8][level];
  const H = [0.55, 0.85, 0.95, 1.05][level];
  const earth = stone(EARTH);
  if (level >= 1) cyl(root, 0, 0, 0.06, 0.16, R + 0.16, R + 0.12, stone(0x6a5a50), 22);
  if (level === 3) {
    for (const [x, z] of CORNERS) {
      cyl(root, x * 0.8, z * 0.8, 0.06, 0.55, 0.13, 0.12, stone(0x4a4048), 8);
      cyl(root, x * 0.8, z * 0.8, 0.61, 0.2, 0.15, 0, mat(0x5a3a2a), 8);
      lamp(root, x * 0.8, 0.5, z * 0.8 + z * 0.13, 0.04, 0xff9030);
    }
  }
  dome(root, 0, -0.05, 0.06, R, H, earth);
  if (level >= 2) {
    dome(root, 0.6, -0.5, 0.06, 0.34, 0.4, stone(0x644834));
    dome(root, -0.62, 0.3, 0.06, 0.3, 0.34, stone(0x644834));
    door(root, 0.62, -0.17, 0, 0.16, 0.2);
  }
  if (level === 3) dome(root, 0, -0.05, 0.06, 0.42, H + 0.3, stone(0x6a4c36));
  for (const [x, z] of around(5, R * 0.85, 0.4)) add(root, part(geo(THREE.DodecahedronGeometry, 0.06), stone(0x7a6a5c), x, 0.06 + H * 0.35, z - 0.05));
  door(root, 0, R * 0.92 - 0.05, 0, [0.3, 0.36, 0.38, 0.4][level], [0.3, 0.4, 0.42, 0.46][level]);
  if (level === 3) {
    door(root, -0.7, 0, -Math.PI / 2, 0.3, 0.36);
    door(root, 0.7, 0, Math.PI / 2, 0.3, 0.36);
  }
  let chimney: ((t: number) => void) | undefined;
  if (level >= 1) {
    const [x, y, z] = level === 3 ? [0, H + 0.36, -0.05] : [0.35, H * 0.72, -0.3];
    cyl(root, x, z, y, 0.32, 0.09, 0.07, stone(0x6a5a50), 8);
    const ember = lamp(root, x, y + 0.34, z, 0.05, 0xff7020, 2.5);
    const puffs = smoke(root, x, y + 0.4, z, 0x8a7a70);
    chimney = (t) => {
      ember.scale.setScalar(1 + Math.sin(t * 3) * 0.15);
      puffs(t);
    };
  }
  const lanterns = (level >= 1 ? [-0.85, 0.85] : [-0.85]).map((x) => lanternPole(root, x, 0.75));
  cyl(root, 0.45, 0.8, 0.06, 0.15, 0.08, 0.06, mat(0x8a4a2a), 12);
  const rent = add(root, part(geo(THREE.SphereGeometry, 0.055, 10, 8), goldPile(), 0.45, 0.2, 0.8));
  if (level >= 2) cyl(root, -0.5, 0.75, 0.06, 0.16, 0.18, 0, goldPile(), 10);
  const show = scaffold(root, 0.92, H + 0.2);
  const hurt = wounds(root, [[-0.3, H * 0.7, 0.2], [0.4, H * 0.5, 0.3], [0.1, H * 0.9, -0.3]]);
  return {
    root,
    height: [0.7, 1.05, 1.15, 1.7][level],
    update(t, b) {
      chimney?.(t);
      lanterns.forEach((l, k) => (l.rotation.z = Math.sin(t * 2 + k) * 0.12));
      rent.scale.setScalar(0.4 + 0.9 * Math.min(1, (b.payTimer ?? 0) / CONFIG.burrowPayInterval));
      show(b);
      hurt(t, b);
    },
  };
}

export function burrow(root: THREE.Group): BuildingModel {
  return burrowLevel(root, 0);
}

export function deepBurrow(root: THREE.Group): BuildingModel {
  return burrowLevel(root, 1);
}

export function warren(root: THREE.Group): BuildingModel {
  return burrowLevel(root, 2);
}

export function greatWarren(root: THREE.Group): BuildingModel {
  return burrowLevel(root, 3);
}

// ---- Stores: grow with each era ----

/** Six bays, one per resource: a cone of coins, stacked stone, iron ingots, a basket of glowing caps, crystals and soul jars. */
function bays(root: THREE.Group): void {
  cyl(root, -0.45, -0.4, 0.08, 0.26, 0.22, 0, goldPile(), 12);
  for (const [k, [x, y]] of [[-0.1, 0.08], [0, 0.08], [0.1, 0.08], [-0.05, 0.16], [0.05, 0.16]].entries()) box(root, x, -0.42, y, 0.11, 0.08, 0.1, stone(0x9a9488)).rotation.y = k * 0.3;
  for (const [k, [x, y]] of [[0.38, 0.08], [0.51, 0.08], [0.44, 0.125], [0.44, 0.17]].entries()) box(root, x, -0.4, y, 0.12, 0.04, 0.06, metal(0xb8c8dc)).rotation.y = (k % 2) * 0.1 + Math.floor(k / 2) * (Math.PI / 2);
  cyl(root, -0.45, 0.3, 0.08, 0.12, 0.1, 0.09, mat(0x6a4a2a), 10);
  for (const [x, z] of [[-0.5, 0.27], [-0.4, 0.3], [-0.46, 0.35]]) dome(root, x, z, 0.2, 0.045, 0.03, glow(0x30d0b0, 1.4));
  for (const [x, z] of [[-0.06, 0.3], [0, 0.3], [0.06, 0.32]]) gem(root, x, 0.16, z, 0.04, glow(0xff5ac8, 1.6), 2.4);
  for (const x of [0.39, 0.46, 0.53]) {
    cyl(root, x, 0.3, 0.08, 0.16, 0.05, 0.05, mat(0x6a40a0, { transparent: true, opacity: 0.55, roughness: 0.1 }), 10);
    lamp(root, x, 0.18, 0.3, 0.025, 0xa060ff, 3);
  }
}

/** A swinging crane that hoists a crate up and down. */
function crane(root: THREE.Group, x0: number, z0: number, x: number, z: number, top: number, low: number, load: THREE.Material): (t: number) => void {
  cyl(root, x0, z0, 0.08, top, 0.05, 0.04, mat(WOOD), 6);
  rod(root, [x0, top + 0.05, z0], [x, top, z], 0.035, mat(0x6a4a2a));
  const rope = rod(root, [x, top, z], [x, low, z], 0.008, mat(0xaaaaaa));
  const crate = box(root, x, z, low - 0.1, 0.2, 0.18, 0.2, load);
  return (t) => {
    const lift = (Math.sin(t * 0.6) + 1) * 0.15;
    crate.position.y = low - 0.01 + lift;
    rope.scale.y = top - low - lift;
    rope.position.y = top - rope.scale.y / 2;
  };
}

/** A timber palisade around open piles. */
export function stockpile(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2018);
  const wood = mat(0x6a4a2a);
  add(root, part(merged('palisade', () => [-0.82, -0.41, 0, 0.41, 0.82].flatMap((p) => [[p, -0.82], [p, 0.82], [-0.82, p], [0.82, p]].map(([x, z]) => new THREE.CylinderGeometry(0.03, 0.035, 0.34, 6).translate(x, 0.25, z)))), wood));
  for (const y of [0.2, 0.32]) for (const s of [-1, 1]) {
    box(root, 0, s * 0.82, y, 1.66, 0.03, 0.03, wood);
    box(root, s * 0.82, 0, y, 0.03, 0.03, 1.66, wood);
  }
  bays(root);
  const show = scaffold(root, 0.92, 0.5);
  return { root, height: 0.45, update: (_t, b) => show(b) };
}

/** Walls of the given height and colour on three sides, lower at the front so the piles show. */
function storeWalls(root: THREE.Group, h: number, material: THREE.Material): void {
  box(root, 0, -0.78, 0.08, 1.7, h, 0.14, material);
  for (const x of [-1, 1]) box(root, x * 0.78, 0, 0.08, 0.14, h, 1.42, material);
  box(root, 0, 0.78, 0.08, 1.7, h * 0.55, 0.14, material);
}

export function storage(root: THREE.Group): BuildingModel {
  base(root, 2, 0x3a3030);
  storeWalls(root, 0.25, stone(0x6a5a50));
  bays(root);
  const show = scaffold(root, 0.92, 0.6);
  const hurt = wounds(root, [[-0.6, 0.35, -0.7], [0.7, 0.3, 0.2]]);
  return {
    root,
    height: 0.6,
    update(t, b) {
      show(b);
      hurt(t, b);
    },
  };
}

export function hoardYard(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2e2a2e);
  storeWalls(root, 0.45, stone(0x5a5058));
  for (const [x, z] of CORNERS) {
    box(root, x * 0.8, z * 0.8, 0.08, 0.22, 0.8, 0.22, stone(0x4a4048));
    lamp(root, x * 0.8, 0.93, z * 0.8, 0.04, 0xff9030);
  }
  bays(root);
  const hoist = crane(root, 0.75, -0.6, -0.05, -0.1, 1.5, 1.0, metal(0x9aa8b8));
  const show = scaffold(root, 0.92, 1.2);
  const hurt = wounds(root, [[-0.6, 0.55, -0.7], [0.7, 0.5, 0.2], [0, 0.3, 0.6]]);
  return {
    root,
    height: 1.6,
    update(t, b) {
      hoist(t);
      show(b);
      hurt(t, b);
    },
  };
}

export function abyssalVault(root: THREE.Group): BuildingModel {
  base(root, 2, 0x140e14);
  storeWalls(root, 0.6, mat(0x2a1a30, { roughness: 0.3, metalness: 0.3 }));
  for (const [x, z] of CORNERS) {
    cyl(root, x * 0.8, z * 0.8, 0.08, 1.3, 0.15, 0.13, stone(0x2a1a26), 8);
    cyl(root, x * 0.8, z * 0.8, 1.38, 0.42, 0.18, 0, mat(0x3e2a48), 4);
    lamp(root, x * 0.8, 1.0, z * 0.8 + z * 0.14, 0.04, 0x7af0c0, 3);
  }
  for (const x of [-0.12, 0, 0.12]) rod(root, [x, 0.1, 0.86], [x, 0.62, 0.86], 0.014, metal(0x6a6070));
  bays(root);
  const show = scaffold(root, 0.92, 1.4);
  const hurt = wounds(root, [[-0.6, 0.7, -0.7], [0.7, 0.6, 0.2], [0, 0.4, 0.6]]);
  return {
    root,
    height: 1.8,
    update(t, b) {
      show(b);
      hurt(t, b);
    },
  };
}

// ---- Fungus farm: grows with each era ----

/** One cap material for every farm, so the whole crop breathes together. */
const crop = () => mat(0x30d0b0, { emissive: 0x30d0b0, emissiveIntensity: 1.3, roughness: 0.5 });

function cropMushroom(root: THREE.Object3D, x: number, z: number, y0: number, h: number, r: number): THREE.Mesh {
  cyl(root, x, z, y0, h, r * 0.25, r * 0.18, mat(0xd8d0b8), 6);
  const cap = dome(root, x, z, y0 + h, r, r * 0.55, crop());
  cap.castShadow = false;
  return cap;
}

/** Glowing spores drifting up from the crop. */
function spores(root: THREE.Group, count: number, spread: number, top: number): (t: number) => void {
  const motes = Array.from({ length: count }, (_, k) => lamp(root, Math.cos(k * 2.4) * spread * ((k % 3) + 1) / 3, 0.3, Math.sin(k * 2.4) * spread * ((k % 3) + 1) / 3, 0.022, 0xa0fff0, 3));
  return (t) =>
    motes.forEach((m, k) => {
      const p = (t * 0.12 + k * 0.23) % 1;
      m.position.y = 0.2 + p * top;
      m.visible = p < 0.9;
    });
}

/**
 * Glowing fungus in tilled earth: a wild patch, timber planters with a water trough, a terrace around a great mushroom,
 * and a giant canopy mushroom hung with spore lanterns. A claim flag stands while it has priority.
 */
function farmEra(root: THREE.Group, era: number): BuildingModel {
  base(root, 2, 0x221a12);
  box(root, 0, 0, 0.08, 1.8, 0.03, 1.8, stone(0x3a2a1c));
  const caps: THREE.Mesh[] = [];
  const cap = crop() as THREE.MeshStandardMaterial;
  const wood = mat(0x6a4a2a);
  if (era === 0) {
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4;
      const r = 0.25 + (i % 4) * 0.17;
      caps.push(cropMushroom(root, Math.cos(a) * r, Math.sin(a) * r, 0.1, 0.1 + (i % 3) * 0.04, 0.08 + (i % 2) * 0.03));
    }
  } else {
    for (const z of era === 1 ? [-0.55, 0, 0.55] : era === 2 ? [0.25, 0.65] : [0.62]) {
      box(root, 0, z, 0.09, 1.55, 0.1, 0.36, wood);
      box(root, 0, z, 0.19, 1.45, 0.02, 0.3, stone(0x3a2618));
      for (let i = 0; i < 5; i++) caps.push(cropMushroom(root, -0.6 + i * 0.3, z, 0.2, 0.1 + ((i + 1) % 3) * 0.04, 0.09));
    }
    if (era === 1) {
      box(root, 0.86, 0, 0.08, 0.15, 0.14, 1.4, mat(0x4a3a2a));
      box(root, 0.86, 0, 0.21, 0.09, 0.02, 1.3, mat(0x3a80b0, { roughness: 0.1, metalness: 0.2 }));
    }
  }
  if (era >= 2) {
    box(root, 0, -0.55, 0.08, 1.7, 0.28, 0.5, stone(0x4a3a2a));
    for (const x of [-0.6, -0.3, 0.3, 0.6]) caps.push(cropMushroom(root, x, -0.55, 0.36, 0.14, 0.11));
    const H = era === 3 ? 1.4 : 0.75;
    const R = era === 3 ? 0.72 : 0.4;
    cyl(root, 0, -0.1, 0.08, H, 0.18, 0.1, mat(0xd8d0b8), 10);
    dome(root, 0, -0.1, 0.08 + H, R, R * 0.45, mat(0x1a5a4e, { emissive: 0x30d0b0, emissiveIntensity: 0.35, roughness: 0.6 }));
    const gills = add(root, part(geo(THREE.CircleGeometry, R * 0.95, 20), mat(0x1a6a5a, { side: THREE.DoubleSide }), 0, 0.07 + H, -0.1));
    gills.rotation.x = Math.PI / 2;
    if (era === 3) {
      for (const [x, z] of around(6, R * 0.7)) {
        rod(root, [x, 0.08 + H, z - 0.1], [x, H - 0.17, z - 0.1], 0.005, mat(0xa0e0d0));
        lamp(root, x, H - 0.2, z - 0.1, 0.035, 0xd0fff0, 3);
      }
    }
  }
  const drift = spores(root, 3 + era * 2, 0.7, 0.5 + era * 0.3);
  const flag = claimFlag(root, -0.75, 0.75, [0.55, 0.65, 0.95, 1.2][era]);
  const show = scaffold(root, 0.92, [0.4, 0.5, 0.9, 1.5][era]);
  const hurt = wounds(root, [[-0.5, 0.2, 0.3], [0.5, 0.2, -0.3]]);
  return {
    root,
    height: [0.35, 0.45, 1.1, 1.8][era],
    update(t, b) {
      cap.emissiveIntensity = 1.1 + Math.sin(t * 1.3) * 0.25;
      caps.forEach((c, i) => (c.scale.x = c.scale.z = 1 + Math.sin(t * 1.5 + i) * 0.04));
      drift(t);
      flag(t, b);
      show(b);
      hurt(t, b);
    },
  };
}

export function wildPatch(root: THREE.Group): BuildingModel {
  return farmEra(root, 0);
}

export function farm(root: THREE.Group): BuildingModel {
  return farmEra(root, 1);
}

export function terracedGrove(root: THREE.Group): BuildingModel {
  return farmEra(root, 2);
}

export function canopyGrove(root: THREE.Group): BuildingModel {
  return farmEra(root, 3);
}

// ---- Quarry: grows with each era ----

/**
 * Raw boulders; then a gantry lowering cut blocks; a stepped rock face with a crane; and a rune-cut face with an
 * iron drill rig and a cart on rails. A claim flag stands while it has priority.
 */
function quarryEra(root: THREE.Group, era: number): BuildingModel {
  base(root, 2, 0x2a2622);
  const rock = stone(era === 3 ? 0x4a4048 : 0x8a8070);
  const cut = stone(0x9a9080);
  let swing: ((t: number) => void) | undefined;
  if (era === 0) {
    for (const [x, z, r] of [[-0.45, -0.35, 0.28], [0.35, -0.4, 0.22], [0, 0.15, 0.32], [0.5, 0.45, 0.18], [-0.5, 0.5, 0.14]]) {
      add(root, part(geo(THREE.DodecahedronGeometry, r, 0), rock, x, 0.08 + r * 0.6, z)).rotation.set(x * 3, z * 5, 0);
    }
  }
  if (era >= 2) {
    const h = era === 3 ? 1.75 : 1.25;
    box(root, 0, -0.65, 0.08, 1.8, h, 0.5, rock);
    box(root, 0, -0.3, 0.08, 1.8, 0.55, 0.3, stone(era === 3 ? 0x3a3440 : 0x7a7060));
    box(root, 0.3, -0.39, 0.3, 0.6, 0.04, 0.02, stone(0x5a5248));
  }
  const runes =
    era === 3
      ? [[-0.6, 1.4], [-0.15, 1.1], [0.5, 1.5], [0.6, 0.85], [-0.5, 0.95]].map(([x, y]) => add(root, shadowless(part(geo(THREE.BoxGeometry, 0.12, 0.18, 0.02), glow(0x7af0c0, 2), x, y, -0.39))))
      : [];
  if (era >= 1) {
    box(root, -0.5, 0.4, 0.08, 0.36, 0.28, 0.36, cut);
    box(root, -0.48, 0.38, 0.36, 0.32, 0.24, 0.32, cut).rotation.y = 0.3;
    box(root, 0.5, 0.55, 0.08, 0.3, 0.24, 0.3, cut);
  }
  if (era === 1) {
    cyl(root, 0.7, -0.1, 0.08, 1.3, 0.05, 0.04, mat(WOOD), 6);
    box(root, 0, -0.1, 1.33, 1.5, 0.07, 0.07, mat(WOOD));
    swing = crane(root, -0.7, -0.1, 0, -0.1, 1.33, 0.85, cut);
  }
  if (era === 2) swing = crane(root, 0.75, -0.1, 0, 0.1, 1.5, 0.95, cut);
  let bit: THREE.Mesh | undefined;
  if (era === 3) {
    const iron = metal(0x4a4a54);
    for (const x of [-0.55, -0.05]) box(root, x, 0.05, 0.08, 0.08, 1.6, 0.08, iron);
    box(root, -0.3, 0.05, 1.61, 0.6, 0.1, 0.12, iron);
    cyl(root, -0.3, 0.05, 0.7, 0.5, 0.12, 0.12, metal(0x6a6a76), 10);
    bit = add(root, part(geo(THREE.ConeGeometry, 0.12, 0.35, 10), metal(0x9a9aa6), -0.3, 0.55, 0.05));
    bit.rotation.x = Math.PI;
    lamp(root, -0.3, 1.0, 0.18, 0.05, 0xff9030);
    for (const z of [0.68, 0.82]) rod(root, [-0.9, 0.1, z], [0.9, 0.1, z], 0.012, metal(0x6a6070));
    box(root, 0.4, 0.75, 0.12, 0.36, 0.16, 0.24, mat(0x4a3a30));
    box(root, 0.36, 0.75, 0.28, 0.14, 0.1, 0.12, cut);
  }
  const flag = claimFlag(root, 0.75, 0.75, [0.55, 0.9, 1.0, 1.2][era]);
  const show = scaffold(root, 0.92, [0.5, 1.1, 1.3, 1.8][era]);
  const hurt = wounds(root, [[-0.4, 0.6, -0.4], [0.5, 0.3, 0.4]]);
  return {
    root,
    height: [0.6, 1.4, 1.5, 2.0][era],
    update(t, b) {
      swing?.(t);
      if (bit) bit.rotation.y = t * 8;
      runes.forEach((r, k) => (r.visible = Math.sin(t * 1.5 + k * 1.7) > -0.6));
      flag(t, b);
      show(b);
      hurt(t, b);
    },
  };
}

export function quarry(root: THREE.Group): BuildingModel {
  return quarryEra(root, 0);
}

export function quarryYard(root: THREE.Group): BuildingModel {
  return quarryEra(root, 1);
}

export function cutFace(root: THREE.Group): BuildingModel {
  return quarryEra(root, 2);
}

export function runeQuarry(root: THREE.Group): BuildingModel {
  return quarryEra(root, 3);
}

// ---- Ember Brazier: grows with each era ----

/**
 * The relay's brazier: a pole on a timber tripod, then a stone shaft with a brass bowl, iron bands and turning rings,
 * and at last an obsidian spike with violet fire and crackling shards. Its flame and the ember floating above it burn
 * only once it is built.
 */
function brazierEra(root: THREE.Group, era: number): BuildingModel {
  base(root, 1, era === 3 ? 0x140a10 : 0x2a1a14);
  const H = [1.0, 1.35, 1.8, 2.3][era];
  const fireColor = era === 3 ? 0xc070ff : 0xffc040;
  if (era === 0) {
    cyl(root, 0, 0, 0.06, H, 0.05, 0.04, mat(WOOD), 6);
    for (const [x, z] of around(3, 0.2)) rod(root, [x, 0.06, z], [0, 0.36, 0], 0.025, mat(0x5a3a20));
    cyl(root, 0, 0, H - 0.06, 0.12, 0.09, 0.16, metal(0x3a3030), 10);
  } else {
    cyl(root, 0, 0, 0.06, 0.24, 0.3, 0.22, stone(era === 3 ? OBSIDIAN : 0x3a3030), 6);
    cyl(root, 0, 0, 0.3, H - 0.4, 0.13, 0.06, era === 3 ? mat(0x2a1a2a, { roughness: 0.35, metalness: 0.3 }) : stone(0x2a2028), 6);
    if (era >= 2) for (const y of [0.7, 1.1]) ring(root, 0, y, 0, 0.11, metal(0x6a6a76), 0.025);
    cyl(root, 0, 0, H - 0.12, 0.14, 0.12, 0.22, metal(0x6a4a20), 10);
  }
  const flame = add(root, shadowless(part(geo(THREE.ConeGeometry, 0.12, 0.34, 8), basic({ color: fireColor, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), 0, H + 0.15, 0)));
  const heart = lamp(root, 0, H + 0.04, 0, 0.07, fireColor, 3);
  const floating = era >= 1 ? gem(root, 0, H + 0.4, 0, 0.1 + era * 0.02, glow(fireColor, 3), 1.3) : undefined;
  const brass = mat(0x6a4a20, { metalness: 0.8, roughness: 0.3, emissive: era === 3 ? 0x40a080 : 0x6a3000, emissiveIntensity: 0.8 });
  const rings = era >= 2 ? [ring(root, 0, H + 0.2, 0, 0.26, brass, 0.02), ring(root, 0, H + 0.32, 0, 0.2, brass, 0.02)] : [];
  const shards = add(root, new THREE.Group());
  shards.position.y = H + 0.3;
  const bolts =
    era === 3
      ? around(3, 0.32).map(([x, z]) => {
          gem(shards, x, 0, z, 0.06, glow(SOUL, 2), 2);
          return zap(shards, [0, 0.1, 0], [x, 0, z]);
        })
      : [];
  const show = scaffold(root, 0.44, H);
  return {
    root,
    height: H + 0.55,
    update(t, b) {
      flame.visible = heart.visible = b.built;
      flame.scale.set(1 + Math.sin(t * 17) * 0.08, 1 + Math.sin(t * 11) * 0.2 + Math.sin(t * 3.7) * 0.1, 1);
      if (floating) {
        floating.visible = b.built;
        floating.position.y = H + 0.4 + Math.sin(t * 1.7) * 0.06;
        floating.rotation.y = t * 1.5;
      }
      rings.forEach((r, k) => (r.rotation.x = Math.PI / 2 + t * (0.8 + k * 0.3)));
      shards.rotation.y = -t * 0.9;
      bolts.forEach((bolt, k) => (bolt.visible = b.built && flicker(t, k)));
      show(b);
    },
  };
}

export function brazierPole(root: THREE.Group): BuildingModel {
  return brazierEra(root, 0);
}

export function relay(root: THREE.Group): BuildingModel {
  return brazierEra(root, 1);
}

export function ironBrazier(root: THREE.Group): BuildingModel {
  return brazierEra(root, 2);
}

export function abyssBeacon(root: THREE.Group): BuildingModel {
  return brazierEra(root, 3);
}

// ---- Research: the Archive, the Forge and the Bone Sanctum, busy while they research ----

const researching = (b: Building) => b.built && b.queue.length > 0;

/** Lancet windows on all four sides of a tier, merged into one mesh. */
function lancets(w: number, h: number, y: number, n: number): THREE.BufferGeometry {
  return merged(`lancets:${w}:${h}:${y}:${n}`, () =>
    [0, 1, 2, 3].flatMap((side) => {
      const a = (side * Math.PI) / 2;
      return Array.from({ length: n }, (_, j) => {
        const off = (j - (n - 1) / 2) * (w / (n + 0.5));
        return new THREE.BoxGeometry(0.13, h * 0.5, 0.02).rotateY(a).translate(Math.sin(a) * (w / 2 + 0.01) + Math.cos(a) * off, y + h * 0.5, Math.cos(a) * (w / 2 + 0.01) - Math.sin(a) * off);
      });
    }),
  );
}

/** Candles: tiny flames that flicker. */
function candles(root: THREE.Group, spots: [number, number][]): (t: number) => void {
  const flames = spots.map(([x, z]) => {
    cyl(root, x, z, 0.08, 0.14, 0.03, 0.025, mat(0xe8dcc0), 8);
    return lamp(root, x, 0.25, z, 0.02, 0xffb040, 3);
  });
  return (t) => flames.forEach((f, k) => f.scale.set(1, 1.6 + Math.sin(t * 13 + k) * 0.3, 1));
}

/**
 * A violet-windowed tower of stacked tiers under a pyramid roof with a floating orb, a lectern and candles at its foot.
 * While it researches its windows burn brighter and loose pages circle it.
 */
function archiveEra(root: THREE.Group, era: number): BuildingModel {
  base(root, 2, 0x221a2a);
  const calm = glow(0xa060ff, 0.8);
  const bright = glow(0xa060ff, 1.8);
  const windows: THREE.Mesh[] = [];
  let y = 0.08;
  [[1.35, 0.9], [1.0, 0.7], [0.72, 0.6]].slice(0, era + 1).forEach(([w, h], k) => {
    box(root, 0, 0, y, w, h, w, stone(k % 2 ? 0x342e42 : 0x3a3448));
    windows.push(add(root, shadowless(part(lancets(w, h, y, k === 0 ? 3 : 2), calm))));
    for (const [x, z] of CORNERS) box(root, (x * w) / 2, (z * w) / 2, y, 0.12, h * 0.85, 0.12, stone(0x2a2438));
    y += h;
  });
  const roofWidth = [1.35, 1.0, 0.72][era] + 0.15;
  const top = add(root, part(geo(THREE.ConeGeometry, roofWidth * 0.75, 0.8, 4), mat(0x2a1a3a), 0, y + 0.4, 0));
  top.rotation.y = Math.PI / 4;
  const orb = lamp(root, 0, y + 1.05, 0, 0.13 + era * 0.03, era === 2 ? 0x7af0c0 : SOUL, 2.5);
  const runes = era === 2 ? ring(root, 0, y + 1.05, 0, 0.4, glow(0x7af0c0, 2), 0.015) : undefined;
  const books = add(root, new THREE.Group());
  books.position.y = 1.0;
  if (era >= 1) for (const [k, [x, z]] of around(5, 0.85).entries()) box(books, x, z, 0, 0.14, 0.05, 0.1, mat([0x8a3a2a, 0x2a4a8a, 0x5a2a6a][k % 3]));
  cyl(root, 0.55, 0.88, 0.08, 0.3, 0.05, 0.03, mat(0x3a2418), 6);
  box(root, 0.55, 0.88, 0.38, 0.22, 0.03, 0.16, mat(0xe8dcb8, { emissive: 0x6a40a0, emissiveIntensity: 1 })).rotation.x = -0.4;
  const flames = candles(root, [[-0.6, 0.86], [-0.48, 0.9], [0.84, 0.84]]);
  const pages = Array.from({ length: 8 }, () => add(root, part(geo(THREE.BoxGeometry, 0.1, 0.005, 0.13), mat(0xf0e8d0, { emissive: 0x302040, emissiveIntensity: 1 }))));
  const show = scaffold(root, 0.92, y + 0.6);
  const hurt = wounds(root, [[-0.5, 0.6, 0.6], [0.4, y * 0.8, 0.3], [0, y - 0.2, -0.3]]);
  return {
    root,
    height: y + 1.25,
    update(t, b) {
      const busy = researching(b);
      for (const w of windows) w.material = busy ? bright : calm;
      orb.position.y = y + 1.05 + Math.sin(t * 2) * 0.06;
      runes?.rotation.set(Math.PI / 2 + Math.sin(t * 0.7) * 0.3, Math.cos(t * 0.5) * 0.3, t);
      books.rotation.y = t * 0.5;
      books.children.forEach((book, k) => (book.position.y = Math.sin(t * 2 + k) * 0.1));
      pages.forEach((p, k) => {
        p.visible = busy;
        const a = t * 0.8 + k * 0.785;
        p.position.set(Math.cos(a) * 1.0 * 0.85, 0.8 + Math.sin(t * 1.3 + k) * 0.3 + k * 0.06, Math.sin(a) * 0.85);
        p.rotation.set(Math.sin(t * 3 + k), a, Math.cos(t * 2 + k) * 0.5);
      });
      flames(t);
      show(b);
      hurt(t, b);
    },
  };
}

export function archive(root: THREE.Group): BuildingModel {
  return archiveEra(root, 0);
}

export function tieredArchive(root: THREE.Group): BuildingModel {
  return archiveEra(root, 1);
}

export function forbiddenLibrary(root: THREE.Group): BuildingModel {
  return archiveEra(root, 2);
}

/**
 * A smithy: a furnace with a glowing mouth and one or two chimneys, an anvil with a glowing bar, bellows and a quench
 * trough, and a Gnasher smith in an apron who hammers, pumps and throws sparks while the Forge researches.
 * The Abyss Foundry adds an obsidian furnace veined with lava and a swinging crucible on a gantry.
 */
function forgeEra(root: THREE.Group, era: number): BuildingModel {
  base(root, 2, era === 2 ? 0x140e10 : 0x2a2420);
  const masonry = era === 2 ? mat(0x2a1e28, { roughness: 0.35, metalness: 0.2 }) : stone(0x4a3e38);
  const h = [1.7, 2.1, 2.5][era];
  const fires = (era === 0 ? [0.5] : [-0.5, 0.5]).map((x) => {
    cyl(root, x, -0.5, 0.08, h, 0.2 + era * 0.02, 0.16 + era * 0.02, era === 2 ? masonry : stone(0x3a302a), 8);
    return { fire: lamp(root, x, h + 0.16, -0.5, 0.1 + era * 0.02, era === 2 ? 0xff5a10 : 0xff9030, 3), smoke: smoke(root, x, h + 0.3, -0.5, 0x4a4040) };
  });
  box(root, 0, -0.25, 0.08, 1.5, 0.85, 1.0, masonry);
  const mouth = add(root, shadowless(part(geo(THREE.BoxGeometry, 0.5, 0.36, 0.02), glow(0xff7020, 2.5), 0, 0.34, 0.26)));
  const glowing = glow(0xff7020, 2.5);
  const roar = glow(0xff7020, 3.6);
  if (era === 2) {
    rod(root, [-0.6, 0.15, 0.26], [-0.4, 0.9, 0.26], 0.015, glow(0xff5a10, 2.5));
    rod(root, [0.6, 0.2, 0.26], [0.35, 1.0, 0.26], 0.015, glow(0xff5a10, 2.5));
  }
  const iron = metal(0x4a4a54);
  box(root, 0.45, 0.7, 0.08, 0.12, 0.16, 0.12, iron);
  box(root, 0.45, 0.7, 0.24, 0.34, 0.08, 0.16, iron);
  add(root, part(geo(THREE.ConeGeometry, 0.06, 0.14, 6), iron, 0.67, 0.28, 0.7)).rotation.z = -Math.PI / 2;
  add(root, shadowless(part(geo(THREE.BoxGeometry, 0.2, 0.025, 0.04), glow(0xffa040, 2.5), 0.45, 0.33, 0.7)));
  const bellows = add(root, new THREE.Group());
  bellows.position.set(-0.75, 0.2, 0.3);
  bellows.rotation.y = 0.4;
  const leather = mat(0x6a4424);
  const lid = box(bellows, 0, 0, 0.045, 0.36, 0.03, 0.24, leather);
  box(bellows, 0, 0, -0.055, 0.36, 0.03, 0.24, leather);
  if (era >= 1) {
    box(root, -0.45, 0.75, 0.08, 0.5, 0.14, 0.25, stone(0x5a4e48));
    box(root, -0.45, 0.75, 0.22, 0.44, 0.01, 0.2, mat(0x2a4a6a, { roughness: 0.1, metalness: 0.3 }));
  }
  let crucible: THREE.Group | undefined;
  if (era === 2) {
    for (const x of [-1, 1]) box(root, x * 0.75, 0.3, 0.08, 0.06, 1.4, 0.06, iron);
    box(root, 0, 0.3, 1.45, 1.56, 0.06, 0.06, iron);
    crucible = add(root, new THREE.Group());
    crucible.position.set(0, 1.45, 0.3);
    rod(crucible, [0, 0, 0], [0, -0.3, 0], 0.01, iron);
    cyl(crucible, 0, 0, -0.5, 0.2, 0.11, 0.16, iron, 12);
    cyl(crucible, 0, 0, -0.31, 0.01, 0.14, 0.14, glow(0xff7020, 3), 12);
  }
  const smith = add(root, new THREE.Group());
  smith.position.set(0.75, 0.08, 0.78);
  smith.rotation.y = -2.0;
  const hide = mat(0x7a3a2a, { roughness: 0.8 });
  ball(smith, 0, 0.22, 0, 0.17, hide).scale.set(1, 1, 1.1);
  box(smith, 0, 0.16, 0.1, 0.22, 0.2, 0.04, mat(0x5a3a20));
  ball(smith, 0, 0.38, 0.12, 0.1, hide);
  for (const s of [-1, 1]) {
    spike(smith, [s * 0.06, 0.43, 0.1], [s * 0.13, 0.54, 0.05], 0.025, mat(BONE));
  }
  eyes(smith, 0.41, 0.21, 0.04, 0.018, 0xffe060);
  const arm = add(smith, new THREE.Group());
  arm.position.set(0.12, 0.3, 0.05);
  rod(arm, [0, 0, 0], [0, 0.05, 0.28], 0.012, mat(0x5a3a1a));
  box(arm, 0, 0.3, 0.03, 0.08, 0.06, 0.1, iron);
  const sparks = Array.from({ length: 5 }, () => lamp(root, 0.45, 0.35, 0.7, 0.018, 0xffd060, 3));
  const show = scaffold(root, 0.92, h * 0.8);
  const hurt = wounds(root, [[-0.4, 0.9, -0.2], [0.5, 1.2, -0.5], [0, 0.5, 0.3]]);
  return {
    root,
    height: h + 0.3,
    update(t, b) {
      const busy = researching(b);
      const swing = (t % 0.8) / 0.8;
      arm.rotation.x = busy ? (swing < 0.3 ? -1.4 + (swing / 0.3) * 2.0 : 0.6 - ((swing - 0.3) / 0.7) * 2.0) : -0.6;
      lid.position.y = busy ? 0.045 - Math.abs(Math.sin((t * Math.PI) / 0.8)) * 0.05 : 0.045;
      mouth.material = busy && swing < 0.5 ? roar : glowing;
      sparks.forEach((s, k) => {
        const p = (swing - 0.3) * 2.5;
        s.visible = busy && p > 0 && p < 1;
        const a = k * 1.3;
        s.position.set(0.45 + Math.cos(a) * p * 0.35, 0.35 + p * (0.5 - p * 0.4), 0.7 + Math.sin(a) * p * 0.3);
      });
      fires.forEach((f, k) => {
        f.fire.scale.setScalar(1 + Math.sin(t * 9 + k * 2) * 0.25);
        f.smoke(t);
      });
      if (crucible) crucible.rotation.z = Math.sin(t * 0.8) * (busy ? 0.4 : 0.06);
      show(b);
      hurt(t, b);
    },
  };
}

export function forge(root: THREE.Group): BuildingModel {
  return forgeEra(root, 0);
}

export function greatForge(root: THREE.Group): BuildingModel {
  return forgeEra(root, 1);
}

export function abyssFoundry(root: THREE.Group): BuildingModel {
  return forgeEra(root, 2);
}

/** Four curved bone ribs with knuckle joints, merged into one mesh. */
function ribs(): THREE.BufferGeometry {
  return merged('ribs', () =>
    CORNERS.flatMap(([x, z]) => {
      const pts = Array.from({ length: 6 }, (_, i): V3 => {
        const f = i / 5;
        const r = 0.62 - 0.42 * f * f;
        return [x * r, 0.1 + 1.6 * Math.sin((f * Math.PI) / 2), z * r];
      });
      const up = new THREE.Vector3(0, 1, 0);
      const bones = pts.slice(0, 5).map((a, i) => {
        const from = new THREE.Vector3(...a);
        const dir = new THREE.Vector3(...pts[i + 1]).sub(from);
        const g = new THREE.CylinderGeometry(0.06 * (1 - (i + 1) / 7), 0.06 * (1 - i / 7), dir.length(), 8);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize()));
        return g.translate(from.x + dir.x / 2, from.y + dir.y / 2, from.z + dir.z / 2);
      });
      const joints = [1, 2].map((i) => new THREE.TorusGeometry(0.07, 0.015, 6, 12).rotateX(Math.PI / 2).translate(...pts[i]));
      return [...bones, ...joints];
    }),
  );
}

/** A crypt of bone where the craft of the physical towers is studied: four rib pillars around a skull that chatters while it researches. */
export function boneSanctum(root: THREE.Group): BuildingModel {
  base(root, 2, 0x2a2028);
  box(root, 0, 0, 0.08, 1.3, 0.5, 1.3, stone(0x3a3034));
  add(root, part(ribs(), mat(BONE)));
  const head = add(root, new THREE.Group());
  head.position.y = 0.86;
  ball(head, 0, 0.08, 0, 0.26, mat(BONE));
  const jaw = box(head, 0, 0.05, -0.18, 0.3, 0.08, 0.22, mat(BONE));
  for (const s of [-1, 1]) ball(head, s * 0.1, 0.1, 0.2, 0.07, mat(0x140808));
  eyes(head, 0.1, 0.25, 0.1, 0.035, 0xff3322);
  const soul = lamp(root, 0, 1.6, 0, 0.09, 0x7af0c0, 3);
  for (const [x, z] of [[-0.85, 0.5], [0.6, 0.85]]) ball(root, x, 0.14, z, 0.06, mat(BONE));
  const flames = candles(root, [[-0.72, 0.78], [0.8, 0.72]]);
  const ghost = basic({ color: 0x7af0c0, transparent: true, opacity: 0.8, wireframe: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const plans = add(root, new THREE.Group());
  plans.position.y = 1.25;
  add(plans, shadowless(part(geo(THREE.ConeGeometry, 0.05, 0.3, 4), ghost, 0.75, 0, 0))).rotation.z = -Math.PI / 2;
  add(plans, shadowless(part(geo(THREE.SphereGeometry, 0.1, 8, 6), ghost, -0.75, 0, 0))).scale.y = 1.3;
  const show = scaffold(root, 0.92, 1.5);
  const hurt = wounds(root, [[-0.5, 0.6, 0.5], [0.5, 0.6, -0.3]]);
  return {
    root,
    height: 1.9,
    update(t, b) {
      const busy = researching(b);
      plans.visible = busy;
      plans.rotation.y = t * 0.8;
      jaw.position.y = -0.14 - (busy ? Math.abs(Math.sin(t * 10)) * 0.05 : 0);
      head.position.y = 0.86 + (busy ? Math.sin(t * 4) * 0.03 : 0);
      soul.position.y = 1.6 + Math.sin(t * 2) * 0.06;
      flames(t);
      show(b);
      hurt(t, b);
    },
  };
}

// ---- Ember Shrine: taller with each level, its focus telling the specialisations apart ----

/** The shrine's specialisation, shown by what hovers over it. */
export type Focus = 'haste' | 'reach' | 'plunder';

/**
 * A stepped altar, taller with each level, with a hovering focus: a flame gem for haste, a lens with a pupil of light
 * for reach, a bowl of gold with orbiting coins for plunder. Mastered, it gets gold trim, a crown and orbiting runes.
 */
export function emberShrine(tiers: number, focus: Focus): MakeBuilding {
  return (root) => {
    base(root, 1, 0x2a1a14);
    const color = { haste: 0xff9a30, reach: 0x60c0ff, plunder: 0xffd840 }[focus];
    const gold = metal(0xf2c94c);
    const trims: THREE.Object3D[] = [];
    let y = 0.06;
    for (let k = 0; k < tiers; k++) {
      const w = 0.82 - k * 0.16;
      box(root, 0, 0, y, w, 0.18, w, stone(k % 2 ? 0x3a2c28 : 0x4a3a34));
      trims.push(box(root, 0, 0, y + 0.17, w + 0.02, 0.02, w + 0.02, gold));
      y += 0.18;
    }
    const flames = candles(root, [[-0.38, 0.38], [0.38, 0.4]]);
    const show = rank(root, y + 0.02, 0.18);
    const hover = add(root, new THREE.Group());
    const lit: THREE.Object3D[] = [];
    if (focus === 'reach') {
      const lens = ring(hover, 0, 0, 0, 0.14, mat(0x2a3a4a, { metalness: 0.7, roughness: 0.35, emissive: color, emissiveIntensity: 1.2 }));
      lens.rotation.x = 0;
      lit.push(lamp(hover, 0, 0, 0, 0.06, 0xd8f0ff, 3));
    } else if (focus === 'plunder') {
      cyl(root, 0, 0, y, 0.11, 0.12, 0.18, metal(0x8a6a20), 14);
      cyl(root, 0, 0, y + 0.06, 0.1, 0.14, 0, goldPile(), 12);
      for (const [x, z] of around(5, 0.22)) lit.push(add(hover, shadowless(part(geo(THREE.CylinderGeometry, 0.04, 0.04, 0.01, 10), glow(0xffd840, 2), x, 0, z))).rotateX(Math.PI / 2));
    } else lit.push(gem(hover, 0, 0, 0, 0.1, glow(0xffb030, 3), 1.3));
    const crown = add(root, new THREE.Group());
    crown.position.y = y;
    for (const [x, z] of around(6, 0.14)) add(crown, part(geo(THREE.ConeGeometry, 0.025, 0.1, 4), gold, x, 0.05, z));
    trims.push(crown);
    const runes = add(root, new THREE.Group());
    runes.position.y = y + 0.3;
    for (const [k, [x, z]] of around(4, 0.42).entries()) add(runes, shadowless(part(geo(THREE.BoxGeometry, 0.06, 0.09, 0.01), glow(color, 2.5), x, 0, z))).rotation.y = -(k * Math.PI) / 2 + Math.PI / 2;
    const raise = scaffold(root, 0.44, y + 0.3);
    return {
      root,
      height: y + 0.5,
      update(t, b) {
        const mastered = b.level >= 4;
        for (const o of trims) o.visible = mastered;
        runes.visible = mastered && b.built;
        runes.rotation.y = t * 0.6;
        hover.visible = b.built;
        hover.position.y = y + 0.3 + Math.sin(t * 1.7) * 0.05;
        hover.rotation.y = t * (focus === 'plunder' ? 2.5 : 1);
        for (const o of lit) o.visible = b.built;
        flames(t);
        show(b);
        raise(b);
      },
    };
  };
}


// ---- Watch Post ----

/** A lookout on leaning stilts under a pointed roof: an imp with a spyglass scans the halls beside a swinging lantern. */
export function watchPost(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a1a14);
  const wood = mat(WOOD);
  for (const [x, z] of CORNERS) rod(root, [x * 0.36, 0.06, z * 0.36], [x * 0.27, 1.25, z * 0.27], 0.035, wood);
  rod(root, [-0.33, 0.3, 0.33], [0.28, 0.9, 0.29], 0.02, wood);
  rod(root, [0.33, 0.3, 0.33], [-0.28, 0.9, 0.29], 0.02, wood);
  box(root, 0, 0, 1.25, 0.75, 0.06, 0.75, wood);
  for (const [x, z] of CORNERS) cyl(root, x * 0.33, z * 0.33, 1.31, 0.5, 0.02, 0.02, wood, 6);
  for (const z of [-0.34, 0.34]) box(root, 0, z, 1.44, 0.7, 0.03, 0.03, wood);
  cyl(root, 0, 0, 1.8, 0.4, 0.6, 0, mat(0x5a3424), 4).rotation.y = Math.PI / 4;
  cyl(root, 0, 0, 2.15, 0.35, 0.012, 0.012, mat(0x3a2412), 4);
  const pennant = add(root, part(flatShape('watchPennant', [[0, 0], [0.22, 0.02], [0.16, -0.06], [0.2, -0.12], [0, -0.1]]), mat(0x8a1a10, { side: THREE.DoubleSide }), 0, 2.48, 0));
  const imp = add(root, new THREE.Group());
  imp.position.set(-0.1, 1.31, 0.05);
  cyl(imp, 0, 0, 0, 0.3, 0.12, 0, mat(0x4a3048), 8);
  eyes(imp, 0.2, 0.08, 0.03, 0.015, 0xffe060);
  taper(imp, [0.03, 0.18, 0.08], [0.06, 0.22, 0.3], 0.018, 0.026, metal(0xc8a040));
  spike(root, [-0.32, 1.35, 0.1], [-0.52, 1.42, 0.1], 0.04, mat(BONE));
  const lantern = add(root, new THREE.Group());
  lantern.position.set(0.28, 1.75, 0.2);
  box(lantern, 0, 0, -0.16, 0.1, 0.12, 0.1, mat(0x2a1a10));
  const flame = lamp(lantern, 0, -0.1, 0.03, 0.035, 0xffd27a, 3);
  const show = scaffold(root, 0.44, 1.6);
  const hurt = wounds(root, [[0, 1.35, 0.3], [-0.3, 0.6, 0.3]]);
  return {
    root,
    height: 2.2,
    update(t, b) {
      lantern.rotation.z = Math.sin(t * 1.3) * 0.15;
      flame.visible = b.built;
      pennant.rotation.y = Math.sin(t * 3) * 0.3;
      imp.rotation.y = Math.sin(t * 0.5) * 1.2;
      show(b);
      hurt(t, b);
    },
  };
}

// ---- Mine: a headframe whose wheel turns while it draws ore, over a cart that fills up ----

export function mineHead(root: THREE.Group): BuildingModel {
  base(root, 1, 0x2a1a14);
  const wood = mat(WOOD);
  for (const x of [-0.32, 0.32]) {
    rod(root, [x, 0.06, -0.3], [x * 0.3, 1.5, 0], 0.035, wood);
    rod(root, [x, 0.06, 0.3], [x * 0.3, 1.5, 0], 0.035, wood);
  }
  box(root, 0, 0, 1.45, 0.3, 0.06, 0.12, wood);
  const wheel = add(root, new THREE.Group());
  wheel.position.set(0, 1.62, 0);
  ring(wheel, 0, 0, 0, 0.2, metal(0x6a6a72), 0.025).rotation.x = 0;
  for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) rod(wheel, [Math.cos(a) * -0.2, Math.sin(a) * -0.2, 0], [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0], 0.012, wood);
  rod(root, [0, 1.42, 0], [0.18, 0.4, 0.18], 0.006, mat(0x3a2a1a));
  box(root, 0.18, 0.18, 0.08, 0.32, 0.16, 0.24, mat(0x3a2412));
  const load = (color: THREE.Material) => {
    const heap = add(root, new THREE.Group());
    heap.position.set(0.18, 0.24, 0.18);
    for (const [x, z] of [[-0.07, -0.04], [0.06, 0.03], [0, 0.05], [0.08, -0.05]]) gem(heap, x, 0, z, 0.05, color, 1);
    return heap;
  };
  const iron = load(metal(0x8a9aaa));
  const crystal = load(glow(0xff70c8, 1.5));
  const show = scaffold(root, 0.44, 1.7);
  const hurt = wounds(root, [[0, 1.2, 0.2], [-0.3, 0.5, 0.3]]);
  return {
    root,
    height: 1.9,
    update(t, b) {
      const full = Math.min(1, (b.stock ?? 0) / CONFIG.mineStock);
      iron.visible = b.ore === 'iron' && full > 0.05;
      crystal.visible = b.ore === 'crystal' && full > 0.05;
      for (const heap of [iron, crystal]) heap.scale.setScalar(0.4 + 0.6 * full);
      if (b.built && full < 1) wheel.rotation.z = -t * 1.5;
      show(b);
      hurt(t, b);
    },
  };
}

// ---- Rubble ----

/** Deterministic 0..1 noise per index, so every ruin of a size looks the same and shares its parts. */
const hashed = (i: number, s = 0) => {
  const v = Math.sin(i * 91.7 + s * 37.3) * 43758.5;
  return v - Math.floor(v);
};

/**
 * A fallen tower: a jagged ring of broken wall around a scorched floor, chips flung outwards, a fallen beam and a
 * tattered banner, kept low and wide so it never looks like a building site.
 */
export function buildRubbleModel(size: number): BuildingModel {
  const root = new THREE.Group();
  const s = size / 2;
  base(root, s, 0x2a2420);
  const scorch = add(root, new THREE.Mesh(geo(THREE.CircleGeometry, 0.42 * s, 20), basic({ color: 0x0a0606, transparent: true, opacity: 0.7, depthWrite: false })));
  scorch.position.y = 0.085;
  scorch.rotation.x = -Math.PI / 2;
  const block = stone(0x6a5a50);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const h = (0.08 + hashed(i, 1) * 0.16) * s;
    box(root, Math.cos(a) * 0.3 * s, Math.sin(a) * 0.3 * s, 0.06, 0.18 * s, h, 0.11 * s, i % 3 ? block : stone(0x5a4c44)).rotation.set(0, -a + Math.PI / 2, (hashed(i, 2) - 0.5) * 0.3);
  }
  for (let i = 0; i < 7; i++) {
    const a = hashed(i, 3) * Math.PI * 2;
    const d = (0.36 + hashed(i, 4) * 0.08) * s;
    box(root, Math.cos(a) * d, Math.sin(a) * d, 0.06, 0.09 * s, 0.06 * s, 0.07 * s, block).rotation.set(hashed(i, 5), a, hashed(i, 6) * 0.8);
  }
  box(root, 0.03 * s, 0.03 * s, 0.1, 0.5 * s, 0.04 * s, 0.05 * s, mat(0x4a3020)).rotation.set(0, 0.6, 0.25);
  add(root, part(flatShape('rubbleBanner', [[0, 0], [0.14, 0], [0.12, -0.25], [0.04, -0.2], [0, -0.28]]), mat(0x7a2a1a, { side: THREE.DoubleSide }), 0.15 * s, 0.3 * s, 0.08 * s)).rotation.set(0.3, 0.5, 0.2);
  return { root, height: 0.4 * s };
}
