import { Tile, type Difficulty, type SpellKind, type BuildingKind, type CommandId, type ChampionBuff, type ChampionId, type Cost, type Element, type Faction, type Immunity, type RelicKind, type Resource, type StatusKind, type TechId, type TowerLine, type UnitKind, type WaveModifier } from './types';

export interface UnitStats {
  faction: Faction;
  hp: number;
  damage: number;
  armor: number;
  range: number;
  speed: number;
  cooldown: number;
  pop: number;
  cost: Cost;
  trainTime: number;
  /** Souls the keeper harvests when this hero dies. */
  souls: number;
  heal?: number;
  /** Multiplier on the time it takes this unit to tunnel through a tile. */
  digMul?: number;
  /** Its attacks are magic: they ignore armor but are reduced by ward. */
  magic?: boolean;
  /** Share of magic damage it shrugs off. */
  ward?: number;
  /** Flies over walls, lava and chasms; only ranged attackers and anti-air towers can hit it. */
  flying?: boolean;
  /** Ignores creatures and only attacks buildings. */
  siege?: boolean;
  /** Leaves its route for the towers that shoot it, as every other hero only does for creatures. */
  sapper?: boolean;
  /** Its blows on a building land `share` of their damage on your other buildings within `radius` tiles too. */
  buildingSplash?: { radius: number; share: number };
  /** Size of the shard a hero tears out of the Ember Core: Core HP lost only if the shard reaches the hero portal. */
  breach?: number;
  /** How much of a tile's `CONFIG.crowdCapacity` this hero fills; 1 if unset. */
  crowd?: number;
  /** Statuses that never take hold on it; `ground` keeps a flyer that is not grounded clear of traps and burning ground. */
  immune?: Immunity[];
  /** Elements it takes `CONFIG.weaknessMul` times the damage from. */
  weak?: Element[];
  /** The Boulder Thrower's siege stun and the Pitfall's root get past its immunities, as the counters built against it. */
  siegeCountered?: boolean;
  /**
   * What it lends every hero within `radius`, itself included; a hero takes the best of each from the auras around it, never their sum.
   * `guard` is the share taken off single-target physical hits, `speed` the share of speed added, `armor` extra armour.
   */
  aura?: { radius: number; guard?: number; speed?: number; armor?: number };
  /** Physical hits pass through it and it drifts over Pitfalls: only magic, fire and poison hurt it. */
  ethereal?: boolean;
  /** Magic hits do nothing to it. */
  spellproof?: boolean;
  /** Share it takes off area hits: splash, chains, piercing lines, cones and pulses. */
  skirmish?: number;
  /** Keeper towers within this many tiles of it cannot fire. */
  jam?: number;
  /** Share of max HP it heals a second while neither burning nor poisoned. */
  regen?: number;
  /** Comes up out of the portal underground and stays there until `CONFIG.burrowSurfaceRange` from the Ember Core or a seismic tower shakes it out. */
  burrows?: boolean;
  /** Every `every` seconds, unless silenced, takes these statuses off every hero within `radius`, itself included. */
  cleanse?: { every: number; radius: number; statuses: StatusKind[] };
}

const melee = 2.6;

export const UNIT_STATS: Record<UnitKind, UnitStats> = {
  digling: { faction: 'keeper', hp: 60, damage: 0, armor: 0, range: melee, speed: 5.2, cooldown: 1, pop: 0, cost: { fungus: 50 }, trainTime: 10, souls: 0 },
  gnasher: { faction: 'keeper', hp: 200, damage: 18, armor: 2, range: melee, speed: 2.7, cooldown: 1.6, pop: 1, cost: { fungus: 60, gold: 20 }, trainTime: 14, souls: 0 },
  shade: { faction: 'keeper', hp: 120, damage: 22, armor: 0, range: melee, speed: 4.2, cooldown: 1.1, pop: 1, cost: { fungus: 40, gold: 40, iron: 20 }, trainTime: 14, souls: 0 },
  warlock: { faction: 'keeper', hp: 90, damage: 14, armor: 0, range: 9, speed: 2.4, cooldown: 2.3, pop: 1, cost: { gold: 50, iron: 30 }, trainTime: 18, souls: 0, magic: true },
  horror: { faction: 'keeper', hp: 600, damage: 40, armor: 4, range: 3, speed: 2, cooldown: 2.6, pop: 3, cost: { fungus: 150, gold: 50, crystal: 30 }, trainTime: 30, souls: 0 },
  fiend: { faction: 'keeper', hp: 500, damage: 45, armor: 3, range: melee, speed: 3.4, cooldown: 1.4, pop: 2, cost: { souls: 40, gold: 100 }, trainTime: 30, souls: 0 },
  /** Risen by Raise Dead; its HP and damage are set from the hero it rose from. */
  skeleton: { faction: 'keeper', hp: 1, damage: 1, armor: 0, range: melee, speed: 2.5, cooldown: 1.4, pop: 0, cost: {}, trainTime: 0, souls: 0 },
  squire: { faction: 'hero', hp: 150, damage: 13, armor: 1, range: melee, speed: 2.2, cooldown: 1.4, pop: 1, cost: {}, trainTime: 10, souls: 3, breach: 5 },
  archer: { faction: 'hero', hp: 90, damage: 11, armor: 0, range: 9, speed: 2.5, cooldown: 2, pop: 1, cost: {}, trainTime: 12, souls: 3, breach: 5, skirmish: 0.5 },
  priest: { faction: 'hero', hp: 100, damage: 0, armor: 0, range: 7, speed: 2.2, cooldown: 2.1, pop: 1, cost: {}, trainTime: 15, souls: 5, heal: 12, breach: 5 },
  dwarf: { faction: 'hero', hp: 130, damage: 12, armor: 2, range: melee, speed: 2.8, cooldown: 1.4, pop: 1, cost: {}, trainTime: 12, souls: 4, digMul: 0.35, breach: 8, sapper: true, immune: ['fire'], weak: ['poison'] },
  paladin: { faction: 'hero', hp: 380, damage: 26, armor: 4, range: melee, speed: 2, cooldown: 1.9, pop: 1, cost: {}, trainTime: 20, souls: 10, ward: 0.5, breach: 15, immune: ['poison'], weak: ['lightning'] },
  knight: { faction: 'hero', hp: 320, damage: 20, armor: 7, range: melee, speed: 1.8, cooldown: 1.9, pop: 1, cost: {}, trainTime: 20, souls: 8, breach: 10 },
  scout: { faction: 'hero', hp: 70, damage: 8, armor: 0, range: melee, speed: 4.8, cooldown: 1.3, pop: 1, cost: {}, trainTime: 8, souls: 2, breach: 3, skirmish: 0.5 },
  gryphon: { faction: 'hero', hp: 180, damage: 16, armor: 1, range: melee, speed: 3.4, cooldown: 1.6, pop: 1, cost: {}, trainTime: 18, souls: 7, flying: true, breach: 5, immune: ['ground'], weak: ['lightning'] },
  thief: { faction: 'hero', hp: 80, damage: 0, armor: 0, range: melee, speed: 4.2, cooldown: 1.4, pop: 1, cost: {}, trainTime: 8, souls: 3 },
  pillager: { faction: 'hero', hp: 220, damage: 18, armor: 2, range: melee, speed: 3, cooldown: 1.5, pop: 1, cost: {}, trainTime: 12, souls: 6, breach: 6 },
  ram: { faction: 'hero', hp: 900, damage: 60, armor: 6, range: melee, speed: 1.3, cooldown: 3.6, pop: 1, cost: {}, trainTime: 30, souls: 12, siege: true, breach: 25, crowd: 2, buildingSplash: { radius: 3, share: 0.5 }, immune: ['stun', 'root'], weak: ['fire'], siegeCountered: true },
  shieldbearer: { faction: 'hero', hp: 300, damage: 14, armor: 5, range: melee, speed: 2, cooldown: 1.9, pop: 1, cost: {}, trainTime: 20, souls: 7, breach: 10, aura: { radius: 3, guard: 0.5 } },
  standardbearer: { faction: 'hero', hp: 110, damage: 8, armor: 0, range: melee, speed: 3.8, cooldown: 1.6, pop: 1, cost: {}, trainTime: 12, souls: 5, breach: 5, aura: { radius: 4, speed: 0.25, armor: 2 } },
  battlemage: {
    faction: 'hero', hp: 160, damage: 14, armor: 0, range: 7, speed: 2.2, cooldown: 2.1, pop: 1, cost: {}, trainTime: 18, souls: 8, magic: true, ward: 0.3, heal: 8, breach: 8, buildingSplash: { radius: 2, share: 0.5 },
    immune: ['fear'], cleanse: { every: 6, radius: 4, statuses: ['slow', 'mark', 'poison', 'fire'] },
  },
  salamander: { faction: 'hero', hp: 280, damage: 20, armor: 3, range: melee, speed: 2.1, cooldown: 1.7, pop: 1, cost: {}, trainTime: 18, souls: 8, breach: 10, buildingSplash: { radius: 2, share: 0.5 }, immune: ['fire'], weak: ['poison'] },
  plaguedoctor: {
    faction: 'hero', hp: 150, damage: 10, armor: 1, range: melee, speed: 2.2, cooldown: 1.7, pop: 1, cost: {}, trainTime: 15, souls: 6, breach: 6,
    immune: ['poison'], weak: ['fire'], cleanse: { every: 5, radius: 3, statuses: ['poison'] },
  },
  golem: { faction: 'hero', hp: 1100, damage: 50, armor: 5, range: melee, speed: 1.1, cooldown: 3.4, pop: 1, cost: {}, trainTime: 30, souls: 14, siege: true, breach: 25, crowd: 2, buildingSplash: { radius: 3, share: 0.5 }, immune: ['stun'] },
  wraith: { faction: 'hero', hp: 150, damage: 14, armor: 0, range: melee, speed: 2.6, cooldown: 1.6, pop: 1, cost: {}, trainTime: 15, souls: 6, magic: true, breach: 6, ethereal: true, immune: ['root'] },
  spellbreaker: { faction: 'hero', hp: 260, damage: 18, armor: 3, range: melee, speed: 2.1, cooldown: 1.7, pop: 1, cost: {}, trainTime: 18, souls: 8, breach: 10, spellproof: true },
  disruptor: { faction: 'hero', hp: 200, damage: 10, armor: 2, range: melee, speed: 2.3, cooldown: 1.8, pop: 1, cost: {}, trainTime: 18, souls: 8, breach: 6, jam: 4 },
  burrower: { faction: 'hero', hp: 240, damage: 16, armor: 2, range: melee, speed: 2.4, cooldown: 1.5, pop: 1, cost: {}, trainTime: 18, souls: 8, breach: 8, burrows: true },
  berserker: { faction: 'hero', hp: 300, damage: 22, armor: 1, range: melee, speed: 2.6, cooldown: 1.5, pop: 1, cost: {}, trainTime: 18, souls: 8, breach: 10, regen: 0.03 },
};

