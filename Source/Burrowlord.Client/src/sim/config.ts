import { Tile, type SpellKind, type BuildingKind, type ChampionId, type Cost, type Faction, type Resource, type TechId, type Unit, type UnitKind } from './types';

export interface UnitStats {
  name: string;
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
  /** Size of the shard a hero tears out of the Ember Core: Core HP lost only if the shard reaches the hero portal. */
  breach?: number;
}

const melee = 1.3;

export const UNIT_STATS: Record<UnitKind, UnitStats> = {
  digling: { name: 'Digling', faction: 'keeper', hp: 60, damage: 0, armor: 0, range: melee, speed: 2.6, cooldown: 1, pop: 1, cost: { fungus: 50 }, trainTime: 10, souls: 0 },
  gnasher: { name: 'Gnasher', faction: 'keeper', hp: 200, damage: 18, armor: 2, range: melee, speed: 1.9, cooldown: 1.1, pop: 1, cost: { fungus: 60, gold: 20 }, trainTime: 14, souls: 0 },
  shade: { name: 'Shade', faction: 'keeper', hp: 120, damage: 22, armor: 0, range: melee, speed: 3, cooldown: 0.8, pop: 1, cost: { fungus: 40, gold: 40, iron: 20 }, trainTime: 14, souls: 0 },
  warlock: { name: 'Warlock', faction: 'keeper', hp: 90, damage: 14, armor: 0, range: 4.5, speed: 1.7, cooldown: 1.6, pop: 1, cost: { gold: 50, iron: 30 }, trainTime: 18, souls: 0, magic: true },
  horror: { name: 'Horror', faction: 'keeper', hp: 600, damage: 40, armor: 4, range: 1.5, speed: 1.4, cooldown: 1.8, pop: 3, cost: { fungus: 150, gold: 50, crystal: 30 }, trainTime: 30, souls: 0 },
  fiend: { name: 'Fiend', faction: 'keeper', hp: 500, damage: 45, armor: 3, range: melee, speed: 2.4, cooldown: 1, pop: 2, cost: { souls: 40, gold: 100 }, trainTime: 30, souls: 0 },
  squire: { name: 'Squire', faction: 'hero', hp: 150, damage: 13, armor: 1, range: melee, speed: 1.6, cooldown: 1, pop: 1, cost: {}, trainTime: 10, souls: 3, breach: 5 },
  archer: { name: 'Archer', faction: 'hero', hp: 90, damage: 11, armor: 0, range: 4.5, speed: 1.8, cooldown: 1.4, pop: 1, cost: {}, trainTime: 12, souls: 3, breach: 5 },
  priest: { name: 'Priest', faction: 'hero', hp: 100, damage: 0, armor: 0, range: 3.5, speed: 1.6, cooldown: 1.5, pop: 1, cost: {}, trainTime: 15, souls: 5, heal: 12, breach: 5 },
  dwarf: { name: 'Dwarf', faction: 'hero', hp: 130, damage: 12, armor: 2, range: melee, speed: 2, cooldown: 1, pop: 1, cost: {}, trainTime: 12, souls: 4, digMul: 0.35, breach: 8 },
  paladin: { name: 'Paladin', faction: 'hero', hp: 380, damage: 26, armor: 4, range: melee, speed: 1.4, cooldown: 1.3, pop: 1, cost: {}, trainTime: 20, souls: 10, ward: 0.5, breach: 15 },
  knight: { name: 'Knight', faction: 'hero', hp: 320, damage: 20, armor: 7, range: melee, speed: 1.25, cooldown: 1.3, pop: 1, cost: {}, trainTime: 20, souls: 8, breach: 10 },
  scout: { name: 'Scout', faction: 'hero', hp: 70, damage: 8, armor: 0, range: melee, speed: 3.4, cooldown: 0.9, pop: 1, cost: {}, trainTime: 8, souls: 2, breach: 3 },
  gryphon: { name: 'Gryphon Rider', faction: 'hero', hp: 180, damage: 16, armor: 1, range: melee, speed: 2.4, cooldown: 1.1, pop: 1, cost: {}, trainTime: 18, souls: 7, flying: true, breach: 10 },
  thief: { name: 'Thief', faction: 'hero', hp: 80, damage: 0, armor: 0, range: melee, speed: 3, cooldown: 1, pop: 1, cost: {}, trainTime: 8, souls: 3 },
  ram: { name: 'Battering Ram', faction: 'hero', hp: 900, damage: 60, armor: 6, range: melee, speed: 0.9, cooldown: 2.5, pop: 1, cost: {}, trainTime: 30, souls: 12, siege: true, breach: 25 },
};

