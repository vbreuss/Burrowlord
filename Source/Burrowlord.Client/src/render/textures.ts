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
  /** Wall crowns: a chipped, lumpy lid with a dark rim, the part the camera sees most. */
  crown: THREE.Texture;
  /** Fortified walls: dressed masonry held by two riveted iron bands. */
  masonry: THREE.Texture;
  /** Bedrock: basalt columns on the sides, their hexagonal ends on top. */
  basalt: THREE.Texture;
  basaltTop: THREE.Texture;
  /** Your floor: laid flagstones with dark grout; open ground outside it stays trodden dirt (`floor`). */
  flagstone: THREE.Texture;
  /** Tileable, so the scrolling surface runs on unbroken across neighbouring tiles. */
  lava: THREE.Texture;
  water: THREE.Texture;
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


/** Draws a filled circle on a tileable canvas, wrapping it around every edge it crosses. */
function wrappedArc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  for (const ox of [-SIZE, 0, SIZE]) {
    for (const oy of [-SIZE, 0, SIZE]) {
      if (x + ox + r < 0 || x + ox - r > SIZE || y + oy + r < 0 || y + oy - r > SIZE) continue;
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Horizontal earth layers, pebbles and paired chisel strokes, so every wall face looks hand-dug. */
function paintStrata(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#b4b4b4';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let y = 0; y < SIZE; ) {
    const h = 10 + Math.random() * 34;
    const v = 150 + Math.floor(Math.random() * 80);
    ctx.fillStyle = `rgba(${v},${v},${v},0.55)`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= SIZE; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.05 + y) * 3);
    ctx.lineTo(SIZE, y + h);
    ctx.lineTo(0, y + h);
    ctx.fill();
    y += h;
  }
  blotches(ctx, 500, 0.8, 3, ['#ffffff', '#4a4a4a'], 0.35);
  ctx.lineCap = 'round';
  for (let k = 0; k < 26; k++) {
    const x = Math.random() * SIZE;
    const y = Math.random() * SIZE;
    const a = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5);
    for (const [dx, color, w] of [[0, 'rgba(40,32,26,0.55)', 2.4], [2, 'rgba(255,255,255,0.25)', 1]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      for (const off of [0, 6]) {
        ctx.beginPath();
        ctx.moveTo(x + off + dx, y);
        ctx.lineTo(x + off + dx + Math.cos(a) * 10, y + Math.sin(a) * 10);
        ctx.stroke();
      }
    }
  }
  cracks(ctx, 8, 'rgba(30,25,20,0.6)');
}

function paintCrown(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#c4c4c4';
  ctx.fillRect(0, 0, SIZE, SIZE);
  blotches(ctx, 40, 18, 46, ['#e6e6e6', '#a8a8a8', '#d4d4d4'], 0.45);
  blotches(ctx, 600, 0.6, 2.5, ['#ffffff', '#505050'], 0.3);
  cracks(ctx, 6, 'rgba(30,25,20,0.55)');
  // A dark, chipped rim, so neighbouring crowns read as separate blocks of rock.
  for (const side of [0, 1, 2, 3]) {
    ctx.save();
    ctx.translate(SIZE / 2, SIZE / 2);
    ctx.rotate((side * Math.PI) / 2);
    ctx.translate(-SIZE / 2, -SIZE / 2);
    ctx.fillStyle = 'rgba(20,16,12,0.55)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let x = 0; x <= SIZE; x += 12) ctx.lineTo(x, 6 + Math.random() * 12);
    ctx.lineTo(SIZE, 0);
    ctx.fill();
    ctx.restore();
  }
}

function paintMasonry(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#3a3a3a';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const rows = 6;
  const h = SIZE / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? h * 0.9 : 0;
    for (let x = -offset; x < SIZE; x += h * 1.8) {
      const v = 175 + Math.floor(Math.random() * 50);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x + 2, r * h + 2, h * 1.8 - 4, h - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x + 2, r * h + 2, h * 1.8 - 4, 3);
    }
  }
  blotches(ctx, 400, 0.6, 2.5, ['#ffffff', '#4a4a4a'], 0.25);
  for (const y of [SIZE * 0.22, SIZE * 0.7]) {
    ctx.fillStyle = '#202020';
    ctx.fillRect(0, y, SIZE, 16);
    ctx.fillStyle = '#5a5a5a';
    ctx.fillRect(0, y, SIZE, 2);
    for (let x = 10; x < SIZE; x += 32) {
      ctx.fillStyle = '#8a8a8a';
      ctx.beginPath();
      ctx.arc(x, y + 8, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function paintBasalt(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let x = 0; x < SIZE; ) {
    const w = 18 + Math.random() * 22;
    const v = 120 + Math.floor(Math.random() * 60);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x + 2, 0, w - 4, SIZE);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x + 2, 0, 3, SIZE);
    x += w;
  }
  blotches(ctx, 300, 0.6, 2, ['#ffffff', '#303030'], 0.25);
  for (let k = 0; k < 18; k++) {
    ctx.fillStyle = 'rgba(10,10,10,0.7)';
    ctx.fillRect(Math.random() * SIZE, Math.random() * SIZE, 30, 2);
  }
}

