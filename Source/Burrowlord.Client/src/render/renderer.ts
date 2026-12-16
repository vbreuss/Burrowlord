import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Hearing } from '../audio/mix';
import { t } from '../i18n';
import { heroDigTime, isCrowded, silenced } from '../sim/ai';
import { hasStatus, immunities } from '../sim/status';
import { commandReady } from '../sim/commands';
import { BUILDINGS, CHAMPIONS, CONFIG, UNIT_STATS } from '../sim/config';
import type { Game } from '../sim/game';
import { RESOURCES, Tile, type Building, type BuildingKind, type ChampionBuff, type DamageKind, type GameEffect, type Resource, type Unit, type UnitKind, type RelicDrop } from '../sim/types';
import { bannerState } from '../ui/banner';
import { immunityIcons, type IconName } from '../ui/icons';
import { Atmosphere, GRADE_SHADER, SANITIZE_SHADER } from './atmosphere';
import { PORTAL_OPENING, setPortalWave } from './buildings';
import { Crowd } from './crowd';
import { BANNER_CANVAS, Effects, type BurstOptions } from './effects';
import { buildRegalia, type Regalia } from './heroes';
import { Landscape } from './landscape';
import { animateRally, createBar, createRallyMarker, createRangeRing, CURSOR_GEOMETRY, updateBar, updateRangeRing, type HpBar, type RallyMarker, type RangeMark } from './markers';
import {
  buildBuildingModel,
  buildingStage,
  buildRubbleModel,
  buildUnitModel,
  poweredMaterial,
  setUnpoweredGlow,
  unpoweredMaterial,
  type BuildingModel,
  type UnitModel,
  type UnitPose,
} from './models';
import { SelectionBox } from './preview';
import { Projectiles } from './projectiles';
import { animateModifierParts, animateStatusMaterials, animateStatusParts, modifierParts, relicLook, statusParts, Vfx, type StatusParts } from './vfx';
import { createTextures, type Textures } from './textures';
import { ACTIVITY_ICON, isWorking, workProgress, workTarget } from './work';

/** World units per tile: half the width models are built for, so buildings cover several tiles and place by the half step. */
const TILE_SIZE = 0.5;
/** Undoes the board's squeeze on a model, so it keeps its own proportions. */
const UNSQUEEZE = new THREE.Vector3(1 / TILE_SIZE, 1, 1 / TILE_SIZE);
const WALL_HEIGHT = 1.4;
/** The top of the tallest wall and the bottom of the deepest floor: the only heights a ray can hit a tile. */
const TILE_TOP = WALL_HEIGHT + 0.3 + 0.15;
const TILE_BOTTOM = -1;
/** Brightness at a wall's foot, rising to full at its top. */
const WALL_BASE_SHADE = 0.5;
/** Floor darkening per neighbouring wall, and its cap, as a cheap ambient occlusion. */
const FLOOR_AO_STEP = 0.06;
const FLOOR_AO_MAX = 0.35;
/** Rock walled in on all four sides is dimmed, so the diggable frontier stands out. */
const BURIED_SHADE = 0.7;
/** Above the tallest wall (bedrock plus height jitter), so every wall in a drag box looks tinted from above. */
const SELECTION_HEIGHT = WALL_HEIGHT + 0.6;
export const MARK_HEX = 0x3ec5ff;
/** Marks what is yours: your domain's border, health, selection and valid placement. */
export const SOULFIRE_HEX = 0x7af0c0;
const MARK_COLOR = new THREE.Color(MARK_HEX);
const DUST_COUNT = 260;
const DUST_RANGE = 15;

const TILE_COLORS: Record<Tile, number> = {
  [Tile.Bedrock]: 0x34303f,
  // Cool slate against the warm floors, so undug rock never reads as tunnel.
  [Tile.Rock]: 0x5f6f78,
  [Tile.Gold]: 0xffffff,
  [Tile.Iron]: 0xffffff,
  [Tile.Floor]: 0x3a3430,
  [Tile.Fortified]: 0x8a3a52,
  [Tile.Granite]: 0x8a90a8,
  [Tile.Crystal]: 0xffffff,
  // Lava and water carry their colour in their own texture.
  [Tile.Lava]: 0xfff0e0,
  [Tile.Water]: 0x2a5a8a,
  [Tile.Mud]: 0x3e3020,
  // The violet of the mist far down a chasm; its texture keeps most of the depths black.
  [Tile.Chasm]: 0x7a40d0,
  [Tile.CrystalFloor]: 0x6a3a68,
  // Lodes wear their vein's texture, tinted so they read as a different, deeper seam.
  [Tile.IronLode]: 0x8fa8ff,
  [Tile.CrystalLode]: 0xb070ff,
};
const WALL_ORDER_HEX = 0xffa040;
const ROUTE_HEX = 0xff3a2a;
/** A quad lying flat with the painted chevron pointing along +z, so a Y rotation aims it along the route. */
const ROUTE_GEOMETRY = new THREE.PlaneGeometry(0.6, 0.6).rotateX(-Math.PI / 2).rotateY(Math.PI);
const NORMAL_ARROW_SCALE = new THREE.Vector3(1, 1, 1);
const CHOKE_ARROW_SCALE = new THREE.Vector3(1.8, 1, 1.8);
/** Radians a second the route's pulse travels toward the Core: unhurried while building, quick while a wave is under way. */
const ROUTE_PULSE_CALM = 4;
const ROUTE_PULSE_ALERT = 9;
/** Painted chevrons sit a little askew, like marks put down by hand. */
const ROUTE_SKEW = 0.2;

const CARGO_COLORS: Record<Resource, number> = { gold: 0xffcc33, stone: 0x9a9a9a, iron: 0xb8c8dc, fungus: 0x30d0b0, souls: 0xa060ff, crystal: 0xff5ac8 };
const SOULS_TEXT = `#${CARGO_COLORS.souls.toString(16)}`;
const DAMAGE_COLORS: Record<DamageKind, number> = { physical: 0xffe0a0, magic: 0xd090ff };
const RESISTED_TEXT = '#a0a8b8';
const IMMUNE_TEXT = '#f0e6a0';
const AWAKENING_COLOR = 0xffc850;
/** Outer and inner colour of a cone tower's breath: flame, or Rot Breath's poison. */
const FIRE_BREATH = [0xff5a10, 0xffd040];
const ROT_BREATH = [0x70b030, 0xc0f060];
/** Seconds before the same hero shows Immune again, so standing in burning ground does not flood the screen. */
const IMMUNE_TEXT_EVERY = 1;

/** World height of a tower's rank banner from the foot of its pole to the tip: well below the tower, which stays the main shape. */
const BANNER_HEIGHT = 0.75;
const SLOW_HEX = 0x60b8ff;
/** Frost flakes drifting down around a slowed unit. */
const DRIP = { count: 1, speed: 0.15, up: 0, size: 0.05, life: 0.7, gravity: 1, glow: true };
const BURN_HEX = 0xff6a18;
const FLAME = { count: 1, speed: 0.25, up: 1.4, size: 0.08, life: 0.4, gravity: 0, glow: true };
/** Poison bubbling up and acid sizzling off a unit's body. */
const BUBBLE = { count: 1, speed: 0.15, up: 0.6, size: 0.05, life: 0.6, gravity: 0, glow: true };
const POISON_HEX = 0x9ae040;
const ACID_SIZZLE = { count: 1, speed: 0.6, up: 0.8, size: 0.04, life: 0.35, gravity: 4, glow: true };
const WET_HEX = 0x2f7fd8;
const WET_DROP = { count: 2, speed: 0.4, up: 0.3, size: 0.05, life: 0.4, gravity: 9 };
const SPARK = { count: 5, speed: 1.4, up: 1.6, size: 0.05, life: 0.35, gravity: 6, glow: true };
const RING_GEOMETRY = new THREE.RingGeometry(0.34, 0.42, 28).rotateX(-Math.PI / 2);
const RING_MATERIAL = new THREE.MeshBasicMaterial({ color: SOULFIRE_HEX, transparent: true, opacity: 0.85, depthWrite: false });
const SNARE_COLOR = 0x5a1a8a;
const UNVEIL_COLOR = 0x80e0ff;
const RECLAIM_COLOR = 0xffb040;
const SURGE_COLOR = 0xff9a20;
const HEARTFIRE_COLOR = 0xff5020;
/** Embers rising off a tower while an Ember Surge lasts. */
const SURGE_EMBER: BurstOptions = { count: 1, speed: 0.3, up: 2.2, size: 0.07, life: 0.7, gravity: 0, glow: true };
/** Two wedges pressing in on a jammed hero from either side. */
const CROWD_GEOMETRY = (() => {
  const s = new THREE.Shape();
  for (const side of [1, -1]) {
    s.moveTo(0.46 * side, 0.12);
    s.lineTo(0.3 * side, 0);
    s.lineTo(0.46 * side, -0.12);
    s.closePath();
  }
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
})();
const CROWD_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
const SHARD_GEOMETRY = new THREE.OctahedronGeometry(0.18);
const SHARD_MATERIAL =new THREE.MeshStandardMaterial({ color: 0xff5020, emissive: 0xff3a10, emissiveIntensity: 2.2, roughness: 0.3 });
const SHARD_LOOK = (): [THREE.BufferGeometry, THREE.Material] => [SHARD_GEOMETRY, SHARD_MATERIAL];
const RELIC_LOOK = (r: RelicDrop) => relicLook(r.kind);
const CARGO_GEOMETRY = new THREE.SphereGeometry(0.12, 10, 8);
const CARGO_MATERIALS = Object.fromEntries(
  RESOURCES.map((r) => [r, new THREE.MeshStandardMaterial({ color: CARGO_COLORS[r], emissive: CARGO_COLORS[r], emissiveIntensity: 0.4, metalness: 0.5, roughness: 0.4 })]),
) as Record<Resource, THREE.MeshStandardMaterial>;
const POWER_GEOMETRY = new THREE.CylinderGeometry(0.06, 0.06, 1, 6);
const POWER_COLOR = new THREE.Color(0xffb030);
const POWER_HEIGHT = 0.45;

/** Stretches a unit-length cylinder between two map points at the given height. */
function placeBeam(beam: THREE.Mesh, p: { x: number; y: number }, q: { x: number; y: number }, height: number): void {
  beam.visible = true;
  beam.position.set((p.x + q.x) / 2, height, (p.y + q.y) / 2);
  beam.scale.set(1, Math.hypot(q.x - p.x, q.y - p.y), 1);
  beam.rotation.set(0, Math.atan2(q.x - p.x, q.y - p.y), 0);
  beam.rotateX(Math.PI / 2);
}

interface UnitView {
  group: THREE.Group;
  body: THREE.Group;
  model: UnitModel;
  bar: HpBar;
  cargo: THREE.Mesh;
  ring: THREE.Mesh;
  /** What the unit wears while snared, slowed, burning, stunned or Marked. */
  parts: StatusParts;
  /** The costume of the wave modifiers the hero carries. */
  marks: THREE.Group;
  crowd: THREE.Mesh;
  hush: THREE.Sprite;
  poison: THREE.Sprite;
  acid: THREE.Sprite;
  grounded: THREE.Sprite;
  blind: THREE.Sprite;
  mark: THREE.Sprite;
  fear: THREE.Sprite;
  /** One sigil per champion buff the hero carries. */
  buffs: Record<ChampionBuff, THREE.Sprite>;
  /** A struck-through status icon beside the health bar for each immunity the hero can have. */
  immune: Map<IconName, THREE.Sprite>;
  lastX: number;
  lastY: number;
  idleTime: number;
  /** Seconds until the next footstep puff. */
  stepTimer: number;
  /** The latest attack: when it began, whether it was ranged and where it was aimed. */
  strike: { at: number; ranged: boolean; x: number; y: number } | null;
  /** A sphere above the unit's feet holding all its parts in any facing, so picking only raycasts units the ray comes near. */
  pickY: number;
  pickRadius: number;
  /** The kind the crowd draws this unit as. */
  crowdKind: UnitKind;
  /** A champion's crest and floor pool. */
  regalia: Regalia | null;
  /** The body's main colour, for the burst it leaves on death. */
  color: number;
}

const STRIKE_DURATION = 0.35;
/** Swapped onto every part of a model that was just hit; shared, so flashing allocates nothing. */
const FLASH_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xffffff });
const FLASH_SECONDS = 0.08;
/** Filled in anew for each unit it poses, so posing allocates nothing. */
const POSE: UnitPose = { activity: 'idle', working: false, idleTime: 0, moving: false, strikeAge: Infinity, lifeLeft: Infinity, claws: 0, hide: 0, carrying: false };
const DEATH_SECONDS = 0.3;
const POP_SECONDS = 0.25;
/** Seconds before a wave in which the portal's runes light up one by one. */
const PORTAL_CHARGE = 20;
/** Big waves land many hits a frame; beyond this many, hits only flash, so sparks cannot drain the particle pool. */
const HIT_BURSTS_PER_FRAME = 8;

