import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { UNIT_STATS } from '../sim/config';
import { basic, geo, glow, mat, part, shadowless, span, type UnitModel, type UnitPose } from './models';

// The keeper's creatures: hunched, lopsided, warm-skinned, with glowing eyes and one idle quirk each.
// Every creature is posed by animate() and drawn by the crowd, so the parts a pose moves sit in their own groups,
// and small repeated shapes (teeth, spikes, ribs) are merged into one geometry to keep the part count, and so the draw calls, low.

export type CreatureKind = 'digling' | 'gnasher' | 'shade' | 'warlock' | 'horror' | 'fiend' | 'skeleton';

type V3 = [number, number, number];

function group(parent: THREE.Object3D, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(rx, ry, rz);
  parent.add(g);
  return g;
}

function put(parent: THREE.Object3D, mesh: THREE.Mesh, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function ball(parent: THREE.Object3D, material: THREE.Material, r: number, x: number, y: number, z: number, scale?: V3): THREE.Mesh {
  const mesh = put(parent, part(geo(THREE.SphereGeometry, r, 12, 9), material, x, y, z));
  if (scale) mesh.scale.set(...scale);
  return mesh;
}

function cyl(parent: THREE.Object3D, material: THREE.Material, rTop: number, rBottom: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  return put(parent, part(geo(THREE.CylinderGeometry, rTop, rBottom, h, 10), material, x, y, z), rx, ry, rz);
}

function cone(parent: THREE.Object3D, material: THREE.Material, r: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  return put(parent, part(geo(THREE.ConeGeometry, r, h, 8), material, x, y, z), rx, ry, rz);
}

function box(parent: THREE.Object3D, material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  return put(parent, part(geo(THREE.BoxGeometry, w, h, d), material, x, y, z), rx, ry, rz);
}

function torus(parent: THREE.Object3D, material: THREE.Material, r: number, tube: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, arc = Math.PI * 2): THREE.Mesh {
  return put(parent, part(geo(THREE.TorusGeometry, r, tube, 6, 20, arc), material, x, y, z), rx, ry, rz);
}

/** A lathed shell from a profile of [radius, y] points listed bottom to top, so it faces outwards: bellies, robes, helmets. */
function lathe(parent: THREE.Object3D, material: THREE.Material, profile: [number, number][], x = 0, y = 0, z = 0): THREE.Mesh {
  return put(parent, part(geo(THREE.LatheGeometry, profile.map(([r, h]) => new THREE.Vector2(r, h)), 14), material, x, y, z));
}

/** A limb from a to b, `r` thick at a and `rEnd` at b. */
function limb(parent: THREE.Object3D, material: THREE.Material, a: V3, b: V3, r: number, rEnd = r): THREE.Mesh {
  const mesh = span(part(geo(THREE.CylinderGeometry, rEnd, r, 1, 8), material), a, b);
  parent.add(mesh);
  return mesh;
}

/** A shape moved into place, for merging. */
function at(g: THREE.BufferGeometry, [x, y, z]: V3, [rx, ry, rz]: V3 = [0, 0, 0], [sx, sy, sz]: V3 = [1, 1, 1]): THREE.BufferGeometry {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  return g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)));
}

/** A segment from a to b, for merging. */
function segment(a: V3, b: V3, r: number, rEnd = r): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const g = new THREE.CylinderGeometry(rEnd, r, dir.length(), 6);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return g.applyMatrix4(new THREE.Matrix4().compose(from.addScaledVector(dir, 0.5), q, new THREE.Vector3(1, 1, 1)));
}

const clusters = new Map<string, THREE.BufferGeometry>();

/** Several small shapes merged into one shared geometry, so a row of teeth costs one part instead of one per tooth. */
function cluster(key: string, build: () => THREE.BufferGeometry[]): THREE.BufferGeometry {
  let g = clusters.get(key);
  if (!g) {
    const shapes = build().map((s) => (s.index ? s.toNonIndexed() : s));
    clusters.set(key, (g = mergeGeometries(shapes)));
  }
  return g;
}

function shape(parent: THREE.Object3D, key: string, build: () => THREE.BufferGeometry[], material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  return put(parent, part(cluster(key, build), material, x, y, z));
}

/** A flat outline extruded to a thin slab: ears, wings, a tabard. */
function slab(key: string, points: [number, number][], depth: number): THREE.BufferGeometry {
  return cluster(key, () => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false });
    return [g.translate(0, 0, -depth / 2)];
  });
}