export function unitName(u: Unit): string {
  return u.champion ? CHAMPIONS[u.champion].name : UNIT_STATS[u.kind].name;
}

export interface ChampionDef {
  name: string;
  kind: UnitKind;
  trait: string;
  /** Damage multiplier against buildings, and how much faster it tunnels through walls. */
  siegeMul?: number;
  /** Once, when it drops to half health, fully heals every hero within this radius. */
  healRadius?: number;
  /** Speed multiplier for every hero of its wave. */
  waveSpeedMul?: number;
}

/** A Keeper spell, per level (empowered with souls): mana cost, cooldown in seconds and strength. */
export interface SpellDef {
  name: string;
  mana: number[];
  cooldown: number[];
  /** Damage for the Ember Bolt and the Cave-in. */
  power?: number[];
  /** Cave-in reach in tiles from the target, counted in steps. */
  radius?: number[];
}

export const SPELLS: Record<SpellKind, SpellDef> = {
  bolt: { name: 'Ember Bolt', mana: [20, 18, 15], cooldown: [4, 3.5, 3], power: [80, 120, 170] },
  cavein: { name: 'Cave-in', mana: [40, 35, 30], cooldown: [20, 17, 14], power: [150, 220, 300], radius: [1, 1, 2] },
  call: { name: 'Call to Arms', mana: [30, 25, 20], cooldown: [15, 12, 9] },
};

export const SPELL_KINDS: SpellKind[] = ['bolt', 'cavein', 'call'];

export const CHAMPIONS: Record<ChampionId, ChampionDef> = {
  aldric: { name: 'Sir Aldric the Siege-breaker', kind: 'knight', trait: 'Smashes walls and buildings twice as fast.', siegeMul: 2 },
  elune: { name: 'Mother Elune', kind: 'priest', trait: 'Once, at half health, fully heals every hero around her.', healRadius: 6 },
  kestrel: { name: 'Swift Kestrel', kind: 'scout', trait: 'Her whole wave marches 40% faster.', waveSpeedMul: 1.4 },
};

/** Champions lead every `championEvery`-th wave, in this order. */
export const CHAMPION_ORDER: ChampionId[] = ['aldric', 'elune', 'kestrel'];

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
  /** Hits every hero in range at once instead of shooting. */
  aura?: boolean;
  /** Heroes in range cannot heal. */
  silence?: boolean;
}

/** One of a tower's two specialisations, picked after its level-2 upgrade; its attack stats replace the tower's. */
export interface Branch {
  name: string;
  text: string;
  cost: Cost;
  time: number;
  era: number;
  attack: Partial<TowerAttack>;
}

export interface UpgradeDef {
  name: string;
  cost: Cost;
  time: number;
  era: number;
  pop?: number;
  healRadius?: number;
  healMul?: number;
  /** Creatures the building can train from this step on. */
  trains?: UnitKind[];
}

