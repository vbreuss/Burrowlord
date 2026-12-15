import * as THREE from 'three';
import { BUILDINGS } from '../sim/config';
import type { Building } from '../sim/types';
import { merged } from './buildings';
import { add, around, basic, type BuildingModel, geo, glow, mat, metal, part, shadowless, stone } from './models';

/** True for a moment after the trap fired, to show it going off. */
function justFired(b: Building, window: number): boolean {
  const trap = BUILDINGS[b.kind].trap;
  return !!trap && trap.rearm > 0 && b.cooldown > trap.rearm - window;
}

/** How far a trap that fired has re-armed, 0..1; 1 while it is ready. */
function armed(b: Building): number {
  const rearm = BUILDINGS[b.kind].trap?.rearm ?? 0;
  return rearm > 0 && b.cooldown > 0 ? 1 - b.cooldown / rearm : 1;
}

/** Trap models are drawn two tiles wide like every other model; this half-size group fits them to the trap's single tile. */
function tile(model: THREE.Group): THREE.Group {
  const root = add(model, new THREE.Group());
  root.scale.setScalar(0.5);
  return root;
}

/** A red ring on the floor once heroes know where the trap is. */
function revealMark(root: THREE.Group): (b: Building) => void {
  const ring = part(geo(THREE.TorusGeometry, 0.46, 0.025, 6, 24), glow(0xff3020), 0, 0.03, 0);
  ring.rotation.x = -Math.PI / 2;
  root.add(ring);
  return (b) => (ring.visible = !!b.revealed);
}

/** The seam around every hidden trap glows faintly for the keeper and breathes; once revealed it burns hot. */
const seamCalm = () => mat(0x1a0a06, { emissive: 0xff5a10, emissiveIntensity: 0.4, roughness: 0.45 });
const seamHot = () => mat(0x3a1008, { emissive: 0xff5a10, emissiveIntensity: 2.6, roughness: 0.45 });

/** The ember seam around a trap, square or round, plus the red ring that marks it once revealed. */
function seam(root: THREE.Group, round: boolean, r = 0.45): (t: number, b: Building) => void {
  const calm = seamCalm() as THREE.MeshStandardMaterial;
  const hot = seamHot();
  const edge = round
    ? part(geo(THREE.TorusGeometry, r, 0.018, 6, 28), calm, 0, 0.025, 0).rotateX(Math.PI / 2)
    : part(
        merged(`seam:${r}`, () => [r, -r].flatMap((p) => [new THREE.BoxGeometry(2 * r + 0.02, 0.03, 0.025).translate(0, 0.02, p), new THREE.BoxGeometry(0.025, 0.03, 2 * r + 0.02).translate(p, 0.02, 0)])),
        calm,
      );
  add(root, shadowless(edge));
  const mark = revealMark(root);
  return (t, b) => {
    calm.emissiveIntensity = 0.08 + 0.3 * Math.max(0, Math.sin(t * 2));
    edge.material = b.revealed ? hot : calm;
    mark(b);
  };
}

/**
 * A flush iron plate over sixteen holes. When a hero steps on it the red-tipped spikes shoot up, then ratchet back
 * down step by step while the trap re-arms.
 */
export function spikes(model: THREE.Group): BuildingModel {
  const root = tile(model);
  add(root, part(geo(THREE.BoxGeometry, 0.86, 0.05, 0.86), metal(0x3a3a40), 0, 0.025, 0)).receiveShadow = true;
  const grid = Array.from({ length: 16 }, (_, i): [number, number] => [-0.33 + (i % 4) * 0.22, -0.33 + Math.floor(i / 4) * 0.22]);
  add(root, part(merged('spikeHoles', () => grid.map(([x, z]) => new THREE.CircleGeometry(0.045, 8).rotateX(-Math.PI / 2).translate(x, 0.052, z))), mat(0x050303, { roughness: 1 })));
  const set = add(root, new THREE.Group());
  add(set, part(merged('spikeShafts', () => grid.map(([x, z]) => new THREE.ConeGeometry(0.045, 0.42, 6).translate(x, 0.21, z))), mat(0xc8ccd4, { metalness: 0.8, roughness: 0.3 })));
  add(set, part(merged('spikeTips', () => grid.map(([x, z]) => new THREE.ConeGeometry(0.02, 0.1, 6).translate(x, 0.37, z))), mat(0x8a1010, { roughness: 0.4 })));
  const edge = seam(root, false);
  return {
    root: model,
    height: 0.25,
    update(t, b) {
      const h = justFired(b, 0.6) ? 1 : Math.ceil((1 - armed(b)) * 4) / 4 * 0.7;
      set.visible = h > 0;
      set.scale.y = Math.max(0.01, h);
      edge(t, b);
    },
  };
}

