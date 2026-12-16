export enum Tile {
  Bedrock,
  Rock,
  Gold,
  Iron,
  Floor,
  /** Earth the keeper has reinforced: far slower for heroes to tunnel through. */
  Fortified,
  /** Hard earth: very slow to dig for everyone. */
  Granite,
  /** Diggable vein that yields crystal and leaves crystal floor behind. */
  Crystal,
  /** Impassable; burns anyone standing next to it. */
  Lava,
  /** Walkable but slow; cannot be built on. */
  Water,
  /** Walkable but slow; only the Bog Maw stands on it. */
  Mud,
  /** Impassable pit that towers can still shoot across. */
  Chasm,
  /** Floor left where a crystal vein was dug out: the only ground a Prism Tower stands on. */
  CrystalFloor,
  /** Deep iron by the hero portal: Diglings mine a little from it again and again, and it never runs out or opens up. */
  IronLode,
  /** Deep crystal by the hero portal: mined like an iron lode. */
  CrystalLode,
}

export const RESOURCES = ['gold', 'stone', 'fungus', 'iron', 'crystal', 'souls'] as const;
export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export type Resource = (typeof RESOURCES)[number];
export type Cost = Partial<Record<Resource, number>>;

export type SpellKind = 'bolt' | 'cavein' | 'snare' | 'unveil' | 'reclaim' | 'deluge' | 'surge' | 'upheaval' | 'heartfire';
/** A tower's command: one per kind of tower, used by hand or left to the tower. */
export type CommandId = 'volley' | 'bind' | 'barrage' | 'terror' | 'tremor' | 'flood' | 'eruption' | 'breath' | 'flash' | 'overcharge' | 'doom' | 'spew';

export const RELIC_KINDS = ['ember', 'hawkeye', 'quicksilver', 'frost', 'piercer', 'skyhook'] as const;
export type RelicKind = (typeof RELIC_KINDS)[number];

export type ChampionId = 'aldric' | 'elune' | 'kestrel' | 'stormcaller' | 'warden' | 'beastmaster' | 'shadow';
export type ChampionAbility = 'shieldWall' | 'mendingLight' | 'smoke';
/** The status each champion hands every hero of its wave while it lives. */
export type ChampionBuff = 'bulwark' | 'mending' | 'swift' | 'stormward' | 'hallowed' | 'skyborne' | 'shroud';

export type WaveModifier = 'armored' | 'warded' | 'unslowable' | 'regenerating' | 'hasted' | 'shielded' | 'purified';

export type StatusKind = 'slow' | 'root' | 'fire' | 'tarred' | 'stun' | 'wet' | 'poison' | 'grounded' | 'blind' | 'mark' | 'exposed' | 'fear' | 'acid' | ChampionBuff | 'shaken' | 'unveiled' | 'hushed';
export type DamageKind = 'physical' | 'magic';
/** What a hit or a burn is made of; a hero weak to it takes `CONFIG.weaknessMul` times the damage. */
export type Element = 'fire' | 'poison' | 'lightning';
/** A kind of tower hit an element line of research grows from: an element, eating armour, or reaping. */
export type TowerLine = Element | 'acid' | 'reap';
/** A status a hero shrugs off, or `ground`: the traps and burning ground below a flyer that is not grounded. */
export type Immunity = StatusKind | 'ground';

/** One status on a unit: active while `time` is above 0, after which `immune` counts down the seconds it cannot return. */
export interface Status {
  time: number;
  stacks: number;
  /** How hard it bites; higher is always stronger. For slow, the share of speed taken away. */
  strength: number;
  immune: number;
  /** Id of the keeper tower that last put it on: its fire and poison damage and its hold on the hero earn that tower XP. */
  source?: number;
  /** Whole seconds the fire has burnt from a tower with Slag, counting towards its next Acid. */
  burnt?: number;
  /** A Mark from a Hexbind, which no cleanse lifts. */
  bound?: boolean;
}

export type UnitKind =
  | 'digling'
  | 'gnasher'
  | 'shade'
  | 'warlock'
  | 'horror'
  | 'fiend'
  | 'skeleton'
  | 'squire'
  | 'archer'
  | 'priest'
  | 'dwarf'
  | 'paladin'
  | 'knight'
  | 'scout'
  | 'gryphon'
  | 'ram'
  | 'thief'
  | 'pillager'
  | 'shieldbearer'
  | 'standardbearer'
  | 'battlemage'
  | 'salamander'
  | 'plaguedoctor'
  | 'golem'
  | 'wraith'
  | 'spellbreaker'
  | 'disruptor'
  | 'berserker'
  | 'burrower';