function paintBasaltTop(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#141414';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const r = SIZE / 6;
  for (let row = -1; row < 6; row++) {
    for (let col = -1; col < 5; col++) {
      const cx = col * r * 1.5 * 1.15 + (row % 2 ? r * 0.86 : 0);
      const cy = row * r * 1.0;
      const v = 110 + Math.floor(Math.random() * 70);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) ctx.lineTo(cx + Math.cos((k * Math.PI) / 3) * r * 0.8, cy + Math.sin((k * Math.PI) / 3) * r * 0.8);
      ctx.fill();
    }
  }
}

function paintDirt(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgb(190,190,190)';
  ctx.fillRect(0, 0, SIZE, SIZE);
  blotches(ctx, 220, 3, 16, ['#ffffff', '#8a8a8a', '#a0a0a0'], 0.14);
  // Pebbles, each lit from the top left.
  for (let k = 0; k < 70; k++) {
    const x = Math.random() * SIZE;
    const y = Math.random() * SIZE;
    const r = 1.5 + Math.random() * 4;
    ctx.fillStyle = 'rgba(40,40,40,0.5)';
    ctx.beginPath();
    ctx.arc(x + 1, y + 1.5, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(235,235,235,0.6)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  cracks(ctx, 4, 'rgba(40,40,40,0.45)');
  ctx.strokeStyle = 'rgba(40,40,40,0.5)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, SIZE, SIZE);
}

/** Four slabs of uneven size per tile, each with a lit and a shaded edge. */
function paintFlagstone(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const split = SIZE * (0.4 + Math.random() * 0.2);
  const splitTop = SIZE * (0.35 + Math.random() * 0.3);
  const splitBottom = SIZE * (0.35 + Math.random() * 0.3);
  const slabs = [[0, 0, splitTop, split], [splitTop, 0, SIZE - splitTop, split], [0, split, splitBottom, SIZE - split], [splitBottom, split, SIZE - splitBottom, SIZE - split]];
  for (const [x, y, w, h] of slabs) {
    const v = 185 + Math.floor(Math.random() * 45);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x + 4, y + 4, w - 8, 3);
    ctx.fillRect(x + 4, y + 4, 3, h - 8);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x + 4, y + h - 7, w - 8, 3);
    ctx.fillRect(x + w - 7, y + 4, 3, h - 8);
  }
  blotches(ctx, 160, 2, 12, ['#ffffff', '#8a8a8a'], 0.1);
  blotches(ctx, 500, 0.5, 1.6, ['#ffffff', '#555555'], 0.3);
  cracks(ctx, 3, 'rgba(30,30,30,0.5)');
}

/** Dark crust plates drifting on hot channels with bright yellow veins. */
function paintLava(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#ff6a14';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = '#ffc040';
  for (let k = 0; k < 90; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 2 + Math.random() * 7);
  ctx.fillStyle = '#c03808';
  for (let k = 0; k < 40; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 10 + Math.random() * 16);
  ctx.fillStyle = '#3a1006';
  for (let k = 0; k < 26; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 8 + Math.random() * 14);
  ctx.fillStyle = '#1e0804';
  for (let k = 0; k < 20; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 4 + Math.random() * 8);
}

/** Pale ripple rings on white, tinted by the tile colour and scrolled while the game runs. */
function paintWater(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#b8b8b8';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let k = 0; k < 60; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 4 + Math.random() * 18);
  ctx.fillStyle = 'rgba(90,90,90,0.16)';
  for (let k = 0; k < 40; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 6 + Math.random() * 20);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let k = 0; k < 60; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 0.8 + Math.random() * 1.4);
}

/** Textures are grayscale where the per-instance colour should tint them (rock, floor) and coloured where it should not (ores). */
export function createTextures(): Textures {
  const [rockCanvas, rockCtx] = canvas();
  paintStrata(rockCtx);

  const [goldCanvas, glowCanvas] = paintVeins('#7a6450', '#ffd24a', '#ffb800', 7, 4);
  const [ironCanvas, ironGlowCanvas] = paintVeins('#4e4a52', '#c9d4e0', '#5a8cc8', 10, 2.5);
  const [crystalCanvas, crystalGlowCanvas] = paintVeins('#3a2a38', '#ffc4ec', '#ff3cb8', 5, 6);

  const painted = (paint: (ctx: CanvasRenderingContext2D) => void, srgb = true) => {
    const [c, ctx] = canvas();
    paint(ctx);
    return texture(c, srgb);
  };

  return {
    rock: texture(rockCanvas),
    gold: texture(goldCanvas),
    goldGlow: texture(glowCanvas),
    iron: texture(ironCanvas),
    ironGlow: texture(ironGlowCanvas),
    crystal: texture(crystalCanvas),
    crystalGlow: texture(crystalGlowCanvas),
    floor: painted(paintDirt),
    crown: painted(paintCrown),
    masonry: painted(paintMasonry),
    basalt: painted(paintBasalt),
    basaltTop: painted(paintBasaltTop),
    flagstone: painted(paintFlagstone),
    lava: painted(paintLava),
    water: painted(paintWater),
  };
}