export interface BuildingDef {
  name: string;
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
  /** Fighters standing near this building slowly heal. */
  heals?: boolean;
  trains?: UnitKind[];
  researches?: TechId[];
  attack?: TowerAttack;
  branches?: [Branch, Branch];
  /** Research needed before it can be built. */
  requires?: TechId;
  /** Must stand next to this terrain. */
  near?: Tile;
  souls?: number;
  /** How many creatures fit inside. */
  garrison?: number;
  /** Nearby towers of the same kind reinforce each other, so these are worth building in clusters. */
  links?: boolean;
  /** Level 2: always +HP (`CONFIG.upgradeHpMul`), plus the optional extra housing, healing reach and healing speed. */
  /** Upgrade steps taken one after another; each raises the level by one. */
  upgrades?: UpgradeDef[];
  /** Hidden, walkable tile that fires at heroes stepping on it: damage within `radius` (0 = only that tile), optional slow. */
  trap?: { damage: number; radius: number; rearm: number; slow?: number };
  /** Powers buildings within supply and links to every relay or the Heart within link. */
  relay?: { supply: number; link: number };
}

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  heart: { name: 'Ember Core', faction: 'keeper', size: 3, hp: 100, cost: {}, buildTime: 0, era: 1, pop: 5, storage: true, heals: true, trains: ['digling'], researches: ['era2', 'era3', 'era4'] },
  burrow: { name: 'Burrow', faction: 'keeper', size: 2, hp: 400, cost: { stone: 60 }, buildTime: 15, era: 1, pop: 5, heals: true,
    upgrades: [{ name: 'Deep Burrow', cost: { stone: 70, gold: 20 }, time: 20, era: 1, pop: 4, healRadius: 1, healMul: 1.25 }] },
  storage: { name: 'Storage Pit', faction: 'keeper', size: 2, hp: 500, cost: { stone: 50 }, buildTime: 12, era: 1, storage: true },
  farm: { name: 'Fungus Farm', faction: 'keeper', size: 2, hp: 300, cost: { stone: 40 }, buildTime: 10, era: 1, farm: 'fungus' },
  quarry: { name: 'Stone Quarry', faction: 'keeper', size: 2, hp: 400, cost: { stone: 30, gold: 30 }, buildTime: 12, era: 1, farm: 'stone' },
  relay: { name: 'Ember Brazier', faction: 'keeper', size: 1, hp: 300, cost: { stone: 40, gold: 20 }, buildTime: 10, era: 1, relay: { supply: 5, link: 9 } },
  warpit: { name: 'War Pit', faction: 'keeper', size: 3, hp: 800, cost: { stone: 120, gold: 50 }, buildTime: 25, era: 1, trains: ['gnasher'],
    upgrades: [
      { name: 'Shadow Spire', cost: { stone: 150, gold: 100, iron: 60 }, time: 30, era: 2, pop: 3, trains: ['shade', 'warlock'] },
      { name: 'Beast Den', cost: { stone: 200, gold: 100, crystal: 50 }, time: 35, era: 3, pop: 4, trains: ['horror', 'fiend'] },
    ] },
  archive: { name: 'Dark Archive', faction: 'keeper', size: 2, hp: 500, cost: { stone: 100, gold: 100, iron: 30 }, buildTime: 20, era: 2, researches: ['tireless', 'bigPacks', 'fungalBloom', 'sporecraft', 'runecraft'] },
  forge: { name: 'Forge', faction: 'keeper', size: 2, hp: 600, cost: { stone: 120, iron: 50 }, buildTime: 20, era: 2, researches: ['claws1', 'hide1', 'claws2', 'hide2'] },
  portal: { name: 'Hero Portal', faction: 'hero', size: 3, hp: 1, cost: {}, buildTime: 0, era: 1 },
  bonetower: {
    name: 'Bone Tower',
    faction: 'keeper',
    size: 1,
    hp: 600,
    cost: { stone: 80, gold: 40 },
    buildTime: 15,
    era: 1,
    attack: { damage: 10, range: 5, cooldown: 1.5, air: true },
    garrison: 3,
    links: true,
    upgrades: [{ name: 'Bone Spire', cost: { stone: 100, iron: 60 }, time: 25, era: 2 }],
    branches: [
      { name: 'Marrow Sniper', text: 'Slow, long-range shots that punch through armor.', cost: { iron: 120, gold: 80 }, time: 30, era: 2, attack: { damage: 75, range: 9.5, cooldown: 3 } },
      { name: 'Splinter Volley', text: 'Showers three heroes at once, flyers included.', cost: { stone: 120, iron: 60 }, time: 30, era: 2, attack: { damage: 12, multi: 3, cooldown: 1.2 } },
    ],
  },
  hextower: {
    name: 'Hex Tower',
    faction: 'keeper',
    size: 1,
    hp: 450,
    cost: { stone: 60, gold: 70 },
    buildTime: 15,
    era: 1,
    attack: { damage: 14, range: 4.5, cooldown: 1.6, magic: true },
    garrison: 2,
    links: true,
    upgrades: [{ name: 'Greater Hex', cost: { gold: 120, iron: 40 }, time: 25, era: 2 }],
    branches: [
      { name: 'Curse Spire', text: 'Its hexes also slow heroes to a crawl.', cost: { gold: 150, iron: 60 }, time: 30, era: 2, attack: { damage: 18, slow: 2.5 } },
      { name: 'Soul Siphon', text: 'Bolts arc between up to four heroes.', cost: { gold: 150, iron: 80 }, time: 30, era: 2, attack: { damage: 20, chain: 3 } },
    ],
  },
  mortar: {
    name: 'Spore Mortar',
    faction: 'keeper',
    size: 2,
    hp: 700,
    cost: { stone: 120, iron: 40, fungus: 60 },
    buildTime: 22,
    era: 2,
    requires: 'sporecraft',
    attack: { damage: 26, range: 7, cooldown: 3.5, splash: 1.5, minRange: 2 },
    garrison: 2,
    upgrades: [{ name: 'Heavy Mortar', cost: { stone: 150, iron: 80 }, time: 30, era: 2 }],
    branches: [
      { name: 'Plague Mortar', text: 'Wide spore clouds that slow everyone caught.', cost: { fungus: 200, crystal: 40 }, time: 35, era: 3, attack: { splash: 2.5, slow: 2 } },
      { name: 'Boulder Thrower', text: 'Crushing shells for packed, armored columns.', cost: { stone: 250, crystal: 60 }, time: 35, era: 3, attack: { damage: 85, splash: 1.2, cooldown: 4.5 } },
    ],
  },
  totem: {
    name: 'Gloom Totem',
    faction: 'keeper',
    size: 1,
    hp: 400,
    cost: { stone: 80, iron: 30 },
    buildTime: 12,
    era: 2,
    attack: { damage: 0, range: 3.5, cooldown: 1, aura: true, slow: 1.2, air: true },
    upgrades: [{ name: 'Deep Gloom', cost: { stone: 100, iron: 40 }, time: 25, era: 2 }],
    branches: [
      { name: 'Dread Totem', text: 'A far wider pall of slowing dread.', cost: { gold: 100, crystal: 40 }, time: 30, era: 3, attack: { range: 6, slow: 2 } },
      { name: 'Hush Totem', text: 'Priests in range cannot heal.', cost: { gold: 100, crystal: 40 }, time: 30, era: 3, attack: { silence: true } },
    ],
  },
  geyser: {
    name: 'Geyser Tower',
    faction: 'keeper',
    size: 1,
    hp: 500,
    cost: { stone: 90, iron: 30 },
    buildTime: 15,
    era: 2,
    near: Tile.Water,
    attack: { damage: 10, range: 4, cooldown: 3, splash: 1.5, slow: 3 },
    garrison: 2,
    upgrades: [{ name: 'Great Geyser', cost: { stone: 120, iron: 60 }, time: 25, era: 2 }],
    branches: [
      { name: 'Steam Vent', text: 'Scalding blasts that ignore armor.', cost: { gold: 80, crystal: 50 }, time: 30, era: 3, attack: { damage: 28, splash: 2, magic: true } },
      { name: 'Whirlpool', text: 'Holds a whole column in place for ages.', cost: { stone: 150, gold: 80, crystal: 30 }, time: 30, era: 3, attack: { range: 5.5, slow: 5 } },
    ],
  },
  magma: {
    name: 'Magma Cannon',
    faction: 'keeper',
    size: 2,
    hp: 900,
    cost: { stone: 150, gold: 80, crystal: 50 },
    buildTime: 30,
    era: 3,
    near: Tile.Lava,
    attack: { damage: 60, range: 6, cooldown: 4, splash: 1.5 },
    garrison: 2,
    upgrades: [{ name: 'Magma Battery', cost: { gold: 100, crystal: 60 }, time: 35, era: 3 }],
    branches: [
      { name: 'Eruption', text: 'Huge molten blasts.', cost: { gold: 100, crystal: 80 }, time: 40, era: 3, attack: { damage: 90, splash: 2.5 } },
      { name: 'Flame Jet', text: 'A constant stream of fire that melts through armor.', cost: { gold: 100, crystal: 80 }, time: 40, era: 3, attack: { damage: 16, cooldown: 0.5, range: 4.5, splash: 0, magic: true } },
    ],
  },
  prism: {
    name: 'Prism Tower',
    faction: 'keeper',
    size: 1,
    hp: 500,
    cost: { crystal: 75, gold: 100 },
    buildTime: 20,
    era: 3,
    near: Tile.Crystal,
    requires: 'runecraft',
    attack: { damage: 22, range: 6, cooldown: 1.8, magic: true, air: true, chain: 2 },
    garrison: 2,
    upgrades: [{ name: 'Focused Prism', cost: { crystal: 100, gold: 100 }, time: 30, era: 3 }],
    branches: [
      { name: 'Refractor', text: 'Light splits across up to seven heroes.', cost: { crystal: 150, gold: 150 }, time: 35, era: 3, attack: { chain: 6 } },
      { name: 'Sun Lance', text: 'A searing beam that fells the mightiest.', cost: { crystal: 150, gold: 150 }, time: 35, era: 3, attack: { damage: 95, cooldown: 3, range: 8, chain: 0 } },
    ],
  },
  eye: {
    name: 'Abyssal Eye',
    faction: 'keeper',
    size: 2,
    hp: 800,
    cost: { souls: 60, gold: 150 },
    buildTime: 35,
    era: 4,
    attack: { damage: 60, range: 11, cooldown: 3, magic: true, air: true },
    garrison: 2,
    upgrades: [{ name: 'Open Eye', cost: { souls: 80, gold: 100 }, time: 35, era: 4 }],
    branches: [
      { name: 'Doom Gaze', text: 'Annihilates one hero at a time.', cost: { souls: 120, gold: 200 }, time: 40, era: 4, attack: { damage: 150, cooldown: 4.5 } },
      { name: 'Storm Eye', text: 'Lightning that leaps through a whole wave.', cost: { souls: 120, gold: 200 }, time: 40, era: 4, attack: { damage: 40, chain: 5 } },
    ],
  },
  spikes: { name: 'Spike Trap', faction: 'keeper', size: 1, hp: 100, cost: { stone: 30, gold: 15 }, buildTime: 6, era: 1, trap: { damage: 70, radius: 0, rearm: 6 } },
  tar: { name: 'Tar Pit', faction: 'keeper', size: 1, hp: 100, cost: { stone: 25, fungus: 25 }, buildTime: 5, era: 1, trap: { damage: 0, radius: 0, rearm: 0, slow: 3 } },
  vent: { name: 'Fire Vent', faction: 'keeper', size: 1, hp: 100, cost: { stone: 40, gold: 30 }, buildTime: 8, era: 1, trap: { damage: 40, radius: 1.5, rearm: 10 } },
};