export type BuildingKind =
  | 'heart'
  | 'burrow'
  | 'storage'
  | 'farm'
  | 'quarry'
  | 'mine'
  | 'archive'
  | 'portal'
  | 'bonetower'
  | 'hextower'
  | 'mortar'
  | 'totem'
  | 'drum'
  | 'geyser'
  | 'magma'
  | 'flue'
  | 'prism'
  | 'eye'
  | 'spear'
  | 'maw'
  | 'spikes'
  | 'tar'
  | 'vent'
  | 'spore'
  | 'pitfall'
  | 'relay'
  | 'shrine'
  | 'watch';

export type TechId =
  | 'era2'
  | 'era3'
  | 'era4'
  | 'tireless'
  | 'bigPacks'
  | 'ladenPacks'
  | 'fungalBloom'
  | 'claws1'
  | 'claws2'
  | 'hide1'
  | 'hide2'
  | 'sporecraft'
  | 'runecraft'
  | 'drilledCrews'
  | 'veterans'
  | 'bondedCrews'
  | 'battleLore'
  | 'serratedBolts'
  | 'heavyShells'
  | 'skyBarbs'
  | 'focus'
  | 'unweaving'
  | 'lingeringHex'
  | 'venomBolts'
  | 'virulence'
  | 'contagion'
  | 'pitch'
  | 'wildfire'
  | 'inferno'
  | 'stormRods'
  | 'conductors'
  | 'overcharge'
  | 'corrodedSpikes'
  | 'deepRot'
  | 'soulHarvest'
  | 'graveCall'
  | 'deeperTar'
  | 'resonance'
  | 'quicksand'
  | 'bedrock'
  | 'boneMastery'
  | 'arcaneMastery'
  | 'earthMastery';

export type Faction = 'keeper' | 'hero';

export type Activity =
  | 'idle'
  | 'dig'
  | 'build'
  | 'farm'
  | 'deliver'
  | 'fight'
  | 'guard'
  | 'retreat'
  | 'recover'
  | 'raid'
  | 'enter'
  | 'repair'
  | 'fill'
  | 'fortify'
  | 'flee'
  | 'mend'
  | 'fetch'
  | 'redig';

export type Stance = 'aggressive' | 'guard';

/** Which hero in range a tower shoots first; ties go to the nearest. */
export const TARGET_MODES = ['nearest', 'first', 'strongest', 'weakest', 'champion', 'flyers'] as const;
export type TargetMode = (typeof TARGET_MODES)[number];

export interface Unit {
  id: number;
  kind: UnitKind;
  faction: Faction;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  cooldown: number;
  /** Tile indices to walk through; the first entry is the tile the unit is heading to next. */
  path: number[];
  activity: Activity;
  /** What the current activity is about: a tile (dig/wall/tunnel) or a building id (build/farm), or -1. */
  target: number;
  timer: number;
  thinkTimer: number;
  cargo: Record<Resource, number>;
  statuses: Partial<Record<StatusKind, Status>>;
  /** Seconds left of being slowed; a view of `statuses.slow`. */
  slowTimer: number;
  /** Speed multiplier of the current slow; a view of `statuses.slow`. */
  slowMul: number;
  /** Seconds left of being held in place by a Soul Snare; a view of `statuses.root`. */
  rootTimer: number;
  digProgress: number;
  stance: Stance;
  /** Tile a guarding unit holds, or -1. */
  anchor: number;
  /** Whether the unit falls back to heal when badly hurt. */
  retreat: boolean;
  /** Id of the unit or building the player ordered this unit to attack, or -1. */
  attackTarget: number;
  dead: boolean;
  /** Number of the wave a raiding hero came with; unset on heroes guarding their base. */
  wave?: number;
  /** Set on the named hero leading a champion wave. */
  champion?: ChampionId;
  /** The champion already used its once-per-life trait. */
  championSpent?: boolean;
  /** Seconds until a champion's next Shield Wall or Mending Light, or a cleansing hero's next cleanse. */
  abilityTimer?: number;
  /** Seconds left of a Shield Wall, and the share of damage it lets through. */
  shieldTimer?: number;
  shieldMul?: number;
  /** Seconds left of a champion's Smoke: untargetable and faster. */
  smokeTimer?: number;
  /** A Burrower still underground: only seismic towers, traps and spells reach it, and it neither fights nor crowds. */
  burrowed?: boolean;
  /** What sets this hero's wave apart from a plain one. */
  modifiers?: WaveModifier[];
  /** Damage a Shielded hero still absorbs before it loses HP. */
  barrier?: number;
  /** Its immunity kept an effect off it since the last step, for the Immune feedback. */
  shrugged?: boolean;
  /** A hero heading home with its spoils: Core HP in `shard`, stolen resources in `cargo`. */
  escaping?: boolean;
  /** Ember Core HP this hero tore out; it flows back if the hero dies before reaching the portal. */
  shard?: number;
  /** A skeleton risen by Raise Dead: the damage it took over from its hero and the seconds before it crumbles. */
  raised?: { damage: number; time: number };
  /** Kills this creature shared in from inside a tower; they raise its rank there. */
  xp?: number;
  /** Ids of the towers that damaged this champion, each owed `CONFIG.championTowerXp` when it falls. */
  damagedBy?: Set<number>;
  /** The tower a Shade leapt out of to chase a hero; it goes back inside once the chase is over. */
  sortie?: number;
  /** A relic this Digling is carrying to the Core. */
  relic?: RelicKind;
  /** Game time each attacker last struck this unit, by attacker id. */
  struckBy?: Map<number, number>;
  /** When and for how many seconds this hero lately stood stuck behind a crowd, as [time, seconds]. */
  waits?: [number, number][];
  /** Since when this hero has been crowded without a break, how many tiles it dug out meanwhile, and the side tile it digs now (-1 if none). */
  jam?: { since: number; dug: number; tile: number; progress: number };
  /** Seconds this hero has spent in a Bog Maw's belly. */
  swallowed?: number;
}