/** A pool of glossy black tar under a crust of floor dust; the crust breaks once heroes know it is there, and the tar bubbles. */
export function tar(model: THREE.Group): BuildingModel {
  const root = tile(model);
  add(root, part(geo(THREE.CylinderGeometry, 0.46, 0.46, 0.03, 28), stone(0x3a3028), 0, 0.015, 0)).receiveShadow = true;
  add(root, part(geo(THREE.CylinderGeometry, 0.42, 0.42, 0.02, 28), mat(0x050404, { roughness: 0.05, metalness: 0.4 }), 0, 0.035, 0)).castShadow = false;
  const crust = add(root, part(geo(THREE.CylinderGeometry, 0.42, 0.42, 0.012, 28), stone(0x5a4c40), 0, 0.05, 0));
  crust.castShadow = false;
  const bubbles = Array.from({ length: 5 }, (_, k) => add(root, part(geo(THREE.SphereGeometry, 0.05, 8, 6), mat(0x1a1614, { roughness: 0.05, metalness: 0.3 }), Math.sin(k * 2.3) * 0.25, 0.045, Math.cos(k * 2.3) * 0.25)));
  const edge = seam(root, true, 0.44);
  return {
    root: model,
    height: 0.1,
    update(t, b) {
      crust.visible = !b.revealed;
      bubbles.forEach((s, k) => {
        const p = (t * 0.6 + k * 0.37) % 1;
        s.visible = !!b.revealed && p < 0.85;
        s.scale.setScalar(p);
      });
      edge(t, b);
    },
  };
}

/** A grate over a fire pit that glows hotter as it re-arms; it blasts a column of flame and a ring of heat out to its reach. */
export function vent(model: THREE.Group): BuildingModel {
  const root = tile(model);
  add(root, part(geo(THREE.CylinderGeometry, 0.44, 0.46, 0.05, 16), stone(0x2a2420), 0, 0.025, 0)).receiveShadow = true;
  const pit = add(root, shadowless(part(geo(THREE.CircleGeometry, 0.32, 16), glow(0xff5a10, 1.1), 0, 0.055, 0)));
  pit.rotation.x = -Math.PI / 2;
  const iron = metal(0x2a2a30);
  add(root, part(merged('grate', () => Array.from({ length: 7 }, (_, k) => new THREE.BoxGeometry(0.035, 0.035, 0.64 - Math.abs(k - 3) * 0.05).translate((k - 3) * 0.09, 0.075, 0))), iron));
  add(root, part(geo(THREE.TorusGeometry, 0.33, 0.025, 6, 24), metal(0x3a3436), 0, 0.07, 0)).rotation.x = Math.PI / 2;
  const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } as const;
  const flame = add(root, new THREE.Mesh(geo(THREE.ConeGeometry, 0.32, 1.1, 12, 1, true), basic({ color: 0xff7a20, opacity: 0.55, side: THREE.DoubleSide, ...additive })));
  flame.position.y = 0.6;
  const blast = add(model, new THREE.Mesh(geo(THREE.RingGeometry, 0.85, 1, 32), basic({ color: 0xff6a1a, opacity: 0.5, ...additive })));
  blast.rotation.x = -Math.PI / 2;
  blast.position.y = 0.04;
  blast.userData.effect = true;
  const { radius, rearm } = BUILDINGS.vent.trap!;
  const edge = seam(root, true, 0.46);
  return {
    root: model,
    height: 0.1,
    update(t, b) {
      const firing = justFired(b, 0.8);
      pit.scale.setScalar(0.3 + 0.7 * armed(b));
      flame.visible = blast.visible = firing;
      flame.scale.set(1 + Math.sin(t * 30) * 0.1, 1, 1 + Math.cos(t * 27) * 0.1);
      // Board radius in tiles; the model is in world units, two tiles each.
      blast.scale.setScalar((radius / 2) * (0.2 + 0.8 * Math.min(1, (rearm - b.cooldown) / 0.8)));
      edge(t, b);
    },
  };
}