export const KEEPER_BUILDINGS: BuildingKind[] = ['burrow', 'storage', 'farm', 'quarry', 'relay', 'warpit', 'archive', 'forge', 'bonetower', 'hextower', 'totem', 'geyser', 'mortar', 'magma', 'prism', 'eye', 'spikes', 'tar', 'vent'];

export interface TechDef {
  name: string;
  description: string;
  cost: Cost;
  time: number;
  era: number;
  requires?: TechId;
}

export const TECHS: Record<TechId, TechDef> = {
  era2: { name: 'Advance to the Warren', description: 'Unlocks the Archive, Forge and the Shadow Spire upgrade of the War Pit', cost: { gold: 300, fungus: 300, stone: 200 }, time: 40, era: 1 },
  era3: { name: 'Advance to the Deep Hold', description: 'Unlocks the Beast Den upgrade of the War Pit and stronger tower upgrades', cost: { gold: 600, fungus: 500, iron: 150 }, time: 60, era: 2, requires: 'era2' },
  era4: { name: 'Advance to the Abyss', description: 'Unlocks the Fiend', cost: { gold: 1000, crystal: 120 }, time: 80, era: 3, requires: 'era3' },
  tireless: { name: 'Tireless Diglings', description: 'Diglings work 25% faster', cost: { fungus: 150, gold: 100, iron: 30 }, time: 30, era: 2 },
  bigPacks: { name: 'Bigger Packs', description: 'Diglings carry 50% more', cost: { fungus: 100, stone: 100, iron: 20 }, time: 25, era: 2 },
  fungalBloom: { name: 'Fungal Bloom', description: 'Farms yield 50% more fungus', cost: { fungus: 150, gold: 50, iron: 20 }, time: 30, era: 2 },
  sporecraft: { name: 'Sporecraft', description: 'Unlocks the Spore Mortar', cost: { fungus: 200, gold: 100, iron: 30 }, time: 35, era: 2 },
  runecraft: { name: 'Runecraft', description: 'Unlocks the Prism Tower', cost: { crystal: 50, gold: 200 }, time: 45, era: 3 },
  claws1: { name: 'Sharpened Claws', description: '+3 damage for fighters', cost: { iron: 100, gold: 100 }, time: 35, era: 2 },
  hide1: { name: 'Iron Hide', description: '+1 armor for fighters', cost: { iron: 120, gold: 80 }, time: 35, era: 2 },
  claws2: { name: 'Rending Claws', description: '+3 more damage for fighters', cost: { gold: 200, crystal: 60 }, time: 45, era: 3, requires: 'claws1' },
  hide2: { name: 'Obsidian Hide', description: '+2 more armor for fighters', cost: { gold: 150, crystal: 70 }, time: 45, era: 3, requires: 'hide1' },
};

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
            : CONFIG.digWork.rock;
}

