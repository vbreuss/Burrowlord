import * as THREE from 'three';
import { fbm } from './buildings';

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
  abyss: THREE.Texture;
  /** Your floor in each era of the Core, Ember to Abyssal, and the glow of its grout where it has one. */
  eraFloors: readonly THREE.Texture[];
  eraFloorGlows: readonly (THREE.Texture | null)[];
  /** Pale salt-and-pepper speckle with straight fractures: granite breaks in planes. */
  granite: THREE.Texture;
  mud: THREE.Texture;
  /** Crystal floor slabs, and the pink seams between them that glow. */
  crystalFloor: THREE.Texture;
  crystalFloorGlow: THREE.Texture;
  /** The stone skirt at the foot of a dressed wall face. */
  stoneBlocks: THREE.Texture;
  /** Glyphs and glows, white on black for additive blending. */
  cross: THREE.Texture;
  brick: THREE.Texture;
  rune: THREE.Texture;
  /** A crack running up a face. */
  crack: THREE.Texture;
  /** Cracks spreading over a wall about to break. */
  fracture: THREE.Texture;
  star: THREE.Texture;
  /** A soft line along the u axis, brightest in the middle. */
  seam: THREE.Texture;
  /** A worn, painted chevron pointing to the top of the texture, white in a transparent field. */
  chevron: THREE.Texture;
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

/** Cooling crust from dark to white-hot, by heat 0..1. */
const LAVA_RAMP = [[0, 26, 6, 4], [0.3, 92, 20, 6], [0.55, 200, 56, 10], [0.8, 255, 150, 30], [1, 255, 236, 150]] as const;

/**
 * Fills the canvas with `count` tileable cells, their straight edges bent by `warp` pixels, coloured by `shade` from a pixel's cell and its distance to the nearest edge.
 */
