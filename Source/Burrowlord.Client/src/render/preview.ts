import * as THREE from 'three';

/** An RGBA texture painted per texel from `paint`, which returns brightness and opacity for a point in -1..1. */
function paintTexture(size: number, paint: (dx: number, dy: number) => [number, number]): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [v, a] = paint(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1);
      const k = (y * size + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = Math.round(255 * v);
      data[k + 3] = Math.round(255 * a);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The translucent box over a drag, spell or placement; a blocked placement adds hatching and a ⊘, so it never reads by colour alone. Owns every GPU resource it makes. */
export class SelectionBox {
  readonly group = new THREE.Group();
  readonly hatchTexture = paintTexture(32, (dx, dy) => [1, (dx + dy + 4) % 1 < 0.4 ? 0.8 : 0]);
  readonly blockedTexture = paintTexture(64, (dx, dy) => {
    const r = Math.hypot(dx, dy);
    const mark = (r > 0.62 && r < 0.84) || (r < 0.7 && Math.abs(dx - dy) < 0.16);
    return [mark ? 1 : 0, r < 1 ? 0.9 : 0];
  });
  readonly box: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  readonly hatch: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly blocked: THREE.Sprite;

  /** `squeeze` is the board's x/z scale, undone on the ⊘ so it stays round. */
  constructor(
    private readonly height: number,
    private readonly squeeze: number,
  ) {
    this.box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.25, depthWrite: false }));
    this.hatchTexture.wrapS = this.hatchTexture.wrapT = THREE.RepeatWrapping;
    this.hatch = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.hatchTexture, transparent: true, depthWrite: false }),
    );
    this.hatch.position.y = 0.501;
    this.box.add(this.hatch);
    this.blocked = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.blockedTexture, depthTest: false, transparent: true }));
    this.blocked.renderOrder = 12;
    for (const o of [this.box, this.hatch, this.blocked]) o.raycast = () => {};
    this.group.add(this.box, this.blocked);
    this.group.visible = false;
  }

  /** Covers the tiles in `rect`, or hides with null; `blocked` adds the hatching and ⊘. */
  show(rect: { x0: number; y0: number; x1: number; y1: number } | null, color: number, blocked = false): void {
    this.group.visible = rect !== null;
    if (!rect) return;
    const w = Math.abs(rect.x1 - rect.x0) + 1;
    const d = Math.abs(rect.y1 - rect.y0) + 1;
    const x = Math.min(rect.x0, rect.x1) + (w - 1) / 2;
    const z = Math.min(rect.y0, rect.y1) + (d - 1) / 2;
    this.box.scale.set(w + 0.04, this.height, d + 0.04);
    this.box.position.set(x, this.height / 2, z);
    this.box.material.color.setHex(color);
    this.hatch.visible = this.blocked.visible = blocked;
    if (!blocked) return;
    this.hatch.material.color.setHex(color);
    this.hatchTexture.repeat.set(w, d);
    (this.blocked.material as THREE.SpriteMaterial).color.setHex(color);
    const size = Math.min(1.2, Math.min(w, d) * 0.6);
    this.blocked.scale.set(size, size * this.squeeze, 1);
    this.blocked.position.set(x, this.height + 0.1, z);
  }

  dispose(): void {
    this.box.geometry.dispose();
    this.box.material.dispose();
    this.hatch.geometry.dispose();
    this.hatch.material.dispose();
    this.blocked.material.dispose();
    this.hatchTexture.dispose();
    this.blockedTexture.dispose();
  }
}