/** A lumpy ball: an icosahedron with its corners pushed in and out the same way every time. */
function lump(key: string, r: number, seed: number, jitter: number): THREE.BufferGeometry {
  return cluster(key, () => {
    // Welded first, so the pushed corners stay joined and the normals come out smooth.
    const g = mergeVertices(new THREE.IcosahedronGeometry(r, 1).deleteAttribute('normal').deleteAttribute('uv'));
    const p = g.getAttribute('position');
    let s = seed * 9301 + 49297;
    const next = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + (next() - 0.5) * 2 * jitter;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return [g];
  });
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Footfalls in step with the renderer's walking bob (`|sin(12t + id)|`): the legs pass each other at the top of each bob. */
const stride = (t: number, seed: number) => Math.cos(t * 12 + seed);

/** True for a moment every `period` seconds. */
const blinking = (t: number, period: number, seed: number) => (t + seed) % period > period - 0.13;

/** Where an idle quirk of `length` seconds is, 0 to 1, once the creature has stood idle a moment; -1 before that. */
const quirk = (pose: UnitPose, length: number, seed: number) => (pose.idleTime < 1 || pose.moving ? -1 : ((pose.idleTime + seed * 0.37) % length) / length);

/**
 * The swing of a fighter's blows: -1 the instant a blow lands, easing back to 0, then rising towards 1 as the next one
 * winds up while it fights in place.
 */
function blow(pose: UnitPose, cooldown: number, follow = 0.3): number {
  if (pose.strikeAge < follow) return pose.strikeAge / follow - 1;
  if (pose.activity !== 'fight' || pose.moving) return 0;
  return clamp01((pose.strikeAge - cooldown * 0.5) / (cooldown * 0.45));
}

const CLAWS = () => cluster('forge-claws', () => [-1, 0, 1].map((o) => at(new THREE.ConeGeometry(0.014, 0.09, 5), [o * 0.025, -0.04, 0.03], [0.9, 0, 0])));

/**
 * The claw and hide research on a fighter: steel hooks (Sharpened Claws) or ember-edged obsidian hooks (Rending Claws) on its hands,
 * riveted iron (Iron Hide) or black glass with glowing seams (Obsidian Hide) on its plates. Returns the pose step that shows the researched tier.
 */
function forge(hands: THREE.Object3D[], plates: [THREE.Object3D, number, number][], clawSize = 1): (pose: UnitPose) => void {
  const claws = hands.flatMap((hand) => [mat(0xd8dce4, { metalness: 0.85, roughness: 0.25 }), mat(0x2a1418, { emissive: 0xff4010, emissiveIntensity: 0.9, roughness: 0.3 })].map((m, tier) => {
    const c = put(hand, part(CLAWS(), m));
    c.scale.setScalar(clawSize);
    c.userData.tier = tier + 1;
    return c;
  }));
  const plate = (anchor: THREE.Object3D, material: THREE.Material, w: number, h: number, d: number, tier: number) => {
    const p = box(anchor, material, w, h, d, 0, 0, 0);
    p.userData.tier = tier;
    return p;
  };
  const hides = plates.flatMap(([anchor, w, h]) => [
    plate(anchor, mat(0x9aa0aa, { metalness: 0.6, roughness: 0.45 }), w, h, 0.03, 1),
    plate(anchor, mat(0x15101a, { metalness: 0.4, roughness: 0.25 }), w, h, 0.03, 2),
    shadowless(plate(anchor, glow(0xff6a1a, 2.2), w * 0.8, 0.012, 0.034, 2)),
  ]);
  for (const o of [...claws, ...hides]) o.visible = false;
  return (pose) => {
    for (const c of claws) c.visible = c.userData.tier === pose.claws;
    for (const p of hides) p.visible = p.userData.tier === pose.hide;
  };
}

// ---- Digling ----

/** The Horror's candles and the Fiend's lava seams: shared, so one flicker per frame lights them all. */
const CANDLE = new THREE.MeshStandardMaterial({ color: 0xffb030, emissive: 0xffb030, emissiveIntensity: 3 });

const DIGLING_HIPS = 0.42;

/**
 * A gaunt, stooped thing of red hide stretched over bone: ochre ribs and knuckles showing through, arms long enough to drag its
 * knuckles past its knees, a bald grimacing head pushed forward, and a wicker basket riding high on its back.
 */
function digling(seed: number): UnitModel {
  const root = new THREE.Group();
  const skin = mat(0x8e2a1e, { roughness: 0.6 });
  const skinDark = mat(0x5a1812, { roughness: 0.7 });
  const ochre = mat(0xd8a83c, { roughness: 0.5 });
  const wicker = mat(0xa87838, { roughness: 0.9 });
  const weave = mat(0x6a4420, { roughness: 0.9 });
  const tooth = mat(0xf0e8d0);
  const legs = [-1, 1].map((side) => {
    const leg = group(root, side * 0.055, DIGLING_HIPS, 0);
    shape(leg, 'digling-leg', () => [
      segment([0, 0, 0], [0, -0.2, 0.015], 0.03, 0.022),
      at(new THREE.SphereGeometry(0.026, 8, 6), [0, -0.2, 0.015]),
      segment([0, -0.2, 0.015], [0, -0.39, 0], 0.022, 0.017),
      at(new THREE.SphereGeometry(0.04, 8, 6), [0, -0.405, 0.035], [0, 0, 0], [0.8, 0.4, 1.7]),
    ], skin);
    shape(leg, 'digling-leg-glint', () => [segment([0, -0.01, 0.016], [0, -0.2, 0.027], 0.015, 0.011), segment([0, -0.2, 0.027], [0, -0.38, 0.01], 0.011, 0.008)], ochre);
    return leg;
  });
  const body = group(root, 0, DIGLING_HIPS, 0);
  ball(body, skinDark, 0.06, 0, 0, 0, [1.15, 0.65, 0.85]);
  limb(body, skin, [0, 0, 0], [0, 0.11, 0.01], 0.05, 0.038);
  // Stooped for good: everything above the waist hangs forward.
  const chest = group(body, 0, 0.1, 0, 0.3);
  lathe(chest, skin, [[0.045, 0], [0.08, 0.04], [0.1, 0.1], [0.105, 0.17], [0.1, 0.22], [0.07, 0.26], [0.03, 0.28], [0, 0.285]]).scale.set(1, 1, 0.8);
  const ribArc = Math.PI * 0.75;
  shape(chest, 'digling-ribs', () => [
    ...([[0.08, 0.097], [0.115, 0.104], [0.15, 0.107], [0.185, 0.107], [0.22, 0.103]] as const).map(([y, r]) => at(new THREE.TorusGeometry(r, 0.01, 5, 14, ribArc), [0, y, 0], [Math.PI / 2, 0, Math.PI / 2 - ribArc / 2])),
    segment([0, 0.07, 0.106], [0, 0.23, 0.104], 0.009),
  ], ochre).scale.set(1, 1, 0.8);
  limb(chest, skin, [0, 0.25, 0], [0, 0.31, 0.05], 0.03, 0.025);
  const head = group(chest, 0, 0.34, 0.07);
  ball(head, skin, 0.075, 0, 0.01, 0, [0.85, 1.05, 0.95]);
  shape(head, 'digling-face', () => [
    at(new THREE.SphereGeometry(0.03, 8, 6), [0, 0.03, 0.058], [0, 0, 0], [1.7, 0.5, 0.8]),
    ...[-1, 1].map((x) => at(new THREE.SphereGeometry(0.018, 6, 5), [x * 0.038, -0.018, 0.055])),
  ], ochre);
  shape(head, 'digling-sockets', () => [-1, 1].map((x) => at(new THREE.SphereGeometry(0.019, 8, 6), [x * 0.028, 0.01, 0.058])), basic({ color: 0x1a0806 }));
  const eyes = group(head, 0, 0.01, 0.072);
  for (const side of [-1, 1]) shadowless(ball(eyes, basic({ color: 0xffe9a0 }), 0.008, side * 0.028, 0, 0));
  box(head, basic({ color: 0x1a0806 }), 0.06, 0.03, 0.02, 0, -0.045, 0.058);
  shape(head, 'digling-teeth', () => [-0.037, -0.053].flatMap((y) => [-2, -1, 0, 1, 2].map((i) => at(new THREE.BoxGeometry(0.009, 0.013, 0.008), [i * 0.011, y, 0.068]))), tooth);
  const ears = [-1, 1].map((side) => {
    const ear = group(head, side * 0.062, 0, -0.005, 0, 0, -side * 0.3);
    put(ear, part(slab(`digling-ear${side}`, [[0, 0], [0.035 * side, 0.015], [0.04 * side, 0.045], [0.01 * side, 0.035]], 0.01), skinDark));
    return ear;
  });
  const wrist: V3 = [0, -0.45, 0.025];
  const arms = [-1, 1].map((side) => {
    const arm = group(chest, side * 0.11, 0.23, 0);
    const [wx, wy, wz] = [side * 0.005, wrist[1], wrist[2]];
    shape(arm, `digling-arm${side}`, () => [
      at(new THREE.SphereGeometry(0.032, 8, 6), [0, 0, 0]),
      segment([0, 0, 0], [side * 0.01, -0.22, 0.01], 0.024, 0.02),
      at(new THREE.SphereGeometry(0.022, 8, 6), [side * 0.01, -0.22, 0.01]),
      segment([side * 0.01, -0.22, 0.01], [wx, wy + 0.03, wz], 0.02, 0.017),
      at(new THREE.SphereGeometry(0.035, 8, 6), [wx, wy, wz], [0, 0, 0], [0.8, 1.2, 0.6]),
      ...[-1, 0, 1].map((f) => segment([wx + f * 0.012, wy - 0.02, wz], [wx + f * 0.016, wy - 0.08, wz + 0.012], 0.008, 0.005)),
      segment([wx - side * 0.018, wy, wz + 0.01], [wx - side * 0.024, wy - 0.05, wz + 0.03], 0.008, 0.005),
    ], skin);
    shape(arm, `digling-arm-glint${side}`, () => [segment([0, -0.02, 0.014], [side * 0.01, -0.22, 0.021], 0.012, 0.01), segment([side * 0.01, -0.22, 0.021], [wx, wy + 0.03, wz + 0.01], 0.01, 0.008)], ochre);
    return arm;
  });
  // Held with the handle running forward from the fist, so swinging the arm overhead brings the spike down in front.
  const pick = group(arms[1], 0.005, wrist[1], wrist[2] + 0.005);
  cyl(pick, mat(0x7a5530), 0.013, 0.013, 0.34, 0, 0, 0.15, Math.PI / 2);
  const steel = mat(0xc8ccd4, { metalness: 0.8, roughness: 0.3 });
  cone(pick, steel, 0.022, 0.13, 0, -0.06, 0.3, Math.PI);
  cone(pick, steel, 0.018, 0.09, 0, 0.045, 0.3);
  // Tipped back so its mouth rises above the head, where the renderer sets a carried load.
  const basket = group(chest, 0, 0.2, -0.17, -0.35);
  lathe(basket, wicker, [[0, -0.1], [0.06, -0.1], [0.08, -0.08], [0.095, 0], [0.11, 0.1], [0.115, 0.12]]);
  lathe(basket, mat(0x3a2410, { roughness: 0.9 }), [[0.11, 0.12], [0.105, 0.1], [0.09, 0], [0, -0.08]]);
  shape(basket, 'digling-weave', () => [
    ...([[-0.06, 0.087], [-0.02, 0.093], [0.02, 0.1], [0.06, 0.106], [0.09, 0.111]] as const).map(([y, r]) => at(new THREE.TorusGeometry(r, 0.006, 4, 18), [0, y, 0], [Math.PI / 2, 0, 0])),
    at(new THREE.TorusGeometry(0.115, 0.012, 5, 20), [0, 0.12, 0], [Math.PI / 2, 0, 0]),
  ], weave);
  shape(chest, 'digling-straps', () => [-1, 1].flatMap((x) => [segment([x * 0.07, 0.25, -0.07], [x * 0.07, 0.29, 0.03], 0.008), segment([x * 0.07, 0.29, 0.03], [x * 0.07, 0.12, 0.095], 0.008)]), weave);
  const coin = shadowless(ball(arms[0], glow(0xffcc33, 1.2), 0.022, -0.005, wrist[1] - 0.03, wrist[2] + 0.03, [1, 1, 0.3]));
  coin.visible = false;

  let lastPhase = 0;
  /** Phase 0..1 of a repeating swing; true once per cycle when it passes the strike point. */
  const cycle = (t: number, rate: number, strike: number) => {
    const phase = (t * rate + seed * 0.37) % 1;
    const struck = lastPhase < strike && phase >= strike;
    lastPhase = phase;
    return { phase, struck };
  };
  /** 1 with the tool raised, dropping to 0 in the blow that lands at `strike`, then rising again. */
  const lift = (phase: number, strike: number) => (phase < strike - 0.08 ? Math.sin((phase / (strike - 0.08)) * Math.PI / 2) : phase < strike ? 1 - (phase - strike + 0.08) / 0.08 : 0);

  return {
    root,
    height: 0.92,
    animate(t, pose) {
      body.position.y = DIGLING_HIPS;
      body.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, 0);
      arms[0].rotation.set(0, 0, 0);
      arms[1].rotation.set(-0.5, 0, 0);
      for (const leg of legs) leg.rotation.x = 0;
      ears.forEach((e, i) => (e.rotation.x = Math.sin(t * 2 + i + seed) * 0.1));
      pick.visible = true;
      pick.rotation.set(-0.9, 0, 0);
      coin.visible = false;
      eyes.scale.y = blinking(t, 3.3, seed) ? 0.15 : 1;
      // Every keeper has Diglings, so they drive the flicker shared by the other creatures' flames.
      CANDLE.emissiveIntensity = 2.6 + Math.sin(t * 17) * 0.4;
      if (pose.moving) {
        const sw = stride(t, seed);
        legs[0].rotation.x = sw * 0.6;
        legs[1].rotation.x = -sw * 0.6;
        arms[0].rotation.x = -sw * 0.5;
        // The pick rides on its shoulder.
        arms[1].rotation.x = -0.4;
        pick.rotation.x = -2.1;
        if (pose.activity === 'deliver') {
          body.rotation.x = 0.35;
          head.rotation.x = -0.25;
          arms[0].rotation.x = -0.6;
        } else if (pose.activity === 'flee') {
          body.rotation.x = 0.3;
          arms[0].rotation.x = -2.4 + Math.sin(t * 20) * 0.6;
          arms[1].rotation.x = -2.4 - Math.sin(t * 20) * 0.6;
        }
        return false;
      }
      if (!pose.working) {
        const f = pose.activity === 'idle' ? quirk(pose, 5, seed) : -1;
        // Fishes a nugget out of its apron, bites it to check, grins.
        if (f > 0.3 && f < 0.7) {
          arms[0].rotation.set(-2.2, 0, 0.5);
          coin.visible = true;
          head.rotation.x = 0.15 + Math.sin(t * 20) * 0.05;
        } else if (f >= 0.7 && f < 0.85) head.rotation.z = 0.2;
        else if (f >= 0) head.rotation.x = Math.sin(t + seed) * 0.05;
        return false;
      }
      switch (pose.activity) {
        case 'dig':
        case 'fill':
        case 'fortify': {
          const { phase, struck } = cycle(t, 1.6, 0.75);
          const up = lift(phase, 0.75);
          arms[1].rotation.x = arms[0].rotation.x = -0.45 - 2.45 * up;
          pick.rotation.x = 0;
          body.rotation.x = 0.25 * (1 - up) - 0.1 * up;
          return struck;
        }
        case 'build':
        case 'mend':
        case 'repair': {
          const { phase, struck } = cycle(t, 3, 0.8);
          const up = lift(phase, 0.8);
          arms[1].rotation.x = -0.5 - 1.2 * up;
          pick.rotation.x = 0.2;
          body.rotation.x = pose.activity === 'repair' ? 0.4 : 0.1;
          if (pose.activity === 'repair') body.position.y = DIGLING_HIPS - 0.04;
          return struck;
        }
        case 'farm': {
          // Plucks a cap from the bed and tosses it over its shoulder into the pack.
          const { phase, struck } = cycle(t, 1.2, 0.6);
          body.position.y = DIGLING_HIPS - 0.04;
          body.rotation.x = 0.55 + Math.sin(phase * Math.PI * 2) * 0.1;
          arms[0].rotation.x = phase < 0.6 ? -0.4 - Math.sin((phase / 0.6) * Math.PI) * 0.6 : -0.4 - Math.sin(((phase - 0.6) / 0.4) * Math.PI) * 2.4;
          arms[1].rotation.x = -0.6;
          pick.visible = false;
          return struck;
        }
      }
      return false;
    },
  };
}

