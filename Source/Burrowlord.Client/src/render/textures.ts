import * as THREE from 'three';

const SIZE = 256;

export interface Textures {
  rock: THREE.Texture;
  gold: THREE.Texture;
  goldGlow: THREE.Texture;
  iron: THREE.Texture;
  ironGlow: THREE.Texture;
  crystal: THREE.Texture;
  crystalGlow: THREE.Texture;
  floor: THREE.Texture;
}

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  return [c, c.getContext('2d')!];
}

function blotches(ctx: CanvasRenderingContext2D, count: number, minR: number, maxR: number, shades: string[], alpha: number): void {
  ctx.globalAlpha = alpha;
  for (let k = 0; k < count; k++) {
    ctx.fillStyle = shades[Math.floor(Math.random() * shades.length)];
    ctx.beginPath();
    ctx.arc(Math.random() * SIZE, Math.random() * SIZE, minR + Math.random() * (maxR - minR), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function cracks(ctx: CanvasRenderingContext2D, count: number, color: string): void {
  ctx.strokeStyle = color;
  for (let k = 0; k < count; k++) {
    let x = Math.random() * SIZE;
    let y = Math.random() * SIZE;
    let angle = Math.random() * Math.PI * 2;
    ctx.lineWidth = 0.6 + Math.random() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 12; s++) {
      angle += (Math.random() - 0.5) * 1.2;
      x += Math.cos(angle) * 9;
      y += Math.sin(angle) * 9;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function texture(c: HTMLCanvasElement, srgb = true): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function paintRock(ctx: CanvasRenderingContext2D, base: string): void {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, SIZE, SIZE);
  blotches(ctx, 260, 3, 22, ['#ffffff', '#9a9a9a', '#6e6e6e', '#d8d8d8'], 0.18);
  blotches(ctx, 900, 0.5, 2, ['#ffffff', '#555555'], 0.35);
  cracks(ctx, 14, 'rgba(30,25,20,0.7)');
}

function paintVeins(base: string, vein: string, glow: string, veins: number, maxR: number): [HTMLCanvasElement, HTMLCanvasElement] {
  const [oreCanvas, oreCtx] = canvas();
  const [glowCanvas, glowCtx] = canvas();
  paintRock(oreCtx, base);
  glowCtx.fillStyle = '#000';
  glowCtx.fillRect(0, 0, SIZE, SIZE);
  for (let k = 0; k < veins; k++) {
    let x = Math.random() * SIZE;
    let y = Math.random() * SIZE;
    for (let s = 0; s < 22; s++) {
      const r = 1.5 + Math.random() * maxR;
      for (const [ctx, color] of [[oreCtx, vein], [glowCtx, glow]] as const) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      x += (Math.random() - 0.5) * 16;
      y += (Math.random() - 0.5) * 16;
    }
  }
  return [oreCanvas, glowCanvas];
}

/** Textures are grayscale where the per-instance colour should tint them (rock, floor) and coloured where it should not (ores). */
export function createTextures(): Textures {
  const [rockCanvas, rockCtx] = canvas();
  paintRock(rockCtx, '#bdbdbd');

  const [goldCanvas, glowCanvas] = paintVeins('#7a6450', '#ffd24a', '#ffb800', 7, 4);
  const [ironCanvas, ironGlowCanvas] = paintVeins('#4e4a52', '#c9d4e0', '#5a8cc8', 10, 2.5);
  const [crystalCanvas, crystalGlowCanvas] = paintVeins('#3a2a38', '#ffc4ec', '#ff3cb8', 5, 6);

  const [floorCanvas, floorCtx] = canvas();
  const half = SIZE / 2;
  for (let sy = 0; sy < 2; sy++) {
    for (let sx = 0; sx < 2; sx++) {
      const v = 175 + Math.floor(Math.random() * 50);
      floorCtx.fillStyle = `rgb(${v},${v},${v})`;
      floorCtx.fillRect(sx * half, sy * half, half, half);
    }
  }
  blotches(floorCtx, 200, 2, 14, ['#ffffff', '#8a8a8a'], 0.12);
  cracks(floorCtx, 5, 'rgba(40,40,40,0.5)');
  floorCtx.strokeStyle = '#3a3a3a';
  floorCtx.lineWidth = 5;
  floorCtx.strokeRect(0, 0, SIZE, SIZE);
  floorCtx.beginPath();
  floorCtx.moveTo(half, 0);
  floorCtx.lineTo(half, SIZE);
  floorCtx.moveTo(0, half);
  floorCtx.lineTo(SIZE, half);
  floorCtx.stroke();

  return {
    rock: texture(rockCanvas),
    gold: texture(goldCanvas),
    goldGlow: texture(glowCanvas),
    iron: texture(ironCanvas),
    ironGlow: texture(ironGlowCanvas),
    crystal: texture(crystalCanvas),
    crystalGlow: texture(crystalGlowCanvas),
    floor: texture(floorCanvas),
  };
}