export interface ChampionDef {
  kind: UnitKind;
  /** Damage multiplier against buildings, and how much faster it tunnels through walls. */
  siegeMul?: number;
  /** Once, when it drops to half health, fully heals every hero within this radius. */
  healRadius?: number;
  /**
   * The status every hero of its wave carries while it lives; its strength is extra armour (bulwark), share of max HP healed a second (mending),
   * extra speed (swift), extra max HP share of flyers (skyborne) or the distance in tiles from the nearest keeper tower beyond which a hero is stealthed (shroud).
   * The wave cannot take any status in `immune` meanwhile.
   */
  buff: { status: ChampionBuff; strength: number; immune?: StatusKind[] };
  /** Always stealthed, not only out of reach of keeper towers. */
  stealth?: boolean;
  /** Every `every` seconds, it and the heroes within `radius` take only `damageMul` of all damage for `duration` seconds. */
  shieldWall?: { every: number; duration: number; radius: number; damageMul: number };
  /** Every `every` seconds, heals the heroes within `healRadius` by this share of their max HP. */
  mendingLight?: { every: number; heal: number };
  /** Once, when it drops below `below` of its max HP, nothing can target it and it runs `speedMul` faster for `duration` seconds. */
  smoke?: { below: number; duration: number; speedMul: number };
}

/** A Keeper spell, per level (empowered with souls): mana cost, cooldown in seconds and strength. */
export interface SpellDef {
  /** The Core's era from which the keeper knows the spell. */
  era: number;
  mana: number[];
  cooldown: number[];
  /** Damage for the Ember Bolt, the Cave-in and Heartfire; seconds of root for the Soul Snare, of reveal for the Unveil, of stun for the Reclaim and of Wet for the Deluge; haste for the Ember Surge; tiles thrown back for the Upheaval. */
  power?: number[];
  /** Reach in tiles from the target: counted in steps for the Cave-in, straight-line for the others. */
  radius?: number[];
  /** Seconds of the Deluge's slow, of the Ember Surge, of Heartfire's fear and of the Unveil's Mark. */
  seconds?: number[];
  /** Counts the cooldown in wave starts instead of seconds: the spell is ready again when this many waves have started since the cast. */
  cooldownWaves?: number;
  /** What level 3 adds on top of its numbers. */
  level3: SpellTwist;
}

/** What a spell does differently at level 3, as a tower's mastery does; each spell has one twist. */
export interface SpellTwist {
  /** The Ember Bolt is a real fire hit: the hero's fire weakness counts and it catches fire. */
  ignite?: boolean;
  /** The Cave-in's earth comes down fortified. */
  fortify?: boolean;
  /** Snared heroes cannot heal or be healed while the Soul Snare holds them, as if silenced by a Hush Totem. */
  hush?: boolean;
  /** The Unveil Marks every hero in its reach, not only the stealthy ones it reveals. */
  markAll?: boolean;
  /** Share of a shard's worth the Reclaim heals the Core for, on top of bringing it home. */
  shardBonus?: number;
  /** Share of speed the Deluge's slow takes instead of `CONFIG.delugeSlow`. */
  slow?: number;
  /** Armour the surging tower's hits ignore. */
  pierce?: number;
  /** Seconds a hero the Upheaval throws is stunned as it lands. */
  stun?: number;
  /** Seconds the ground within Heartfire's radius burns. */
  burningGround?: number;
}

export const SPELLS: Record<SpellKind, SpellDef> = {
  bolt: { era: 1, mana: [20, 18, 15], cooldown: [4, 3.5, 3], power: [80, 120, 170], level3: { ignite: true } },
  cavein: { era: 1, mana: [40, 35, 30], cooldown: [30, 28, 26], power: [120, 170, 220], radius: [2, 2, 3], level3: { fortify: true } },
  snare: { era: 1, mana: [35, 30, 25], cooldown: [20, 18, 15], power: [4, 5, 6], radius: [2, 2.5, 3], level3: { hush: true } },
  unveil: { era: 2, mana: [15, 13, 10], cooldown: [20, 18, 15], power: [15, 18, 22], radius: [8, 9, 10], seconds: [2, 3, 4], level3: { markAll: true } },
  reclaim: { era: 2, mana: [30, 27, 24], cooldown: [45, 42, 40], power: [1, 1.5, 2], radius: [6, 7, 8], level3: { shardBonus: 0.1 } },
  deluge: { era: 2, mana: [30, 27, 24], cooldown: [15, 14, 12], power: [6, 8, 10], radius: [3, 3.5, 4], seconds: [3, 3, 4], level3: { slow: 0.4 } },
  surge: { era: 2, mana: [35, 32, 28], cooldown: [12, 11, 10], power: [1, 1.25, 1.5], seconds: [8, 9, 10], level3: { pierce: 3 } },
  upheaval: { era: 3, mana: [50, 45, 40], cooldown: [35, 32, 28], power: [5, 6, 7], radius: [3, 3.5, 4], level3: { stun: 1 } },
  heartfire: { era: 4, mana: [80, 80, 80], cooldown: [0, 0, 0], cooldownWaves: 2, power: [450, 600, 750], radius: [10, 11, 12], seconds: [3, 3, 4], level3: { burningGround: 4 } },
};

export const SPELL_KINDS: SpellKind[] = ['bolt', 'cavein', 'snare', 'unveil', 'reclaim', 'deluge', 'surge', 'upheaval', 'heartfire'];

export const CHAMPIONS: Record<ChampionId, ChampionDef> = {
  aldric: { kind: 'knight', buff: { status: 'bulwark', strength: 3 }, siegeMul: 2, shieldWall: { every: 12, duration: 4, radius: 4, damageMul: 0.5 } },
  elune: { kind: 'priest', buff: { status: 'mending', strength: 0.015 }, healRadius: 12, mendingLight: { every: 15, heal: 0.25 } },
  kestrel: { kind: 'scout', buff: { status: 'swift', strength: 0.4 }, smoke: { below: 0.5, duration: 3, speedMul: 1.5 } },
  stormcaller: { kind: 'battlemage', buff: { status: 'stormward', strength: 1, immune: ['stun'] } },
  warden: { kind: 'paladin', buff: { status: 'hallowed', strength: 1, immune: ['poison', 'fire'] } },
  beastmaster: { kind: 'gryphon', buff: { status: 'skyborne', strength: 0.5, immune: ['grounded'] } },
  shadow: { kind: 'thief', buff: { status: 'shroud', strength: 6 }, stealth: true },
};

/**
 * Champions lead every `championEvery`-th wave from `championsFrom` on in this order, one more at a time every `championMoreEvery` waves. Sir Aldric comes late: his Bulwark on top of
 * a knight's armour would make him most of an early wave's strength.
 */
export const CHAMPION_ORDER: ChampionId[] = ['elune', 'stormcaller', 'kestrel', 'warden', 'aldric', 'beastmaster', 'shadow'];

/** What each difficulty scales: every hero's HP (the waves bring the same heroes on every level), how fast heroes come to hit harder, the resources a run starts with and the Ember Core's HP. */
/** `goldSeam`: tiles the gold seam beside the Core runs north to south; it is two tiles wide. */
export const DIFFICULTY: Record<Difficulty, { heroHp: number; heroDamage: number; resources: number; goldSeam: number; coreHp: number }> = {
  easy: { heroHp: 0.6, heroDamage: 0.75, resources: 1.5, goldSeam: 12, coreHp: 150 },
  medium: { heroHp: 1, heroDamage: 1, resources: 1, goldSeam: 9, coreHp: 100 },
  hard: { heroHp: 1.4, heroDamage: 1.25, resources: 0.75, goldSeam: 6, coreHp: 85 },
};

/**
 * Tower commands, from the era `fromEra` on: a tower gathers `charge` seconds while heroes are in its reach, then its command is ready. Left on auto, the tower
 * uses it once `autoHeroes` heroes or a champion stand in reach; by hand the player picks the moment, and the spot for an aimed one (`aim` is its radius).
 * They only ever add to a tower, so a player who never touches them loses nothing.
 */
export const COMMAND = {
  charge: 30,
  fromEra: 2,
  autoHeroes: 3,
  volley: { seconds: 5, haste: 1 },
  bind: { root: 3 },
  barrage: { aim: 3, shells: 3 },
  terror: { fear: 3 },
  tremor: { reach: 2 },
  flood: { aim: 4, wet: 6, slow: 4, slowMul: 0.5 },
  eruption: { aim: 3, seconds: 6 },
  breath: { seconds: 3, haste: 2 },
  flash: { blind: 4 },
  overcharge: { shots: 3, mul: 2 },
  doom: { mark: 8 },
  spew: { tiles: 12 },
};

/** Which command each tower has. */
export const TOWER_COMMANDS: Partial<Record<BuildingKind, CommandId>> = {
  bonetower: 'volley',
  hextower: 'bind',
  mortar: 'barrage',
  totem: 'terror',
  drum: 'tremor',
  geyser: 'flood',
  magma: 'eruption',
  flue: 'breath',
  prism: 'flash',
  spear: 'overcharge',
  eye: 'doom',
  maw: 'spew',
};

