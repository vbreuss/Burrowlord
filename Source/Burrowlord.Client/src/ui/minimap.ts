import { SOULFIRE_HEX, type GameRenderer } from '../render/renderer';
import type { Game } from '../sim/game';
import { Tile } from '../sim/types';

const SIZE = 186;
/** Seconds a critical alert keeps pinging its spot on the map. */
const PING = 3;

const TERRITORY_RGB: [number, number, number] = [30, 61, 53];
const SOULFIRE = `#${SOULFIRE_HEX.toString(16)}`;
const TILE_RGB: Record<Tile, [number, number, number]> = {
  [Tile.Bedrock]: [20, 18, 24],
  [Tile.Rock]: [58, 44, 34],
  [Tile.Gold]: [201, 160, 48],
  [Tile.Iron]: [122, 144, 176],
  [Tile.Floor]: [74, 64, 56],
  [Tile.Fortified]: [138, 58, 82],
  [Tile.Granite]: [92, 95, 110],
  [Tile.Crystal]: [255, 90, 200],
  [Tile.Lava]: [255, 90, 16],
  [Tile.Water]: [42, 90, 160],
  [Tile.Mud]: [70, 54, 34],
  [Tile.Chasm]: [0, 0, 0],
  [Tile.CrystalFloor]: [140, 70, 130],
  [Tile.IronLode]: [150, 180, 255],
  [Tile.CrystalLode]: [190, 120, 255],
};

/** Overview of the whole map; click or drag to move the camera. */
export class Minimap {
  readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tiles = document.createElement('canvas');
  private key = '';
  private dragging = false;

  constructor(
    parent: HTMLElement,
    private readonly renderer: GameRenderer,
    private readonly getGame: () => Game,
  ) {
    this.canvas.id = 'minimap';
    this.canvas.width = this.canvas.height = SIZE;
    this.ctx = this.canvas.getContext('2d')!;
    parent.appendChild(this.canvas);
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      this.focusAt(e);
    });
    this.canvas.addEventListener('pointermove', (e) => this.dragging && this.focusAt(e));
    this.canvas.addEventListener('pointerup', () => (this.dragging = false));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  draw(time: number): void {
    const game = this.getGame();
    const g = game.grid;
    const s = SIZE / g.width;
    const key = `${g.version}/${game.powerVersion}/${g.width}`;
    if (key !== this.key) {
      this.key = key;
      this.tiles.width = g.width;
      this.tiles.height = g.height;
      const tctx = this.tiles.getContext('2d')!;
      const img = tctx.createImageData(g.width, g.height);
      for (let i = 0; i < g.size; i++) {
        const [r, gr, b] = game.isBuildable(i) ? TERRITORY_RGB : TILE_RGB[g.tiles[i] as Tile];
        const marked = g.marked[i] ? 0.5 : 0;
        img.data.set([r + (62 - r) * marked, gr + (197 - gr) * marked, b + (255 - b) * marked, 255], i * 4);
      }
      tctx.putImageData(img, 0, 0);
    }
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.tiles, 0, 0, SIZE, SIZE);

    const route = game.raidRoute();
    if (route.length > 1) {
      ctx.strokeStyle = '#ff3a2a';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      ctx.lineDashOffset = -time * 8;
      ctx.beginPath();
      route.forEach((i, k) => (k ? ctx.lineTo((g.x(i) + 0.5) * s, (g.y(i) + 0.5) * s) : ctx.moveTo((g.x(i) + 0.5) * s, (g.y(i) + 0.5) * s)));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    }
    for (const b of game.buildings) {
      ctx.fillStyle = b.faction === 'keeper' ? SOULFIRE : '#5a9aff';
      ctx.fillRect(b.x * s, b.y * s, b.size * s, b.size * s);
    }
    const pulse = 2 + (Math.sin(time * 6) + 1) * 2;
    const px = (v: number) => (v + 0.5) * s;
    for (const u of game.units) {
      const hero = u.faction === 'hero';
      const x = px(u.x);
      const y = px(u.y);
      ctx.fillStyle = hero ? '#ff3333' : u.kind === 'digling' ? '#e4dcc6' : '#c8ffe8';
      ctx.beginPath();
      if (hero) {
        ctx.moveTo(x, y - 2.5);
        ctx.lineTo(x + 2.2, y + 1.7);
        ctx.lineTo(x - 2.2, y + 1.7);
      } else ctx.arc(x, y, u.kind === 'digling' ? 1.2 : 1.7, 0, Math.PI * 2);
      ctx.fill();
      if (hero && u.stance === 'aggressive') {
        ctx.strokeStyle = '#ff3333';
        ctx.beginPath();
        ctx.arc(px(u.x), px(u.y), pulse + 2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = '#ff4a3a';
    for (const m of game.messages) {
      const age = game.time - m.time;
      if (m.level !== 'critical' || !m.at || age < 0 || age > PING) continue;
      ctx.globalAlpha = 1 - (age % 1);
      ctx.beginPath();
      ctx.arc(px(m.at.x), px(m.at.y), 3 + (age % 1) * 12, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ffffffcc';
    ctx.beginPath();
    this.renderer.viewCorners().forEach((p, k) => (k ? ctx.lineTo(px(p.x), px(p.y)) : ctx.moveTo(px(p.x), px(p.y))));
    ctx.closePath();
    ctx.stroke();
  }

  private focusAt(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = this.getGame().grid.width;
    this.renderer.focus(((e.clientX - rect.left) / rect.width) * w - 0.5, ((e.clientY - rect.top) / rect.height) * w - 0.5);
  }
}