const CHIP_COLORS: Partial<Record<Tile, number>> = { [Tile.Rock]: 0x5f6f78, [Tile.Gold]: 0xffcc33, [Tile.Iron]: 0x9ab8e0, [Tile.Fortified]: 0x8a3a52, [Tile.Granite]: 0x6a6e80, [Tile.Crystal]: 0xff5ac8, [Tile.IronLode]: 0x9ab8e0, [Tile.CrystalLode]: 0xff5ac8 };
/** Floor you can build on: inside the power grid's reach. */
const TERRITORY_HEX = 0x5e544a;
const ROAD_HEX = 0x6e4a2a;
const DUST_COLOR = 0x8a7060;
const BUFF_COLOR = 0xffd060;
/** A Bog Maw's swallow, gulp and spit. */
const MUD_HEX = 0x5a4428;
const BELCH_HEX = 0x6a7a40;
const ACID_HEX = 0x9aff40;
const BUFF_TEXT = '#ffd060';
const COMBO_COLOR = 0xffc23a;
const COMBO_TEXT = '#ffc23a';
const RELIC_GLOW = 0xd8a0ff;
const CHAMPION_BUFFS = ['bulwark', 'mending', 'swift', 'stormward', 'hallowed', 'skyborne', 'shroud'] as const satisfies readonly ChampionBuff[];
/** Fake light on the floor under buildings that carry fire or glow: colour, width in tiles, strength. */
const LIGHT_POOLS: Partial<Record<BuildingKind, readonly [number, number, number]>> = {
  heart: [0xff4a2a, 8, 0.55],
  relay: [0xffa040, 4.5, 0.45],
  magma: [0xff6a20, 4, 0.4],
  flue: [0xff6a20, 3, 0.3],
  portal: [0x4a90ff, 7, 0.5],
};
const LAVA_POOL = [0xff5a10, 2.6, 0.16] as const;
/** How much the light pools of torches, lava and fires waver (0..1); the portal's stays steady. */
const SCONCE_FLICKER = 0.35;
const LAVA_FLICKER = 0.12;
const FIRE_FLICKER = 0.12;
/** Wall torches light your own halls: roughly one wall face in SCONCE_CHANCE that faces your floor gets one. */
const SCONCE_CHANCE = 0.16;
const SCONCE_HEIGHT = 0.85;
const SCONCE_POOL = [0xff8a3a, 3.5, 0.26] as const;
const SCONCE_HEX = 0xffa040;
/** In the Abyssal era the torches burn violet, like the Core. */
const ABYSSAL_SCONCE_POOL = 0x8a3ad8;
const ABYSSAL_SCONCE_HEX = 0xc080ff;
const ABYSSAL_ERA = 4;
/** Seconds for the alert to come up when a wave is under way, and to fade once it is beaten. */
const ALERT_FADE = 1.5;
/** Phones and tablets: no shadow map, half-resolution and softer bloom, and torches without real lights. */
const LOW_QUALITY = window.matchMedia('(pointer: coarse)').matches;
/** Only the torches nearest the view centre cast real light; the rest glow and leave a pool on the floor. */
const SCONCE_LIGHTS = 3;
const SCONCE_LIGHT_EVERY = 0.25;
/** Iron bracket and cup, and the flame above it, in world units with +z pointing away from the wall. */
const SCONCE_GEOMETRY = mergeGeometries([
  new THREE.BoxGeometry(0.07, 0.2, 0.03).translate(0, 0, 0.015),
  new THREE.BoxGeometry(0.03, 0.03, 0.14).translate(0, -0.04, 0.08),
  new THREE.CylinderGeometry(0.055, 0.035, 0.07, 8).translate(0, 0, 0.15),
]);
const FLAME_GEOMETRY = new THREE.ConeGeometry(0.045, 0.14, 7).translate(0, 0.1, 0.15);
/** Lava crawls and water drifts, in texture repeats (three tiles) per second. */
const LAVA_FLOW = [0.03, 0.018] as const;
const WATER_FLOW = [0.01, -0.006] as const;
const LAVA_EMBER_HEX = 0xffa040;
const LAVA_EMBER: BurstOptions = { count: 1, speed: 0.15, up: 1.1, size: 0.045, life: 1.8, gravity: 0 };
/** Seconds between attempts to light an ember, and random tiles tried per attempt within EMBER_RADIUS of the view centre: at most 20 a second. */
const EMBER_INTERVAL = 0.1;
const EMBER_TRIES = 2;
const EMBER_RADIUS = 10;
/** Embers stop spawning while the shared particle pool is this full, leaving room for combat bursts. */
const EMBER_MAX_LOAD = 0.6;

interface BuildingView {
  group: THREE.Group;
  model: BuildingModel;
  bar: HpBar;
  /** The look the model was built for: upgrades, specialisations and new eras each change it; -1 for a ruin. */
  stage: number;
  /** Floats above a tower with a socketed relic. */
  gem?: THREE.Mesh;
  /** The rank banner, planted at the tower's front right corner once it has risen above Raw. */
  banner?: THREE.Sprite;
  /** Drawn with its glow dimmed, for lack of power. */
  dark: boolean;
}

const dimPart = (o: THREE.Object3D) => {
  if (o instanceof THREE.Mesh) o.material = unpoweredMaterial(o.material as THREE.Material);
};
const litPart = (o: THREE.Object3D) => {
  if (o instanceof THREE.Mesh) o.material = poweredMaterial(o.material as THREE.Material);
};

export interface Pick {
  tile: number;
  unit: Unit | null;
  building: Building | null;
  point: THREE.Vector3 | null;
}

function hash(i: number): number {
  let h = Math.imul(i + 1, 374761393);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const linearColors = new Map<number, THREE.Color>();
/** `Color.setHex` converts from sRGB on every call; the tile rebuild colours thousands of tiles, so each colour is converted once. */
function tileColor(hex: number): THREE.Color {
  let c = linearColors.get(hex);
  if (!c) linearColors.set(hex, (c = new THREE.Color(hex)));
  return c;
}

/**
 * Maps a lava or water surface by world position, one texture repeat to three tiles, so a lake shows one surface rather than a square repeated on every tile;
 * and sways the lookup by up to `ripple` repeats, `speed` setting its pace, so the shapes on it slowly bend and churn.
 * With `waves`, wave crests drift across it too.
 */
function flowSurface<M extends THREE.MeshBasicMaterial | THREE.MeshStandardMaterial>(material: M, time: { value: number }, ripple: number, speed: number, waves = false): M {
  const [a, b, s] = [ripple * 0.7, ripple * 0.3, speed].map((v) => v.toFixed(3));
  material.customProgramCacheKey = () => `flow ${a} ${b} ${s} ${waves}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFlowWorld;').replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      vFlowWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xz;
      vMapUv = (mapTransform * vec3(vFlowWorld / 1.5, 1.0)).xy;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float time;\nvarying vec2 vFlowWorld;').replace(
      '#include <map_fragment>',
      `float flowT = time * ${s};
      vec2 flowUv = vMapUv + ${a} * vec2(sin(vMapUv.y * 7.0 + flowT * 0.5), sin(vMapUv.x * 6.0 - flowT * 0.38))
        + ${b} * vec2(sin((vMapUv.x + vMapUv.y) * 17.0 - flowT * 0.68), sin((vMapUv.x - vMapUv.y) * 15.0 + flowT * 0.62));
      diffuseColor *= texture2D(map, flowUv);`,
    );
    if (waves) shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${WAVES_GLSL}`);
  };
  return material;
}

/**
 * Wave crests as soft, dim bands of light rolling across the water, bent and swelling so they never march in rows;
 * a faint deep-blue glow keeps the water from going black away from torches.
 */
const WAVES_GLSL = `vec2 wp = vFlowWorld;
float bend = 0.6 * sin(dot(wp, vec2(-0.29, 0.96)) * 3.1 + time * 0.31) + 0.3 * sin(dot(wp, vec2(0.6, 0.8)) * 5.3 - time * 0.43);
float crest = pow(0.5 + 0.5 * sin(dot(wp, vec2(0.96, 0.29)) * 7.0 - time * 1.1 + bend), 5.0)
  * (0.6 + 0.4 * sin(dot(wp, vec2(-0.29, 0.96)) * 1.9 - time * 0.27 + bend));
float ripple = pow(0.5 + 0.5 * sin(dot(wp, vec2(0.82, 0.57)) * 12.0 - time * 1.5 - bend), 8.0)
  * (0.5 + 0.5 * sin(dot(wp, vec2(-0.57, 0.82)) * 3.1 + time * 0.36 - bend));
totalEmissiveRadiance += vec3(0.004, 0.014, 0.028) + vec3(0.03, 0.075, 0.12) * (crest + 0.3 * ripple);`;

/** How far a floor tile sits below the ground: chasms, water and lava are sunk. */
function floorLevel(t: Tile): number {
  return t === Tile.Chasm ? -0.9 : t === Tile.Water ? -0.15 : t === Tile.Lava ? -0.08 : 0;
}