/** What each relic a fallen champion drops does for the tower it is socketed in. */
export const RELICS = {
  ember: { damageMul: 1.3 },
  hawkeye: { range: 3 },
  quicksilver: { cooldownMul: 0.75 },
  frost: { slow: 2, slowMul: 0.6 },
  /** Armor the tower's own hits ignore. */
  piercer: { armor: 5 },
  skyhook: {},
} satisfies Record<RelicKind, object>;

export const WAVE_MODIFIERS: WaveModifier[] = ['armored', 'warded', 'unslowable', 'regenerating', 'hasted', 'shielded', 'purified'];

/**
 * How a new application of a status meets one already running.
 * strongest: a stronger one takes over, an equal one extends, a weaker one is ignored.
 * refresh: takes the longer time and the new strength.
 * stack: adds a stack up to `maxStacks` and restarts the time.
 * permanent: never wears off; strengths add up to `cap`.
 * `immunity` keeps it from returning for that many seconds after it ends.
 */
export type StatusRule = ({ stacking: 'strongest' } | { stacking: 'refresh' } | { stacking: 'stack'; maxStacks: number } | { stacking: 'permanent'; cap: number }) & { immunity?: number };

export const STATUSES: Record<StatusKind, StatusRule> = {
  slow: { stacking: 'strongest' },
  root: { stacking: 'strongest' },
  /** Strength is the damage multiplier, so a burn fed by tar keeps burning hotter when it is refreshed. */
  fire: { stacking: 'strongest' },
  tarred: { stacking: 'refresh' },
  stun: { stacking: 'strongest', immunity: 2 },
  wet: { stacking: 'refresh' },
  poison: { stacking: 'stack', maxStacks: 5 },
  /** A grounded flyer counts as a hero on foot; it is never extended, only applied anew once its immunity has run out. */
  grounded: { stacking: 'strongest', immunity: 4 },
  /** Stacks count the attacks swung while blind, so every second one misses. */
  blind: { stacking: 'refresh' },
  mark: { stacking: 'refresh' },
  exposed: { stacking: 'refresh' },
  fear: { stacking: 'strongest', immunity: 2 },
  /** Strength is the armour eaten away for good. */
  acid: { stacking: 'permanent', cap: 5 },
  /** Champion buffs last as long as their champion lives, which takes them off again. */
  bulwark: { stacking: 'refresh' },
  mending: { stacking: 'refresh' },
  swift: { stacking: 'refresh' },
  stormward: { stacking: 'refresh' },
  hallowed: { stacking: 'refresh' },
  skyborne: { stacking: 'refresh' },
  shroud: { stacking: 'refresh' },
  /** Strength is the share of speed lost. */
  shaken: { stacking: 'refresh' },
  /** Seen through stealth, as if a Watch Post stood by. */
  unveiled: { stacking: 'refresh' },
  /** Cannot heal or be healed, as under a Hush Totem: a level-3 Soul Snare's hold. */
  hushed: { stacking: 'refresh' },
};

/** A creature's perk for the tower it mans: extra max HP share, max HP share repaired per second, extra attack speed share, extra range, and extra damage share of a heavy shot. */
export interface CrewPerk {
  hp?: number;
  repair?: number;
  haste?: number;
  range?: number;
  heavy?: number;
}

/** How a tower shoots. Without splash, chain or multi it hits a single target. */
export interface TowerAttack {
  damage: number;
  range: number;
  cooldown: number;
  /** Ignores armor, reduced by ward. */
  magic?: boolean;
  /** Can hit flying heroes. */
  air?: boolean;
  /** Hits everyone within this radius of the target (flyers only for anti-air towers). */
  splash?: number;
  /** Jumps on to this many more heroes near the last one. */
  chain?: number;
  /** Fires at this many targets at once. */
  multi?: number;
  /** Cannot fire at anyone closer than this. */
  minRange?: number;
  /** Seconds the hit heroes stay slowed. */
  slow?: number;
  /** Speed multiplier while slowed; only the strongest active slow counts. */
  slowMul?: number;
  /** Seconds the hit heroes stay held in place, at most once every `rootEvery` seconds. */
  root?: number;
  rootEvery?: number;
  /** Lightning: every hit stuns for this many seconds, longer and with extra jumps on Wet heroes. */
  stun?: number;
  /** Seconds the hit heroes stay Wet. */
  wet?: number;
  /** Hits every hero in range at once instead of shooting, dealing its damage if it has any. */
  aura?: boolean;
  /** Turns to its target and hits every hero in range within a cone this many degrees wide around it. */
  cone?: number;
  /** A quake: every hit hero is stunned for this many seconds and loses its digging progress. A stun, but not lightning: no element, Wet does not lengthen it, and a Stormcaller's stormward does not hold it off. */
  quake?: number;
  /** Heroes in range cannot heal. */
  silence?: boolean;
  /** Sets every hero it hits on fire. */
  ignite?: boolean;
  /** Seconds the tiles within its splash burn, setting heroes on foot alight. */
  burningGround?: number;
  /** Poison stacks every hit hero takes. */
  poison?: number;
  /** Seconds every hit flyer stays grounded. */
  ground?: number;
  /** Seconds every hit hero stays blind. */
  blind?: number;
  /** Damage multiplier against flyers. */
  flyerMul?: number;
  /** Chain jumps go to flyers before heroes on foot. */
  preferFlyers?: boolean;
  /** Seconds the hit heroes stay Marked, taking `CONFIG.markDamageMul` damage from everything. */
  mark?: number;
  /** Seconds the hit heroes stay Feared, walking back along their road. */
  fear?: number;
  /** Its pulses run through the ground: they reach burrowed heroes and shake them to the surface. */
  seismic?: boolean;
  /** Ignores range and sight: fires at the hero with the most HP left anywhere on the map. */
  global?: boolean;
  /** Hits harder the more HP the target is missing, and reaps extra souls from the nearly dead it kills. */
  reap?: boolean;
  /** Acid every hit hero takes, each removing 1 armour for good. */
  acid?: number;
  /** Seconds every hit siege hero stays stunned. */
  siegeStun?: number;
  /** Shoots heroes that lend an aura before any other. */
  auraFirst?: boolean;
  /** A Mark it puts on a hero also lands on the nearest other hero within this many tiles. */
  markSpread?: number;
  /** Damage multiplier on Wet heroes. */
  wetMul?: number;
  /** Share of extra damage feared heroes take from everything while this tower stands. */
  fearedDamage?: number;
  /** Share of extra damage heroes it silences take from everything. */
  silencedDamage?: number;
  /** Its shot flies on past the target in a straight line up to its range, hitting every hero within a band this many tiles wide, and stops at the first wall. */
  pierce?: number;
  /** The next shot hits up to `max` times as hard, the share growing evenly over `time` seconds without a target. */
  charge?: { max: number; time: number };
  /** Its hits grow from 1× to `max`× as hard over `time` seconds on the same main target, back to 1× when the target changes. */
  ramp?: { max: number; time: number };
  /** Swallows heroes on foot in range instead of shooting, holding up to this many off the map at once; `cooldown` is the wait between letting one out and the next swallow. */
  swallow?: number;
  /** Share of its max HP a swallowed hero loses every second, past armour and ward. */
  digest?: number;
  /** Seconds a swallowed hero is held before it is spat `spitTiles` back along its road, taking the attack's `acid` and `fear`. */
  spit?: number;
  spitTiles?: number;
}

/** One of a tower's two specialisations, picked after its level-2 upgrade; its attack stats replace the tower's. */
export interface Branch {
  cost: Cost;
  time: number;
  era: number;
  attack: Partial<TowerAttack>;
  shrine?: Partial<Shrine>;
  /** Level 4, once the tree's Mastery is researched: its stats replace the specialisation's. */
  mastery?: Mastery;
}

export interface Mastery {
  cost: Cost;
  time: number;
  era: number;
  attack?: Partial<TowerAttack>;
  shrine?: Partial<Shrine>;
}

/** What an Ember Shrine lends the powered towers within `range` of it; a tower takes the best of each from the Shrines around it, never their sum. */
export interface Shrine {
  range: number;
  /** Share added to attack speed. */
  haste: number;
  /** Tiles added to range. */
  reach: number;
  /** Gold for every soul a hero killed within `range` is worth. */
  plunder: number;
}

export interface UpgradeDef {
  cost: Cost;
  time: number;
  era: number;
  pop?: number;
  healRadius?: number;
  healMul?: number;
  /** How many times faster the farm grows its stock, and how many times more it holds. */
  harvestMul?: number;
  /** How many times the base `CONFIG.burrowGold` a powered Burrow earns. */
  goldMul?: number;
  /** Creatures the building can train from this step on. */
  trains?: UnitKind[];
  /** Trap values this step replaces. */
  trap?: Partial<Trap>;
}

/** Hidden, walkable tile that fires at heroes stepping on it: damage within `radius` (0 = only its own tile), optional slow and poison stacks. */
export interface Trap {
  damage: number;
  radius: number;
  rearm: number;
  slow?: number;
  slowMul?: number;
  ignite?: boolean;
  tar?: boolean;
  poison?: number;
  pit?: Pit;
}

/** A single-use pit only heroes of at least `minMaxHp` max HP fall into: rooted for `root` seconds and losing `hpShare` of their max HP. A Digling re-digs it in `redig` seconds of work. */
export interface Pit {
  minMaxHp: number;
  root: number;
  hpShare: number;
  redig: number;
}

