import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Crowd } from '../src/render/crowd';

const FLASH = new THREE.MeshBasicMaterial({ color: 0xffffff });

/** A unit view as the renderer builds it: a group in the scene holding a body, and a flag that carries the hit flash. */
function member(scene: THREE.Object3D, crowd: Crowd, x: number) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  const flag = new THREE.Group();
  group.position.x = x;
  group.add(body);
  body.add(flag);
  scene.add(group);
  crowd.add('knight', group, body, flag);
  return { group, body, flag };
}

const meshes = (crowd: Crowd) => crowd.group.children as THREE.InstancedMesh[];
const drawn = (crowd: Crowd) => meshes(crowd).filter((m) => m.visible);

describe('crowd', () => {
  it('draws any number of units of a kind with the same few meshes', () => {
    const scene = new THREE.Scene();
    const crowd = new Crowd(FLASH);
    member(scene, crowd, 0);
    crowd.update();
    const few = drawn(crowd).length;
    for (let k = 1; k < 50; k++) member(scene, crowd, k);
    crowd.update();
    expect(drawn(crowd).length).toBe(few);
    for (const m of drawn(crowd)) expect(m.count).toBe(50);
  });

  it('places every part on its unit, where the unit model would put it', () => {
    const scene = new THREE.Scene();
    const crowd = new Crowd(FLASH);
    const { body } = member(scene, crowd, 3);
    body.rotation.y = 1;
    crowd.update();
    const template = crowd.template('knight')!.model.root;
    template.updateMatrixWorld(true);
    const expected = new THREE.Box3().setFromObject(template).applyMatrix4(body.matrixWorld);
    const placed = new THREE.Box3();
    const m = new THREE.Matrix4();
    for (const mesh of drawn(crowd).filter((x) => !x.castShadow)) {
      mesh.getMatrixAt(0, m);
      mesh.geometry.computeBoundingBox();
      placed.union(mesh.geometry.boundingBox!.clone().applyMatrix4(m));
    }
    expect(placed.min.distanceTo(expected.min)).toBeLessThan(0.15);
    expect(placed.max.distanceTo(expected.max)).toBeLessThan(0.15);
  });

  it('casts the shadows from one baked shape per side, not from every part', () => {
    const scene = new THREE.Scene();
    const crowd = new Crowd(FLASH);
    member(scene, crowd, 0);
    crowd.update();
    const casting = drawn(crowd).filter((m) => m.castShadow);
    expect(casting.length).toBeGreaterThan(0);
    expect(casting.length).toBeLessThanOrEqual(2);
    for (const m of casting) expect((m.material as THREE.Material).colorWrite).toBe(false);
  });

  it('moves a hit unit onto the flash material until the flash ends', () => {
    const scene = new THREE.Scene();
    const crowd = new Crowd(FLASH);
    member(scene, crowd, 0);
    const hit = member(scene, crowd, 1);
    hit.flag.userData.flashing = true;
    crowd.update();
    const flashing = drawn(crowd).filter((m) => m.material === FLASH);
    expect(flashing.length).toBeGreaterThan(0);
    for (const m of flashing) expect(m.count).toBe(1);
    hit.flag.userData.flashing = false;
    crowd.update();
    expect(drawn(crowd).filter((m) => m.material === FLASH)).toEqual([]);
  });

  it('skips hidden units and forgets units whose view left the scene', () => {
    const scene = new THREE.Scene();
    const crowd = new Crowd(FLASH);
    const a = member(scene, crowd, 0);
    const b = member(scene, crowd, 1);
    a.group.visible = false;
    crowd.update();
    for (const m of drawn(crowd)) expect(m.count).toBe(1);
    scene.remove(b.group);
    crowd.update();
    expect(drawn(crowd)).toEqual([]);
  });

  it('leaves models that animate their own parts to their own meshes', () => {
    expect(new Crowd(FLASH).template('digling')).toBeNull();
  });
});