// ---- Gnasher ----

const GNASHER_HIPS = 0.3;

/**
 * A squat brute in green scale: a bald, pale, vein-webbed head with one red eye over an iron muzzle it grinds behind,
 * glossy teal pauldrons, a slab of a tower shield in its right hand and a double-bitted axe in its left.
 */
function gnasher(seed: number): UnitModel {
  const root = new THREE.Group();
  root.scale.setScalar(1.1);
  const scale = mat(0x1f8a3a, { roughness: 0.45 });
  const dark = mat(0x0f5a24, { roughness: 0.6 });
  const sheen = mat(0x5ad878, { roughness: 0.3 });
  const teal = mat(0x167a74, { metalness: 0.45, roughness: 0.25 });
  const tealSheen = mat(0x7aeedc, { metalness: 0.3, roughness: 0.2 });
  const olive = mat(0x6a6030, { roughness: 0.7 });
  const pale = mat(0xe8c8c4, { roughness: 0.5 });
  const vein = mat(0xa01818, { roughness: 0.5 });
  const iron = mat(0x2e2e34, { metalness: 0.7, roughness: 0.4 });
  const steel = mat(0xc8ccd4, { metalness: 0.85, roughness: 0.25 });
  const plate = mat(0x75757e, { metalness: 0.6, roughness: 0.45 });
  const wood = mat(0x8a5a2a, { roughness: 0.8 });
  const legs = [-1, 1].map((side) => {
    const leg = group(root, side * 0.11, GNASHER_HIPS, 0);
    limb(leg, dark, [0, 0, 0], [0, -0.26, 0.01], 0.07, 0.06);
    ball(leg, dark, 0.075, 0, -0.27, 0.04, [1, 0.5, 1.4]);
    return leg;
  });
  const body = group(root, 0, GNASHER_HIPS, 0);
  lathe(body, scale, [[0.16, -0.02], [0.22, 0.08], [0.25, 0.2], [0.26, 0.32], [0.22, 0.42], [0.12, 0.47], [0, 0.48]]).scale.set(1, 1, 0.8);
  shape(body, 'gnasher-scales', () => [0.08, 0.16, 0.24, 0.32].flatMap((y, row) => {
    const r = [0.235, 0.255, 0.262, 0.255][row];
    return Array.from({ length: 7 }, (_, i) => {
      const a = -1.5 + i * 0.5 + (row % 2) * 0.25;
      return at(new THREE.SphereGeometry(0.03, 6, 4), [Math.sin(a) * r, y, Math.cos(a) * r * 0.8], [0, a, 0], [1, 1.4, 0.35]);
    });
  }), sheen);
  ball(body, olive, 0.13, 0, 0.42, 0.05, [1.2, 0.55, 0.9]);
  limb(body, olive, [0, 0.44, 0.02], [0, 0.54, 0.04], 0.06, 0.05);
  const head = group(body, 0, 0.56, 0.05);
  const skull: V3 = [0.95, 1.05, 0.95];
  ball(head, pale, 0.11, 0, 0.04, 0, skull);
  shape(head, 'gnasher-veins', () => {
    const on = (theta: number, phi: number): V3 => [Math.sin(phi) * Math.sin(theta) * 0.111, Math.cos(phi) * 0.111, Math.sin(phi) * Math.cos(theta) * 0.111];
    return Array.from({ length: 7 }, (_, v) => {
      const base = (v / 7) * Math.PI * 2 + 0.3;
      const pts = Array.from({ length: 5 }, (_, k) => on(base + (k % 2 ? 0.18 : -0.12), 0.25 + k * 0.28));
      return [...pts.slice(1).map((p, k) => segment(pts[k], p, 0.004, 0.003)), segment(pts[2], on(base + 0.4, 1.0), 0.003, 0.002)];
    }).flat();
  }, vein, 0, 0.04, 0).scale.set(...skull);
  const eye = group(head, 0, 0.045, 0.1);
  shadowless(ball(eye, basic({ color: 0x1a0606 }), 0.032, 0, 0, -0.006, [1, 1, 0.5]));
  shadowless(ball(eye, basic({ color: 0xff2a1a }), 0.026, 0, 0, 0.004));
  shadowless(ball(eye, basic({ color: 0xffd8a0 }), 0.009, 0, 0, 0.026));
  torus(head, iron, 0.104, 0.008, 0, 0, 0, Math.PI / 2);
  const jaw = group(head);
  box(jaw, iron, 0.17, 0.075, 0.1, 0, -0.03, 0.07);
  shape(jaw, 'gnasher-grille', () => [
    ...Array.from({ length: 7 }, (_, i) => at(new THREE.BoxGeometry(0.012, 0.07, 0.012), [-0.072 + i * 0.024, -0.03, 0.122])),
    ...[0.005, -0.065].map((y) => at(new THREE.BoxGeometry(0.18, 0.014, 0.014), [0, y, 0.122])),
  ], steel);
  const arms = [-1, 1].map((side) => {
    const shoulder = group(body, side * 0.27, 0.38, 0.02);
    const pauldron = group(shoulder, side * 0.03, 0.04, 0);
    ball(pauldron, teal, 0.11, 0, 0, 0, [1, 0.7, 1.3]);
    shape(pauldron, 'gnasher-pauldron', () => Array.from({ length: 5 }, (_, i) => at(new THREE.SphereGeometry(0.02, 6, 4), [0, 0.07, -0.1 + i * 0.05], [0, 0, 0], [1.2, 0.6, 1.6])), tealSheen);
    limb(shoulder, scale, [0, 0, 0], [side * 0.04, -0.17, 0.03], 0.055, 0.05);
    limb(shoulder, teal, [side * 0.04, -0.17, 0.03], [side * 0.03, -0.33, 0.08], 0.052, 0.045);
    const fist = group(shoulder, side * 0.03, -0.36, 0.08);
    ball(fist, dark, 0.055, 0, 0, 0, [1, 0.9, 1.1]);
    return { shoulder, fist };
  });
  const shield = group(arms[0].fist, -0.03, 0.04, 0.07, 0, -0.25, 0);
  box(shield, plate, 0.26, 0.52, 0.03, 0, 0, 0);
  shape(shield, 'gnasher-shield-rim', () => [
    ...[-0.13, 0.13].map((x) => at(new THREE.BoxGeometry(0.02, 0.54, 0.04), [x, 0, 0])),
    ...[-0.26, 0.26].map((y) => at(new THREE.BoxGeometry(0.28, 0.02, 0.04), [0, y, 0])),
  ], iron);
  box(shield, steel, 0.03, 0.4, 0.01, -0.06, 0.02, 0.018);
  const axe = group(arms[1].fist);
  // Twisted about the haft first, so at rest it can turn both bits to face out.
  axe.rotation.order = 'ZXY';
  cyl(axe, wood, 0.014, 0.016, 0.68, 0, 0.22, 0);
  cyl(axe, iron, 0.024, 0.024, 0.07, 0, 0.5, 0);
  cone(axe, steel, 0.014, 0.06, 0, 0.56, 0);
  for (const side of [-1, 1]) {
    put(axe, part(slab('gnasher-blade', [[0, 0.07], [0.08, 0.09], [0.19, 0.16], [0.15, 0], [0.19, -0.16], [0.08, -0.09], [0, -0.07]], 0.014), steel, 0, 0.5, 0), 0, side * Math.PI / 2, 0);
  }
  const gear = forge(arms.map((a) => a.fist), [
    ...[-1, 1].map((side): [THREE.Object3D, number, number] => [group(arms[side > 0 ? 1 : 0].shoulder, side * 0.05, 0.07, 0, 0, side * 1.3, -side * 0.5), 0.16, 0.1]),
    [group(body, 0, 0.3, -0.21, 0.2, Math.PI, 0), 0.26, 0.2],
  ], 1.2);
  const cooldown = UNIT_STATS.gnasher.cooldown;

  return {
    root,
    height: 1.1,
    animate(t, pose) {
      body.position.y = GNASHER_HIPS;
      body.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, 0);
      jaw.rotation.x = 0;
      arms[0].shoulder.rotation.set(-0.35, 0, 0);
      arms[1].shoulder.rotation.set(0, 0, 0);
      axe.rotation.set(0.35, 1.3, -0.3);
      for (const leg of legs) leg.rotation.x = 0;
      eye.scale.y = blinking(t, 4.1, seed) ? 0.2 : 1;
      gear(pose);
      const b = blow(pose, cooldown);
      if (pose.moving) {
        // Marches behind the shield with the axe on its shoulder.
        const sw = stride(t, seed);
        legs[0].rotation.x = sw * 0.5;
        legs[1].rotation.x = -sw * 0.5;
        arms[0].shoulder.rotation.x = -0.35 + sw * 0.1;
        arms[1].shoulder.rotation.x = -sw * 0.3;
        body.rotation.set(0.08, 0, sw * 0.05);
        if (pose.activity === 'retreat') {
          arms[0].shoulder.rotation.x = -0.9;
          body.rotation.x = 0.25;
        }
      } else if (pose.activity === 'recover') {
        body.position.y = GNASHER_HIPS - 0.12;
        for (const leg of legs) leg.rotation.x = -1.3;
        head.rotation.x = 0.3;
        jaw.rotation.x = 0.06 + Math.sin(t * 2) * 0.04;
      } else if (pose.activity === 'fight' || b !== 0) {
        // Held out past the fist so the overhead chop brings the axe down in front, the shield braced to take the reply.
        const up = Math.max(0, b);
        const snap = Math.max(0, -b);
        axe.rotation.set(Math.PI - 0.2, 0, 0);
        arms[1].shoulder.rotation.x = -0.8 - 2 * up - 0.4 * snap;
        arms[0].shoulder.rotation.x = -0.5 - 0.2 * snap;
        body.rotation.x = -0.12 * up + 0.25 * snap;
        head.rotation.x = -0.15 * up + 0.1 * snap;
        jaw.rotation.x = 0.15 * snap;
      } else {
        // Raps the axe on its shield, grinds its teeth behind the muzzle, glares about with its one eye.
        const f = quirk(pose, 4, seed);
        if (f > 0.12 && f < 0.45) arms[1].shoulder.rotation.set(-0.7 - Math.abs(Math.sin(t * 9)) * 0.4, 0, -0.4);
        else if (f > 0.55 && f < 0.75) {
          jaw.rotation.x = Math.abs(Math.sin(t * 25)) * 0.1;
          head.rotation.z = Math.sin(t * 25) * 0.03;
        } else if (f > 0.8) head.rotation.y = Math.sin(t * 3) * 0.45;
        if (f >= 0) body.rotation.y = Math.sin(t * 0.7) * 0.06;
      }
      // Kept upright whatever the arm does, so it stays a wall in front of it.
      shield.rotation.x = -arms[0].shoulder.rotation.x;
      return false;
    },
  };
}