export interface BuildingDef {
  faction: Faction;
  size: number;
  hp: number;
  cost: Cost;
  buildTime: number;
  era: number;
  pop?: number;
  storage?: boolean;
  /** A Digling works it for this resource and hauls the harvest home. */
  farm?: Resource;
  /** Draws iron, or crystal from Era 3 on, out of the veins and lodes within `reach` tiles of its footprint, for Diglings to haul home like a farm's harvest. */
  mine?: { reach: number };
  /** Fighters standing near this building slowly heal. */
  heals?: boolean;
  trains?: UnitKind[];
  researches?: TechId[];
  /** Works on as many queued items at once as its level, instead of one. */
  parallel?: boolean;
  /** Only one may stand at a time, ruins included. */
  unique?: boolean;
  /** Falls into ruin like a tower instead of being destroyed, so its queue waits until it has mended itself. */
  ruins?: boolean;
  attack?: TowerAttack;
  branches?: [Branch, Branch];
  /** Research needed before it can be built. */
  requires?: TechId;
  /** It can be built once this wave has been sent, so a run starts with only a few buildings to learn. */
  unlockWave?: number;
  /** Research that lets its specialisations be mastered. */
  masteredBy?: TechId;
  /** Must stand next to this terrain. */
  near?: Tile;
  /** Stands on this terrain instead of floor. */
  on?: Tile;
  /** Next to this terrain its attack spreads `splash` tiles wider and adds `poison` stacks to any poison it deals. */
  terrainBoost?: { near: Tile; splash: number; poison: number };
  souls?: number;
  /** Creatures can man it, one per level it has reached. */
  garrison?: boolean;
  /** Level 2: always +HP (`CONFIG.upgradeHpMul`), plus the optional extra housing, healing reach and healing speed. */
  /** Upgrade steps taken one after another; each raises the level by one. */
  upgrades?: UpgradeDef[];
  trap?: Trap;
  /** Powers buildings within supply and links to every relay or the Heart within link. */
  relay?: { supply: number; link: number };
  shrine?: Shrine;
  /** Reveals stealthy heroes within `reveal`; a thief coming that close sends the idle creatures within `rally` after it. */
  watch?: { reveal: number; rally: number };
  /** The passive the tower gains at rank `CONFIG.traitRank`, the same for both specialisations. */
  trait?: TowerTrait;
  /** The ultimate the tower gains at rank `CONFIG.awakeningRank`, the same for both specialisations. */
  awakening?: TowerAwakening;
}

/**
 * A tower's Hardened trait: `range` tiles further, `ward` more ignored by its magic hits, its minimum range down to `minRange`, Wet `wet` seconds longer,
 * `chain` more jumps if it chains at all, `slag.acid` Acid for every `slag.seconds` a hero burns from its fire, stealthy heroes in its range revealed (`reveal`),
 * and tar kept on the tarred heroes it sets alight, for `tar` times `CONFIG.tarredTime` after its last hit.
 */
export interface TowerTrait {
  range?: number;
  ward?: number;
  minRange?: number;
  wet?: number;
  chain?: number;
  slag?: { seconds: number; acid: number };
  reveal?: boolean;
  tar?: number;
  /** Share faster a swallowing tower digests. */
  digest?: number;
}

/**
 * A tower's Ancient awakening. Those with `every` go off with one of its shots, at most once every `every` seconds: Hexbind Marks the hero in range with the most HP
 * for `mark` seconds and no cleanse lifts it, Barrage fires `shells` shells at the densest groups, Torrent pushes every hero on foot in its splash `push.tiles` back
 * along its road (siege `push.siege`), Caldera sets the ground within `burn.radius` of it burning for `burn.seconds`, and Sunburst blinds every hero in range for `blind`
 * seconds. Frenzy cuts the cooldown by `frenzy.step` of it with every shot in a row, down to 1 / `frenzy.max` of it, until `frenzy.idle` seconds pass without a target.
 * Pall of Terror fears every hero in range for `pall.seconds`, once a wave, as soon as `pall.heroes` stand there. Reaper's Gaze kills a hero it leaves below `execute`
 * of its max HP, champions aside. Rail Breaker lets its piercing line pass through `pierceRock` tiles of diggable rock, never bedrock. Wyrmfire widens a cone attack to `cone` degrees. A Bog Maw's Glutton swallows champions too, but lets each go after `champions` seconds. Drumroll makes every `beat.every`th pulse hit `beat.mul` times as hard, its quake as long.
 */