function paintCells(ctx: CanvasRenderingContext2D, count: number, warp: number, shade: (cell: number, edge: number) => readonly number[]): void {
  const seeds = Array.from({ length: count }, () => ({ x: Math.random() * SIZE, y: Math.random() * SIZE }));
  const wrap = (d: number) => (d > SIZE / 2 ? d - SIZE : d < -SIZE / 2 ? d + SIZE : d);
  const phase = Array.from({ length: 4 }, () => Math.random() * Math.PI * 2);
  // Whole waves per repeat, so the warp still tiles.
  const wave = (a: number, b: number, k: number) => warp * (Math.sin(((a * 2 + b * 3) * Math.PI * 2) / SIZE + phase[k]) * 0.7 + Math.sin(((a * 5 - b * 4) * Math.PI * 2) / SIZE + phase[k + 2]) * 0.3);
  const image = ctx.createImageData(SIZE, SIZE);
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      const wx = px + wave(px, py, 0);
      const wy = py + wave(py, px, 1);
      let near = 0;
      let next = 0;
      let d1 = Infinity;
      let d2 = Infinity;
      seeds.forEach((p, k) => {
        const d = wrap(p.x - wx) ** 2 + wrap(p.y - wy) ** 2;
        if (d < d1) [d2, next, d1, near] = [d1, near, d, k];
        else if (d < d2) [d2, next] = [d, k];
      });
      const a = seeds[near];
      const b = seeds[next];
      // Distance to the bisector of the two nearest seeds, the edge between their cells.
      const rgb = shade(near, (d2 - d1) / (2 * Math.hypot(wrap(a.x - b.x), wrap(a.y - b.y))));
      const o = (py * SIZE + px) * 4;
      for (let c = 0; c < 3; c++) image.data[o + c] = rgb[c];
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** Dark crust plates, a few still molten, parted by white-hot cracks. */
function paintLava(ctx: CanvasRenderingContext2D): void {
  const heats = Array.from({ length: 16 }, (_, k) => (k % 6 === 0 ? 0.55 + Math.random() * 0.1 : 0.18 + Math.random() * 0.14));
  paintCells(ctx, heats.length, 5, (plate, edge) => {
    const crust = heats[plate] + 0.15 * Math.exp(-edge / 10) + (Math.random() - 0.5) * 0.06;
    const heat = Math.min(1, Math.max(crust, Math.exp(-edge / 3.5)));
    let s = 1;
    while (LAVA_RAMP[s][0] < heat) s++;
    const [h0, ...lo] = LAVA_RAMP[s - 1];
    const [h1, ...hi] = LAVA_RAMP[s];
    const f = (heat - h0) / (h1 - h0);
    return lo.map((v, c) => v + (hi[c] - v) * f);
  });
}

/** Faint caustics: a wobbly web of light, grey to be tinted by the tile colour; the swells rolled over it in the shader carry the look. */
function paintWater(ctx: CanvasRenderingContext2D): void {
  paintCells(ctx, 22, 9, (_, edge) => {
    const v = 185 + 35 * Math.exp(-edge / 2.5) + 15 * Math.exp(-edge / 9) + (Math.random() - 0.5) * 6;
    return [v, v, v];
  });
}

/** The chasm's depths: near-black, with wisps of mist and a few far-off glints, grey to be tinted by the tile colour. */
function paintAbyss(ctx: CanvasRenderingContext2D): void {
  const seed = Math.random() * 100;
  const image = ctx.createImageData(SIZE, SIZE);
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      const mist = Math.min(1, Math.max(0, (fbm(px / SIZE, py / SIZE, 4, seed) - 0.4) / 0.4));
      const v = 6 + 120 * mist ** 2.2 + Math.random() * 5;
      const o = (py * SIZE + px) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = v;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.fillStyle = '#ffffff';
  for (let k = 0; k < 14; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 0.6 + Math.random() * 0.8);
}

function paintGranite(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#b0b0b0';
  ctx.fillRect(0, 0, SIZE, SIZE);
  blotches(ctx, 90, 6, 20, ['#d0d0d0', '#8a8a8a'], 0.3);
  blotches(ctx, 2600, 0.5, 1.6, ['#ffffff', '#1a1a1a', '#e0c8c8'], 0.55);
  for (let k = 0; k < 5; k++) {
    const x = Math.random() * SIZE;
    const y = Math.random() * SIZE;
    const a = Math.random() * Math.PI;
    const len = 60 + Math.random() * 120;
    for (const [off, color, w] of [[0, 'rgba(30,30,36,0.7)', 2], [1.5, 'rgba(255,255,255,0.45)', 1]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x + off, y + off);
      ctx.lineTo(x + off + Math.cos(a) * len, y + off + Math.sin(a) * len);
      ctx.stroke();
    }
  }
}

/** Ember era: rough, uneven slabs laid by hand. */
function paintRoughSlabs(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#262626';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const cell = SIZE / 2;
  for (let k = 0; k < 4; k++) {
    const x = (k % 2) * cell + 4 + Math.random() * 6;
    const y = Math.floor(k / 2) * cell + 4 + Math.random() * 6;
    const s = cell - 14;
    const v = 160 + Math.floor(Math.random() * 70);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.beginPath();
    ctx.moveTo(x + Math.random() * 8, y);
    ctx.lineTo(x + s, y + Math.random() * 8);
    ctx.lineTo(x + s - Math.random() * 6, y + s);
    ctx.lineTo(x, y + s - Math.random() * 6);
    ctx.closePath();
    ctx.fill();
  }
  blotches(ctx, 500, 0.5, 2, ['#ffffff', '#3a3a3a'], 0.3);
  cracks(ctx, 3, 'rgba(30,30,30,0.5)');
}

/** Inferno era: hexagonal slabs; the glow map lights their grout. */
function paintHexes(ctx: CanvasRenderingContext2D, glow: boolean): void {
  ctx.fillStyle = glow ? '#ffffff' : '#2a2a2a';
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Two hexes to a row and two rows to a repeat, so the pattern runs on across neighbouring tiles.
  const w = SIZE / 2;
  const r = SIZE / 3;
  for (let row = -1; row <= 2; row++) {
    for (let col = -1; col <= 2; col++) {
      const cx = col * w + (row % 2 ? w / 2 : 0);
      const cy = row * r * 1.5;
      const v = 150 + Math.floor(Math.random() * 70);
      ctx.fillStyle = glow ? '#000000' : `rgb(${v},${v},${v})`;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) ctx.lineTo(cx + Math.cos(((k + 0.5) * Math.PI) / 3) * (r - 4) * 0.87, cy + Math.sin(((k + 0.5) * Math.PI) / 3) * (r - 4));
      ctx.fill();
    }
  }
  if (!glow) blotches(ctx, 400, 0.5, 2, ['#ffffff', '#3a3a3a'], 0.25);
}

/** Abyssal era: four polished black slabs around a violet inlay ring; the glow map holds the inlay. */
function paintObsidian(ctx: CanvasRenderingContext2D, glow: boolean): void {
  ctx.fillStyle = '#101010';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const half = SIZE / 2;
  for (const [x, y] of glow ? [] : [[0, 0], [half, 0], [0, half], [half, half]]) {
    const v = 70 + Math.floor(Math.random() * 30);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x + 3, y + 3, half - 6, half - 6);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x + 8, y + 8, half - 30, 4);
  }
  ctx.strokeStyle = glow ? '#ffffff' : '#606060';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(half, half, SIZE * 0.17, 0, Math.PI * 2);
  ctx.stroke();
}

/** Glossy mud with darker puddles and a few pale bits of bone. */
function paintMud(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#b0b0b0';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = 'rgba(70,70,70,0.45)';
  for (let k = 0; k < 30; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 8 + Math.random() * 22);
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  for (let k = 0; k < 40; k++) wrappedArc(ctx, Math.random() * SIZE, Math.random() * SIZE, 3 + Math.random() * 8);
  blotches(ctx, 30, 1, 2.5, ['#ffffff'], 0.6);
}