// ---- Shade ----

/** One shared shadow for every Shade: a dark disc it moves itself, since the cloak casts none. */
const SHADE_SHADOW = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false });

/** A tall bent hood over a cracked white mask, no legs, a body that pours out into smoke, needle blades for fingers. */
function shade(seed: number): UnitModel {
  const root = new THREE.Group();
  const cloak = mat(0x7a4fb0, { emissive: 0x6a3cc8, emissiveIntensity: 0.55, transparent: true, opacity: 0.82, roughness: 0.5 });
  const deep = mat(0x2a1048, { emissive: 0x2a0a50, emissiveIntensity: 0.4, roughness: 0.6 });
  const float = group(root, 0, 0.2, 0);
  const body = group(float);
  lathe(body, cloak, [[0, 0.02], [0.2, 0.05], [0.17, 0.2], [0.13, 0.42], [0.15, 0.56], [0.06, 0.62], [0, 0.63]]);
  const hem = shape(body, 'shade-hem', () => Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return at(new THREE.ConeGeometry(0.05, 0.16, 5), [Math.cos(a) * 0.17, -0.04, Math.sin(a) * 0.17], [Math.PI, 0, 0]);
  }), cloak);
  const tail = Array.from({ length: 5 }, (_, i) => ball(float, cloak, 0.11 - i * 0.018, 0, 0.05 - i * 0.02, -0.12 - i * 0.09));
  const head = group(body, 0, 0.66, 0.02);
  cone(head, deep, 0.15, 0.32, 0, 0.08, -0.03, -0.35);
  ball(head, basic({ color: 0x05020a }), 0.1, 0, 0, 0.04);
  const mask = group(head, 0, -0.01, 0.11);
  ball(mask, mat(0xe8e0f0, { roughness: 0.3 }), 0.085, 0, 0, 0, [1, 1.15, 0.45]);
  const eyes = group(mask, 0, 0.02, 0.035);
  for (const side of [-1, 1]) ball(eyes, basic({ color: 0xff66ff }), 0.016, side * 0.032, 0, 0, [1.4, 0.7, 0.6]);
  torus(mask, basic({ color: 0x2a0a20 }), 0.04, 0.006, 0, -0.035, 0.032, 0, 0, Math.PI, Math.PI);
  const blades = mat(0xd8c8ff, { emissive: 0x8a5ad8, emissiveIntensity: 0.8, metalness: 0.6 });
  const arms = [-1, 1].map((side) => {
    const shoulder = group(body, side * 0.15, 0.52, 0.02);
    limb(shoulder, side > 0 ? cloak : deep, [0, 0, 0], [side * 0.05, -0.26, 0.08], 0.03, 0.02);
    const hand = group(shoulder, side * 0.05, -0.27, 0.08);
    shape(hand, 'shade-blades', () => [-1, 0, 1].map((o) => at(new THREE.ConeGeometry(0.008, 0.2, 4), [o * 0.02, -0.1, 0.02], [Math.PI + 0.15, 0, o * 0.15])), blades);
    return { shoulder, hand };
  });
  const gear = forge(arms.map((a) => a.hand), [-1, 1].map((side): [THREE.Object3D, number, number] => [group(body, side * 0.16, 0.6, 0, 0, side * 1.4, -side * 0.6), 0.12, 0.08]));
  const shadow = put(root, part(geo(THREE.CircleGeometry, 0.22, 16), SHADE_SHADOW), -Math.PI / 2);
  root.traverse((o) => o instanceof THREE.Mesh && (o.castShadow = false));
  const cooldown = UNIT_STATS.shade.cooldown;

  return {
    root,
    height: 1.05,
    animate(t, pose) {
      float.position.y = 0.2 + Math.sin(t * 2.6 + seed) * 0.05;
      body.rotation.set(0, 0, 0);
      body.visible = true;
      head.rotation.set(0, 0, 0);
      mask.position.set(0, -0.01, 0.11);
      mask.rotation.set(0, 0, 0);
      for (const a of arms) a.shoulder.rotation.set(0, 0, 0);
      tail.forEach((b, i) => {
        b.position.x = Math.sin(t * 3 - i + seed) * 0.03 * i;
        b.position.y = 0.05 - i * 0.02 + Math.sin(t * 2.6 - i * 0.6 + seed) * 0.02;
        b.visible = true;
      });
      hem.rotation.y = Math.sin(t * 4 + seed) * 0.15;
      eyes.scale.y = blinking(t, 2.7, seed) ? 0.15 : 1;
      shadow.position.set(0, 0.012, 0);
      gear(pose);
      if (pose.moving) {
        body.rotation.x = 0.35;
        for (const a of arms) a.shoulder.rotation.x = 0.5;
      }
      if (pose.activity === 'recover') {
        float.position.y = 0.08 + Math.sin(t * 1.5) * 0.02;
        body.rotation.x = 0.2;
        return false;
      }
      const b = blow(pose, cooldown, 0.35);
      if (b !== 0) {
        // Blink-strike: gone for a heartbeat, back beside the hero with two crossing slashes.
        const up = Math.max(0, b);
        const slash = Math.max(0, -b);
        const gone = pose.strikeAge < 0.06;
        body.visible = !gone;
        for (const s of tail) s.visible = !gone;
        arms[1].shoulder.rotation.x = -2.4 * up + 0.6 * slash;
        arms[0].shoulder.rotation.x = -2.2 * up + 0.6 * slash;
        arms[1].shoulder.rotation.z = slash * 0.6;
        arms[0].shoulder.rotation.z = -slash * 0.6;
        body.rotation.x = -0.15 * up + 0.4 * slash;
        return false;
      }
      // Its own shadow wanders off on the floor; the Shade lifts its mask to scare it back.
      const f = quirk(pose, 5, seed);
      if (f < 0) return false;
      shadow.position.x = f < 0.25 ? (f / 0.25) * 0.3 : f < 0.4 ? 0.3 : f < 0.6 ? 0.3 - ((f - 0.4) / 0.2) * 0.4 : -0.1 + ((f - 0.6) / 0.4) * 0.1;
      shadow.position.z = Math.sin(t * 3) * 0.05;
      if (f > 0.38 && f < 0.72) {
        mask.position.y = 0.1;
        mask.rotation.x = -0.6;
        arms[1].shoulder.rotation.x = -2.4;
        head.rotation.y = 0.4;
        body.rotation.z = -0.15;
      }
      return false;
    },
  };
}