export interface TowerAwakening {
  every?: number;
  frenzy?: { step: number; max: number; idle: number };
  mark?: number;
  shells?: number;
  pall?: { heroes: number; seconds: number };
  push?: { tiles: number; siege: number };
  burn?: { radius: number; seconds: number };
  blind?: number;
  execute?: number;
  pierceRock?: number;
  cone?: number;
  champions?: number;
  beat?: { every: number; mul: number };
}

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  heart: { faction: 'keeper', size: 6, hp: 100, cost: {}, buildTime: 0, era: 1, pop: 5, storage: true, heals: true, trains: ['digling', 'gnasher', 'shade', 'warlock', 'horror', 'fiend'], researches: ['era2', 'era3', 'era4'] },
  burrow: { faction: 'keeper', size: 4, hp: 400, cost: { stone: 60 }, buildTime: 15, era: 1, pop: 5, heals: true,
    upgrades: [
      { cost: { stone: 70, gold: 20 }, time: 20, era: 1, pop: 4, healRadius: 2, healMul: 1.25, goldMul: 1.2 },
      { cost: { stone: 120, gold: 60, iron: 40 }, time: 25, era: 2, pop: 4, healRadius: 3, healMul: 1.5, goldMul: 1.6 },
      { cost: { stone: 180, gold: 100, crystal: 50 }, time: 35, era: 3, pop: 5, healRadius: 4, healMul: 1.75, goldMul: 2 },
    ] },
  storage: { faction: 'keeper', size: 4, hp: 500, cost: { stone: 50 }, buildTime: 12, era: 1, storage: true },
  farm: { faction: 'keeper', size: 4, hp: 300, cost: { stone: 40 }, buildTime: 10, era: 1, farm: 'fungus',
    upgrades: [
      { cost: { stone: 200, gold: 150 }, time: 30, era: 2, harvestMul: 1.25 },
      { cost: { stone: 300, gold: 250, souls: 30 }, time: 40, era: 3, harvestMul: 1.5 },
      { cost: { stone: 400, gold: 400, souls: 60 }, time: 50, era: 4, harvestMul: 2 },
    ] },
  quarry: { faction: 'keeper', size: 4, hp: 400, cost: { stone: 30, gold: 30 }, buildTime: 12, era: 1, unlockWave: 1, farm: 'stone',
    upgrades: [
      { cost: { gold: 200, fungus: 150 }, time: 30, era: 2, harvestMul: 1.25 },
      { cost: { gold: 300, fungus: 250, souls: 30 }, time: 40, era: 3, harvestMul: 1.5 },
      { cost: { gold: 450, fungus: 350, souls: 60 }, time: 50, era: 4, harvestMul: 2 },
    ] },
  mine: { faction: 'keeper', size: 2, hp: 300, cost: { stone: 100, gold: 60, iron: 20 }, buildTime: 15, era: 2, mine: { reach: 3 },
    upgrades: [{ cost: { stone: 150, gold: 80, crystal: 30 }, time: 30, era: 3, harvestMul: 1.5 }] },
  relay: { faction: 'keeper', size: 2, hp: 300, cost: { stone: 40, gold: 20 }, buildTime: 10, era: 1, relay: { supply: 10, link: 18 } },
  archive: { faction: 'keeper', size: 4, hp: 500, cost: { stone: 100, gold: 100, iron: 30 }, buildTime: 20, era: 2, parallel: true, unique: true, ruins: true,
    researches: [
      'tireless', 'bigPacks', 'ladenPacks', 'fungalBloom', 'sporecraft', 'runecraft',
      'claws1', 'claws2', 'hide1', 'hide2', 'battleLore', 'drilledCrews', 'veterans', 'bondedCrews',
      'serratedBolts', 'heavyShells', 'skyBarbs', 'boneMastery',
      'focus', 'unweaving', 'lingeringHex', 'arcaneMastery',
      'venomBolts', 'virulence', 'contagion', 'pitch', 'wildfire', 'inferno', 'stormRods', 'conductors', 'overcharge', 'corrodedSpikes', 'deepRot', 'soulHarvest', 'graveCall',
      'deeperTar', 'resonance', 'quicksand', 'bedrock', 'earthMastery',
    ],
    upgrades: [
      { cost: { gold: 300, crystal: 60 }, time: 40, era: 3 },
      { cost: { gold: 500, souls: 60 }, time: 60, era: 4 },
    ] },
  portal: { faction: 'hero', size: 6, hp: 1, cost: {}, buildTime: 0, era: 1 },
  bonetower: {
    faction: 'keeper',
    size: 2,
    hp: 600,
    cost: { stone: 80, gold: 40 },
    buildTime: 15,
    era: 1,
    attack: { damage: 10, range: 10, cooldown: 2, air: true },
    garrison: true,
    upgrades: [{ cost: { stone: 60, iron: 40 }, time: 25, era: 2 }],
    masteredBy: 'boneMastery',
    trait: { range: 2 },
    awakening: { frenzy: { step: 0.1, max: 2.5, idle: 2 } },
    branches: [
      { cost: { iron: 120, gold: 80 }, time: 30, era: 2, attack: { damage: 75, range: 19, cooldown: 4.5, acid: 2 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { auraFirst: true, damage: 100 } } },
      { cost: { stone: 120, iron: 60 }, time: 30, era: 2, attack: { damage: 15, multi: 3, cooldown: 1.5, ground: 3 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { multi: 4, damage: 18 } } },
    ],
  },
  hextower: {
    faction: 'keeper',
    size: 2,
    hp: 450,
    cost: { stone: 60, gold: 70 },
    buildTime: 15,
    era: 1,
    unlockWave: 6,
    attack: { damage: 14, range: 9, cooldown: 2.5, magic: true },
    garrison: true,
    upgrades: [{ cost: { gold: 120, iron: 40 }, time: 25, era: 2 }],
    masteredBy: 'arcaneMastery',
    trait: { ward: 0.1 },
    awakening: { every: 20, mark: 6 },
    branches: [
      { cost: { gold: 150, iron: 60 }, time: 30, era: 2, attack: { damage: 24, mark: 4 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { markSpread: 3, damage: 36 } } },
      { cost: { gold: 150, iron: 80 }, time: 30, era: 2, attack: { damage: 26, chain: 3, stun: 0.4 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { damage: 29, chain: 4, wetMul: 2 } } },
    ],
  },
  mortar: {
    faction: 'keeper',
    size: 4,
    hp: 700,
    cost: { stone: 120, iron: 40, fungus: 60 },
    buildTime: 22,
    era: 2,
    requires: 'sporecraft',
    terrainBoost: { near: Tile.Mud, splash: 1, poison: 1 },
    attack: { damage: 26, range: 14, cooldown: 5, splash: 3, minRange: 4 },
    garrison: true,
    upgrades: [{ cost: { stone: 150, iron: 80 }, time: 30, era: 2 }],
    masteredBy: 'boneMastery',
    trait: { minRange: 2 },
    awakening: { every: 25, shells: 3 },
    branches: [
      { cost: { fungus: 200, crystal: 40 }, time: 35, era: 3, attack: { splash: 4, poison: 2 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { poison: 3 } } },
      { cost: { stone: 250, crystal: 60 }, time: 35, era: 3, attack: { damage: 85, splash: 2.4, cooldown: 6, acid: 1, siegeStun: 1 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { splash: 3, damage: 115 } } },
    ],
  },
  totem: {
    faction: 'keeper',
    size: 2,
    hp: 400,
    cost: { stone: 80, iron: 30 },
    buildTime: 12,
    era: 2,
    attack: { damage: 0, range: 9, cooldown: 5, aura: true, fear: 1.5, air: true },
    upgrades: [{ cost: { stone: 100, iron: 40 }, time: 25, era: 2 }],
    masteredBy: 'earthMastery',
    trait: { range: 2 },
    awakening: { pall: { heroes: 4, seconds: 3 } },
    branches: [
      { cost: { gold: 100, crystal: 40 }, time: 30, era: 3, attack: { range: 12, cooldown: 4.5, fear: 2.5 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { fearedDamage: 0.5 } } },
      { cost: { gold: 100, crystal: 40 }, time: 30, era: 3, attack: { silence: true, fear: 1 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { silencedDamage: 0.25 } } },
    ],
  },
  drum: {
    faction: 'keeper',
    size: 2,
    hp: 600,
    cost: { stone: 120, iron: 50 },
    buildTime: 18,
    era: 2,
    near: Tile.Granite,
    attack: { damage: 24, range: 4, cooldown: 3.5, aura: true, seismic: true },
    garrison: true,
    upgrades: [{ cost: { stone: 120, iron: 60 }, time: 25, era: 2 }],
    masteredBy: 'earthMastery',
    trait: { range: 1 },
    awakening: { beat: { every: 5, mul: 2 } },
    branches: [
      { cost: { stone: 150, gold: 80, crystal: 30 }, time: 30, era: 3, attack: { damage: 56, quake: 0.8 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { damage: 80, range: 7 } } },
      { cost: { gold: 100, crystal: 40 }, time: 30, era: 3, attack: { damage: 40, range: 7, air: true }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { damage: 55 } } },
    ],
  },
  geyser: {
    faction: 'keeper',
    size: 2,
    hp: 500,
    cost: { stone: 90, iron: 30 },
    buildTime: 15,
    era: 2,
    on: Tile.Water,
    attack: { damage: 22, range: 9, cooldown: 4.5, splash: 3, slow: 3, slowMul: 0.5, wet: 4 },
    garrison: true,
    upgrades: [{ cost: { stone: 120, iron: 60 }, time: 25, era: 2 }],
    masteredBy: 'earthMastery',
    trait: { wet: 2 },
    awakening: { every: 20, push: { tiles: 2, siege: 1 } },
    branches: [
      { cost: { gold: 80, crystal: 50 }, time: 30, era: 3, attack: { damage: 40, splash: 4, magic: true }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { wet: 6, damage: 52 } } },
      { cost: { stone: 150, gold: 80, crystal: 30 }, time: 30, era: 3, attack: { damage: 36, range: 12, splash: 4, root: 1.5, rootEvery: 9 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { damage: 46, rootEvery: 6 } } },
    ],
  },
  magma: {
    faction: 'keeper',
    size: 4,
    hp: 900,
    cost: { stone: 150, gold: 80, crystal: 50 },
    buildTime: 30,
    era: 3,
    on: Tile.Lava,
    attack: { damage: 60, range: 12, cooldown: 6, splash: 3, ignite: true },
    garrison: true,
    upgrades: [{ cost: { gold: 100, crystal: 60 }, time: 35, era: 3 }],
    masteredBy: 'boneMastery',
    trait: { slag: { seconds: 3, acid: 1 } },
    awakening: { every: 30, burn: { radius: 4, seconds: 5 } },
    branches: [
      { cost: { gold: 100, crystal: 80 }, time: 40, era: 3, attack: { damage: 110, splash: 4 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { damage: 135 } } },
      { cost: { gold: 100, crystal: 80 }, time: 40, era: 3, attack: { damage: 110, range: 11, burningGround: 7 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { burningGround: 11 } } },
    ],
  },
  flue: {
    faction: 'keeper',
    size: 2,
    hp: 700,
    cost: { stone: 100, iron: 40, fungus: 60 },
    buildTime: 18,
    era: 2,
    near: Tile.Lava,
    attack: { damage: 8, range: 6, cooldown: 0.5, cone: 70, ignite: true },
    garrison: true,
    upgrades: [{ cost: { stone: 120, iron: 60 }, time: 25, era: 2 }],
    masteredBy: 'boneMastery',
    trait: { tar: 2 },
    awakening: { cone: 120 },
    branches: [
      { cost: { gold: 100, crystal: 40 }, time: 30, era: 3, attack: { cone: 90, burningGround: 3 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { burningGround: 5 } } },
      { cost: { fungus: 150, crystal: 40 }, time: 30, era: 3, attack: { ignite: false, poison: 2 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { poison: 3 } } },
    ],
  },
  prism: {
    faction: 'keeper',
    size: 2,
    hp: 500,
    cost: { crystal: 75, gold: 100 },
    buildTime: 20,
    era: 3,
    on: Tile.CrystalFloor,
    requires: 'runecraft',
    attack: { damage: 22, range: 12, cooldown: 2.5, magic: true, air: true, chain: 2, blind: 2 },
    garrison: true,
    upgrades: [{ cost: { crystal: 100, gold: 100 }, time: 30, era: 3 }],
    masteredBy: 'arcaneMastery',
    trait: { chain: 1 },
    awakening: { every: 20, blind: 3 },
    branches: [
      { cost: { crystal: 150, gold: 150 }, time: 35, era: 3, attack: { chain: 6, preferFlyers: true }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { blind: 3 } } },
      { cost: { crystal: 150, gold: 150 }, time: 35, era: 3, attack: { damage: 120, cooldown: 4.5, range: 20, chain: 0, flyerMul: 2 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { flyerMul: 3 } } },
    ],
  },
  eye: {
    faction: 'keeper',
    size: 4,
    hp: 800,
    cost: { souls: 60, gold: 150 },
    buildTime: 35,
    era: 4,
    near: Tile.Chasm,
    attack: { damage: 60, range: 22, cooldown: 4.5, magic: true, air: true },
    garrison: true,
    upgrades: [{ cost: { souls: 80, gold: 100 }, time: 35, era: 4 }],
    masteredBy: 'arcaneMastery',
    trait: { reveal: true },
    awakening: { execute: 0.15 },
    branches: [
      { cost: { souls: 80, gold: 200 }, time: 40, era: 4, attack: { damage: 240, cooldown: 6, global: true, reap: true }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { cooldown: 4.5 } } },
      { cost: { souls: 80, gold: 200 }, time: 40, era: 4, attack: { damage: 55, chain: 5, stun: 0.4 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { damage: 62, stun: 0.6 } } },
    ],
  },
  spear: {
    faction: 'keeper',
    size: 2,
    hp: 500,
    cost: { stone: 120, gold: 80, crystal: 20 },
    buildTime: 25,
    era: 3,
    attack: { damage: 40, range: 14, cooldown: 4, pierce: 0.6 },
    garrison: true,
    upgrades: [{ cost: { stone: 150, gold: 100, crystal: 40 }, time: 30, era: 3 }],
    masteredBy: 'boneMastery',
    trait: { range: 1 },
    awakening: { pierceRock: 1 },
    branches: [
      { cost: { stone: 150, crystal: 80 }, time: 35, era: 3, attack: { damage: 110, cooldown: 6, range: 18, charge: { max: 3, time: 6 } }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { charge: { max: 4, time: 6 } } } },
      { cost: { gold: 150, crystal: 80 }, time: 35, era: 3, attack: { damage: 8, cooldown: 0.5, magic: true, ramp: { max: 3, time: 5 } }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { ramp: { max: 4, time: 5 } } } },
    ],
  },
  maw: {
    faction: 'keeper',
    size: 4,
    hp: 3000,
    cost: { stone: 150, fungus: 120, crystal: 40 },
    buildTime: 30,
    era: 3,
    on: Tile.Mud,
    attack: { damage: 0, range: 4, cooldown: 1, swallow: 1, digest: 0.18 },
    garrison: true,
    upgrades: [{ cost: { stone: 120, crystal: 60 }, time: 35, era: 3 }],
    masteredBy: 'earthMastery',
    trait: { digest: 0.25 },
    awakening: { champions: 4 },
    branches: [
      { cost: { fungus: 150, crystal: 60 }, time: 40, era: 3, attack: { swallow: 3, digest: 0.2 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { swallow: 4, digest: 0.3 } } },
      { cost: { stone: 120, gold: 80, crystal: 60 }, time: 40, era: 3, attack: { swallow: 2, digest: 0.22, spit: 5, spitTiles: 8, acid: 3, fear: 3 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, attack: { digest: 0.27 } } },
    ],
  },
  spikes: { faction: 'keeper', size: 1, hp: 300, cost: { stone: 15, gold: 10 }, buildTime: 3, era: 1, trap: { damage: 120, radius: 0, rearm: 4 }, upgrades: [{ cost: { stone: 20, iron: 15 }, time: 10, era: 2, trap: { damage: 180 } }] },
  tar: { faction: 'keeper', size: 1, hp: 300, cost: { stone: 15, fungus: 15 }, buildTime: 3, era: 1, unlockWave: 1, trap: { damage: 0, radius: 0, rearm: 0, slow: 3, slowMul: 0.5, tar: true }, upgrades: [{ cost: { fungus: 25, iron: 10 }, time: 10, era: 2, trap: { slow: 5 } }] },
  vent: { faction: 'keeper', size: 1, hp: 300, cost: { stone: 20, gold: 15 }, buildTime: 4, era: 1, unlockWave: 8, trap: { damage: 0, radius: 3, rearm: 10, ignite: true }, upgrades: [{ cost: { gold: 20, iron: 10 }, time: 10, era: 2, trap: { radius: 4 } }] },
  spore: { faction: 'keeper', size: 1, hp: 300, cost: { stone: 20, fungus: 20, iron: 10 }, buildTime: 4, era: 2, trap: { damage: 0, radius: 2.5, rearm: 12, poison: 3 }, upgrades: [{ cost: { fungus: 30, iron: 15 }, time: 10, era: 2, trap: { radius: 3.5 } }] },
  pitfall: {
    faction: 'keeper',
    size: 1,
    hp: 300,
    cost: { stone: 30, iron: 15 },
    buildTime: 4,
    era: 2,
    trap: { damage: 0, radius: 0, rearm: 0, pit: { minMaxHp: 300, root: 4, hpShare: 0.15, redig: 6 } },
    upgrades: [{ cost: { stone: 25, iron: 20 }, time: 10, era: 2, trap: { pit: { minMaxHp: 300, root: 6, hpShare: 0.15, redig: 6 } } }],
  },
  shrine: {
    faction: 'keeper',
    size: 2,
    hp: 400,
    cost: { stone: 80, gold: 60, iron: 40 },
    buildTime: 15,
    era: 2,
    shrine: { range: 6, haste: 0.15, reach: 0, plunder: 0 },
    upgrades: [{ cost: { stone: 100, iron: 50 }, time: 25, era: 2 }],
    masteredBy: 'earthMastery',
    branches: [
      { cost: { stone: 120, iron: 60 }, time: 30, era: 2, attack: {}, shrine: { haste: 0, reach: 2 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, shrine: { reach: 3 } } },
      { cost: { gold: 120, iron: 60 }, time: 30, era: 2, attack: {}, shrine: { haste: 0, plunder: 5 }, mastery: { cost: { souls: 80, gold: 150 }, time: 40, era: 4, shrine: { plunder: 8 } } },
    ],
  },
  watch: { faction: 'keeper', size: 2, hp: 250, cost: { stone: 30, gold: 20 }, buildTime: 8, era: 1, unlockWave: 8, watch: { reveal: 10, rally: 15 } },
};