/** A ribbed fungal pod among creeping tendrils; it bursts into a poison cloud and slowly swells back as it re-arms. */
export function sporePod(model: THREE.Group): BuildingModel {
  const root = tile(model);
  add(root, part(geo(THREE.CylinderGeometry, 0.44, 0.46, 0.04, 16), stone(0x3a2e1e), 0, 0.02, 0)).receiveShadow = true;
  add(root, part(merged('tendrils', () => around(8, 1).map(([x, z]) => new THREE.CylinderGeometry(0.02, 0.02, 0.24, 6).rotateZ(Math.PI / 2).rotateY(-Math.atan2(z, x)).translate(x * 0.26, 0.05, z * 0.26))), mat(0x4a5a20)));
  const pod = add(root, new THREE.Group());
  pod.position.y = 0.04;
  const body = add(pod, part(geo(THREE.SphereGeometry, 0.22, 16, 12), mat(0x6a7a30, { roughness: 0.5 }), 0, 0.12, 0));
  body.scale.y = 0.75;
  add(pod, part(merged('podRibs', () => [0, 1, 2, 3, 4, 5].map((k) => new THREE.TorusGeometry(0.2, 0.01, 4, 20).scale(1, 0.75, 1).rotateY((k / 6) * Math.PI).translate(0, 0.12, 0))), mat(0x3a4a18)));
  for (const [x, z] of around(6, 0.18, 0.3)) add(pod, shadowless(part(geo(THREE.SphereGeometry, 0.025, 6, 4), glow(0x9aff40, 2), x, 0.17, z)));
  const cloud = add(model, new THREE.Mesh(geo(THREE.SphereGeometry, 1, 16, 10), basic({ color: 0x8acc30, transparent: true, opacity: 0.3, depthWrite: false })));
  cloud.userData.effect = true;
  const { radius, rearm } = BUILDINGS.spore.trap!;
  const edge = seam(root, true, 0.45);
  return {
    root: model,
    height: 0.125,
    update(t, b) {
      cloud.visible = justFired(b, 1.2);
      const grow = radius * (0.5 + Math.min(1, (rearm - b.cooldown) / 1.2) * 0.5);
      cloud.scale.set(grow, grow * 0.4, grow);
      pod.scale.setScalar(Math.max(0.05, armed(b)) * (1 + Math.sin(t * 2) * 0.05));
      edge(t, b);
    },
  };
}

/** Planks and dust over a black hole lined with stakes; once a hero has fallen in, the cover is gone until a Digling digs it out again. */
export function pitfall(model: THREE.Group): BuildingModel {
  const root = tile(model);
  add(root, part(geo(THREE.CircleGeometry, 0.42, 20), mat(0x030202, { roughness: 1 }), 0, 0.006, 0)).rotation.x = -Math.PI / 2;
  add(root, part(merged('pitRim', () => [0.43, -0.43].flatMap((p) => [new THREE.BoxGeometry(0.9, 0.05, 0.06).translate(0, 0.025, p), new THREE.BoxGeometry(0.06, 0.05, 0.9).translate(p, 0.025, 0)])), stone(0x5a4232)));
  const stakes = add(root, part(merged('pitStakes', () => Array.from({ length: 5 }, (_, k) => new THREE.ConeGeometry(0.03, 0.14, 6).translate(-0.3 + k * 0.15, 0.02, (k % 2) * 0.2 - 0.1))), metal(0x8a8a96)));
  const cover = add(root, new THREE.Group());
  add(cover, part(merged('pitPlanks', () => Array.from({ length: 6 }, (_, k) => new THREE.BoxGeometry(0.13, 0.03, 0.84).translate(-0.35 + k * 0.14, 0.04, 0))), mat(0x8a6a40, { roughness: 1 })));
  add(cover, part(geo(THREE.BoxGeometry, 0.84, 0.01, 0.84), stone(0x5a4c40), 0, 0.058, 0)).castShadow = false;
  const edge = seam(root, false);
  return {
    root: model,
    height: 0.1,
    update(t, b) {
      cover.visible = !b.sprung;
      stakes.visible = !!b.sprung;
      edge(t, b);
    },
  };
}