export type QueueItem =
  | { type: 'unit'; unit: UnitKind; remaining: number; paid: Cost }
  | { type: 'tech'; tech: TechId; remaining: number }
  | { type: 'upgrade'; remaining: number }
  | { type: 'branch'; branch: number; remaining: number }
  | { type: 'mastery'; remaining: number };

export interface Building {
  id: number;
  kind: BuildingKind;
  faction: Faction;
  /** Top-left tile of the square footprint. */
  x: number;
  y: number;
  size: number;
  hp: number;
  maxHp: number;
  /** Seconds of construction done; the building works once it reaches the build time. */
  progress: number;
  built: boolean;
  queue: QueueItem[];
  /** The upgrade, specialisation or era advance under way; it runs beside the queue, so training never waits for it. */
  levelUp: QueueItem | null;
  rally: number;
  cooldown: number;
  target: TargetMode;
  /** 1, 2 once upgraded, 3 once specialised, 4 once mastered. */
  level: number;
  /** Which of the tower's two specialisations it took, or -1. */
  branch: number;
  /** Creatures sheltering inside; they are off the map until released. */
  garrison: Unit[];
  /** Heroes a Bog Maw has swallowed; they are off the map until they are digested or let out. */
  belly?: Unit[];
  /** Main shots fired, so a Fiend crew knows which one hits heavy. */
  shots?: number;
  /** HP a moved building is rebuilt to: moving it never repairs it. */
  hpTarget?: number;
  /** A destroyed tower left standing as rubble: it does nothing until it has mended itself back to `CONFIG.towerReviveShare` of its max HP. */
  ruined?: boolean;
  /** A trap that went off: heroes know where it is and fight it. */
  revealed?: boolean;
  /** A single-use trap that went off: it stays harmless until a Digling digs it out again. */
  sprung?: boolean;
  /** A farm or quarry whose grown stock Diglings fetch ahead of every other job. */
  priority?: boolean;
  /** What a farm, quarry or Mine has grown and no Digling has fetched yet. */
  stock?: number;
  /** The ore a Mine draws, chosen where it stands: iron if any is in reach, else crystal. */
  ore?: Resource;
  /** Ore a Mine has drawn out of the vein tile it is emptying; the tile turns to rock once it gave all it held. */
  drawn?: number;
  /** The relic socketed into this tower for good; it comes back to the inventory only if the tower is demolished. */
  relic?: RelicKind;
  /** Seconds until a rooting tower can root again. */
  rootTimer?: number;
  /** Where a cone tower last turned to breathe, as the angle `Math.atan2(dx, dy)` from its centre. */
  aim?: number;
  /** Seconds until an Ancient tower's awakening with a timer can go off again. */
  awakeningTimer?: number;
  /** An awakening that goes off once a wave went off in this one; a wave starting clears it. */
  awakeningSpent?: boolean;
  /** Frenzy: shots fired in a row, and seconds since the tower last had a target. */
  frenzy?: number;
  idle?: number;
  /** Railspear: seconds it has charged without a target since its last shot. */
  charge?: number;
  /** Searing Beam: the main target it holds its beam on, and since when. */
  focus?: { target: number; since: number };
  /** Seconds a Burrow, or the Core growing fungus, has been powered since its last payout. */
  payTimer?: number;
  /** Experience the tower earned fighting from its spot, apart from its crew's; it raises the tower's rank (`Game.towerRank`). */
  xp?: number;
  /** Seconds an Ember Surge has left on the tower: it fires faster and earns more XP meanwhile. */
  surge?: number;
  /** Seconds of command charge gathered while heroes were in reach; the command is ready at `COMMAND.charge`. */
  commandCharge?: number;
  /** The player uses this tower's command by hand instead of leaving it to the tower. */
  commandManual?: boolean;
  /** Seconds a Volley or Long Breath command has left: the tower fires faster meanwhile. */
  quickened?: number;
  /** Main shots an Overcharge command still makes heavier. */
  overcharge?: number;
  dead: boolean;
}