// ---- Warlock ----

/** The rune hem every Warlock's robe glows with, breathing in step. */
const RUNE = new THREE.MeshStandardMaterial({ color: 0xb060ff, emissive: 0xb060ff, emissiveIntensity: 1.6, roughness: 0.4 });

/** A hunched bell of a robe, a toad head behind brass spectacles, a floppy hat, a chained grimoire and a caged eye on its staff. */
function warlock(seed: number): UnitModel {
  const root = new THREE.Group();
  root.scale.setScalar(1.05);
  const robe = mat(0x6a3a9a, { roughness: 0.7 });
  const skin = mat(0xb0d0a0, { roughness: 0.55 });
  const brass = mat(0xb08a30, { metalness: 0.8, roughness: 0.3 });
  const body = group(root);
  lathe(body, robe, [[0.24, 0], [0.22, 0.12], [0.17, 0.36], [0.14, 0.5], [0.08, 0.58], [0, 0.6]]);
  shadowless(torus(body, RUNE, 0.235, 0.008, 0, 0.03, 0, Math.PI / 2));
  torus(body, mat(0x8a6a2a), 0.16, 0.014, 0, 0.36, 0, Math.PI / 2);
  const book = group(body, 0, 0.42, -0.15, -0.3, 0, 0.1);
  box(book, mat(0x4a2a1a), 0.2, 0.26, 0.06, 0, 0, 0);
  box(book, mat(0xe8dcc0), 0.18, 0.24, 0.05, 0.012, 0, 0);
  const bookEye = shadowless(ball(book, glow(0xb060ff, 2), 0.025, 0, 0, -0.035));
  const head = group(body, 0, 0.62, 0.06);
  ball(head, skin, 0.13, 0, 0, 0, [1.1, 0.85, 1]);
  box(head, basic({ color: 0x1a2a14 }), 0.16, 0.012, 0.02, 0, -0.05, 0.11, 0.2);
  shape(head, 'warlock-eyes', () => [at(new THREE.SphereGeometry(0.045, 10, 8), [-0.05, 0.03, 0.09]), at(new THREE.SphereGeometry(0.04, 10, 8), [0.05, 0.03, 0.095])], mat(0xf0e8c0));
  shadowless(shape(head, 'warlock-pupils', () => [at(new THREE.SphereGeometry(0.02, 6, 5), [-0.05, 0.03, 0.125]), at(new THREE.SphereGeometry(0.018, 6, 5), [0.05, 0.03, 0.127])], basic({ color: 0xff66ff })));
  shape(head, 'warlock-spectacles', () => [at(new THREE.TorusGeometry(0.05, 0.006, 5, 16), [-0.05, 0.03, 0.125]), at(new THREE.TorusGeometry(0.045, 0.006, 5, 16), [0.05, 0.03, 0.128])], brass);
  cyl(head, mat(0x3a1a5a, { roughness: 0.8 }), 0.17, 0.17, 0.015, 0, 0.07, 0);
  const hat = group(head, 0, 0.08, -0.02);
  cone(hat, robe, 0.11, 0.24, 0, 0.12, 0);
  const tip = group(hat, 0, 0.22, 0, 0.9, 0, 0.3);
  cone(tip, robe, 0.045, 0.16, 0, 0.07, 0);
  ball(tip, mat(0xd8cbb0), 0.025, 0, 0.16, 0);
  const armB = group(body, -0.15, 0.48, 0.02);
  limb(armB, robe, [0, 0, 0], [0.04, -0.16, 0.1], 0.035);
  const handB = group(armB, 0.04, -0.17, 0.1);
  ball(handB, skin, 0.03, 0, 0, 0);
  const armF = group(body, 0.15, 0.48, 0.02);
  limb(armF, robe, [0, 0, 0], [0.04, -0.14, 0.1], 0.035);
  const handF = group(armF, 0.04, -0.15, 0.1);
  ball(handF, skin, 0.03, 0, 0, 0);
  const staff = group(handF);
  cyl(staff, mat(0x6a4a2a), 0.014, 0.018, 1, 0, 0.12, 0);
  const top = group(staff, 0, 0.66, 0);
  shape(top, 'warlock-cage', () => [new THREE.TorusGeometry(0.065, 0.007, 5, 16), at(new THREE.TorusGeometry(0.065, 0.007, 5, 16), [0, 0, 0], [0, Math.PI / 2, 0])], mat(0x8a8a96, { metalness: 0.7 }));
  ball(top, mat(0xf0e8f0), 0.05, 0, 0, 0);
  const iris = group(top);
  shadowless(ball(iris, glow(0xb060ff, 3), 0.026, 0, 0, 0.035));
  const page = group(body, 0.18, 0.55, 0.22);
  box(page, mat(0xe8dcc0), 0.18, 0.005, 0.12, 0, 0, 0);
  const leaf = group(page, 0, 0.004, 0);
  box(leaf, mat(0xf4ecd8), 0.09, 0.004, 0.12, 0.045, 0, 0);
  page.visible = false;
  const gear = forge([handB], [[group(body, 0, 0.52, 0.12, 0.3), 0.16, 0.08]]);
  const cooldown = UNIT_STATS.warlock.cooldown;

  return {
    root,
    height: 1.1,
    animate(t, pose) {
      body.rotation.set(0.12, 0, 0);
      body.position.y = 0;
      head.rotation.set(0, 0, 0);
      armF.rotation.set(-0.2, 0, 0);
      armB.rotation.set(0, 0, 0);
      staff.rotation.set(0.2, 0, 0);
      tip.rotation.z = 0.3 + Math.sin(t * 2.4 + seed) * 0.15;
      iris.rotation.set(Math.sin(t * 0.9 + seed) * 0.3, Math.sin(t * 1.3 + seed) * 0.6, 0);
      iris.scale.setScalar(1);
      page.visible = false;
      RUNE.emissiveIntensity = 1.2 + Math.sin(t * 3) * 0.5;
      bookEye.scale.y = blinking(t, 3.1, seed) ? 0.1 : 1;
      gear(pose);
      if (pose.moving) {
        const sw = stride(t, seed);
        body.rotation.z = sw * 0.06;
        staff.rotation.x = 0.2 + sw * 0.15;
      }
      if (pose.activity === 'recover') {
        body.position.y = -0.04;
        body.rotation.x = 0.4;
        head.rotation.x = 0.4;
        return false;
      }
      const b = blow(pose, cooldown, 0.4);
      if (b !== 0) {
        // Charge: the caged eye swells; fling: the staff whips forward.
        const charge = Math.max(0, b);
        const fling = Math.max(0, -b);
        armF.rotation.x = -0.2 - 1.2 * charge - 1.2 * fling;
        staff.rotation.x = 0.2 + 0.6 * fling;
        armB.rotation.x = -1.4 * charge;
        body.rotation.x = 0.12 - 0.15 * charge + 0.25 * fling;
        iris.scale.setScalar(1 + charge * 0.8);
        return false;
      }
      // Licks a finger, turns a page of the grimoire floating before it; the staff eye gets bored; it bonks the staff down.
      const f = quirk(pose, 6, seed);
      if (f < 0) return false;
      page.visible = true;
      armB.rotation.x = f > 0.2 && f < 0.3 ? -2 : f > 0.42 && f < 0.5 ? -1.2 : f > 0.3 && f < 0.42 ? -1 : 0;
      head.rotation.x = f > 0.2 && f < 0.6 ? 0.25 : 0;
      leaf.rotation.z = f < 0.42 ? 0 : f < 0.5 ? -((f - 0.42) / 0.08) * Math.PI : -Math.PI;
      if (f > 0.78 && f < 0.86) {
        staff.rotation.x = -0.4;
        head.rotation.y = 0.4;
      }
      return false;
    },
  };
}

