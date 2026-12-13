import * as THREE from 'three';

/** Soft vignette, warm highlights over cool shadows, and a red edge `vignetteBoost` can pulse. Runs on linear HDR colour, before tone mapping. */
export const GRADE_SHADER = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null },
    vignetteBoost: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float vignetteBoost;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb *= mix(vec3(0.93, 0.97, 1.07), vec3(1.07, 1.0, 0.91), smoothstep(0.02, 0.5, l));
      float v = smoothstep(0.45, 1.05, length(vUv - 0.5) * 1.414);
      c.rgb *= 1.0 - v * 0.5;
      c.rgb = mix(c.rgb, vec3(0.6, 0.03, 0.01), v * clamp(vignetteBoost, 0.0, 1.0));
      gl_FragColor = c;
    }`,
};

/** A grayscale texture painted per texel, white where `paint` returns 1. */
function dataTexture(size: number, paint: (dx: number, dy: number) => number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.round(255 * Math.max(0, Math.min(1, paint(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1))));
      const k = (y * size + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = v;
      data[k + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Fake light on the floor: additive glow pools under fires and the portal, plus the portal's spinning swirl. Owns every GPU resource it makes. */
export class Atmosphere {
  readonly group = new THREE.Group();
  private readonly poolTexture = dataTexture(64, (dx, dy) => (1 - Math.min(1, Math.hypot(dx, dy))) ** 2);
  private readonly swirlTexture = dataTexture(128, (dx, dy) => {
    const r = Math.hypot(dx, dy);
    return (0.55 + 0.45 * Math.sin(Math.atan2(dy, dx) * 3 + r * 9)) * Math.max(0, 1 - r) ** 0.7;
  });
  private readonly pools: THREE.InstancedMesh;
  private readonly swirl: THREE.Mesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();

  constructor(capacity: number) {
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    this.pools = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.poolTexture, ...additive }),
      capacity,
    );
    this.pools.count = 0;
    this.pools.raycast = () => {};
    this.swirl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.swirlTexture, color: 0x4a90ff, ...additive }));
    this.swirlTexture.center.set(0.5, 0.5);
    this.swirl.visible = false;
    this.swirl.raycast = () => {};
    this.group.add(this.pools, this.swirl);
  }

  beginPools(): void {
    this.pools.count = 0;
  }

  /** A glow `size` tiles wide centred on a tile position; `intensity` scales its colour. */
  addPool(x: number, y: number, size: number, color: number, intensity: number): void {
    if (this.pools.count >= this.pools.instanceMatrix.count) return;
    this.matrix.makeScale(size, 1, size).setPosition(x, 0.015, y);
    this.pools.setMatrixAt(this.pools.count, this.matrix);
    this.pools.setColorAt(this.pools.count, this.color.setHex(color).multiplyScalar(intensity));
    this.pools.count++;
  }

  endPools(): void {
    this.pools.instanceMatrix.needsUpdate = true;
    if (this.pools.instanceColor) this.pools.instanceColor.needsUpdate = true;
    this.pools.computeBoundingSphere();
  }

  /** Places the swirl in the portal's arch, `width` x `height` board units. */
  showSwirl(x: number, y: number, z: number, width: number, height: number, visible: boolean): void {
    this.swirl.visible = visible;
    this.swirl.position.set(x, y, z);
    this.swirl.scale.set(width, height, 1);
  }

  update(elapsed: number): void {
    this.swirlTexture.rotation = -elapsed * 2.2;
  }

  dispose(): void {
    this.pools.dispose();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
    this.poolTexture.dispose();
    this.swirlTexture.dispose();
  }
}