export const KEEPER_BUILDINGS: BuildingKind[] = ['burrow', 'farm', 'quarry', 'mine', 'storage', 'relay', 'watch', 'shrine', 'archive', 'bonetower', 'hextower', 'totem', 'drum', 'geyser', 'mortar', 'flue', 'magma', 'prism', 'spear', 'eye', 'maw', 'spikes', 'tar', 'vent', 'spore', 'pitfall'];

export interface TechDef {
  cost: Cost;
  time: number;
  /** Research other than the eras also needs an Archive of level `era - 1`, whose upgrades wait for the same eras. */
  era: number;
  requires?: TechId;
  /** Researchable only while a built tower of yours deals hits of this line. */
  line?: TowerLine;
}

export const TECHS: Record<TechId, TechDef> = {
  era2: { cost: { gold: 300, fungus: 300, stone: 200 }, time: 40, era: 1 },
  era3: { cost: { gold: 600, fungus: 500, iron: 150 }, time: 60, era: 2, requires: 'era2' },
  era4: { cost: { gold: 1000, crystal: 120 }, time: 80, era: 3, requires: 'era3' },
  tireless: { cost: { fungus: 150, gold: 100, iron: 30 }, time: 30, era: 2 },
  bigPacks: { cost: { fungus: 100, stone: 100, iron: 20 }, time: 25, era: 2 },
  ladenPacks: { cost: { fungus: 200, gold: 150, crystal: 40 }, time: 40, era: 3, requires: 'bigPacks' },
  fungalBloom: { cost: { fungus: 150, gold: 50, iron: 20 }, time: 30, era: 2 },
  sporecraft: { cost: { fungus: 200, gold: 100, iron: 30 }, time: 35, era: 2 },
  runecraft: { cost: { crystal: 50, gold: 200 }, time: 45, era: 3 },
  claws1: { cost: { iron: 100, gold: 100 }, time: 35, era: 2 },
  hide1: { cost: { iron: 120, gold: 80 }, time: 35, era: 2 },
  claws2: { cost: { gold: 200, crystal: 60 }, time: 45, era: 3, requires: 'claws1' },
  hide2: { cost: { gold: 150, crystal: 70 }, time: 45, era: 3, requires: 'hide1' },
  drilledCrews: { cost: { iron: 120, gold: 100 }, time: 35, era: 2 },
  veterans: { cost: { gold: 180, crystal: 50 }, time: 45, era: 3, requires: 'drilledCrews' },
  bondedCrews: { cost: { souls: 60, gold: 150 }, time: 50, era: 4, requires: 'veterans' },
  battleLore: { cost: { iron: 100, gold: 120 }, time: 35, era: 2 },
  serratedBolts: { cost: { iron: 100, gold: 100 }, time: 35, era: 2 },
  heavyShells: { cost: { iron: 120, stone: 100 }, time: 35, era: 2, requires: 'serratedBolts' },
  skyBarbs: { cost: { gold: 150, crystal: 50 }, time: 45, era: 3, requires: 'heavyShells' },
  focus: { cost: { gold: 120, iron: 60 }, time: 35, era: 2 },
  unweaving: { cost: { gold: 150, crystal: 40 }, time: 45, era: 3, requires: 'focus' },
  lingeringHex: { cost: { gold: 150, crystal: 60 }, time: 45, era: 3, requires: 'unweaving' },
  venomBolts: { cost: { fungus: 150, iron: 40 }, time: 30, era: 2, line: 'poison' },
  virulence: { cost: { fungus: 200, crystal: 40 }, time: 40, era: 3, requires: 'venomBolts' },
  contagion: { cost: { souls: 50, fungus: 150 }, time: 45, era: 4, requires: 'virulence' },
  pitch: { cost: { stone: 80, iron: 60 }, time: 30, era: 2, line: 'fire' },
  wildfire: { cost: { gold: 150, crystal: 50 }, time: 40, era: 3, requires: 'pitch' },
  inferno: { cost: { souls: 50, gold: 150 }, time: 45, era: 4, requires: 'wildfire' },
  stormRods: { cost: { gold: 120, iron: 60 }, time: 30, era: 2, line: 'lightning' },
  conductors: { cost: { gold: 150, crystal: 50 }, time: 40, era: 3, requires: 'stormRods' },
  overcharge: { cost: { souls: 50, gold: 150 }, time: 45, era: 4, requires: 'conductors' },
  corrodedSpikes: { cost: { iron: 100, stone: 80 }, time: 30, era: 2, line: 'acid' },
  deepRot: { cost: { souls: 40, gold: 120 }, time: 40, era: 4, requires: 'corrodedSpikes' },
  soulHarvest: { cost: { souls: 60, gold: 200 }, time: 45, era: 4, line: 'reap' },
  graveCall: { cost: { souls: 60, gold: 150 }, time: 45, era: 4, requires: 'soulHarvest' },
  deeperTar: { cost: { fungus: 100, stone: 80, iron: 30 }, time: 30, era: 2 },
  resonance: { cost: { stone: 150, iron: 60 }, time: 35, era: 2, requires: 'deeperTar' },
  quicksand: { cost: { gold: 150, crystal: 40 }, time: 40, era: 3, requires: 'resonance' },
  bedrock: { cost: { stone: 200, crystal: 50 }, time: 45, era: 3, requires: 'quicksand' },
  boneMastery: { cost: { souls: 80, gold: 200 }, time: 60, era: 4, requires: 'skyBarbs' },
  arcaneMastery: { cost: { souls: 80, gold: 200 }, time: 60, era: 4, requires: 'lingeringHex' },
  earthMastery: { cost: { souls: 80, stone: 200 }, time: 60, era: 4, requires: 'bedrock' },
};