// ---- Horror ----

const TENTACLE_SEGMENTS = 6;
const LASH_REACH = 1.3;
const bend = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const TMP = new THREE.Vector3();

/** Point `u` along the cubic Bézier through `bend`, written into `out`. */
function bezier(u: number, out: THREE.Vector3): THREE.Vector3 {
  const v = 1 - u;
  return out.set(0, 0, 0).addScaledVector(bend[0], v * v * v).addScaledVector(bend[1], 3 * v * v * u).addScaledVector(bend[2], 3 * v * u * u).addScaledVector(bend[3], u * u * u);
}

/** A lumpy mound of stitched flesh on four stumps, a club arm and three whip tentacles, a belly maw, seven eyes and candles on its back. */
function horror(seed: number): UnitModel {
  const root = new THREE.Group();
  const skin = mat(0x5a405a, { roughness: 0.45 });
  const dark = mat(0x3a2a3a, { roughness: 0.55 });
  const nail = mat(0xd8cbb0);
  const legs = [[-0.28, -0.22], [0.28, -0.22], [-0.3, 0.22], [0.3, 0.22]].map(([x, z]) => {
    const leg = group(root, x, 0.34, z);
    cyl(leg, dark, 0.1, 0.12, 0.34, 0, -0.17, 0);
    shape(leg, 'horror-nails', () => [-0.05, 0, 0.05].map((o) => at(new THREE.ConeGeometry(0.02, 0.05, 5), [o, -0.33, 0.1], [Math.PI / 2, 0, 0])), nail);
    return leg;
  });
  const body = group(root, 0, 0.62, 0);
  put(body, part(lump('horror-mound', 0.5, 7, 0.16), skin)).scale.set(1.05, 0.82, 1.1);
  shape(body, 'horror-seams', () => Array.from({ length: 4 }, (_, i) => segment([-0.4 + i * 0.15, 0.25 - i * 0.05, -0.2 + i * 0.1], [-0.3 + i * 0.15, 0.32 - i * 0.04, i * 0.12], 0.012)), mat(0xc87a9a, { roughness: 0.5, emissive: 0x401020, emissiveIntensity: 0.4 }));
  shape(body, 'horror-staples', () => Array.from({ length: 5 }, (_, i) => at(new THREE.BoxGeometry(0.08, 0.012, 0.012), [-0.35 + i * 0.12, 0.3 - Math.abs(i - 2) * 0.03, -0.25 + i * 0.05], [0, i, 0.3])), mat(0x8a8a96, { metalness: 0.7, roughness: 0.4 }));
  const maw = group(body, 0, -0.08, 0.5);
  ball(maw, mat(0x2a1420), 0.14, 0, 0, -0.02, [0.7, 1.4, 0.4]);
  const gullet = shadowless(ball(maw, glow(0xaa1020, 1.4), 0.12, 0, 0, 0, [0.15, 1.2, 0.3]));
  const lips = [-1, 1].map((side) => {
    const lip = group(maw, side * 0.02, 0, 0.03);
    ball(lip, dark, 0.09, side * 0.05, 0, 0, [0.6, 1.8, 0.5]);
    shape(lip, `horror-lip-teeth${side}`, () => Array.from({ length: 4 }, (_, i) => at(new THREE.ConeGeometry(0.012, 0.04, 5), [-side * 0.02, -0.1 + i * 0.065, 0.02], [0, 0, (side * Math.PI) / 2])), mat(0xf0e8d0));
    return lip;
  });
  // Seven eyes in three bunches, each bunch blinking on its own clock.
  const eyeSpots: [number, number, number, number][] = [[0.12, 0.3, 0.38, 0.06], [-0.1, 0.32, 0.36, 0.05], [0, 0.42, 0.3, 0.045], [0.22, 0.2, 0.4, 0.04], [-0.2, 0.22, 0.38, 0.035], [0.05, 0.2, 0.46, 0.035], [-0.04, 0.5, 0.18, 0.03]];
  shape(body, 'horror-sockets', () => eyeSpots.map(([x, y, z, r]) => at(new THREE.SphereGeometry(r * 1.25, 8, 6), [x, y, z - r * 0.3])), mat(0x2a1420));
  const eyes = [[0, 3], [1, 4, 6], [2, 5]].map((bunch, k) => shadowless(shape(body, `horror-eyes${k}`, () => bunch.map((i) => at(new THREE.SphereGeometry(eyeSpots[i][3], 10, 8), eyeSpots[i].slice(0, 3) as V3)), basic({ color: 0xffdd33 }))));
  const club = group(body, -0.5, 0.05, 0.1, 0, 0, 0.5);
  put(club, part(lump('horror-club', 0.18, 3, 0.25), dark, 0, -0.25, 0.05)).scale.set(0.9, 1.4, 0.9);
  shape(club, 'horror-club-spikes', () => [0, 1, 2].map((i) => at(new THREE.ConeGeometry(0.025, 0.1, 5), [-0.08, -0.25 - i * 0.08, 0.1], [0, 0, 1.2])), nail);
  const clubHand = group(club, 0, -0.45, 0.08);
  const candles: [number, number, number, number][] = [[-0.15, 0.4, -0.15, 0.1], [0.02, 0.44, -0.22, 0.14], [-0.28, 0.32, -0.08, 0.08]];
  shape(body, 'horror-candles', () => candles.map(([x, y, z, h]) => at(new THREE.CylinderGeometry(0.025, 0.028, h, 8), [x, y + h / 2, z])), mat(0xe8dcc0));
  const flames = shadowless(shape(body, 'horror-flames', () => candles.map(([x, y, z, h]) => at(new THREE.ConeGeometry(0.018, 0.05, 6), [x, y + h + 0.03, z])), CANDLE));
  const tentacles = [0, 1, 2].map((j) => ({
    base: new THREE.Vector3(0.28 + j * 0.06, -0.02 - j * 0.1, 0.36 - j * 0.04),
    segments: Array.from({ length: TENTACLE_SEGMENTS }, (_, i) => ball(body, i % 2 ? skin : dark, 0.055 - i * 0.005 - j * 0.006, 0, 0, 0)),
    tip: group(body),
  }));
  const gear = forge([clubHand, tentacles[0].tip], [[group(body, -0.05, 0.38, -0.22, -0.9), 0.36, 0.22], [group(body, -0.48, 0.15, -0.05, 0, -1.4, 0.3), 0.2, 0.26]], 1.4);
  const cooldown = UNIT_STATS.horror.cooldown;

  return {
    root,
    height: 1.2,
    animate(t, pose) {
      body.position.y = 0.62;
      body.rotation.set(0, 0, 0);
      body.scale.set(1, 1, 1);
      for (const leg of legs) leg.rotation.x = 0;
      club.rotation.set(0, 0, 0.5);
      flames.scale.y = 1 + Math.sin(t * 20 + seed) * 0.2;
      gear(pose);
      if (pose.moving) {
        const sw = stride(t * 0.7, seed);
        legs[0].rotation.x = legs[3].rotation.x = sw * 0.35;
        legs[1].rotation.x = legs[2].rotation.x = -sw * 0.35;
        body.rotation.z = sw * 0.06;
        club.rotation.x = sw * 0.3;
      }
      let maw = 0;
      let lash = 0;
      let bliss = false;
      const b = blow(pose, cooldown, 0.45);
      if (pose.activity === 'recover') {
        body.position.y = 0.5;
        bliss = Math.sin(t) > 0;
      } else if (b !== 0) {
        // The lash: the lead tentacle coils back, then whips out across the tiles to the hero while the maw roars open.
        lash = -b;
        maw = b > 0 ? b * 0.6 : 1;
        body.rotation.x = b > 0 ? -0.08 * b : 0.08;
        club.rotation.z = 0.5 + Math.max(0, b) * 0.4;
      } else {
        // The eyes blink out of step, the maw yawns, then a shudder of pleasure closes all seven at once.
        const f = quirk(pose, 6, seed);
        if (f > 0.62 && f < 0.86) {
          bliss = true;
          body.rotation.z = Math.sin(t * 30) * 0.02;
        }
        if (f > 0.4 && f < 0.52) maw = 0.6;
        body.scale.y = 1 + Math.sin(t * 1.4 + seed) * 0.02;
      }
      lips[0].position.x = -(0.02 + maw * 0.05);
      lips[1].position.x = 0.02 + maw * 0.05;
      gullet.scale.x = 0.15 + maw * 0.5;
      eyes.forEach((e, i) => (e.visible = !bliss && !blinking(t, 1.7 + i * 0.9, seed)));
      tentacles.forEach(({ base, segments, tip }, j) => {
        const sway = (k: number) => Math.sin(t * (1.6 + j * 0.3) + k + j + seed) * 0.12;
        bend[0].copy(base);
        if (j === 0 && lash < 0) {
          const c = -lash;
          bend[1].copy(base).add(TMP.set(0.1, 0.3, -0.1));
          bend[2].copy(base).add(TMP.set(0, 0.5 * c, -0.25 * c));
          bend[3].copy(base).add(TMP.set(0.05, 0.35 * c + 0.1, -0.3 * c));
        } else if (j === 0 && lash > 0) {
          const reach = LASH_REACH * lash;
          bend[1].copy(base).add(TMP.set(0, 0.35, reach * 0.3));
          bend[2].copy(base).add(TMP.set(-0.1, 0.25, reach * 0.7));
          bend[3].set(-0.15, -0.2, base.z + reach);
        } else {
          bend[1].copy(base).add(TMP.set(0.12 + sway(0), 0.05, 0.12));
          bend[2].copy(base).add(TMP.set(0.2, -0.15 + sway(1), 0.18 + sway(2)));
          bend[3].copy(base).add(TMP.set(0.16 + sway(3), -0.42 + j * 0.05, 0.22));
        }
        segments.forEach((s, i) => bezier(i / (TENTACLE_SEGMENTS - 1), s.position));
        tip.position.copy(bend[3]);
      });
      return false;
    },
  };
}