export type Entity = Unit | Building;

/** Something worth showing or hearing, for the renderer and audio to pick up; the simulation never reads these. */
export type GameEffect =
  | { type: 'broke'; tile: number; was: Tile }
  | { type: 'walled'; tile: number; fortified: boolean }
  | { type: 'deliver'; x: number; y: number; resource: Resource; amount: number }
  | { type: 'harvest'; x: number; y: number }
  | { type: 'pickup' | 'drop' | 'breach'; x: number; y: number }
  | { type: 'surfaced'; unit: number; x: number; y: number }
  | { type: 'relicDropped'; kind: RelicKind; x: number; y: number }
  | { type: 'jamBroken'; x: number; y: number; radius: number }
  | { type: 'command'; command: CommandId; building: number; x: number; y: number; at: { x: number; y: number }; radius: number }
  /** A unit, or a tower of kind `tower`, attacked whatever stands at x/y; `unit` is the attacker's id. */
  | { type: 'strike'; unit: number; ranged: boolean; x: number; y: number; tower?: BuildingKind }
  | { type: 'spell'; spell: SpellKind; x: number; y: number }
  | { type: 'ability'; ability: ChampionAbility; x: number; y: number }
  /** An attack landed on the unit or building `target`, for `amount` after armor and ward; `resisted` when those took more than half of it. */
  | { type: 'hit'; target: number; x: number; y: number; faction: Faction; amount: number; magic: boolean; damage: DamageKind; resisted: boolean; combo?: boolean }
  /** A cone tower at x/y breathed `element` (none for plain fire-less hits) over `cone` degrees around `aim` (`Math.atan2(dx, dy)`), `range` tiles out. */
  | { type: 'breath'; tower: BuildingKind; x: number; y: number; aim: number; cone: number; range: number; element?: Element }
  /** An Ancient tower of kind `tower` let its awakening loose at x/y. */
  | { type: 'awakening'; tower: BuildingKind; x: number; y: number }
  /** A Quake Drum's pulse rang out from x/y over `radius` tiles; `strong` for a Drumroll's double beat. */
  | { type: 'pulse'; x: number; y: number; radius: number; strong: boolean }
  /** The unit `target` shrugged off an effect it is immune to. */
  | { type: 'immune'; target: number; x: number; y: number }
  /** The unit or building `id` was destroyed; `souls` is what the keeper earned for it. */
  | { type: 'death'; id: number; x: number; y: number; kind: UnitKind | BuildingKind; faction: Faction; souls: number }
  | { type: 'waveStart'; number: number; champions: ChampionId[] }
  | { type: 'waveCleared'; number: number; perfect?: { streak: number; gold: number } }
  /** The champion fell where x/y says, taking its wave buff with it. */
  | { type: 'buffBroken'; champion: ChampionId; x: number; y: number }
  | { type: 'built' | 'upgraded'; building: number; x: number; y: number }
  /** The Bog Maw `building` swallowed a hero, finished digesting one, or let one out (spat or released). */
  | { type: 'swallow' | 'gulp' | 'spit'; building: number; x: number; y: number }
  | { type: 'shardEscaped' | 'coreHit'; amount: number };

/** A power line between two nodes (relays or the Heart); while broken (hp 0) it carries no power. */
export interface PowerLink {
  id: number;
  a: number;
  b: number;
  hp: number;
  maxHp: number;
}

export function isBuilding(e: Entity): e is Building {
  return 'size' in e;
}

/** A piece of the Ember Core dropped by a slain hero, drifting home unless another hero snatches it up. */
export interface Shard {
  id: number;
  x: number;
  y: number;
  amount: number;
  /** Tiles still to cross on the heroes' road home, planned for `pathVersion` of the grid. */
  path: number[];
  pathVersion: number;
}

/** A relic a fallen champion left on the floor, waiting for a Digling to carry it home. */
export interface RelicDrop {
  id: number;
  x: number;
  y: number;
  kind: RelicKind;
}

export interface Shot {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  time: number;
  kind: 'bolt' | 'arrow' | 'heal';
  /** The kind of tower that fired, so each tower family can look its own; unset for units' shots. */
  tower?: BuildingKind;
  /** Id of the building the shot leaves from; unset when it jumps on from a hero in a chain. */
  source?: number;
  /** Radius the hit spreads over, for the splash shown where it lands. */
  splash?: number;
  /** A piercing line held as a steady beam rather than a single streak; the shot runs to where the line ends. */
  beam?: boolean;
}