export const UNIT_ERA: Partial<Record<UnitKind, number>> = { fiend: 4 };

export const TERRAIN_NAMES: Partial<Record<Tile, string>> = { [Tile.Water]: 'water', [Tile.Lava]: 'lava', [Tile.Crystal]: 'a crystal vein' };

export const ERA_NAMES = ['', 'Burrow', 'Warren', 'Deep Hold', 'Abyss'];

/** The Ember Core's era advances, researched one after another. */
export const ERA_TECHS: TechId[] = ['era2', 'era3', 'era4'];

/** What a thief grabs first: the rarest resource you have, falling back to the basics only when no rare ones are stored. */
export const THIEF_PRIORITY: Resource[] = ['souls', 'crystal', 'iron', 'gold', 'fungus', 'stone'];

/** The era whose buildings first need this resource: era 1 means a basic, replenishable resource; later ones are rare. */
export const RESOURCE_ERA: Record<Resource, number> = { gold: 1, stone: 1, fungus: 1, iron: 2, crystal: 3, souls: 4 };

export const RESOURCE_NAMES: Record<Resource, string> = { gold: 'Gold', stone: 'Stone', iron: 'Iron', fungus: 'Fungus', souls: 'Souls', crystal: 'Crystal' };

export const CONFIG = {
  startResources: { gold: 200, stone: 200, iron: 0, fungus: 200, souls: 0, crystal: 0 } as Record<Resource, number>,
  startDiglings: 5,
  /** Seconds the Core takes to grow back each lost Digling. */
  diglingRefill: 10,
  maxPop: 100,
  queueLimit: 5,

  digWork: { rock: 3, gold: 4, iron: 5, fortified: 12, granite: 15, crystal: 6 },
  digYield: { rock: 5, gold: 60, iron: 90, crystal: 40 },
  carry: { gold: 60, stone: 15, iron: 90, fungus: 25, souls: 0, crystal: 40 } as Record<Resource, number>,
  /** Fungus every fighter eats per second for each population slot it takes; Diglings eat nothing. */
  fighterUpkeep: 0.4,
  /** Share of their damage starving fighters still deal. */
  hungryDamageMul: 0.5,
  farmWork: 6,
  farmYield: 25,
  quarryYield: 20,
  /** Gold every finished, powered Burrow earns per second: the steady gold income. */
  burrowGold: 20 / 60,
  /** Stone the Ember Core holds; each finished, powered Storage Pit adds `stonePerPit`. Stone beyond it is lost. */
  stoneCap: 500,
  stonePerPit: 500,
  maxBuilders: 3,
  demolishRefund: 0.5,

  aggroRange: 6,
  heroAggroRange: 5,
  guardRadius: 4,
  heroDigWork: 4,
  /** Route cost of smashing through one of your buildings: heroes only do it when there is no way to walk or dig around. */
  heroSmashCost: 60,
  /** How many times longer heroes take to tunnel through fortified earth. */
  fortifiedDigMul: 4,
  /** How many times longer heroes take to tunnel through granite. */
  graniteDigMul: 3,
  /** Damage per second to anyone standing next to lava. */
  lavaDps: 8,
  lavaPathPenalty: 3,
  fillWork: 4,
  /** At least what digging the tile out yields again, so filling and re-digging is never a stone mine. */
  fillCost: { stone: 15 } as Cost,
  fortifyWork: 6,
  fortifyCost: { stone: 20 } as Cost,
  /** Diglings run home when a hero comes this close. */
  diglingFleeRange: 5,
  regenRate: 0.02,
  regenRadius: 3,
  retreatThreshold: 0.3,


  towerLinkRange: 4,
  towerLinkBonus: 0.2,
  towerMaxLinks: 3,
  /** Share of a garrisoned creature's damage per second the tower adds to its main target, scaled to the tower's own firing rate. */
  garrisonDamageShare: 0.5,
  /** An empty tower only fires at this share of its damage: towers need a crew to be a real threat. */
  unmannedDamageMul: 0.6,
  garrisonRangedRange: 0.5,
  upgradeDamageMul: 1.5,
  upgradeRange: 1,
  upgradeHpMul: 1.5,
  tarSlowMul: 0.35,
  /** How far a chained bolt can leap from one hero to the next. */
  chainJump: 2.5,

  heartPowerRadius: 9,
  heartPowerPerEra: 2,
  linkHp: 200,
  /** Seconds one Digling needs to repair a link from broken to whole. */
  linkRepairTime: 8,
  /** Seconds one Digling needs to repair a tower from ruin to whole. */
  towerRepairTime: 20,
  /** Diglings only repair a tower while no hero is this close to it. */
  towerRepairSafeRange: 6,
  /** Share of max HP an unpowered building loses per second. */
  unpoweredDecay: 0.004,

  slapDuration: 8,
  slapSpeedMul: 1.6,
  slapDamageFrac: 0.05,
  handCapacity: 8,

  idleSearchInterval: 0.5,
  repathInterval: 0.5,
  shotLifetime: 0.35,

  manaMax: 100,
  manaStart: 50,
  /** Mana the Ember Core makes per second, plus this much more for every era past the first. */
  manaRegen: 1,
  manaRegenPerEra: 0.25,
  /** Souls to empower a spell to level 2, then level 3. */
  spellEmpowerCost: [30, 60],
  /** Survive this many waves to win. */
  waveCount: 25,
  /** Wave from which thieves join the raids, and how much of each resource a thief can carry off in one trip. */
  thievesFrom: 6,
  thiefLoot: { souls: 20, crystal: 25, iron: 40, gold: 60, stone: 60, fungus: 60 } as Record<Resource, number>,
  /** Tiles per second a dropped Core shard drifts back home, and how close a hero must come to snatch it. */
  shardReturnSpeed: 0.15,
  shardPickupRange: 0.8,
  /** Speed multiplier for a hero lugging a Core shard home. */
  shardCarrierSpeedMul: 0.7,
  waveFirst: 240,
  waveInterval: 45,
  waveBudget: 4,
  waveBudgetGrowth: 2.5,
  waveHpGrowth: 0.08,
  /** Endless waves grow faster than the regular ones, so a strong defence is eventually overrun. */
  endlessHpGrowth: 0.15,
  endlessBudgetGrowth: 3.5,
  /** Seconds between heroes of one wave leaving the base, so they file along the route. */
  waveSpawnInterval: 0.6,
  championEvery: 5,
  championHpMul: 4,
  championBounty: 60,
  /** Gold for each second still left on the wave timer when you call the wave early, counted up to one wave interval. */
  callEarlyGoldPerSec: 1,
  heroDamageGrowth: 1 / 120,
};