// ---- Fiend ----

/** The Fiend's lava seams, pulsing slowly in step on every Fiend. */
const LAVA = new THREE.MeshStandardMaterial({ color: 0xff5a10, emissive: 0xff5a10, emissiveIntensity: 2, roughness: 0.4 });

/** The tallest creature: hoofed digitigrade legs, ram horns, tattered wings, a flaming tail, a thin claw and a huge iron gauntlet. */
function fiend(seed: number): UnitModel {
  const root = new THREE.Group();
  const skin = mat(0x7a3a3a, { roughness: 0.35, metalness: 0.15 });
  const dark = mat(0x4a2422, { roughness: 0.4 });
  const horn = mat(0x2a1a14, { roughness: 0.5 });
  const iron = mat(0x8a8a96, { metalness: 0.7, roughness: 0.4 });
  const hips = group(root, 0, 0.62, 0);
  const legs = [-1, 1].map((side) => {
    const leg = group(hips, side * 0.1, 0, 0);
    const m = side > 0 ? skin : dark;
    limb(leg, m, [0, 0, 0], [0, -0.26, 0.1], 0.055, 0.04);
    limb(leg, m, [0, -0.26, 0.1], [0, -0.48, -0.02], 0.04, 0.03);
    cyl(leg, horn, 0.04, 0.05, 0.08, 0, -0.56, 0);
    shadowless(box(leg, LAVA, 0.01, 0.12, 0.012, 0, -0.14, 0.09, 0.4));
    return leg;
  });
  const torso = group(hips, 0, 0.02, 0);
  lathe(torso, skin, [[0.1, 0], [0.12, 0.1], [0.2, 0.3], [0.22, 0.42], [0.12, 0.5], [0, 0.52]]).scale.set(1, 1, 0.75);
  shadowless(shape(torso, 'fiend-seams', () => [at(new THREE.BoxGeometry(0.012, 0.22, 0.012), [0.04, 0.28, 0.15], [0, 0, 0.4]), at(new THREE.BoxGeometry(0.012, 0.16, 0.012), [-0.06, 0.34, 0.14], [0, 0, -0.5])], LAVA));
  torus(torso, mat(0x3a2a14), 0.11, 0.015, 0, 0.04, 0, Math.PI / 2);
  ball(torso, mat(0xf2c94c, { metalness: 0.8 }), 0.022, 0, 0.04, 0.11);
  const head = group(torso, 0, 0.6, 0.04);
  ball(head, skin, 0.09, 0, 0, 0, [0.8, 1, 1.1]);
  cone(head, skin, 0.05, 0.1, 0, -0.07, 0.06, Math.PI + 0.4);
  const eyes = shadowless(shape(head, 'fiend-eyes', () => [-1, 1].map((x) => at(new THREE.BoxGeometry(0.03, 0.008, 0.01), [x * 0.035, 0.02, 0.085], [0, 0, -x * 0.3])), basic({ color: 0xffee55 })));
  shape(head, 'fiend-horns', () => [-1, 1].flatMap((side) => [
    at(new THREE.TorusGeometry(0.07, 0.022, 6, 16, Math.PI * 1.4), [side * 0.07, 0.07, -0.04], [0, (side * Math.PI) / 2, 0]),
    at(new THREE.ConeGeometry(0.018, 0.08, 6), [side * 0.12, 0, 0.02], [1.4, 0, side * 0.3]),
  ]), horn);
  const membrane = mat(0x5a1410, { side: THREE.DoubleSide, roughness: 0.6 });
  const wings = [-1, 1].map((side) => {
    const wing = group(torso, side * 0.06, 0.44, -0.1);
    put(wing, part(slab(`fiend-wing${side}`, [[0, 0], [0.5, 0.35], [0.45, 0.1], [0.4, -0.05], [0.28, 0], [0.2, -0.1]].map(([x, y]) => [x * side, y]), 0.01), membrane));
    limb(wing, dark, [0, 0, 0], [side * 0.5, 0.35, 0], 0.012);
    return wing;
  });
  const armB = group(torso, -0.2, 0.42, 0);
  limb(armB, dark, [0, 0, 0], [-0.04, -0.22, 0.06], 0.03);
  limb(armB, dark, [-0.04, -0.22, 0.06], [-0.02, -0.38, 0.12], 0.025);
  const clawB = group(armB, -0.02, -0.4, 0.12);
  shape(clawB, 'fiend-claw', () => [-1, 0, 1].map((o) => at(new THREE.ConeGeometry(0.01, 0.07, 4), [o * 0.015, -0.03, 0.02], [Math.PI + 0.3, 0, 0])), mat(0xd8cbb0));
  const armF = group(torso, 0.22, 0.42, 0);
  limb(armF, skin, [0, 0, 0], [0.05, -0.2, 0.05], 0.05, 0.045);
  const gauntlet = group(armF, 0.06, -0.3, 0.07);
  shape(gauntlet, 'fiend-gauntlet', () => [
    at(new THREE.BoxGeometry(0.16, 0.16, 0.16), [0, 0, 0], [0, 0, 0.1]),
    at(new THREE.BoxGeometry(0.18, 0.04, 0.18), [0, 0.06, 0]),
    ...[-0.07, 0.07].map((x) => at(new THREE.ConeGeometry(0.025, 0.08, 5), [x, 0.11, 0])),
  ], iron);
  const knuckles = shadowless(shape(gauntlet, 'fiend-knuckles', () => [0, 1, 2, 3].map((i) => at(new THREE.BoxGeometry(0.03, 0.035, 0.03), [-0.055 + i * 0.037, -0.09, 0.05])), glow(0xff5a10, 2.5)));
  const tail = Array.from({ length: 6 }, (_, i) => ball(root, dark, 0.03 - i * 0.003, 0, 0, 0));
  const tailFlame = shadowless(cone(root, CANDLE, 0.03, 0.09, 0, 0, 0));
  const gear = forge([clawB, gauntlet], [[group(torso, 0, 0.42, 0.15, 0.2), 0.26, 0.1], [group(torso, 0, 0.26, 0.16), 0.16, 0.12]]);
  const cooldown = UNIT_STATS.fiend.cooldown;

  return {
    root,
    height: 1.3,
    animate(t, pose) {
      hips.position.y = 0.62;
      hips.rotation.set(0, 0, 0);
      torso.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, 0);
      armB.rotation.set(0, 0, 0);
      armF.rotation.set(0, 0, 0);
      for (const leg of legs) leg.rotation.x = 0;
      let flap = 0.5 + Math.sin(t * 2.4 + seed) * 0.08;
      LAVA.emissiveIntensity = 1.6 + Math.sin(t * 3) * 0.6;
      knuckles.scale.setScalar(1);
      eyes.visible = !blinking(t, 3.7, seed);
      gear(pose);
      if (pose.moving) {
        const sw = stride(t, seed);
        legs[0].rotation.x = sw * 0.5;
        legs[1].rotation.x = -sw * 0.5;
        armB.rotation.x = -sw * 0.4;
        armF.rotation.x = sw * 0.25;
        torso.rotation.x = 0.1;
        flap = 0.5 + Math.sin(t * 24 + seed) * 0.2;
      }
      const b = blow(pose, cooldown, 0.4);
      if (pose.activity === 'recover') {
        hips.position.y = 0.42;
        for (const leg of legs) leg.rotation.x = -1.2;
        torso.rotation.x = 0.3;
      } else if (b !== 0) {
        // Claw swipe on the wind-up, then the gauntlet punch lands.
        const up = Math.max(0, b);
        const punch = Math.max(0, -b);
        armB.rotation.x = -2 * up + 0.6 * punch;
        armF.rotation.x = 0.7 * up - 1.7 * punch;
        torso.rotation.y = 0.3 * up;
        torso.rotation.x = 0.25 * punch;
        knuckles.scale.setScalar(1 + up * 0.3);
      } else {
        // Blows on its hot knuckles, polishes them on its chest.
        const f = quirk(pose, 5, seed);
        if (f > 0.2 && f < 0.55) {
          armF.rotation.set(-1.3, 0, 0.7);
          head.rotation.x = 0.3;
          knuckles.scale.setScalar(1 + (f - 0.2));
        } else if (f > 0.55 && f < 0.8) armF.rotation.x = -0.6 + Math.sin(t * 16) * 0.2;
      }
      wings[0].rotation.y = flap;
      wings[1].rotation.y = -flap;
      tail.forEach((s, i) => {
        const u = i / (tail.length - 1);
        s.position.set(Math.sin(t * 2 + u * 3 + seed) * 0.08 * u, 0.6 - u * 0.45 + u * u * 0.3, -0.1 - u * 0.4);
      });
      tailFlame.position.copy(tail[tail.length - 1].position);
      tailFlame.position.y += 0.05;
      tailFlame.scale.y = 1 + Math.sin(t * 22 + seed) * 0.3;
      return false;
    },
  };
}