/** What each research does, by the number it changes. */
export const TECH_EFFECTS = {
  /** Added to `CONFIG.garrisonDamageShare`. */
  drilledCrews: { share: 0.1 },
  /** Creatures in a tower count as at least this rank. */
  veterans: { rank: 1 },
  /** Multiplier on every crew perk. */
  bondedCrews: { perkMul: 1.5 },
  /** Multiplier on all tower XP gained. */
  battleLore: { xpMul: 1.5 },
  /** Armour the hits of physical towers ignore. */
  serratedBolts: { armor: 2 },
  /** Tiles added to the splash of physical towers. */
  heavyShells: { splash: 0.5 },
  /** Damage multiplier of physical towers against flyers. */
  skyBarbs: { flyerMul: 1.25 },
  /** Tiles added to the range of magic towers. */
  focus: { range: 1 },
  /** Ward the hits of magic towers ignore. */
  unweaving: { ward: 0.15 },
  /** Multiplier on how long Mark, poison and fire last. */
  lingeringHex: { durationMul: 1.5 },
  /** Poison stacks every Bone Tower hit adds. */
  venomBolts: { poison: 1 },
  virulence: { maxStacks: 7 },
  pitch: { burnTime: 4 },
  wildfire: { burnSpread: 2.5 },
  /** Damage multiplier of physical towers on burning heroes. */
  inferno: { damageMul: 1.2 },
  /** Seconds every Hex Tower and Prism Tower hit stuns. */
  stormRods: { stun: 0.2 },
  /** Jumps added to the chain of lightning towers. */
  conductors: { jumps: 1 },
  /** Seconds a stunned hero cannot be stunned again. */
  overcharge: { immunity: 1.5 },
  /** Acid every Spike Trap adds. */
  corrodedSpikes: { acid: 2 },
  deepRot: { cap: 7 },
  graveCall: { raiseDeadTime: 25 },
  deeperTar: { slowMul: 0.45 },
  /** Tiles added to every Ember Shrine's range. */
  resonance: { range: 2 },
  /** Seconds added to every root. */
  quicksand: { root: 1 },
  bedrock: { fortifiedDigMul: 6 },
};

/** The element a tower's hits are made of: fire if they set heroes or ground alight, poison if they poison, lightning if they stun. */
export function attackElement(a: TowerAttack): Element | undefined {
  if (a.ignite || a.burningGround) return 'fire';
  if (a.poison) return 'poison';
  if (a.stun) return 'lightning';
  return undefined;
}

/** Whether the keeper's building falls into ruin when wrecked instead of being destroyed. */
export function leavesRuin(kind: BuildingKind): boolean {
  return !!BUILDINGS[kind].attack || !!BUILDINGS[kind].ruins;
}

/** Whether the attack deals hits of this line of research. */
export function attackHasLine(a: TowerAttack, line: TowerLine): boolean {
  return line === 'acid' ? !!a.acid : line === 'reap' ? !!a.reap : attackElement(a) === line;
}

/** Seconds a Digling needs to dig out a tile of this kind. */
export function digWorkFor(t: Tile): number {
  return t === Tile.Gold
    ? CONFIG.digWork.gold
    : t === Tile.Iron
      ? CONFIG.digWork.iron
      : t === Tile.Fortified
        ? CONFIG.digWork.fortified
        : t === Tile.Granite
          ? CONFIG.digWork.granite
          : t === Tile.Crystal
            ? CONFIG.digWork.crystal
            : t === Tile.IronLode
              ? CONFIG.digWork.ironLode
              : t === Tile.CrystalLode
                ? CONFIG.digWork.crystalLode
                : CONFIG.digWork.rock;
}

export const UNIT_ERA: Partial<Record<UnitKind, number>> = { shade: 2, warlock: 2, horror: 3, fiend: 4 };

/** The Ember Core's era advances, researched one after another. */
export const ERA_TECHS: TechId[] = ['era2', 'era3', 'era4'];

/** What a thief grabs first: the rarest resource you have, falling back to the basics only when no rare ones are stored. */
export const THIEF_PRIORITY: Resource[] = ['souls', 'crystal', 'iron', 'gold', 'fungus', 'stone'];

/** The era whose buildings first need this resource: era 1 means a basic, replenishable resource; later ones are rare. */
export const RESOURCE_ERA: Record<Resource, number> = { gold: 1, stone: 1, fungus: 1, iron: 2, crystal: 3, souls: 4 };