/** Where a ray first enters a one-tile-wide box spanning [x, x + 1] × [y0, y1] × [z, z + 1], or -1 if it misses. */
function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, x: number, y0: number, z: number, y1: number): number {
  let near = 0;
  let far = Infinity;
  for (const [o, d, lo, hi] of [[ox, dx, x, x + 1], [oy, dy, y0, y1], [oz, dz, z, z + 1]]) {
    if (d === 0) {
      if (o < lo || o > hi) return -1;
      continue;
    }
    const a = (lo - o) / d;
    const b = (hi - o) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : -1;
}

function glows(b: Building): boolean {
  return b.built && !b.ruined && !b.dead && !!LIGHT_POOLS[b.kind];
}

/** Models are built body first, so the first lit part's colour stands for the whole creature. */
function bodyColor(root: THREE.Object3D): number {
  let color: number | null = null;
  root.traverse((o) => {
    if (color === null && o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) color = o.material.color.getHex();
  });
  return color ?? DUST_COLOR;
}

export class GameRenderer {
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  /** The composer's multisampled target does the anti-aliasing; the canvas only receives the finished image. */
  private readonly renderer = new THREE.WebGLRenderer({ antialias: false });
  private readonly scene = new THREE.Scene();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade = new ShaderPass(GRADE_SHADER);
  private readonly textures: Textures = createTextures();
  private atmosphere: Atmosphere | null = null;
  /** Lava tiles next to other ground, where a glow on the floor shows; gathered by the tile rebuild. */
  private readonly lavaShore: number[] = [];
  private poolsKey = 0;
  private emberTimer = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pickSphere = new THREE.Sphere();
  private readonly target = new THREE.Vector3();
  private zoom = 1;
  private elapsed = 0;
  private readonly flowTime = { value: 0 };
  /** Called when a Digling's pick lands on rock, so the tick is heard in time with the swing. */
  onDigStrike: ((x: number, y: number) => void) | null = null;
  private game!: Game;
  /** Holds everything placed in tile coordinates and squeezes them to world units across the ground; heights stay as they are. */
  private readonly board = new THREE.Group();
  private world = new THREE.Group();
  private walls!: THREE.InstancedMesh;
  private goldWalls!: THREE.InstancedMesh;
  private ironWalls!: THREE.InstancedMesh;
  private crystalWalls!: THREE.InstancedMesh;
  private lava!: THREE.InstancedMesh;
  private water!: THREE.InstancedMesh;
  private floors!: THREE.InstancedMesh;
  private fortifiedWalls!: THREE.InstancedMesh;
  private bedrockWalls!: THREE.InstancedMesh;
  private graniteWalls!: THREE.InstancedMesh;
  /** Your floor, laid in the current era's stone; `floors` is open ground outside your domain. */
  private claimed!: THREE.InstancedMesh;
  private crystalFloors!: THREE.InstancedMesh;
  private mud!: THREE.InstancedMesh;
  /** The bottom of a chasm, breathing violet. */
  private abyss!: THREE.InstancedMesh;
  /** The era of the Core the tiles were last dressed for. */
  private era = 0;
  private landscape: Landscape | null = null;
  private sconces!: THREE.InstancedMesh;
  private flames!: THREE.InstancedMesh;
  /** Where each torch's flame burns, in world units, for moving the few real lights to the nearest ones. */
  private readonly sconceSpots: THREE.Vector3[] = [];
  private readonly sconceLights = Array.from({ length: LOW_QUALITY ? 0 : SCONCE_LIGHTS }, () => new THREE.PointLight(SCONCE_HEX, 0, 2.4, 1.5));
  private sconceTimer = 0;
  /** 0..1, rising while a wave is under way; drives the route's pulse. */
  private alert = 0;
  /** 0..1, rising while Core shards are out of the Core; drives the red edge's pulse. */
  private shardAlarm = 0;
  private routePhase = 0;
  private routeArrows!: THREE.InstancedMesh;
  private burningTiles!: THREE.InstancedMesh;
  private borders!: THREE.InstancedMesh;
  private routeShown: number[] | null = null;
  /** Which wall mesh and instance draws each tile, so single walls can shake. */
  private tileMesh: (THREE.InstancedMesh | null)[] = [];
  private tileSlot = new Int32Array(0);
  private shaken = new Set<number>();
  private readonly effects = new Effects(TILE_SIZE);
  private readonly vfx = new Vfx(this.effects, TILE_SIZE);
  private readonly crowd = new Crowd(FLASH_MATERIAL);
  private readonly projectiles = new Projectiles(this.effects, TILE_SIZE);
  private readonly towerHeight = (id: number) => this.buildingViews.get(id)?.model.height;
  private tilesKey = '';
  private readonly unitGroup = new THREE.Group();
  private readonly unitViews = new Map<number, UnitView>();
  private readonly shardMeshes = new Map<number, THREE.Mesh>();
  private readonly relicMeshes = new Map<number, THREE.Mesh>();
  /** Heroes whose first combo hit has been called out, so a held hero does not spam the text. */
  private readonly comboShown = new Set<number>();
  private readonly buildingGroup = new THREE.Group();
  private readonly buildingViews = new Map<number, BuildingView>();
  private readonly powerMeshes: THREE.Mesh[] = [];
  private readonly rangeRings: THREE.Group[] = [];
  private readonly rally: RallyMarker;
  private readonly outline: THREE.LineSegments;
  private readonly torch = new THREE.PointLight(0xffa860, 22, 10, 1.6);
  /** Measured from the camera's distance to its target each frame, so zooming out does not sink the map into fog. */
  private readonly fog = new THREE.Fog(0x040207, 18, 42);
  /** Brightened when zoomed out, where the torch and the Heart's light cover a smaller share of the view. */
  private readonly ambient = new THREE.HemisphereLight(0x9a90c0, 0x3a2418, 1.1);
  private readonly cursor: THREE.LineSegments;
  private readonly selection = new SelectionBox(SELECTION_HEIGHT, TILE_SIZE);
  private readonly dust: THREE.Points;
  private readonly dustDrift = new Float32Array(DUST_COUNT * 3);
  /** Units and buildings reported dead whose views should sink away rather than vanish. */
  private readonly dying = new Set<number>();
  private readonly fading: { group: THREE.Group; parent: THREE.Group; y: number; age: number }[] = [];
  private readonly flashes = new Map<THREE.Object3D, { until: number; parts: [THREE.Mesh, THREE.Mesh['material']][] }>();
  /** When each building's pop began, by building id. */
  private readonly pops = new Map<number, number>();
  private hitBursts = 0;
  /** Each tower's rank as last drawn, by building id, so a rank-up shows once. */
  private readonly ranks = new Map<number, number>();
  /** The era last drawn, so an awakening shows once; -1 until the first frame of a game. */
  private shownEra = -1;
  /** When each hero last showed Immune, by unit id. */
  private readonly immuneShown = new Map<number, number>();
  /** Camera shake strength 0..1. */
  private trauma = 0;
  private readonly flare = new THREE.PointLight(0xff9050, 0, 10, 1.6);
  private readonly vignette = document.createElement('div');

  constructor(private readonly container: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = !LOW_QUALITY;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);
    this.vignette.className = 'core-vignette';
    container.appendChild(this.vignette);

    this.scene.background = new THREE.Color(0x040207);
    this.scene.fog = this.fog;
    this.scene.add(this.ambient);
    const moon = new THREE.DirectionalLight(0xb8b0ff, 0.5);
    moon.position.set(-10, 20, 5);
    this.torch.castShadow = !LOW_QUALITY;
    this.torch.shadow.mapSize.set(1024, 1024);
    this.torch.shadow.bias = -0.003;
    this.torch.shadow.camera.near = 0.2;
    this.torch.shadow.camera.far = 12;
    this.board.scale.set(TILE_SIZE, 1, TILE_SIZE);
    this.board.add(this.unitGroup, this.buildingGroup);
    this.scene.add(moon, this.torch, this.flare, this.board, ...this.sconceLights);

    this.cursor = new THREE.LineSegments(CURSOR_GEOMETRY, new THREE.LineBasicMaterial({ color: 0xf2c94c }));
    this.outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: SOULFIRE_HEX }),
    );
    this.outline.visible = false;
    this.rally = createRallyMarker();
    this.rally.group.visible = false;
    this.rally.group.scale.copy(UNSQUEEZE);
    this.dust = this.createDust();
    this.board.add(this.cursor, this.outline, this.selection.group, this.rally.group);
    this.scene.add(this.dust, this.effects.group, this.vfx.group, this.projectiles.group, this.crowd.group);

    const samples = Math.min(4, this.renderer.capabilities.maxSamples);
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new ShaderPass(SANITIZE_SHADER));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), LOW_QUALITY ? 0.5 : 0.65, 0.5, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    if (samples === 0) this.composer.addPass(new FXAAPass());

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Counted over every pass of the last frame (shadows, scene, bloom), not only the last pass. */
  get info(): THREE.WebGLInfo {
    return this.renderer.info;
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Reddens the screen edge, 0..1; for flashing when the Core is hurt. */
  set vignetteBoost(value: number) {
    this.grade.uniforms.vignetteBoost.value = value;
  }

  setGame(game: Game): void {
    this.game = game;
    this.board.remove(this.world);
    this.disposeWorld();
    this.world = new THREE.Group();
    this.board.add(this.world);
    for (const view of this.unitViews.values()) this.unitGroup.remove(view.group);
    this.unitViews.clear();
    this.comboShown.clear();
    for (const mesh of [...this.shardMeshes.values(), ...this.relicMeshes.values()]) this.unitGroup.remove(mesh);
    this.shardMeshes.clear();
    this.relicMeshes.clear();
    for (const view of this.buildingViews.values()) this.buildingGroup.remove(view.group);
    this.buildingViews.clear();
    for (const f of this.fading) f.parent.remove(f.group);
    this.fading.length = 0;
    this.dying.clear();
    this.flashes.clear();
    this.pops.clear();
    this.trauma = 0;
    this.flare.intensity = 0;
    this.effects.clear();
    this.vfx.clear();
    this.ranks.clear();
    this.shownEra = -1;
    this.projectiles.clear();
    this.shaken.clear();
    if (this.atmosphere) {
      this.board.remove(this.atmosphere.group);
      this.atmosphere.dispose();
    }
    this.atmosphere = new Atmosphere(game.grid.size);
    this.board.add(this.atmosphere.group);
    if (this.landscape) {
      this.board.remove(this.landscape.group);
      this.landscape.dispose();
    }
    this.landscape = new Landscape(this.textures, { tileSize: TILE_SIZE, wallHeight: WALL_HEIGHT, markHex: MARK_HEX, orderHex: WALL_ORDER_HEX });
    this.board.add(this.landscape.group);
    this.buildTileMeshes();
    this.tilesKey = '';
    this.poolsKey = Number.NaN;
    const c = game.center(game.heart);
    this.focus(c.x, c.y);
  }

  /** Unit and building models share their resources, but the tile meshes belong to one map. */
  private disposeWorld(): void {
    this.world.traverse((o) => {
      if (o instanceof THREE.InstancedMesh || o instanceof THREE.Light) o.dispose();
      if (!(o instanceof THREE.Mesh)) return;
      if (o.geometry !== ROUTE_GEOMETRY && o.geometry !== SCONCE_GEOMETRY && o.geometry !== FLAME_GEOMETRY) o.geometry.dispose();
      for (const material of [o.material].flat()) material.dispose();
    });
  }

  pan(dx: number, dz: number): void {
    const g = this.game.grid;
    this.target.x = Math.min(g.width * TILE_SIZE, Math.max(0, this.target.x + dx * this.zoom));
    this.target.z = Math.min(g.height * TILE_SIZE, Math.max(0, this.target.z + dz * this.zoom));
  }

  zoomBy(factor: number): void {
    this.zoom = Math.min(2.2, Math.max(0.45, this.zoom * factor));
  }

  /** Centres the camera on a tile position. */
  focus(x: number, y: number): void {
    const g = this.game.grid;
    this.target.set(Math.min(g.width, Math.max(0, x)) * TILE_SIZE, 0, Math.min(g.height, Math.max(0, y)) * TILE_SIZE);
  }

  /** Viewport pixel position of a tile position at a height above the ground. */
  worldToScreen(x: number, height: number, y: number): { x: number; y: number } {
    const v = new THREE.Vector3(x * TILE_SIZE, height, y * TILE_SIZE).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  /** Where a tile position sits for the listener: on screen, and how far from the centre of view. */
  hearing(x: number, y: number): Hearing {
    const v = new THREE.Vector3(x * TILE_SIZE, 0, y * TILE_SIZE).project(this.camera);
    return { screenX: v.x, screenY: v.y, distance: Math.hypot(x * TILE_SIZE - this.target.x, y * TILE_SIZE - this.target.z) / TILE_SIZE, zoom: this.zoom };
  }

  /** Where the four screen corners hit the ground, in tile coordinates. */
  viewCorners(): { x: number; y: number }[] {
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([nx, ny]) => {
      this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
      const p = this.raycaster.ray.intersectPlane(ground, hit) ?? this.target;
      return { x: p.x / TILE_SIZE, y: p.z / TILE_SIZE };
    });
  }

  pick(clientX: number, clientY: number): Pick {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    let unit: Unit | null = null;
    let nearest = Infinity;
    const hits: THREE.Intersection[] = [];
    for (const [id, view] of this.unitViews) {
      if (!view.group.visible) continue;
      this.pickSphere.center.setFromMatrixPosition(view.group.matrixWorld);
      this.pickSphere.center.y += view.pickY;
      this.pickSphere.radius = view.pickRadius;
      if (!this.raycaster.ray.intersectsSphere(this.pickSphere)) continue;
      hits.length = 0;
      this.raycaster.intersectObject(view.group, true, hits);
      this.crowd.raycast(view.crowdKind, view.body, this.raycaster, hits);
      const distance = Math.min(...hits.map((h) => h.distance));
      if (distance >= nearest) continue;
      const found = this.game.units.find((u) => u.id === id);
      if (!found) continue;
      unit = found;
      nearest = distance;
    }
    const tileHit = this.pickTile(this.raycaster.ray);
    let tile = tileHit?.tile ?? -1;
    let building: Building | null = null;
    for (const hit of this.raycaster.intersectObjects(this.buildingGroup.children, true)) {
      if (tileHit && hit.distance > tileHit.distance) break;
      let o: THREE.Object3D | null = hit.object;
      while (o && o.userData.buildingId === undefined) o = o.parent;
      const found = o && o.visible ? this.game.building(o.userData.buildingId) : undefined;
      if (found) {
        building = found;
        const g = this.game.grid;
        const x = Math.min(found.x + found.size - 1, Math.max(found.x, Math.round(hit.point.x / TILE_SIZE)));
        const y = Math.min(found.y + found.size - 1, Math.max(found.y, Math.round(hit.point.z / TILE_SIZE)));
        tile = g.idx(x, y);
        break;
      }
    }
    if (!building && tile >= 0) building = this.game.buildingAt(tile) ?? null;
    return { tile, unit, building, point: tileHit?.point ?? null };
  }

  /**
   * The first tile a ray hits, found by walking the grid cell by cell along it and testing only those tiles' boxes:
   * the same answer as raycasting every tile instance, without testing thousands of them each frame.
   */
  private pickTile(ray: THREE.Ray): { tile: number; distance: number; point: THREE.Vector3 } | null {
    const g = this.game.grid;
    // In tile units, shifted half a tile so tile x covers [x, x + 1); the ray parameter stays the world distance.
    const ox = ray.origin.x / TILE_SIZE + 0.5;
    const oy = ray.origin.y;
    const oz = ray.origin.z / TILE_SIZE + 0.5;
    const dx = ray.direction.x / TILE_SIZE;
    const dy = ray.direction.y;
    const dz = ray.direction.z / TILE_SIZE;
    let t = Math.max(0, (TILE_TOP - oy) / dy);
    const end = (TILE_BOTTOM - oy) / dy;
    let cx = Math.floor(ox + dx * t);
    let cz = Math.floor(oz + dz * t);
    const stepX = Math.sign(dx);
    const stepZ = Math.sign(dz);
    let nextX = dx ? (cx + (dx > 0 ? 1 : 0) - ox) / dx : Infinity;
    let nextZ = dz ? (cz + (dz > 0 ? 1 : 0) - oz) / dz : Infinity;
    while (t <= end) {
      if (g.inBounds(cx, cz)) {
        const i = g.idx(cx, cz);
        const open = g.isOpen(i);
        const floor = floorLevel(g.tiles[i] as Tile);
        const hit = rayBox(ox, oy, oz, dx, dy, dz, cx, open ? floor - 0.1 : 0, cz, open ? floor : this.wallHeight(i));
        if (hit >= 0) return { tile: i, distance: hit, point: ray.at(hit, new THREE.Vector3()) };
      }
      if (nextX < nextZ) {
        t = nextX;
        nextX += Math.abs(1 / dx);
        cx += stepX;
      } else {
        t = nextZ;
        nextZ += Math.abs(1 / dz);
        cz += stepZ;
      }
    }
    return null;
  }

  /** Range circles on the floor, centred on tile positions; `fill` is the opacity inside the ring. */
  showRanges(ranges: RangeMark[]): void {
    while (this.rangeRings.length < ranges.length) {
      const ring = createRangeRing();
      this.rangeRings.push(ring);
      this.board.add(ring);
    }
    this.rangeRings.forEach((ring, k) => updateRangeRing(ring, ranges[k], this.elapsed));
  }

  /** `blocked` marks a placement that cannot go there with hatching and a ⊘ on top of the colour. */
  showSelection(rect: { x0: number; y0: number; x1: number; y1: number } | null, color: number, blocked = false): void {
    this.selection.show(rect, color, blocked);
  }

  render(dt: number, hover: Pick, selection: ReadonlySet<number>, selectedBuilding: Building | null): void {
    this.elapsed += dt;
    const key = `${this.game.grid.version}/${this.game.powerVersion}/${this.game.era()}`;
    if (this.tilesKey !== key) {
      this.tilesKey = key;
      this.updateTiles();
    }
    const poolsKey = this.lightPoolsKey();
    if (this.poolsKey !== poolsKey) {
      this.poolsKey = poolsKey;
      this.updateLightPools();
    }
    this.atmosphere!.update(this.elapsed);
    this.spawnEmbers(dt);
    this.landscape!.update(this.elapsed);
    (this.lava.material as THREE.MeshBasicMaterial).color.setScalar(1.1 + Math.sin(this.elapsed * 1.7) * 0.25);
    (this.crystalFloors.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.22 + Math.sin(this.elapsed * 1.2) * 0.08;
    (this.abyss.material as THREE.MeshBasicMaterial).color.setScalar(0.8 + Math.sin(this.elapsed * 0.9) * 0.3);
    this.updateAlert(dt);
    this.textures.lava.offset.set(this.elapsed * LAVA_FLOW[0], this.elapsed * LAVA_FLOW[1]);
    this.flowTime.value = this.elapsed;
    this.textures.water.offset.set(this.elapsed * WATER_FLOW[0], this.elapsed * WATER_FLOW[1]);
    (this.borders.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(this.elapsed * 1.6) * 0.15;
    this.updateSconces(dt);
    this.updateRoute();
    this.updateBurningGround(dt);
    this.updateUnits(dt, selection, hover);
    this.updateGems(this.game.shards, this.shardMeshes, SHARD_LOOK);
    this.updateGems(this.game.relicDrops, this.relicMeshes, RELIC_LOOK);
    // A ready command is a choice waiting for the player: a faint shimmer marks the towers that have one, auto or not.
    for (const b of this.game.buildings) if (b.commandCharge && Math.random() < dt * 3 && commandReady(this.game, b)) {
      const c = this.game.center(b);
      this.effects.burst(c.x, 1.6, c.y, COMBO_COLOR, { count: 2, speed: 0.4, up: 1.5, size: 0.06, life: 0.7, gravity: 0, glow: true });
    }
    // A dropped relic is a reward waiting to be fetched: a column of sparks keeps it findable across the map.
    for (const r of this.game.relicDrops) if (Math.random() < dt * 8) this.effects.burst(r.x, 0.3, r.y, RELIC_GLOW, { count: 2, speed: 0.15, up: 4, size: 0.08, life: 1.1, gravity: 0, glow: true });
    this.updateBuildings(dt);
    this.projectiles.update(this.game.shots, this.game.time, this.towerHeight);
    this.effects.update(dt, this.camera);
    this.vfx.update(dt);
    this.updateFlashes();
    this.updateFading(dt);
    this.hitBursts = 0;
    this.flare.intensity = Math.max(0, this.flare.intensity - dt * 25);
    this.updateSelectedBuilding(selectedBuilding);
    this.updateCursor(hover);
    this.updateDust(dt);
    this.torch.intensity = 22 + Math.sin(this.elapsed * 13) * 1.5 + Math.sin(this.elapsed * 7.3) * 1.2;

    const offset = new THREE.Vector3(0, 15, 10).multiplyScalar(this.zoom);
    const shake = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).multiplyScalar(dt > 0 ? this.trauma ** 2 * 0.4 * this.zoom : 0);
    this.trauma = Math.max(0, this.trauma - dt * 2.5);
    this.camera.position.copy(this.target).add(offset).add(shake);
    this.camera.lookAt(shake.add(this.target));
    this.fog.near = offset.length();
    this.fog.far = this.fog.near + 24;
    this.ambient.intensity = 1.1 + Math.max(0, this.zoom - 1) * 0.4;
    this.crowd.update();
    this.renderer.info.reset();
    this.composer.render(dt);
  }

  private resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w, h);
    if (LOW_QUALITY) {
      const ratio = this.renderer.getPixelRatio() / 2;
      this.bloom.setSize(w * ratio, h * ratio);
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private buildTileMeshes(): void {
    const n = this.game.grid.size;
    const t = this.textures;
    const box = new THREE.BoxGeometry(1, 1, 1);
    const ys = box.getAttribute('position');
    const shade = new Float32Array(ys.count * 3).map((_, k) => WALL_BASE_SHADE + (1 - WALL_BASE_SHADE) * (ys.getY(Math.floor(k / 3)) + 0.5));
    box.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    const ore = (map: THREE.Texture, glowMap: THREE.Texture, metalness: number) =>
      new THREE.InstancedMesh(
        box,
        new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 2, emissive: 0xffffff, emissiveMap: glowMap, emissiveIntensity: 0.9, metalness, roughness: 0.55, vertexColors: true }),
        n,
      );
    // The sides first and the crown (BoxGeometry's third face) last, in two groups rather than six: every group is a draw call, in the scene and in each of the torch's six shadow passes.
    const crowned = box.clone();
    const faces = box.getIndex()!.array;
    crowned.setIndex([...faces.slice(0, 12), ...faces.slice(18), ...faces.slice(12, 18)]);
    crowned.clearGroups();
    crowned.addGroup(0, 30, 0);
    crowned.addGroup(30, 6, 1);
    /** One material for the sides and one for the crown, or a single one for both. */
    const wall = (side: THREE.Texture, top = side) => {
      const material = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 2, roughness: 0.95, vertexColors: true });
      return top === side ? new THREE.InstancedMesh(box, material(side), n) : new THREE.InstancedMesh(crowned, [material(side), material(top)], n);
    };
    this.walls = wall(t.rock, t.crown);
    this.fortifiedWalls = wall(t.masonry, t.crown);
    this.bedrockWalls = wall(t.basalt, t.basaltTop);
    this.graniteWalls = wall(t.granite);
    this.goldWalls = ore(t.gold, t.goldGlow, 0.35);
    this.ironWalls = ore(t.iron, t.ironGlow, 0.6);
    this.crystalWalls = ore(t.crystal, t.crystalGlow, 0.2);
    const floorGeometry = new THREE.BoxGeometry(1, 0.1, 1).translate(0, -0.05, 0);
    this.floors = new THREE.InstancedMesh(floorGeometry, new THREE.MeshStandardMaterial({ map: t.floor, bumpMap: t.floor, bumpScale: 1.5, roughness: 0.85 }), n);
    this.claimed = new THREE.InstancedMesh(floorGeometry, new THREE.MeshStandardMaterial({ map: t.flagstone, bumpMap: t.flagstone, bumpScale: 1.5, roughness: 0.8 }), n);
    this.era = 0;
    this.lava = new THREE.InstancedMesh(floorGeometry, flowSurface(new THREE.MeshBasicMaterial({ map: t.lava }), this.flowTime, 0.08, 1.2), n);
    this.water = new THREE.InstancedMesh(
      floorGeometry,
      flowSurface(new THREE.MeshStandardMaterial({ map: t.water, transparent: true, opacity: 0.85, metalness: 0.3, roughness: 0.15 }), this.flowTime, 0.05, 2.4, true),
      n,
    );
    this.crystalFloors = new THREE.InstancedMesh(
      floorGeometry,
      new THREE.MeshStandardMaterial({ map: t.crystalFloor, emissive: 0xff5ac8, emissiveMap: t.crystalFloorGlow, roughness: 0.6 }),
      n,
    );
    this.mud = new THREE.InstancedMesh(floorGeometry, new THREE.MeshStandardMaterial({ map: t.mud, bumpMap: t.mud, bumpScale: 1, metalness: 0.1, roughness: 0.3 }), n);
    this.abyss = new THREE.InstancedMesh(floorGeometry, flowSurface(new THREE.MeshBasicMaterial({ map: t.abyss }), this.flowTime, 0.1, 0.5), n);
    const white = new THREE.Color(0xffffff);
    for (const mesh of this.tileMeshes()) {
      for (let i = 0; i < n; i++) mesh.setColorAt(i, white);
      mesh.receiveShadow = true;
      mesh.castShadow = this.wallMeshes().includes(mesh);
    }
    this.sconces = new THREE.InstancedMesh(SCONCE_GEOMETRY, new THREE.MeshStandardMaterial({ color: 0x2a2420, metalness: 0.7, roughness: 0.5 }), n);
    this.flames = new THREE.InstancedMesh(FLAME_GEOMETRY, new THREE.MeshBasicMaterial({ color: SCONCE_HEX }), n);
    for (const mesh of [this.sconces, this.flames]) {
      mesh.count = 0;
      mesh.raycast = () => {};
    }
    this.routeArrows = new THREE.InstancedMesh(
      ROUTE_GEOMETRY,
      new THREE.MeshBasicMaterial({ map: t.chevron, color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }),
      n,
    );
    this.routeArrows.count = 0;
    this.routeArrows.raycast = () => {};
    this.burningTiles = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: BURN_HEX, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }),
      n,
    );
    this.burningTiles.count = 0;
    this.burningTiles.raycast = () => {};
    // The domain border: a soft soulfire seam laid along the tile edge.
    this.borders = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 0.16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: SOULFIRE_HEX, map: t.seam, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }),
      n * 2,
    );
    this.borders.count = 0;
    this.borders.raycast = () => {};
    this.routeShown = null;
    this.world.add(...this.tileMeshes(), this.sconces, this.flames, this.routeArrows, this.burningTiles, this.borders);
  }

  /** Glows over every burning tile, shrinking through its last second, and sends flames up from it. */
  private updateBurningGround(dt: number): void {
    const g = this.game.grid;
    const m = new THREE.Matrix4();
    const flames = this.effects.load <= EMBER_MAX_LOAD;
    let k = 0;
    for (const [i, left] of this.game.burningGround) {
      const size = Math.min(1, left);
      this.burningTiles.setMatrixAt(k++, m.makeScale(size, 1, size).setPosition(g.x(i), 0.03, g.y(i)));
      if (flames && Math.random() < dt * 2) this.effects.burst(g.x(i) + Math.random() - 0.5, 0.05, g.y(i) + Math.random() - 0.5, BURN_HEX, FLAME);
    }
    this.burningTiles.count = k;
    if (k === 0) return;
    this.burningTiles.instanceMatrix.needsUpdate = true;
    this.burningTiles.computeBoundingSphere();
    (this.burningTiles.material as THREE.MeshBasicMaterial).opacity = 0.4 + Math.sin(this.elapsed * 7) * 0.12;
  }

  private tileMeshes(): THREE.InstancedMesh[] {
    return [...this.wallMeshes(), this.floors, this.claimed, this.lava, this.water, this.crystalFloors, this.mud, this.abyss];
  }

  private wallMeshes(): THREE.InstancedMesh[] {
    return [this.walls, this.fortifiedWalls, this.bedrockWalls, this.graniteWalls, this.goldWalls, this.ironWalls, this.crystalWalls];
  }

  /** Lays one arrow per tile of the predicted raid route: on the floor where open, on the wall top where heroes must tunnel, and larger at choke points. */
  private updateRoute(): void {
    const route = this.game.raidRoute();
    const g = this.game.grid;
    if (route !== this.routeShown) {
      this.routeShown = route;
      const chokes = this.game.chokePoints();
      const m = new THREE.Matrix4();
      route.forEach((i, k) => {
        const next = route[Math.min(k + 1, route.length - 1)];
        const prev = route[Math.max(k - 1, 0)];
        const angle = Math.atan2(g.x(next) - g.x(prev), g.y(next) - g.y(prev)) + (hash(i) - 0.5) * ROUTE_SKEW;
        const h = g.isOpen(i) ? floorLevel(g.tiles[i] as Tile) + 0.02 : this.wallHeight(i) + 0.04;
        m.makeRotationY(angle).scale(chokes.has(i) ? CHOKE_ARROW_SCALE : NORMAL_ARROW_SCALE).setPosition(g.x(i), h, g.y(i));
        this.routeArrows.setMatrixAt(k, m);
      });
      this.routeArrows.count = route.length;
      this.routeArrows.instanceMatrix.needsUpdate = true;
      this.routeArrows.computeBoundingSphere();
    }
    const c = new THREE.Color();
    // Brighter as well as quicker in a wave.
    const peak = 0.55 + this.alert * 0.35;
    for (let k = 0; k < route.length; k++) {
      const wave = 0.5 + 0.5 * Math.sin(k * 0.8 - this.routePhase);
      this.routeArrows.setColorAt(k, c.setHex(ROUTE_HEX).multiplyScalar(0.45 + wave * peak));
    }
    if (this.routeArrows.instanceColor) this.routeArrows.instanceColor.needsUpdate = true;
  }

  private updateTiles(): void {
    const g = this.game.grid;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const counts = new Map<THREE.InstancedMesh, number>(this.tileMeshes().map((mesh) => [mesh, 0]));
    // Grown while placing, which is far cheaper than computeBoundingSphere going back over thousands of instance matrices.
    const bounds = new Map<THREE.InstancedMesh, THREE.Box3>(this.tileMeshes().map((mesh) => [mesh, new THREE.Box3()]));
    const at = new THREE.Vector3();
    if (this.tileSlot.length !== g.size) this.tileSlot = new Int32Array(g.size);
    this.tileMesh = new Array(g.size).fill(null);
    this.shaken.clear();
    const place = (mesh: THREE.InstancedMesh, i: number) => {
      const k = counts.get(mesh)!;
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, c);
      this.tileMesh[i] = mesh;
      this.tileSlot[i] = k;
      counts.set(mesh, k + 1);
      bounds.get(mesh)!.expandByPoint(at.setFromMatrixPosition(m));
    };
    const solid = (x: number, y: number) => (!g.inBounds(x, y) || !g.isOpen(g.idx(x, y)) ? 1 : 0);
    const lava = (x: number, y: number) => !g.inBounds(x, y) || g.tiles[g.idx(x, y)] === Tile.Lava;
    this.lavaShore.length = 0;
    this.dressForEra();
    let borders = 0;
    let sconces = 0;
    this.sconceSpots.length = 0;
    const sconce = new THREE.Matrix4();
    const road = new Set(this.game.raidRoute());
    const edge = new THREE.Matrix4();
    for (let i = 0; i < g.size; i++) {
      const t = g.tiles[i] as Tile;
      const x = g.x(i);
      const y = g.y(i);
      const jitter = hash(i);
      if (!g.isOpen(i)) {
        this.wallMatrix(i, m);
        c.copy(tileColor(TILE_COLORS[t])).multiplyScalar(0.85 + jitter * 0.3);
        if (solid(x - 1, y) + solid(x + 1, y) + solid(x, y - 1) + solid(x, y + 1) === 4) c.multiplyScalar(BURIED_SHADE);
        if (g.marked[i]) c.lerp(MARK_COLOR, 0.35);
        const ore =
          t === Tile.Gold ? this.goldWalls
          : t === Tile.Iron || t === Tile.IronLode ? this.ironWalls
          : t === Tile.Crystal || t === Tile.CrystalLode ? this.crystalWalls
          : t === Tile.Fortified ? this.fortifiedWalls
          : t === Tile.Bedrock ? this.bedrockWalls
          : t === Tile.Granite ? this.graniteWalls
          : this.walls;
        place(ore, i);
        for (const nb of g.neighbors4(i)) {
          if (g.tiles[nb] !== Tile.Floor || !this.game.isBuildable(nb) || this.game.buildingAt(nb) || hash(i * 4 + nb) >= SCONCE_CHANCE) continue;
          const dx = g.x(nb) - x;
          const dy = g.y(nb) - y;
          sconce.makeRotationY(Math.atan2(dx, dy)).scale(UNSQUEEZE).setPosition(x + dx * 0.5, SCONCE_HEIGHT, y + dy * 0.5);
          this.sconces.setMatrixAt(sconces, sconce);
          this.flames.setMatrixAt(sconces++, sconce);
          this.sconceSpots.push(new THREE.Vector3((x + dx * 0.5) * TILE_SIZE + dx * 0.16, SCONCE_HEIGHT + 0.12, (y + dy * 0.5) * TILE_SIZE + dy * 0.16));
          break;
        }
      } else {
        const yours = this.game.isBuildable(i);
        const flowing = t === Tile.Lava || t === Tile.Water || t === Tile.Chasm;
        // Lava, water and the depths stay unturned and evenly tinted, so their surfaces run on unbroken from tile to tile.
        m.makeRotationY(flowing ? 0 : Math.floor(jitter * 4) * (Math.PI / 2)).setPosition(x, floorLevel(t), y);
        // Crystal floor keeps its glow inside your domain, so you can see where a Prism Tower fits.
        c.copy(tileColor(road.has(i) && t === Tile.Floor ? ROAD_HEX : yours && t !== Tile.CrystalFloor ? TERRITORY_HEX : TILE_COLORS[t])).multiplyScalar(flowing ? 1 : 0.9 + jitter * 0.2);
        if (t === Tile.Lava) {
          if (!(lava(x - 1, y) && lava(x + 1, y) && lava(x, y - 1) && lava(x, y + 1))) this.lavaShore.push(i);
        } else {
          let walls = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) walls += solid(x + dx, y + dy);
          c.multiplyScalar(1 - Math.min(FLOOR_AO_MAX, walls * FLOOR_AO_STEP));
        }
        place(
          t === Tile.Lava ? this.lava
          : t === Tile.Water ? this.water
          : t === Tile.CrystalFloor ? this.crystalFloors
          : t === Tile.Mud ? this.mud
          : t === Tile.Chasm ? this.abyss
          : yours && t === Tile.Floor && !road.has(i) ? this.claimed
          : this.floors,
          i,
        );
        if (!yours) continue;
        for (const nb of g.neighbors4(i)) {
          if (!g.isOpen(nb) || this.game.isBuildable(nb) || borders >= g.size * 2) continue;
          edge.makeRotationY(g.x(nb) !== x ? Math.PI / 2 : 0).setPosition((x + g.x(nb)) / 2, 0.01, (y + g.y(nb)) / 2);
          this.borders.setMatrixAt(borders++, edge);
        }
      }
    }
    for (const [mesh, count] of counts) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      // Half a tile around each centre and every height a tile reaches, with room for a shaking wall.
      const box = bounds.get(mesh)!;
      box.min.set(box.min.x - 0.6, TILE_BOTTOM, box.min.z - 0.6);
      box.max.set(box.max.x + 0.6, TILE_TOP, box.max.z + 0.6);
      mesh.boundingSphere = box.isEmpty() ? new THREE.Sphere() : box.getBoundingSphere(mesh.boundingSphere ?? new THREE.Sphere());
    }
    this.borders.count = borders;
    this.borders.instanceMatrix.needsUpdate = true;
    this.borders.computeBoundingSphere();
    for (const mesh of [this.sconces, this.flames]) {
      mesh.count = sconces;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    this.sconceTimer = 0;
    this.landscape!.rebuild(this.game, (i) => this.wallHeight(i));
  }

  /** Lays your floor in the Core's era's stone and lights its torches in the era's colour, when the era changes. */
  private dressForEra(): void {
    const era = this.game.era();
    if (era === this.era) return;
    this.era = era;
    const floor = this.claimed.material as THREE.MeshStandardMaterial;
    floor.map = floor.bumpMap = this.textures.eraFloors[era - 1];
    floor.emissiveMap = this.textures.eraFloorGlows[era - 1];
    floor.emissive.setHex(!floor.emissiveMap ? 0x000000 : era === ABYSSAL_ERA ? 0x9a50ff : 0xff5a10);
    floor.emissiveIntensity = era === ABYSSAL_ERA ? 0.35 : 0.25;
    floor.needsUpdate = true;
    for (const light of this.sconceLights) light.color.setHex(this.sconceHex());
  }

  private sconceHex(): number {
    return this.era === ABYSSAL_ERA ? ABYSSAL_SCONCE_HEX : SCONCE_HEX;
  }

  /** Eases the alert in while a wave is under way and out once it is beaten, and pulses the red edge while shards are out of the Core. */
  private updateAlert(dt: number): void {
    const waves = this.game.waves;
    const active = !!waves && waves.cleared(this.game) < waves.sent;
    this.alert = Math.min(1, Math.max(0, this.alert + (active ? dt : -dt) / ALERT_FADE));
    this.routePhase += dt * (ROUTE_PULSE_CALM + (ROUTE_PULSE_ALERT - ROUTE_PULSE_CALM) * this.alert);
    const stolen = this.game.shardsAtLarge().count > 0;
    this.shardAlarm = Math.min(1, Math.max(0, this.shardAlarm + (stolen ? dt : -dt) / ALERT_FADE));
    this.grade.uniforms.vignetteBoost.value = this.shardAlarm * 0.22 * (0.5 + 0.5 * Math.sin(this.elapsed * 4)) ** 3;
  }

  /** Flickers the torch flames and moves the few real torch lights to the torches nearest the view centre. */
  private updateSconces(dt: number): void {
    const flicker = 0.85 + Math.sin(this.elapsed * 11) * 0.1 + Math.sin(this.elapsed * 17.3) * 0.08;
    (this.flames.material as THREE.MeshBasicMaterial).color.setHex(this.sconceHex()).multiplyScalar(2.6 * flicker);
    this.sconceTimer -= dt;
    if (this.sconceTimer <= 0) {
      this.sconceTimer = SCONCE_LIGHT_EVERY;
      const nearest = [...this.sconceSpots].sort((a, b) => a.distanceToSquared(this.target) - b.distanceToSquared(this.target));
      this.sconceLights.forEach((light, k) => {
        light.visible = k < nearest.length;
        if (light.visible) light.position.copy(nearest[k]);
      });
    }
    for (const light of this.sconceLights) light.intensity = 3.2 * flicker;
  }

  /** Changes whenever the tiles change or a glowing building appears, moves, lights up or goes out. */
  private lightPoolsKey(): number {
    let h = this.game.grid.version * 977 + this.game.powerVersion * 7 + this.era;
    for (const b of this.game.buildings) {
      if (glows(b)) h = (Math.imul(h, 31) + b.id * 7 + b.x * 131 + b.y) | 0;
    }
    return h;
  }

  private updateLightPools(): void {
    const a = this.atmosphere!;
    const g = this.game.grid;
    a.beginPools();
    for (const b of this.game.buildings) {
      if (!glows(b)) continue;
      const [color, size, intensity] = LIGHT_POOLS[b.kind]!;
      const c = this.game.center(b);
      a.addPool(c.x, c.y, size, color, intensity, b.kind === 'portal' ? 0 : FIRE_FLICKER);
    }
    for (const i of this.lavaShore) a.addPool(g.x(i), g.y(i), LAVA_POOL[1], LAVA_POOL[0], LAVA_POOL[2], LAVA_FLICKER);
    const sconceColor = this.era === ABYSSAL_ERA ? ABYSSAL_SCONCE_POOL : SCONCE_POOL[0];
    for (const p of this.sconceSpots) a.addPool(p.x / TILE_SIZE, p.z / TILE_SIZE, SCONCE_POOL[1], sconceColor, SCONCE_POOL[2], SCONCE_FLICKER);
    a.endPools();
    const portal = this.game.portal;
    const c = portal ? this.game.center(portal) : { x: 0, y: 0 };
    a.showSwirl(c.x, PORTAL_OPENING.y, c.y + PORTAL_OPENING.z / TILE_SIZE, PORTAL_OPENING.width / TILE_SIZE, PORTAL_OPENING.height * 0.9, !!portal && !portal.dead);
  }

  /** Now and then lights an ember over a lava tile near the view centre. */
  private spawnEmbers(dt: number): void {
    this.emberTimer -= dt;
    if (this.emberTimer > 0) return;
    this.emberTimer = EMBER_INTERVAL;
    if (this.effects.load > EMBER_MAX_LOAD) return;
    const g = this.game.grid;
    const r = EMBER_RADIUS * this.zoom;
    for (let k = 0; k < EMBER_TRIES; k++) {
      const x = Math.round(this.target.x / TILE_SIZE + (Math.random() * 2 - 1) * r);
      const y = Math.round(this.target.z / TILE_SIZE + (Math.random() * 2 - 1) * r);
      if (!g.inBounds(x, y) || g.tiles[g.idx(x, y)] !== Tile.Lava) continue;
      this.effects.burst(x + Math.random() - 0.5, 0, y + Math.random() - 0.5, LAVA_EMBER_HEX, LAVA_EMBER);
    }
  }

  private wallHeight(i: number): number {
    return WALL_HEIGHT + (this.game.grid.tiles[i] === Tile.Bedrock ? 0.3 : 0) + hash(i) * 0.15;
  }

  private wallMatrix(i: number, m: THREE.Matrix4): void {
    const h = this.wallHeight(i);
    m.makeRotationY(Math.floor(hash(i) * 4) * (Math.PI / 2))
      .scale(new THREE.Vector3(1, h, 1))
      .setPosition(this.game.grid.x(i), h / 2, this.game.grid.y(i));
  }

  /** Jitters and cracks walls that are about to break (strength 0..1) and puts back the ones that no longer are. */
  private shakeWalls(tiles: Map<number, number>): void {
    const m = new THREE.Matrix4();
    const touched = new Set<THREE.InstancedMesh>();
    const landscape = this.landscape!;
    landscape.beginCracks();
    for (const i of new Set([...this.shaken, ...tiles.keys()])) {
      const mesh = this.tileMesh[i];
      if (!mesh || mesh === this.floors || mesh === this.claimed) continue;
      this.wallMatrix(i, m);
      const s = tiles.get(i) ?? 0;
      m.elements[12] += (Math.random() - 0.5) * 0.08 * s;
      m.elements[14] += (Math.random() - 0.5) * 0.08 * s;
      mesh.setMatrixAt(this.tileSlot[i], m);
      touched.add(mesh);
      // Diglings only dig marked rock, so an unmarked wall breaking is heroes tunnelling.
      if (s > 0) landscape.addCrack(m, s, !this.game.grid.marked[i]);
    }
    landscape.endCracks();
    for (const mesh of touched) mesh.instanceMatrix.needsUpdate = true;
    this.shaken = new Set(tiles.keys());
  }

  /** Shows something that just happened in the simulation. */
  effect(e: GameEffect): void {
    const g = this.game.grid;
    switch (e.type) {
      case 'broke': {
        const x = g.x(e.tile);
        const y = g.y(e.tile);
        this.effects.burst(x, 0.7, y, CHIP_COLORS[e.was] ?? 0x5a4a40, { count: 22, speed: 2.4, up: 3.5, size: 0.12, life: 0.9, gravity: 9 });
        this.effects.burst(x, 0.3, y, DUST_COLOR, { count: 12, speed: 1.2, up: 0.6, size: 0.22, life: 0.8, gravity: 0 });
        return;
      }
      case 'walled': {
        const x = g.x(e.tile);
        const y = g.y(e.tile);
        this.effects.burst(x, 0.4, y, e.fortified ? TILE_COLORS[Tile.Fortified] : DUST_COLOR, { count: 16, speed: 1.4, up: 1.2, size: 0.2, life: 0.8, gravity: 1 });
        return;
      }
      case 'deliver':
        this.effects.floatText(`+${Math.round(e.amount)}`, `#${CARGO_COLORS[e.resource].toString(16).padStart(6, '0')}`, e.x, 1.1, e.y);
        return;
      case 'harvest':
        this.effects.burst(e.x, 0.4, e.y, CARGO_COLORS.fungus, { count: 10, speed: 0.8, up: 2.5, size: 0.08, life: 0.8, gravity: 5 });
        return;
      case 'pickup':
        this.effects.burst(e.x, 0.4, e.y, 0xc080ff, { count: 16, speed: 1.2, up: 2.5, size: 0.06, life: 0.6, gravity: 0 });
        return;
      case 'drop':
        this.effects.burst(e.x, 0.05, e.y, DUST_COLOR, { count: 14, speed: 1.8, up: 0.3, size: 0.18, life: 0.6, gravity: 0 });
        return;
      case 'breach':
        this.effects.burst(e.x, 0.6, e.y, 0xff6a20, { count: 28, speed: 2.4, up: 2.5, size: 0.12, life: 0.9, gravity: 1.5 });
        return;
      case 'surfaced':
        this.effects.burst(e.x, 0.1, e.y, DUST_COLOR, { count: 24, speed: 2, up: 2.6, size: 0.16, life: 0.8, gravity: 7 });
        return;
      case 'strike': {
        const view = this.unitViews.get(e.unit);
        if (view) view.strike = { at: this.elapsed, ranged: e.ranged, x: e.x, y: e.y };
        return;
      }
      case 'hit': {
        const view = this.unitViews.get(e.target) ?? this.buildingViews.get(e.target);
        if (view) this.flash(view.model.root);
        if (this.hitBursts++ >= HIT_BURSTS_PER_FRAME) return;
        const color = e.combo ? COMBO_COLOR : DAMAGE_COLORS[e.damage];
        this.effects.burst(e.x, 0.5, e.y, color, { count: e.combo ? 10 : 6, speed: 1.8, up: 1.2, size: 0.05, life: 0.25, gravity: 4, glow: true });
        this.effects.floatText(`${Math.round(e.amount)}`, `#${color.toString(16)}`, e.x, 1.1, e.y);
        if (e.combo && !this.comboShown.has(e.target)) {
          this.comboShown.add(e.target);
          this.effects.floatText(t().combo, COMBO_TEXT, e.x, 1.7, e.y);
        }
        if (e.resisted) this.effects.floatText(t().resisted, RESISTED_TEXT, e.x, 1.5, e.y);
        return;
      }
      case 'breath': {
        const [color, core] = e.element === 'poison' ? ROT_BREATH : FIRE_BREATH;
        this.effects.breath(e.x, e.y, e.aim, e.cone, e.range, color, core);
        return;
      }
      case 'pulse':
        this.effects.pulse(e.x, e.y, e.radius, e.strong);
        return;
      case 'awakening':
        this.effects.awaken(e.x, e.y, AWAKENING_COLOR);
        this.effects.floatText(t().buildings[e.tower].awakening?.name ?? '', `#${AWAKENING_COLOR.toString(16)}`, e.x, 2, e.y);
        return;
      case 'immune': {
        if (this.elapsed - (this.immuneShown.get(e.target) ?? -Infinity) < IMMUNE_TEXT_EVERY) return;
        this.immuneShown.set(e.target, this.elapsed);
        this.effects.floatText(t().immune, IMMUNE_TEXT, e.x, 1.7, e.y);
        return;
      }
      case 'death': {
        this.immuneShown.delete(e.id);
        const view = this.unitViews.get(e.id) ?? this.buildingViews.get(e.id);
        if (view) {
          this.unflash(view.model.root);
          this.dying.add(e.id);
        }
        if (e.kind in BUILDINGS) {
          this.effects.burst(e.x, 0.3, e.y, DUST_COLOR, { count: 30, speed: 2, up: 1, size: 0.3, life: 1, gravity: 1 });
          this.effects.burst(e.x, 0.6, e.y, CHIP_COLORS[Tile.Rock]!, { count: 16, speed: 2.4, up: 3, size: 0.12, life: 0.8, gravity: 9 });
        } else {
          this.effects.burst(e.x, 0.5, e.y, this.unitViews.get(e.id)?.color ?? DUST_COLOR, { count: 18, speed: 2, up: 2.2, size: 0.1, life: 0.6, gravity: 6 });
        }
        if (e.souls > 0) {
          this.effects.floatText(`+${e.souls}`, SOULS_TEXT, e.x, 1.3, e.y);
          const core = this.game.center(this.game.heart);
          this.vfx.souls(e.x, e.y, core.x, core.y, e.souls);
        }
        return;
      }
      case 'built':
      case 'upgraded':
        this.pops.set(e.building, this.elapsed);
        this.effects.burst(e.x, 0.2, e.y, DUST_COLOR, { count: 20, speed: 1.8, up: 0.8, size: 0.24, life: 0.8, gravity: 0.5 });
        this.vfx.built(e.x, e.y, this.game.building(e.building)?.size ?? 2);
        return;
      case 'waveCleared': {
        const core = this.game.center(this.game.heart);
        this.vfx.waveCleared(core.x, core.y);
        if (e.perfect) {
          this.effects.floatText(t().perfect(e.perfect.streak), BUFF_TEXT, core.x, 3, core.y);
          this.effects.burst(core.x, 1.5, core.y, BUFF_COLOR, { count: 40 + 10 * Math.min(e.perfect.streak, CONFIG.perfectStreakMax), speed: 2.5, up: 5, size: 0.12, life: 1.2, gravity: 3, glow: true });
        }
        return;
      }
      case 'relicDropped':
        this.flare.position.set(e.x * TILE_SIZE, 1.6, e.y * TILE_SIZE);
        this.flare.intensity = 30;
        this.effects.burst(e.x, 0.3, e.y, RELIC_GLOW, { count: 50, speed: 0.6, up: 7, size: 0.12, life: 1.4, gravity: 0.5, glow: true });
        this.effects.floatText(t().relicFloat, '#d8a0ff', e.x, 2.4, e.y);
        return;
      case 'command':
        this.effects.floatText(t().commands[e.command].name, COMBO_TEXT, e.x, 2.6, e.y);
        this.effects.burst(e.x, 1.2, e.y, COMBO_COLOR, { count: 30, speed: 1.5, up: 3, size: 0.1, life: 0.8, gravity: 2, glow: true });
        if (e.radius) {
          this.effects.ripple(e.at.x, e.at.y, e.radius, COMBO_COLOR, 0.8);
          this.effects.burst(e.at.x, 0.4, e.at.y, COMBO_COLOR, { count: 40, speed: 1.2 * e.radius, up: 1.5, size: 0.1, life: 0.7, gravity: 3, glow: true });
        }
        return;
      case 'jamBroken':
        this.effects.ripple(e.x, e.y, e.radius, 0xffd070, 0.8);
        this.effects.burst(e.x, 0.8, e.y, 0xffd070, { count: 40, speed: 2.5, up: 2, size: 0.08, life: 0.7, gravity: 3, glow: true });
        this.effects.floatText(t().towersFreed, '#ffd070', e.x, 2, e.y);
        return;
      case 'waveStart': {
        const portal = this.game.portal;
        if (!portal) return;
        const c = this.game.center(portal);
        this.flare.position.set(c.x * TILE_SIZE, 1.6, c.y * TILE_SIZE);
        this.flare.intensity = 40;
        this.effects.burst(c.x, 0.6, c.y, 0xffb070, { count: 36, speed: 2.2, up: 2.5, size: 0.1, life: 0.9, gravity: 1 });
        return;
      }
      case 'coreHit':
        this.trauma = Math.min(1, this.trauma + 0.3 + e.amount / 20);
        this.vignette.classList.remove('hit');
        void this.vignette.offsetWidth;
        this.vignette.classList.add('hit');
        return;
      case 'shardEscaped': {
        const c = this.game.center(this.game.heart);
        this.effects.floatText(`-${Math.round(e.amount)}`, '#ff5030', c.x, 1.8, c.y);
        return;
      }
      case 'spell':
        this.vfx.spell(e.spell, e.x, e.y, this.game.spellStat(e.spell, 'radius'), this.game.spellLevel[e.spell]);
        if (e.spell === 'bolt') {
          this.effects.burst(e.x, 0.6, e.y, 0xff5a20, { count: 30, speed: 3, up: 2, size: 0.1, life: 0.7, gravity: 4, glow: true });
        } else if (e.spell === 'cavein') {
          this.effects.burst(e.x, 2.6, e.y, DUST_COLOR, { count: 40, speed: 1.6, up: -2, size: 0.25, life: 1, gravity: 6 });
        } else if (e.spell === 'unveil') {
          this.effects.ripple(e.x, e.y, this.game.spellStat('unveil', 'radius'), UNVEIL_COLOR, 1.2);
          this.effects.burst(e.x, 0.3, e.y, UNVEIL_COLOR, { count: 24, speed: 0.5, up: 3, size: 0.08, life: 1, gravity: 0, glow: true });
        } else if (e.spell === 'deluge') {
          this.effects.ripple(e.x, e.y, this.game.spellStat('deluge', 'radius'), WET_HEX, 0.9);
          this.effects.burst(e.x, 2.6, e.y, 0x80b8ff, { count: 70, speed: 1.2 * this.game.spellStat('deluge', 'radius'), up: -6, size: 0.06, life: 0.6, gravity: 8, glow: true });
        } else if (e.spell === 'upheaval') {
          this.effects.ripple(e.x, e.y, this.game.spellStat('upheaval', 'radius'), DUST_COLOR, 0.7);
          this.effects.burst(e.x, 0.2, e.y, DUST_COLOR, { count: 48, speed: 2 * this.game.spellStat('upheaval', 'radius'), up: 3, size: 0.2, life: 0.8, gravity: 8 });
        } else if (e.spell === 'heartfire') {
          const r = this.game.spellStat('heartfire', 'radius');
          this.trauma = Math.min(1, this.trauma + 0.8);
          this.flare.position.set(e.x * TILE_SIZE, 1.6, e.y * TILE_SIZE);
          this.flare.intensity = 80;
          this.effects.ripple(e.x, e.y, r, HEARTFIRE_COLOR, 0.8);
          this.effects.ripple(e.x, e.y, r, 0xffd060, 1.4);
          this.effects.burst(e.x, 0.3, e.y, HEARTFIRE_COLOR, { count: 120, speed: 1.6 * r, up: 0.5, size: 0.16, life: 0.7, gravity: 0, glow: true });
          this.effects.burst(e.x, 1, e.y, 0xffd060, { count: 60, speed: 1.5, up: 9, size: 0.14, life: 1.2, gravity: 6, glow: true });
        } else if (e.spell === 'surge') {
          this.effects.burst(e.x, 0.5, e.y, SURGE_COLOR, { count: 36, speed: 1.2, up: 3, size: 0.1, life: 0.8, gravity: 1, glow: true });
        } else if (e.spell === 'reclaim') {
          this.effects.ripple(e.x, e.y, this.game.spellStat('reclaim', 'radius'), RECLAIM_COLOR, 0.8);
          this.effects.burst(e.x, 0.3, e.y, RECLAIM_COLOR, { count: 32, speed: 1.5, up: 2, size: 0.1, life: 0.7, gravity: 2, glow: true });
          if (this.game.spellLevel.reclaim >= 3) {
            const core = this.game.center(this.game.heart);
            this.effects.ripple(core.x, core.y, 3, 0x80ff90, 1);
          }
        } else {
          this.effects.burst(e.x, 0.15, e.y, SNARE_COLOR, { count: 48, speed: 2 * this.game.spellStat('snare', 'radius'), up: 0.2, size: 0.12, life: 0.6, gravity: 0, glow: true });
          this.effects.burst(e.x, 0.1, e.y, 0xc080ff, { count: 16, speed: 0.4, up: 2.5, size: 0.08, life: 0.8, gravity: 0, glow: true });
        }
        return;
      case 'ability':
        if (e.ability === 'shieldWall') {
          this.effects.burst(e.x, 0.6, e.y, 0x9fd0ff, { count: 40, speed: 2 * CHAMPIONS.aldric.shieldWall!.radius, up: 0.4, size: 0.1, life: 0.5, gravity: 0 });
        } else if (e.ability === 'mendingLight') {
          this.effects.burst(e.x, 0.15, e.y, 0x90ff90, { count: 60, speed: 2 * CHAMPIONS.elune.healRadius!, up: 0.2, size: 0.12, life: 0.5, gravity: 0 });
        } else {
          this.effects.burst(e.x, 0.5, e.y, DUST_COLOR, { count: 36, speed: 1, up: 1, size: 0.35, life: 1.2, gravity: 0 });
        }
        return;
      case 'buffBroken':
        this.trauma = Math.min(1, this.trauma + 0.4);
        this.effects.burst(e.x, 1, e.y, BUFF_COLOR, { count: 70, speed: 5, up: 3, size: 0.14, life: 1, gravity: 5 });
        this.effects.floatText(t().buffBroken, BUFF_TEXT, e.x, 2, e.y);
        for (const h of this.game.heroes()) if (hasStatus(h, 'shaken')) this.effects.burst(h.x, 1.2, h.y, BUFF_COLOR, { count: 8, speed: 1.2, up: 1.5, size: 0.08, life: 0.6, gravity: 4 });
        return;
      case 'swallow':
        this.effects.burst(e.x, 0.3, e.y, MUD_HEX, { count: 24, speed: 2, up: 2.5, size: 0.14, life: 0.7, gravity: 8 });
        return;
      case 'gulp':
        this.effects.burst(e.x, 1.4, e.y, BELCH_HEX, { count: 14, speed: 0.6, up: 1.4, size: 0.3, life: 1.1, gravity: 0 });
        return;
      case 'spit':
        this.effects.burst(e.x, 0.5, e.y, ACID_HEX, { count: 22, speed: 2.4, up: 1.8, size: 0.1, life: 0.6, gravity: 6 });
        return;
    }
  }

  private flash(root: THREE.Object3D): void {
    const active = this.flashes.get(root);
    if (active) {
      active.until = this.elapsed + FLASH_SECONDS;
      return;
    }
    const parts: [THREE.Mesh, THREE.Mesh['material']][] = [];
    root.userData.flashing = true;
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.effect) return;
      parts.push([o, o.material]);
      o.material = FLASH_MATERIAL;
    });
    this.flashes.set(root, { until: this.elapsed + FLASH_SECONDS, parts });
  }

  private unflash(root: THREE.Object3D): void {
    for (const [mesh, material] of this.flashes.get(root)?.parts ?? []) mesh.material = material;
    root.userData.flashing = false;
    this.flashes.delete(root);
  }

  private updateFlashes(): void {
    for (const [root, f] of this.flashes) if (this.elapsed >= f.until) this.unflash(root);
  }

  /** A view leaving the map sinks and shrinks if its unit or building died, and simply goes otherwise. */
  private retire(id: number, group: THREE.Group, keep: THREE.Object3D, parent: THREE.Group): void {
    if (!this.dying.delete(id)) {
      parent.remove(group);
      return;
    }
    for (const child of group.children) child.visible = child === keep;
    group.userData = {};
    this.fading.push({ group, parent, y: group.position.y, age: 0 });
  }

  private updateFading(dt: number): void {
    for (let k = this.fading.length - 1; k >= 0; k--) {
      const f = this.fading[k];
      f.age += dt;
      const p = Math.min(1, f.age / DEATH_SECONDS);
      f.group.scale.copy(UNSQUEEZE).multiplyScalar(1 - 0.8 * p);
      f.group.position.y = f.y - 0.4 * p;
      if (p < 1) continue;
      f.parent.remove(f.group);
      this.fading.splice(k, 1);
    }
  }

  private updateSelectedBuilding(b: Building | null): void {
    const show = !!b && !b.dead;
    this.outline.visible = show;
    this.rally.group.visible = show && b!.rally >= 0;
    if (!show) return;
    const h = (this.buildingViews.get(b!.id)?.model.height ?? 1) + 0.1;
    const c = this.game.center(b!);
    this.outline.scale.set(b!.size + 0.1, h, b!.size + 0.1);
    this.outline.position.set(c.x, h / 2, c.y);
    if (b!.rally < 0) return;
    this.rally.group.position.set(this.game.grid.x(b!.rally), 0, this.game.grid.y(b!.rally));
    animateRally(this.rally, this.elapsed);
  }

  private updateBuildings(dt: number): void {
    const seen = new Set<number>();
    const era = this.game.era();
    if (era > this.shownEra && this.shownEra >= 0) {
      const core = this.game.center(this.game.heart);
      this.vfx.era(core.x, core.y);
    }
    this.shownEra = era;
    const flicker = Math.sin(this.elapsed * 23) * Math.sin(this.elapsed * 3.1) > 0.9;
    setUnpoweredGlow(flicker ? 0.7 : 0.12);
    const waves = this.game.waves;
    setPortalWave(waves?.sent ?? 0, waves ? Math.max(0, 1 - (waves.nextAt - this.game.time) / PORTAL_CHARGE) : 0, !waves || waves.sent === 0 || waves.resting(this.game));
    for (const b of this.game.buildings) {
      seen.add(b.id);
      let view = this.buildingViews.get(b.id);
      const stage = b.ruined ? -1 : buildingStage(b.kind, b.level, b.branch, era);
      if (view && view.stage !== stage) {
        this.buildingGroup.remove(view.group);
        view = undefined;
      }
      if (!view) {
        const model = b.ruined ? buildRubbleModel(b.size) : buildBuildingModel(b.kind, stage);
        const group = new THREE.Group();
        group.userData.buildingId = b.id;
        group.scale.copy(UNSQUEEZE);
        const bar = createBar(b.size * TILE_SIZE * 0.6, b.faction === 'hero', model.height + 0.35);
        group.add(model.root, bar.group);
        view = { group, model, bar, stage, dark: false };
        this.buildingViews.set(b.id, view);
        this.buildingGroup.add(group);
      }
      const c = this.game.center(b);
      view.group.position.set(c.x, 0, c.y);
      const popAt = this.pops.get(b.id);
      const pop = popAt === undefined ? 1 : Math.min(1, (this.elapsed - popAt) / POP_SECONDS);
      if (pop >= 1) this.pops.delete(b.id);
      view.group.scale.copy(UNSQUEEZE).multiplyScalar(1 + 0.12 * Math.sin(Math.PI * pop));
      const done = b.built ? 1 : b.ruined ? b.hp / b.maxHp : Math.min(1, b.progress / BUILDINGS[b.kind].buildTime);
      view.model.root.scale.y = b.built || b.ruined ? 1 : 0.15 + 0.85 * done;
      if (!b.ruined) view.model.update?.(this.elapsed, b, this.game.towerRank(b));
      const dark = b.built && !this.game.isPowered(b);
      if (dark || view.dark) view.model.root.traverse(dark ? dimPart : litPart);
      view.dark = dark;
      if (dark && Math.random() < dt * 0.7) this.effects.burst(c.x, view.model.height * 0.8, c.y, 0xffe080, SPARK);
      if (b.surge && Math.random() < dt * 14) this.effects.burst(c.x + (Math.random() - 0.5) * b.size * 0.6, view.model.height * 0.6, c.y + (Math.random() - 0.5) * b.size * 0.6, SURGE_COLOR, SURGE_EMBER);
      if (b.surge) this.vfx.surge(c.x, c.y, b.size);
      if (b.relic && !view.gem) {
        view.gem = new THREE.Mesh(...relicLook(b.relic));
        view.gem.scale.setScalar(0.7);
        view.group.add(view.gem);
      }
      if (view.gem) {
        view.gem.visible = b.built;
        view.gem.position.set(0, view.model.height + 0.1 + Math.sin(this.elapsed * 3 + b.id) * 0.05, 0);
        view.gem.rotation.y = this.elapsed * 1.5;
      }
      const banner = b.built && BUILDINGS[b.kind].attack ? bannerState(this.game, b) : null;
      const rank = banner?.rank ?? 0;
      if (rank > (this.ranks.get(b.id) ?? rank)) this.vfx.rankUp(c.x, c.y, view.model.height);
      this.ranks.set(b.id, rank);
      if (banner?.rank && !view.banner) {
        view.banner = new THREE.Sprite();
        view.banner.center.set(0.5, 0);
        view.banner.scale.set((BANNER_HEIGHT * BANNER_CANVAS[0]) / BANNER_CANVAS[1], BANNER_HEIGHT, 1);
        const corner = (b.size * TILE_SIZE) / 2 - 0.06;
        view.banner.position.set(corner, 0, corner);
        view.banner.raycast = () => {};
        view.group.add(view.banner);
      }
      if (view.banner) {
        view.banner.visible = !!banner?.rank;
        // Quarter steps keep the number of banner textures small.
        if (banner?.rank) view.banner.material = this.effects.bannerMaterial({ ...banner, fill: Math.floor(banner.fill * 4) / 4 });
      }
      updateBar(view.bar, b.built ? b.hp / b.maxHp : done, view.group, this.camera, this.elapsed, b.built || !!b.ruined);
    }
    for (const [id, view] of this.buildingViews) {
      if (seen.has(id)) continue;
      this.retire(id, view.group, view.model.root, this.buildingGroup);
      this.ranks.delete(id);
      this.buildingViews.delete(id);
    }
    this.updatePowerLines();
  }

  /** Power lines: bright while whole, reddening as heroes hack at them, dark and thin once cut. */
  private updatePowerLines(): void {
    const links = this.game.links;
    while (this.powerMeshes.length < links.length) {
      const mesh = new THREE.Mesh(POWER_GEOMETRY, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      this.powerMeshes.push(mesh);
      this.board.add(mesh);
    }
    links.forEach((l, k) => {
      const mesh = this.powerMeshes[k];
      const ends = this.game.linkEnds(l);
      mesh.visible = !!ends;
      if (!ends) return;
      placeBeam(mesh, ends[0], ends[1], POWER_HEIGHT);
      const material = mesh.material as THREE.MeshBasicMaterial;
      const health = l.hp / l.maxHp;
      if (health <= 0) {
        material.color.setHex(0x601010);
        material.opacity = 0.6;
        mesh.scale.x = mesh.scale.z = 0.5;
      } else {
        material.color.setHex(0xff3020).lerp(POWER_COLOR, health);
        material.opacity = 0.6 + Math.sin(this.elapsed * 4 + k) * 0.2;
      }
    });
    for (let k = links.length; k < this.powerMeshes.length; k++) this.powerMeshes[k].visible = false;
  }

  private updateCursor(hover: Pick): void {
    const g = this.game.grid;
    this.cursor.visible = hover.tile >= 0 && !hover.unit && !hover.building;
    if (hover.tile >= 0) {
      const solid = !g.isOpen(hover.tile);
      const h = solid ? WALL_HEIGHT + 0.2 : 0.05;
      this.cursor.scale.set(1, h, 1);
      this.cursor.position.set(g.x(hover.tile), h / 2, g.y(hover.tile));
    }
    if (hover.point) this.torch.position.set(hover.point.x, 2.6, hover.point.z);
  }

  private createDust(): THREE.Points {
    const positions = new Float32Array(DUST_COUNT * 3);
    for (let k = 0; k < DUST_COUNT; k++) {
      positions[k * 3] = (Math.random() * 2 - 1) * DUST_RANGE;
      positions[k * 3 + 1] = 0.2 + Math.random() * 2.6;
      positions[k * 3 + 2] = (Math.random() * 2 - 1) * DUST_RANGE;
      this.dustDrift[k * 3] = (Math.random() - 0.5) * 0.15;
      this.dustDrift[k * 3 + 1] = Math.random() * Math.PI * 2;
      this.dustDrift[k * 3 + 2] = (Math.random() - 0.5) * 0.15;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ color: 0xffc890, size: 0.05, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
  }

  private updateDust(dt: number): void {
    const pos = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    const wrap = (v: number, center: number) => (v - center > DUST_RANGE ? v - 2 * DUST_RANGE : v - center < -DUST_RANGE ? v + 2 * DUST_RANGE : v);
    for (let k = 0; k < DUST_COUNT; k++) {
      a[k * 3] = wrap(a[k * 3] + this.dustDrift[k * 3] * dt, this.target.x);
      a[k * 3 + 1] += Math.sin(this.elapsed * 0.6 + this.dustDrift[k * 3 + 1]) * 0.08 * dt;
      a[k * 3 + 2] = wrap(a[k * 3 + 2] + this.dustDrift[k * 3 + 2] * dt, this.target.z);
    }
    pos.needsUpdate = true;
  }

  /** Dropped Core shards and relics: glowing, bobbing gems on the floor, each drawn as `look` gives it. */
  private updateGems<T extends { id: number; x: number; y: number }>(items: readonly T[], meshes: Map<number, THREE.Mesh>, look: (item: T) => [THREE.BufferGeometry, THREE.Material]): void {
    const live = new Set<number>();
    for (const s of items) {
      live.add(s.id);
      let mesh = meshes.get(s.id);
      if (!mesh) {
        mesh = new THREE.Mesh(...look(s));
        mesh.scale.copy(UNSQUEEZE);
        meshes.set(s.id, mesh);
        this.unitGroup.add(mesh);
      }
      mesh.position.set(s.x, 0.45 + Math.sin(this.elapsed * 3 + s.id) * 0.08, s.y);
      mesh.rotation.y = this.elapsed * 1.5;
    }
    for (const [id, mesh] of meshes) {
      if (live.has(id)) continue;
      this.unitGroup.remove(mesh);
      meshes.delete(id);
    }
  }

  private updateUnits(dt: number, selection: ReadonlySet<number>, hover: Pick): void {
    const seen = new Set<number>();
    const shaking = new Map<number, number>();
    this.effects.beginRings();
    animateStatusMaterials(this.elapsed);
    for (const u of this.game.units) {
      if (u.dead) continue;
      seen.add(u.id);
      let view = this.unitViews.get(u.id);
      if (!view) {
        view = this.createView(u);
        this.unitViews.set(u.id, view);
        this.unitGroup.add(view.group);
      }
      const dx = u.x - view.lastX;
      const dy = u.y - view.lastY;
      const moving = dx * dx + dy * dy > 1e-6;
      if (moving) view.group.rotation.y = Math.atan2(dx, dy);
      view.lastX = u.x;
      view.lastY = u.y;
      const ox = (((u.id * 37) % 7) - 3) * 0.1;
      const oz = (((u.id * 53) % 7) - 3) * 0.1;
      // A hero's own stride lifts it; the hop is for the keeper's shuffling creatures.
      const bob = moving && u.faction !== 'hero' ? Math.abs(Math.sin(this.elapsed * 12 + u.id)) * 0.08 : 0;
      let reach = 0;
      let lean = 0;
      const strike = view.strike;
      if (strike && this.elapsed - strike.at < STRIKE_DURATION) {
        if (strike.x !== u.x || strike.y !== u.y) view.group.rotation.y = Math.atan2(strike.x - u.x, strike.y - u.y);
        const swing = Math.sin(((this.elapsed - strike.at) / STRIKE_DURATION) * Math.PI);
        reach = swing * (strike.ranged ? -0.2 : 0.6);
        lean = swing * (strike.ranged ? -0.2 : 0.4);
      }
      const facing = view.group.rotation.y;
      view.group.position.set(u.x + ox + Math.sin(facing) * reach, bob, u.y + oz + Math.cos(facing) * reach);
      view.body.rotation.x = lean;
      view.group.visible = !this.game.isSheltered(u) && !u.burrowed;
      if (u.burrowed && Math.random() < dt * 14) this.effects.burst(u.x, 0.05, u.y, DUST_COLOR, { count: 3, speed: 0.8, up: 1.2, size: 0.12, life: 0.6, gravity: 4 });
      view.idleTime = (u.activity === 'idle' || u.activity === 'guard') && !moving ? view.idleTime + dt : 0;
      if (u.kind === 'digling') this.animateDigling(u, view, dt, moving, shaking);
      // A hero tunnelling through rock or widening a jam swings at it.
      else view.model.animate?.(this.elapsed, this.pose(u, view, moving, u.faction === 'hero' && (u.digProgress > 0 || (u.jam?.tile ?? -1) >= 0)));

      const carried = RESOURCES.reduce<Resource | null>((best, r) => (u.cargo[r] > 0 && (!best || u.cargo[r] > u.cargo[best]) ? r : best), null);
      view.cargo.visible = carried !== null || !!u.shard || !!u.relic;
      view.cargo.geometry = u.relic && !u.shard ? relicLook(u.relic)[0] : CARGO_GEOMETRY;
      if (u.shard) view.cargo.material = SHARD_MATERIAL;
      else if (u.relic) view.cargo.material = relicLook(u.relic)[1];
      else if (carried) view.cargo.material = CARGO_MATERIALS[carried];
      view.regalia?.animate(this.elapsed, view.group.rotation.y);
      view.ring.visible = selection.has(u.id);
      view.ring.position.y = 0.03 - view.group.position.y;
      const parts = view.parts;
      const floor = view.group.position.y;
      parts.chains.visible = u.rootTimer > 0;
      parts.chains.position.y = 0.02 - floor;
      animateModifierParts(view.marks, this.elapsed + u.id, floor);
      parts.frost.visible = u.slowTimer > 0;
      parts.frost.position.y = 0.01 - floor;
      if (u.slowTimer > 0 && view.group.visible && Math.random() < dt * 5) this.effects.burst(u.x, view.model.height * 0.9, u.y, SLOW_HEX, DRIP);
      const burning = hasStatus(u, 'fire');
      parts.flames.visible = burning;
      if (burning && view.group.visible && Math.random() < dt * 12) this.effects.burst(u.x, view.model.height * 0.6, u.y, BURN_HEX, FLAME);
      if (hasStatus(u, 'wet') && view.group.visible && Math.random() < dt * 8) this.effects.burst(u.x, view.model.height * 0.5, u.y, WET_HEX, WET_DROP);
      if (hasStatus(u, 'poison') && view.group.visible && Math.random() < dt * 4 * u.statuses.poison!.stacks) this.effects.burst(u.x, view.model.height * 0.4, u.y, POISON_HEX, BUBBLE);
      parts.stars.visible = hasStatus(u, 'stun');
      parts.reticle.visible = hasStatus(u, 'mark');
      parts.reticle.position.y = 0.02 - floor;
      animateStatusParts(parts, this.elapsed, u.id);
      view.crowd.visible = isCrowded(this.game, u);
      view.crowd.position.y = 0.045 - view.group.position.y;
      const jamTile = u.jam?.tile ?? -1;
      if (jamTile >= 0 && view.group.visible && Math.random() < dt * 6) {
        const grid = this.game.grid;
        const at = { x: (u.x + grid.x(jamTile)) / 2, y: (u.y + grid.y(jamTile)) / 2 };
        this.effects.burst(at.x, 0.45, at.y, CHIP_COLORS[grid.tiles[jamTile] as Tile] ?? DUST_COLOR, { count: 5, speed: 1.4, up: 2.2, size: 0.07, life: 0.5, gravity: 9 });
        this.effects.burst(at.x, 0.35, at.y, DUST_COLOR, { count: 4, speed: 0.9, up: 0.9, size: 0.12, life: 0.5, gravity: 0 });
        this.effects.burst(at.x, 0.5, at.y, 0xffd27a, { count: 3, speed: 1.8, up: 1.4, size: 0.04, life: 0.3, gravity: 4 });
        const progress = u.jam!.progress / heroDigTime(this.game, u, jamTile);
        if (progress > 0.6) shaking.set(jamTile, Math.min(1, (progress - 0.6) / 0.4));
      }
      view.hush.visible = !!UNIT_STATS[u.kind].heal && silenced(this.game, u);
      view.poison.visible = hasStatus(u, 'poison');
      if (view.poison.visible) view.poison.material = this.effects.poisonMaterial(u.statuses.poison!.stacks);
      // Only acid takes armour; skipping the rest saves an aura scan over every hero for every hero, each frame.
      const lost = u.faction === 'hero' && hasStatus(u, 'acid') ? this.game.armorLost(u) : 0;
      view.acid.visible = lost > 0;
      if (lost > 0) view.acid.material = this.effects.acidMaterial(lost);
      if (lost > 0 && view.group.visible && Math.random() < dt * 6) this.effects.burst(u.x, view.model.height * 0.5, u.y, ACID_HEX, ACID_SIZZLE);
      view.grounded.visible = hasStatus(u, 'grounded');
      view.blind.visible = hasStatus(u, 'blind');
      view.mark.visible = hasStatus(u, 'mark');
      view.fear.visible = hasStatus(u, 'fear');
      const shown = CHAMPION_BUFFS.filter((kind) => (view.buffs[kind].visible = hasStatus(u, kind)));
      shown.forEach((kind, k) => (view.buffs[kind].position.x = (k - (shown.length - 1) / 2) * 0.3));
      if (view.immune.size) {
        const now = immunityIcons(immunities(u));
        for (const [kind, s] of view.immune) s.visible = now.includes(kind);
      }
      updateBar(view.bar, u.hp / u.maxHp, view.group, this.camera, this.elapsed);
    }
    for (const [id, view] of this.unitViews) {
      if (seen.has(id)) continue;
      this.retire(id, view.group, view.body, this.unitGroup);
      this.unitViews.delete(id);
      this.comboShown.delete(id);
    }
    this.effects.endRings();
    this.shakeWalls(shaking);
    const hovered = hover.unit && hover.unit.kind === 'digling' && seen.has(hover.unit.id) ? hover.unit : null;
    const icon = hovered ? (ACTIVITY_ICON[hovered.activity] ?? null) : null;
    this.effects.showBubble(icon, hovered?.x, 1.35, hovered?.y);
  }

  /** Work poses, the dust and chips they throw, and a ring showing how far the job is. */
  private animateDigling(u: Unit, view: UnitView, dt: number, moving: boolean, shaking: Map<number, number>): void {
    const working = isWorking(u);
    const target = working ? workTarget(this.game, u) : null;
    if (target && (target.x !== u.x || target.y !== u.y)) view.group.rotation.y = Math.atan2(target.x - u.x, target.y - u.y);
    const struck = view.model.animate?.(this.elapsed, this.pose(u, view, moving, working)) ?? false;

    if (moving) {
      view.stepTimer -= dt;
      if (view.stepTimer <= 0) {
        view.stepTimer = 0.28;
        this.effects.burst(u.x, 0.04, u.y, DUST_COLOR, { count: 2, speed: 0.4, up: 0.3, size: 0.09, life: 0.45, gravity: 0 });
      }
    }
    if (!target) return;
    const progress = workProgress(this.game, u) ?? 0;
    const mid = { x: (u.x + target.x) / 2, y: (u.y + target.y) / 2 };
    switch (u.activity) {
      case 'dig':
        if (struck) {
          this.effects.burst(mid.x, 0.45, mid.y, CHIP_COLORS[this.game.grid.tiles[u.target] as Tile] ?? 0x5a4a40, { count: 5, speed: 1.4, up: 2.2, size: 0.07, life: 0.5, gravity: 9 });
          this.onDigStrike?.(mid.x, mid.y);
        }
        if (progress > 0.6) shaking.set(u.target, (progress - 0.6) / 0.4);
        this.effects.ring(target.x, WALL_HEIGHT + 0.4, target.y, progress, 0xffd27a, this.camera);
        return;
      case 'build':
        if (struck) this.effects.burst(mid.x, 0.35, mid.y, DUST_COLOR, { count: 4, speed: 0.9, up: 0.9, size: 0.12, life: 0.5, gravity: 0 });
        return;
      case 'repair':
        if (struck) this.effects.burst(mid.x, 0.5, mid.y, 0xffb030, { count: 5, speed: 1.6, up: 1.6, size: 0.05, life: 0.35, gravity: 4 });
        this.effects.ring(target.x, 1.9, target.y, progress, 0xffb030, this.camera);
        return;
      case 'farm':
        this.effects.ring(u.x, 1.05, u.y, progress, CARGO_COLORS[this.game.produce(this.game.building(u.target) ?? this.game.heart) ?? 'fungus'], this.camera);
        return;
    }
  }

  private pose(u: Unit, view: UnitView, moving: boolean, working: boolean): UnitPose {
    const techs = this.game.techs;
    const keeper = u.faction === 'keeper';
    POSE.activity = u.activity;
    POSE.working = working;
    POSE.idleTime = view.idleTime;
    POSE.moving = moving;
    POSE.strikeAge = view.strike ? this.elapsed - view.strike.at : Infinity;
    POSE.lifeLeft = u.raised?.time ?? Infinity;
    POSE.claws = keeper ? (techs.has('claws2') ? 2 : techs.has('claws1') ? 1 : 0) : 0;
    POSE.hide = keeper ? (techs.has('hide2') ? 2 : techs.has('hide1') ? 1 : 0) : 0;
    POSE.carrying = !!u.shard || !!u.relic;
    for (const r of RESOURCES) POSE.carrying ||= u.cargo[r] > 0;
    return POSE;
  }

  private createView(u: Unit): UnitView {
    const template = this.crowd.template(u.kind);
    const model = template.model.animate ? buildUnitModel(u.kind, u.id) : { root: new THREE.Group(), height: template.model.height };
    const group = new THREE.Group();
    group.userData.unitId = u.id;
    const body = new THREE.Group();
    // An animated model is posed out of the scene, and the crowd draws it where its parts end up.
    if (!model.animate) body.add(model.root);
    const bar = createBar(0.6, u.faction === 'hero', model.height + 0.25);
    const cargo = new THREE.Mesh(CARGO_GEOMETRY, CARGO_MATERIALS.gold);
    if (u.kind === 'digling') cargo.position.set(0, 0.86, -0.13);
    else cargo.position.y = model.height + 0.08;
    const ring = new THREE.Mesh(RING_GEOMETRY, RING_MATERIAL);
    ring.position.y = 0.03;
    ring.raycast = () => {};
    const crowd = new THREE.Mesh(CROWD_GEOMETRY, CROWD_MATERIAL);
    crowd.visible = false;
    crowd.raycast = () => {};
    const hush = new THREE.Sprite(this.effects.silenceMaterial());
    hush.visible = false;
    hush.renderOrder = 12;
    hush.scale.setScalar(0.3);
    hush.raycast = () => {};
    const poison = new THREE.Sprite(this.effects.poisonMaterial(1));
    poison.visible = false;
    poison.renderOrder = 12;
    poison.scale.setScalar(0.3);
    poison.raycast = () => {};
    const acid = new THREE.Sprite(this.effects.acidMaterial(1));
    acid.visible = false;
    acid.renderOrder = 12;
    acid.scale.setScalar(0.3);
    acid.raycast = () => {};
    const sprite = (kind: 'grounded' | 'blind' | 'mark' | 'fear' | ChampionBuff) => {
      const s = new THREE.Sprite(this.effects.markMaterial(kind));
      s.visible = false;
      s.renderOrder = 12;
      s.scale.setScalar(0.3);
      s.raycast = () => {};
      return s;
    };
    const [grounded, blind, mark, fear] = (['grounded', 'blind', 'mark', 'fear'] as const).map(sprite);
    const buffs = Object.fromEntries(CHAMPION_BUFFS.map((kind) => [kind, sprite(kind)])) as Record<ChampionBuff, THREE.Sprite>;
    group.add(body, bar.group, cargo, ring, crowd, hush, poison, acid, grounded, blind, mark, fear, ...Object.values(buffs));
    const possible = immunityIcons([...(UNIT_STATS[u.kind].immune ?? []), ...(u.modifiers?.includes('purified') ? (['poison'] as const) : [])]);
    const immune = new Map(possible.map((kind, k) => {
      const s = new THREE.Sprite(this.effects.immuneMaterial(kind));
      s.renderOrder = 12;
      s.scale.setScalar(0.22);
      s.position.set(0.48 + k * 0.24, bar.group.position.y, 0);
      s.raycast = () => {};
      group.add(s);
      return [kind, s] as const;
    }));
    const regalia = u.champion ? buildRegalia(u.champion, model.height * 1.3 + 0.3) : null;
    if (regalia) body.scale.setScalar(1.3);
    hush.position.y = model.height * body.scale.y + 0.5;
    poison.position.y = hush.position.y + 0.35;
    grounded.position.set(-0.35, hush.position.y, 0);
    blind.position.set(0.35, hush.position.y, 0);
    mark.position.set(-0.35, poison.position.y, 0);
    fear.position.set(0.35, poison.position.y, 0);
    acid.position.y = poison.position.y + 0.35;
    for (const s of Object.values(buffs)) s.position.y = acid.position.y + 0.35;
    // Measured before the squeeze-undoing scale, so the box is in world units; the margin covers a strike's lean.
    const box = new THREE.Box3().setFromObject(group);
    box.union(template.bounds.clone().applyMatrix4(body.matrix.compose(body.position, body.quaternion, body.scale)));
    // Picking keeps the reach it had when each modifier was a ring on the floor, nested out from 0.48.
    const modifiers = u.modifiers ?? [];
    const reach = 0.43 + modifiers.length * 0.05;
    if (modifiers.length) box.expandByPoint(new THREE.Vector3(reach, 0, reach)).expandByPoint(new THREE.Vector3(-reach, 0, -reach));
    const bounds = box.getBoundingSphere(new THREE.Sphere());
    const pickRadius = bounds.radius + Math.hypot(bounds.center.x, bounds.center.z) + 0.1;
    // Status parts and modifier costumes join after measuring, so they leave picking as it was.
    const height = model.height * body.scale.y;
    const parts = statusParts(height);
    const marks = modifierParts(modifiers, height);
    group.add(marks, ...Object.values(parts));
    group.scale.copy(UNSQUEEZE);
    // Added after measuring: the crest and the floor pool are no part to pick the champion by.
    if (regalia) group.add(regalia.root);
    this.crowd.add(u.kind, group, body, model.root);
    return { group, body, model, bar, cargo, ring, parts, marks, crowd, hush, poison, acid, grounded, blind, mark, fear, buffs, immune, lastX: u.x, lastY: u.y, idleTime: 0, stepTimer: 0, strike: null, pickY: bounds.center.y, pickRadius, crowdKind: u.kind, regalia, color: bodyColor(template.model.root) };
  }
}