function paintCrystalFloor(ctx: CanvasRenderingContext2D, glow: boolean): void {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Fixed slab shapes, so the glow map's seams line up with the slabs.
  const cell = SIZE / 2;
  for (let k = 0; k < 4; k++) {
    const x = (k % 2) * cell + 3;
    const y = Math.floor(k / 2) * cell + 3;
    const v = 150 + Math.floor(Math.random() * 80);
    ctx.fillStyle = glow ? '#000000' : `rgb(${v},${v},${v})`;
    ctx.beginPath();
    ctx.moveTo(x + 4 + k * 2, y);
    ctx.lineTo(x + cell - 6, y + 6 - k);
    ctx.lineTo(x + cell - 9 + k, y + cell - 6);
    ctx.lineTo(x, y + cell - 4 - k * 2);
    ctx.closePath();
    ctx.fill();
  }
}

function paintStoneBlocks(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#18120e';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let row = 0; row < 2; row++) {
    for (let col = -1; col < 3; col++) {
      const x = col * 108 + (row % 2) * 54;
      const y = row * 128;
      const v = 0.8 + Math.random() * 0.35;
      ctx.fillStyle = `rgb(${Math.round(175 * v)},${Math.round(160 * v)},${Math.round(145 * v)})`;
      ctx.fillRect(x + 4, y + 4, 100, 120);
      ctx.fillStyle = 'rgba(255,240,220,0.18)';
      ctx.fillRect(x + 4, y + 4, 100, 8);
    }
  }
  blotches(ctx, 400, 0.5, 2.5, ['#000000', '#bbbbbb'], 0.2);
}

/** Strokes the path `draw` traces on a 128 grid, white with a soft halo on black. */
function paintGlyph(ctx: CanvasRenderingContext2D, width: number, draw: (ctx: CanvasRenderingContext2D) => void): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.scale(SIZE / 128, SIZE / 128);
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 8;
  ctx.beginPath();
  draw(ctx);
  ctx.stroke();
}

function paintChevron(ctx: CanvasRenderingContext2D): void {
  ctx.scale(SIZE / 128, SIZE / 128);
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 16;
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(22, 96);
  ctx.lineTo(64, 40);
  ctx.lineTo(106, 96);
  ctx.stroke();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.shadowBlur = 0;
  // Worn paint: specks knocked out of it.
  ctx.globalCompositeOperation = 'destination-out';
  blotches(ctx, 260, 0.8, 3, ['#000'], 0.55);
  ctx.globalCompositeOperation = 'source-over';
}

function paintFracture(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = 6;
  cracks(ctx, 7, '#ffffff');
}

/** A soft glow crossed by two thin rays: the glint of a gold nugget. */
function paintStar(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const c = SIZE / 2;
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c * 0.35);
  glow.addColorStop(0, '#fff');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = '#fff';
  for (const [w, h] of [[c * 0.06, c], [c, c * 0.06]]) {
    ctx.beginPath();
    ctx.ellipse(c, c, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintSeam(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createLinearGradient(0, 0, 0, SIZE);
  g.addColorStop(0, '#000');
  g.addColorStop(0.4, '#444');
  g.addColorStop(0.5, '#fff');
  g.addColorStop(0.6, '#444');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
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
  const flagstone = painted(paintFlagstone);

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
    flagstone,
    lava: painted(paintLava),
    water: painted(paintWater),
    abyss: painted(paintAbyss),
    eraFloors: [painted(paintRoughSlabs), flagstone, painted((ctx) => paintHexes(ctx, false)), painted((ctx) => paintObsidian(ctx, false))],
    eraFloorGlows: [null, null, painted((ctx) => paintHexes(ctx, true)), painted((ctx) => paintObsidian(ctx, true))],
    granite: painted(paintGranite),
    mud: painted(paintMud),
    crystalFloor: painted((ctx) => paintCrystalFloor(ctx, false)),
    crystalFloorGlow: painted((ctx) => paintCrystalFloor(ctx, true)),
    stoneBlocks: painted(paintStoneBlocks),
    cross: painted((ctx) => paintGlyph(ctx, 12, (c) => {
      c.moveTo(30, 30);
      c.lineTo(98, 98);
      c.moveTo(98, 30);
      c.lineTo(30, 98);
    })),
    brick: painted((ctx) => paintGlyph(ctx, 8, (c) => {
      c.rect(22, 30, 84, 68);
      for (const [x0, y0, x1, y1] of [[22, 64, 106, 64], [64, 30, 64, 64], [44, 64, 44, 98], [84, 64, 84, 98]]) {
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
      }
    })),
    rune: painted((ctx) => paintGlyph(ctx, 7, (c) => {
      for (const [x0, y0, x1, y1] of [[64, 14, 64, 114], [36, 40, 92, 88], [36, 88, 92, 40], [30, 14, 98, 14]]) {
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
      }
    })),
    crack: painted((ctx) => paintGlyph(ctx, 4, (c) => {
      for (const line of [[[52, 128], [60, 92], [50, 70], [70, 40], [62, 0]], [[50, 70], [30, 58]], [[70, 40], [92, 30]]]) {
        c.moveTo(line[0][0], line[0][1]);
        for (const [x, y] of line.slice(1)) c.lineTo(x, y);
      }
    })),
    fracture: painted(paintFracture),
    star: painted(paintStar),
    seam: painted(paintSeam),
    chevron: painted(paintChevron),
  };
}