export const CONFIG = {
  startResources: { gold: 200, stone: 400, iron: 0, fungus: 200, souls: 0, crystal: 0 } as Record<Resource, number>,
  startDiglings: 5,
  /** Seconds the Core takes to grow back each lost Digling. */
  diglingRefill: 10,
  /** Diglings take no population; instead each one owned, held or queued makes the next cost this much more fungus. */
  diglingBaseCost: 50,
  diglingCostStep: 15,
  maxPop: 100,
  queueLimit: 5,

  /** The lodes by the hero portal never run out, but yield several times less for the work than a vein. */
  digWork: { rock: 0.75, gold: 1, iron: 1.25, fortified: 3, granite: 3.75, crystal: 1.5, ironLode: 3.5, crystalLode: 5 },
  digYield: { rock: 2, gold: 20, iron: 20, crystal: 10, ironLode: 2, crystalLode: 1 },
  carry: { gold: 60, stone: 15, iron: 90, fungus: 25, souls: 0, crystal: 40 } as Record<Resource, number>,
  /** Fungus every fighter eats per second for each population slot it takes; Diglings eat nothing. */
  fighterUpkeep: 0.4,
  /** Share of their damage starving fighters still deal. */
  hungryDamageMul: 0.5,
  /** Seconds of Digling work that bring in one `farmYield` (or `quarryYield`) of what the farm has grown. */
  farmWork: 6,
  farmYield: 15,
  quarryYield: 20,
  /** What a powered farm or quarry grows each second into its own stock, and the most that stock holds: more farms, not more Diglings, bring in more. */
  farmGrowth: { fungus: 0.5, stone: 0.4 } as Partial<Record<Resource, number>>,
  farmStock: { fungus: 60, stone: 80 } as Partial<Record<Resource, number>>,
  /** Ore a powered Mine draws each second from a vein in reach, which it slowly turns back into plain rock instead of digging it open; a lode never runs out but gives less. */
  mineGrowth: { iron: 6 / 60, crystal: 3 / 60 } as Partial<Record<Resource, number>>,
  mineLodeGrowth: { iron: 3 / 60, crystal: 1.5 / 60 } as Partial<Record<Resource, number>>,
  mineStock: 40,
  /** Ore a Digling hauls out of a Mine's stock per `farmWork` seconds of work. */
  mineYield: 20,
  /** Fungus the Ember Core grows on its own each second, paid in chunks like Burrow gold, so the opening never stalls before the first farm. */
  coreFungus: 12 / 60,
  /** Gold every finished, powered Burrow earns per second: the steady gold income. */
  burrowGold: 30 / 60,
  /** Seconds between a Burrow's payouts: one visible chunk instead of a silent trickle. A whole number of gold at every Burrow level, so rounding never skews the rate. */
  burrowPayInterval: 10,
  /** Stone every Burrow you already have adds to the price of the next. */
  burrowCostStep: 35,
  demolishRefund: 0.5,
  /** Share of a building's base cost, basic resources only, that moving it costs. */
  moveCostShare: 0.25,

  aggroRange: 12,
  heroAggroRange: 10,
  /**
   * Raiding heroes only leave their route for what stands this close, creatures that attacked them within `heroGrudgeTime` seconds, or their own prey; otherwise any cheap building would be a decoy.
   * Towers that shoot them only draw sappers off the route, so a tower set back from the road survives and the danger is what slips past to the Core.
   */
  heroPathAggroRange: 3,
  heroGrudgeTime: 5,
  guardRadius: 8,
  heroDigWork: 2,
  /** Route cost of smashing through one of your buildings: heroes only do it when there is no way to walk or dig around. */
  heroSmashCost: 60,
  /** How many times longer heroes take to tunnel through fortified earth. */
  fortifiedDigMul: 4,
  /** How many times longer heroes take to tunnel through granite. */
  graniteDigMul: 3,
  /** Damage per second to anyone standing next to lava. */
  lavaDps: 8,
  lavaPathPenalty: 3,
  fillWork: 1,
  /** At least what digging the tile out yields again, so filling and re-digging is never a stone mine. */
  fillCost: { stone: 4 } as Cost,
  fortifyWork: 1.5,
  fortifyCost: { stone: 5 } as Cost,
  /** Diglings run home when a hero comes this close. */
  diglingFleeRange: 10,
  regenRate: 0.02,
  regenRadius: 6,
  retreatThreshold: 0.3,


  /** Damage share a tower adds against a hero held by one of `comboStatuses` that another tower or trap put on it, so mixed defences beat a stack of one kind. */
  comboBonus: 0.25,
  comboStatuses: ['slow', 'root', 'stun', 'wet', 'grounded', 'blind', 'mark', 'fear'] as StatusKind[],
  /** Siege engines go for the tower with the most other towers within this many tiles, so a tight cluster draws them and their splash. */
  siegeClusterRadius: 4,
  /** Share of max HP a powered tower or Archive mends a second, also as a ruin; a ruin rises again at `towerReviveShare` of its max HP. */
  towerRegen: 0.005,
  towerReviveShare: 0.25,
  /** A tower's damage share at no HP left, rising evenly to all of it at full HP, so a tower back from ruin takes a while to hit hard again. */
  woundedDamageMin: 0.4,
  /** Share of a garrisoned creature's damage per second the tower adds to its main target, scaled to the tower's own firing rate. */
  garrisonDamageShare: 0.3,
  /** From the era `crewNeededFromEra` on, an empty tower only fires at this share of its damage: towers need a crew to be a real threat. Before, a crew is only a bonus, so the opening has one thing less to learn. */
  unmannedDamageMul: 0.6,
  crewNeededFromEra: 2,
  /** The spells can be cast once this wave has been sent. */
  spellsUnlockWave: 1,
  /** What each creature lends the tower it mans at rank 0; creatures of the same kind add up. */
  crewPerks: {
    gnasher: { hp: 0.3, repair: 0.01 },
    shade: { haste: 0.15 },
    warlock: { range: 1 },
    horror: { hp: 0.6 },
    fiend: { heavy: 1 },
  } as Partial<Record<UnitKind, CrewPerk>>,
  /** A crew of more than one kind lends each perk only at this share. */
  mixedCrewMul: 0.75,
  /** Kills a creature must share in from inside a tower to reach rank 1, 2 and 3. */
  crewRankXp: [3, 8, 16],
  /** How strongly a creature lends its perk at rank 0 to 3. */
  crewRankMul: [1, 1.25, 1.5, 2],
  /** Every this many main shots, a Fiend's tower hits harder by its heavy share. */
  fiendEvery: 4,
  /** Tower XP for rank 1 to 5; a tower ranks at most one above the Core's era, but keeps gaining XP past that. */
  towerRankXp: [5, 15, 35, 70, 120],
  /** Share of damage every tower rank adds. */
  towerRankDamage: 0.08,
  /** Share of max HP each of the `towerRankHpAt` ranks adds. */
  towerRankHp: 0.1,
  towerRankHpAt: [2, 4],
  /** Rank from which a tower has its trait: Hardened. */
  traitRank: 3,
  /** Rank from which a tower has its awakening: Ancient. */
  awakeningRank: 5,
  /** Tower XP for every second a hero carries one of these statuses from the tower, or stands silenced in its range; several at once count once. */
  towerStatusXp: 0.05,
  towerXpStatuses: ['slow', 'root', 'blind', 'grounded', 'mark', 'fear'] as StatusKind[],
  /** Tower XP every tower that damaged a champion earns when it falls. */
  championTowerXp: 5,
  /** A Gnasher only patches up its tower while no hero is this close. */
  crewRepairSafeRange: 6,
  upgradeDamageMul: 1.5,
  upgradeRange: 2,
  upgradeHpMul: 1.5,
  /** How far a chained bolt can leap from one hero to the next. */
  chainJump: 5,
  /** Lightning stuns a Wet hero this many times as long. */
  wetStunMul: 2,
  /** Lightning jumps on this many more times from a Wet hero. */
  wetExtraJumps: 2,

  heartPowerRadius: 15,
  heartPowerPerEra: 4,
  linkHp: 200,
  /** Seconds one Digling needs to repair a link from broken to whole. */
  linkRepairTime: 8,
  /** Seconds one Digling needs to repair a farm, quarry, Mine or Burrow from nothing to whole. */
  towerRepairTime: 20,
  /** Diglings only repair a building or re-dig a pit while no hero is this close to it. */
  towerRepairSafeRange: 12,
  /** Share of max HP an unpowered building loses per second. */
  unpoweredDecay: 0.004,

  handCapacity: 8,

  idleSearchInterval: 0.5,
  repathInterval: 0.5,
  shotLifetime: 0.35,

  /** The mana cap, plus this much more for every era past the first. */
  manaMax: 100,
  manaMaxPerEra: 25,
  manaStart: 50,
  /** Mana the Ember Core makes per second, plus this much more for every era past the first. */
  manaRegen: 1,
  manaRegenPerEra: 0.25,
  /** Souls to empower a spell to level 2, then level 3. */
  spellEmpowerCost: [30, 60],
  /** Spell slots by the Core's era, first era first. */
  spellSlots: [1, 2, 3, 4],
  /** The spells in the slots when a run starts. */
  spellStart: ['snare'] as SpellKind[],
  /** Share of speed a Deluge's slow takes. */
  delugeSlow: 0.3,
  /** Tower XP multiplier while an Ember Surge lasts. */
  surgeXpMul: 2,
  /** Share of its own max HP a hero caught by Heartfire takes on top of the spell's power. */
  heartfireHpShare: 0.1,
  /** Wave from which thieves join the raids, and how much of each resource a thief can carry off in one trip. */
  thievesFrom: 13,
  /** Wave from which Pillagers join the raids, one more every `pillagersEvery` waves. */
  pillagersFrom: 17,
  pillagersEvery: 6,
  /** Share of its max HP below which a farm, quarry, Mine or Burrow stops producing until Diglings mend it. */
  producerDamagedShare: 0.5,
  thiefLoot: { souls: 20, crystal: 25, iron: 40, gold: 60, stone: 60, fungus: 60 } as Record<Resource, number>,
  /** Tiles per second a dropped Core shard drifts back home, and how close a hero must come to snatch it. */
  shardReturnSpeed: 0.6,
  shardPickupRange: 1.6,
  /** Speed multiplier for a hero lugging a Core shard home. */
  shardCarrierSpeedMul: 0.7,
  /** How close any hero, archers included, must come to the Ember Core to tear a shard out of it. */
  breachReach: melee,
  /** Seconds before the first wave; a run now opens with few buildings, so less time is needed to set up. */
  waveFirst: 150,
  /** Seconds of calm between a cleared wave and the next. */
  waveBreak: 60,
  /** The next wave comes at the latest this many seconds after the previous one, so a straggler cannot stall the game. */
  waveMaxInterval: 120,
  /** Sizes each wave's theme: half of this budget, in `ROSTER` costs. */
  waveBudget: 4,
  waveBudgetGrowth: 2.5,
  /** Share of a wave's budget its theme may take, so no theme floods a wave; the second theme may take as much again. */
  waveThemeShare: 1 / 3,
  /** A burrowed hero comes up once it is this close to the Ember Core. */
  burrowSurfaceRange: 14,
  /** Wave from which every wave has a second theme. */
  secondThemeFrom: 13,
  /**
   * The first step of the curve the waves follow after the opening, in effective HP: every hero's HP weighed up by its armour against a `waveArmorHit` blow, plus what Shielded absorbs.
   * Each later step is `waveStrengthStep` of that bigger, times `waveStrengthGrowth` compounded, so the climb starts gently and never levels off.
   */
  waveStrength: 655,
  waveStrengthStep: 0.2,
  waveStrengthGrowth: 1.075,
  waveArmorHit: 14,
  /** However thick its armour, a hero never weighs more than this many times its HP in a wave's strength, so one armoured champion cannot eat a whole wave. */
  waveArmorMaxMul: 2,
  /** Every hero of curve step s has this to the power of s - 1 times its normal HP; the rest of a wave's growth is more heroes. */
  waveHpGrowth: 1.05,
  /**
   * The opening, so a lone Bone Tower holds wave 1: the waves before `openingEnd` climb from `openingStrength` effective HP, their heroes from `openingHpMul` of their HP,
   * up to curve step `openingEnd - openingShift`, which wave `openingEnd` is; from there wave n is step n - `openingShift`.
   */
  openingEnd: 10,
  openingShift: 5,
  openingStrength: 128,
  openingHpMul: 0.4,
  /** Seconds between heroes of one wave leaving the base, so they file along the route. */
  waveSpawnInterval: 0.6,
  championsFrom: 10,
  championEvery: 5,
  championMoreEvery: 25,
  championHpMul: 3,
  championBounty: 60,
  /** When a champion falls, every hero of its wave is Shaken: this much slower for `shakenTime` seconds. */
  shakenSlow: 0.2,
  shakenTime: 5,
  /** Wave from which every wave gets a modifier, one more every `modifierEvery` waves. */
  modifiersFrom: 15,
  modifierEvery: 6,
  armoredArmor: 3,
  wardedWard: 0.3,
  /** Share of max HP a regenerating hero heals per second. */
  regeneratingRate: 0.01,
  /** Damage a burning hero takes once a second, through armor and ward, and how long a fire lasts. */
  burnDamage: 10,
  burnTime: 3,
  /** Once a second a burning hero sets the nearest hero within this many tiles alight. */
  burnSpread: 1.5,
  /** Seconds a hero stays tarred after leaving a Tar Pit, and how much harder a fire it catches meanwhile burns. */
  tarredTime: 4,
  tarredFireMul: 2,
  hastedSpeedMul: 1.2,
  /** Damage each Shielded hero absorbs before it loses HP. */
  shieldedAbsorb: 60,
  /** Damage per second each poison stack deals, past armor and ward; every new stack restarts `poisonDuration`. */
  poisonDps: 4,
  poisonDuration: 6,
  /** Share of every heal a poisoned hero still receives. */
  poisonHealMul: 0.5,
  /** How many times the burn or poison damage a hero weak to it takes. */
  weaknessMul: 1.5,
  /** Damage multiplier on a Marked hero, for every source. */
  markDamageMul: 1.25,
  /** Seconds a hero who set off a trap stays Exposed, taking `exposedDamageMul` damage from towers. */
  exposedTime: 4,
  exposedDamageMul: 1.2,
  /** A trap on a choke point re-arms `rearmSpeed` times as fast and hits `power` times as hard: damage, slow, poison stacks and root. */
  chokeTrap: { rearmSpeed: 2, power: 1.5 },
  /** Reaping damage grows by the share of HP the target is missing, up to this multiplier. */
  reapMaxMul: 2,
  /** A reaping kill on a hero below this share of its max HP yields `reapSoulMul` times the souls. */
  reapSoulBelow: 0.15,
  reapSoulMul: 1.5,
  /** A Marked hero that dies rises as a skeleton with this share of its max HP and damage for `raiseDeadTime` seconds, unless a living Priest stands within `raiseDeadPriestRange` tiles. */
  raiseDeadShare: 0.5,
  raiseDeadTime: 15,
  raiseDeadPriestRange: 7,
  /** Gold for each live hero of the latest wave when you call the next one early. */
  callEarlyGoldPerHero: 3,
  /** Gold for every second of the wait skipped when you call a wave before the first one or during a break. */
  callEarlyGoldPerSecond: 0.25,
  /** Gold a perfect wave (no Core shard got away) pays for every wave of the perfect streak it extends, up to `perfectStreakMax`. */
  perfectWaveGold: 15,
  perfectStreakMax: 5,
  /** Share the call-early gold grows by for every wave of the perfect streak, up to `perfectStreakMax`. */
  streakCallShare: 0.2,
  heroDamageGrowth: 1 / 120,
  /** Heroes walking faster than this count as fast in the trait icons. */
  fastSpeed: 3.5,
  /** Hero weight one tile holds: heroes on foot queue up where the way is narrow. */
  crowdCapacity: 2,
  /** A hero that waited this many seconds within the last `crowdedWindow` seconds counts as crowded. */
  crowdedWait: 0.5,
  crowdedWindow: 1,
  /** Seconds a hero must stay crowded before it starts digging the narrow way wider. */
  jamDigDelay: 2,
  /** Tiles one hero digs out per jam. */
  jamDigMax: 2,
  /** Open route tiles at most this many tiles across are shown as choke points. */
  chokeWidth: 2,
};