// ---- Skeleton ----

const RAISED_SECONDS = 15;

/**
 * A risen hero: bones bound by teal soul threads, a dented kettle helm, sword and round shield, the blue tabard in rags
 * with its sun struck through by the Mark. The soul flame in its ribs burns down with the time it has left.
 */
function skeleton(seed: number): UnitModel {
  const root = new THREE.Group();
  const bone = mat(0xe6dcc4, { roughness: 0.75 });
  const steel = mat(0xc8d0dc, { metalness: 0.75, roughness: 0.3 });
  const blue = mat(0x2f5fb8, { roughness: 0.7, transparent: true, opacity: 0.85 });
  const mark = basic({ color: 0x3ec5ff });
  const hips = group(root, 0, 0.5, 0);
  const legs = [-1, 1].map((side) => {
    const leg = group(hips, side * 0.08, 0, 0);
    shape(leg, 'skeleton-leg', () => [
      at(new THREE.CylinderGeometry(0.022, 0.026, 0.24, 6), [0, -0.12, 0]),
      at(new THREE.SphereGeometry(0.03, 8, 6), [0, -0.24, 0.01]),
      at(new THREE.CylinderGeometry(0.02, 0.022, 0.22, 6), [0, -0.36, 0]),
      at(new THREE.BoxGeometry(0.05, 0.025, 0.1), [0, -0.48, 0.03]),
    ], bone);
    return leg;
  });
  ball(hips, bone, 0.08, 0, 0.01, 0, [1.2, 0.5, 0.8]);
  const chest = group(hips, 0, 0.02, 0);
  shape(chest, 'skeleton-ribs', () => [
    ...Array.from({ length: 6 }, (_, i) => at(new THREE.SphereGeometry(0.022, 6, 5), [0, 0.06 + i * 0.05, -0.03])),
    ...Array.from({ length: 4 }, (_, i) => at(new THREE.TorusGeometry(0.11 - Math.abs(i - 1.5) * 0.012, 0.012, 5, 16, Math.PI * 1.6), [0, 0.2 + i * 0.05, 0], [Math.PI / 2, 0, Math.PI * 0.7])),
  ], bone);
  put(chest, part(slab('skeleton-tabard', [[-0.13, 0], [0.13, 0], [0.12, -0.18], [0.05, -0.14], [0, -0.2], [-0.06, -0.13], [-0.12, -0.18]], 0.01), blue, 0, 0.38, 0.1));
  cyl(chest, glow(0xf2c94c, 0.4), 0.03, 0.03, 0.01, 0, 0.28, 0.108, Math.PI / 2);
  shadowless(shape(chest, 'skeleton-mark', () => [0.8, -0.8].map((r) => at(new THREE.BoxGeometry(0.09, 0.012, 0.012), [0, 0.28, 0.115], [0, 0, r])), mark));
  const soul = shadowless(cone(chest, glow(0x7af0c0, 3), 0.04, 0.12, 0, 0.24, 0));
  const head = group(chest, 0, 0.5, 0.02);
  ball(head, bone, 0.1, 0, 0.02, 0, [0.9, 1, 1.05]);
  const jaw = group(head, 0, -0.05, 0.02);
  box(jaw, bone, 0.1, 0.03, 0.08, 0, -0.01, 0.03);
  shape(head, 'skeleton-sockets', () => [-1, 1].map((x) => at(new THREE.SphereGeometry(0.028, 8, 6), [x * 0.04, 0.03, 0.08])), basic({ color: 0x05110c }));
  shadowless(shape(head, 'skeleton-eyes', () => [-1, 1].map((x) => at(new THREE.SphereGeometry(0.016, 6, 5), [x * 0.04, 0.03, 0.095])), basic({ color: 0x66ffcc })));
  shadowless(shape(head, 'skeleton-skull-mark', () => [0.8, -0.8].map((r) => at(new THREE.BoxGeometry(0.05, 0.008, 0.008), [0, 0.1, 0.08], [0, 0, r])), mark));
  // Pushed back and askew, so the glowing eyes still show from above.
  lathe(head, mat(0x8a9098, { metalness: 0.7, roughness: 0.4 }), [[0.13, 0.025], [0.14, 0.04], [0.11, 0.05], [0.105, 0.08], [0.07, 0.13], [0, 0.14]], 0, 0, -0.03).rotation.set(-0.35, 0, 0.2);
  const arms = [-1, 1].map((side) => {
    const arm = group(chest, side * 0.13, 0.42, 0);
    shape(arm, 'skeleton-arm', () => [
      at(new THREE.CylinderGeometry(0.018, 0.02, 0.2, 6), [0, -0.1, 0]),
      at(new THREE.SphereGeometry(0.025, 6, 5), [0, -0.2, 0]),
      at(new THREE.CylinderGeometry(0.016, 0.018, 0.18, 6), [0, -0.29, 0.02]),
    ], bone);
    return { arm, hand: group(arm, 0, -0.38, 0.03) };
  });
  box(arms[1].hand, steel, 0.02, 0.26, 0.008, 0, 0.02, 0.15, Math.PI / 2 - 0.2);
  box(arms[1].hand, mat(0xb08a30, { metalness: 0.6 }), 0.08, 0.015, 0.02, 0, 0, 0.04);
  cyl(arms[0].hand, blue, 0.1, 0.1, 0.02, -0.02, 0, 0.04, 0, 0, Math.PI / 2);
  const shoulderY = arms[0].arm.position.y;
  const cooldown = UNIT_STATS.skeleton.cooldown;

  return {
    root,
    height: 1.25,
    animate(t, pose) {
      hips.position.y = 0.5;
      chest.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, 0);
      for (const a of arms) a.arm.rotation.set(0, 0, 0);
      arms[0].arm.position.y = shoulderY;
      for (const leg of legs) leg.rotation.x = 0;
      jaw.rotation.x = Math.abs(Math.sin(t * 12 + seed)) * 0.25;
      // The flame burns down with the time left and gutters in the last seconds.
      const life = clamp01(pose.lifeLeft / RAISED_SECONDS);
      soul.scale.setScalar((0.4 + 0.6 * life) * (1 + Math.sin(t * 18 + seed) * 0.12));
      soul.visible = pose.lifeLeft > 3 || Math.sin(t * 25 + seed) > -0.6;
      if (pose.moving) {
        const sw = stride(t, seed);
        legs[0].rotation.x = sw * 0.5;
        legs[1].rotation.x = -sw * 0.5;
        arms[0].arm.rotation.x = -sw * 0.4;
        arms[1].arm.rotation.x = sw * 0.4;
        chest.rotation.z = sw * 0.08;
        head.rotation.z = Math.sin(t * 6 + seed) * 0.15;
      }
      const b = blow(pose, cooldown);
      if (b !== 0) {
        // An overhead chop.
        arms[1].arm.rotation.x = -2.4 * Math.max(0, b) + 0.8 * Math.max(0, -b);
        chest.rotation.x = 0.3 * Math.max(0, -b);
        if (b < 0) jaw.rotation.x = 0.5;
        return false;
      }
      // Looks round as if it heard its old captain; its loose arm drops out of its socket and is jammed back.
      const f = quirk(pose, 5, seed);
      if (f > 0.2 && f < 0.5) head.rotation.y = Math.sin(((f - 0.2) / 0.3) * Math.PI * 2) * 0.6;
      if (f > 0.4 && f < 0.8) {
        arms[0].arm.rotation.x = -0.6;
        if (f < 0.5) arms[0].arm.position.y = shoulderY - 0.05;
      }
      return false;
    },
  };
}

/** `seed` staggers animations so a crowd of the same creature does not move in lockstep. */
export function buildCreatureModel(kind: CreatureKind, seed: number): UnitModel {
  switch (kind) {
    case 'digling':
      return digling(seed);
    case 'gnasher':
      return gnasher(seed);
    case 'shade':
      return shade(seed);
    case 'warlock':
      return warlock(seed);
    case 'horror':
      return horror(seed);
    case 'fiend':
      return fiend(seed);
    case 'skeleton':
      return skeleton(seed);
  }
}
