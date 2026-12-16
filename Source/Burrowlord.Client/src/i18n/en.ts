import { BUILDINGS, CHAMPIONS, COMMAND, CONFIG, DIFFICULTY, RELICS, SPELLS, STATUSES, TECH_EFFECTS, UNIT_STATS, type Shrine, type TowerAttack } from '../sim/config';
import { DIG_GOAL, type ChapterId, type ObjectiveId } from '../sim/objectives';
import type { NudgeId, TipsMode } from '../sim/tips';
import { CALL_KEY, GRID, IDLE_KEY, kbd, MENU_KEYS, MOVE_KEY, RETREAT_KEY, SELECT_ALL_KEY, SPEED_KEY, SPELL_KEYS, STANCE_KEYS, TARGET_KEY, WALL_KEY } from '../ui/keys';
import { Tile, type Activity, type BuildingKind, type ChampionBuff, type ChampionId, type CommandId, type Immunity, type RelicKind, type Resource, type SpellKind, type Stance, type StatusKind, type TechId, type TowerLine, type UnitKind, type WaveModifier } from '../sim/types';
import type { ResearchGroup, ResearchLane } from '../ui/research';

export interface BuildingText {
  name: string;
  text: string;
  /** `text` with a placed building's current values in place of the base ones. */
  textAt?: (now: BuildingNow) => string;
  /** One name per upgrade step, in the order of the building's upgrades. */
  upgrades?: string[];
  /** Each specialisation's name and text, and what its mastery changes. */
  branches?: { name: string; text: string; mastery?: string }[];
  /** The tower's Hardened trait. */
  trait?: { name: string; text: string };
  /** The tower's Ancient awakening. */
  awakening?: { name: string; text: string };
}

/** What a placed building has now, after its upgrades, specialisation, rank, crew, Shrines and research. */
export interface BuildingNow {
  attack?: TowerAttack;
  shrine?: Shrine;
  houses: number;
  goldPerMinute: number;
}

/** A text that quotes values the building can change, as its base `text` and its `textAt`. */
export function live(kind: BuildingKind, textAt: (now: BuildingNow) => string): Pick<BuildingText, 'text' | 'textAt'> {
  const def = BUILDINGS[kind];
  return { text: textAt({ attack: def.attack, shrine: def.shrine, houses: def.pop ?? 0, goldPerMinute: Math.round(CONFIG.burrowGold * 60) }), textAt };
}

const resources: Record<Resource, string> = { gold: 'Gold', stone: 'Stone', iron: 'Iron', fungus: 'Fungus', souls: 'Souls', crystal: 'Crystal' };

const percent = (share: number): number => Math.round(share * 100);
const eras = ['', 'Ember Core', 'Blaze Core', 'Inferno Core', 'Abyssal Core'];
/** What a farm or quarry of the base level grows in a minute. */
export const perMinute = (r: Resource): number => Math.round(CONFIG.farmGrowth[r]! * 60);
/** What a Mine of the base level draws in a minute at the given rates. */
export const oreRate = (rates: Partial<Record<Resource, number>>, r: Resource): number => +(rates[r]! * 60).toFixed(1);
const tarTrap = BUILDINGS.tar.trap!;
const geyser = BUILDINGS.geyser.attack!;
const whirlpool = { ...geyser, ...BUILDINGS.geyser.branches![1].attack };
const siphon = BUILDINGS.hextower.branches![1].attack;
const sporeTrap = BUILDINGS.spore.trap!;
const poisonCap = STATUSES.poison.stacking === 'stack' ? STATUSES.poison.maxStacks : 1;
const poisonRule = `Each stack deals ${CONFIG.poisonDps} damage a second past armor and ward for ${CONFIG.poisonDuration}s, renewed by every new stack, up to ${poisonCap} stacks. Poisoned heroes heal only ${percent(CONFIG.poisonHealMul)}% as much.`;
const volley = BUILDINGS.bonetower.branches![1].attack;
const sniper = BUILDINGS.bonetower.branches![0].attack;
const boulder = BUILDINGS.mortar.branches![1].attack;
const mudBoost = BUILDINGS.mortar.terrainBoost!;
const pit = BUILDINGS.pitfall.trap!.pit!;
const trapRule = `Every hero it catches is Exposed for ${CONFIG.exposedTime}s. On a choke point it re-arms ${CONFIG.chokeTrap.rearmSpeed}× as fast and hits ${percent(CONFIG.chokeTrap.power - 1)}% harder.`;
const shrine = BUILDINGS.shrine.shrine!;
const reach = BUILDINGS.shrine.branches![0].shrine!.reach;
const plunder = BUILDINGS.shrine.branches![1].shrine!.plunder;
const watch = BUILDINGS.watch.watch!;
const fx = TECH_EFFECTS;
const acidCap = STATUSES.acid.stacking === 'permanent' ? STATUSES.acid.cap : 1;
const acidRule = `Each Acid eats 1 armor off the hero for good, up to ${acidCap}, so every later physical hit from towers, crews and traps bites deeper.`;
const infernoBreath = BUILDINGS.flue.branches![0].attack;
const rotBreath = BUILDINGS.flue.branches![1].attack;
const sunLance = BUILDINGS.prism.branches![1].attack;
const railspear = BUILDINGS.spear.branches![0].attack;
const searingBeam = BUILDINGS.spear.branches![1].attack;
const shieldWall = CHAMPIONS.aldric.shieldWall!;
const mendingLight = CHAMPIONS.elune.mendingLight!;
const smoke = CHAMPIONS.kestrel.smoke!;
const curse = BUILDINGS.hextower.branches![0].attack;
const doomGaze = BUILDINGS.eye.branches![0].attack;
const gorge = BUILDINGS.maw.branches![0].attack;
const spit = BUILDINGS.maw.branches![1].attack;
const dread = BUILDINGS.totem.branches![0].attack;
const quake = BUILDINGS.drum.branches![0].attack;
const boneBurst = BUILDINGS.drum.branches![1].attack;
const shieldAura = UNIT_STATS.shieldbearer.aura!;
const banner = UNIT_STATS.standardbearer.aura!;
const mageCleanse = UNIT_STATS.battlemage.cleanse!;
const cure = UNIT_STATS.plaguedoctor.cleanse!;
const fearRule = `Feared heroes turn and walk back along their road and drop any Core shard they carry, then cannot be feared again for ${STATUSES.fear.immunity}s. Champions are immune. In a narrow way a feared hero jams the heroes behind it.`;

/** What the mastery of a tower's specialisation changes. */
const mastered = (kind: BuildingKind, branch: number) => BUILDINGS[kind].branches![branch].mastery!;
const masteredAttack = (kind: BuildingKind, branch: number) => mastered(kind, branch).attack!;
const masteredShrine = (kind: BuildingKind, branch: number) => mastered(kind, branch).shrine!;
const trait = (kind: BuildingKind) => BUILDINGS[kind].trait!;
const awakening = (kind: BuildingKind) => BUILDINGS[kind].awakening!;

const buildings: Record<BuildingKind, BuildingText> = {
  heart: {
    name: 'Ember Core',
    text: 'The core of your dungeon. Trains Diglings and creatures, and grows into a stronger Core that trains stronger creatures. Every hero that reaches it tears out a shard and runs for its portal: the Core only loses HP if the shard gets through.',
  },
  burrow: {
    name: 'Burrow',
    ...live('burrow', (now) => `Houses ${now.houses} more creatures and earns ${now.goldPerMinute} gold a minute while powered: your lasting gold income. Creatures and Diglings nearby slowly heal. Can be deepened to house more and earn more gold. Every Burrow you have makes the next cost ${CONFIG.burrowCostStep} more stone.`),
    upgrades: ['Deep Burrow', 'Warren', 'Great Warren'],
  },
  relay: {
    name: 'Ember Brazier',
    text: 'Carries power from the Core. Powers buildings close by and links to every brazier or the Core in reach; extra links keep the grid alive when heroes cut a line.',
  },
  storage: { name: 'Storage Pit', text: `Diglings drop their loot here: build it near your digging for shorter trips.` },
  farm: { name: 'Fungus Farm', text: `Grows ${perMinute('fungus')} fungus a minute while powered, up to ${CONFIG.farmStock.fungus}; a Digling fetches it once it has grown a full pack. More farms bring in more fungus. Upgrades make it grow faster and hold more; give it priority to have it fetched before any other work.`, upgrades: ['Tended Farm', 'Spore Grove', 'Mycelium Hall'] },
  quarry: { name: 'Stone Quarry', text: `Yields ${perMinute('stone')} stone a minute while powered, up to ${CONFIG.farmStock.stone}, and never runs dry; a Digling fetches it once there is a full pack. More quarries bring in more stone. Upgrades make it yield faster and hold more; give it priority to have it fetched before any other work.`, upgrades: ['Deep Quarry', 'Stepped Quarry', 'Great Quarry'] },
  archive: {
    name: 'Dark Archive',
    text: 'All your research happens here: for your Diglings and farms, your creatures and crews, and every tower, trap and Shrine. Upgrade it after each awakening of the Core to open deeper research and to research one more thing at a time. You can only have one; wrecked by heroes, it lies in ruins and its research waits until it has mended itself, which it only does while powered.',
    upgrades: ['Tiered Archive', 'Forbidden Library'],
  },
  portal: { name: 'Hero Portal', text: 'Every wave of heroes comes through here. It cannot be harmed, and the waves never stop: hold out as long as you can.' },
  bonetower: {
    name: 'Bone Tower',
    text: `Shoots heroes in range, flyers too. Select creatures, then right-click the tower to send them inside and add their strength.`,
    upgrades: ['Bone Spire'],
    trait: { name: 'Steady Aim', text: `+${trait('bonetower').range} range.` },
    awakening: {
      name: 'Frenzy',
      text: `Fires faster the longer it keeps firing: every shot in a row cuts its cooldown by another ${percent(awakening('bonetower').frenzy!.step)}%, up to ${awakening('bonetower').frenzy!.max}× attack speed. After ${awakening('bonetower').frenzy!.idle}s without a target it is back to normal.`,
    },
    branches: [
      { name: 'Marrow Sniper', mastery: `Its shots deal ${masteredAttack('bonetower', 0).damage} damage, and it shoots heroes that lend an aura, like Shieldbearers and Standard-bearers, before any other.`, text: `Slow, heavy long-range shots that eat through armor: every hit puts ${sniper.acid} Acid on the hero. ${acidRule}` },
      {
        name: 'Splinter Volley', mastery: `Showers ${masteredAttack('bonetower', 1).multi} heroes at once, for ${masteredAttack('bonetower', 1).damage} damage each.`,
        text: `Showers ${volley.multi} heroes at once and grounds every flyer it hits for ${volley.ground}s: grounded flyers count as heroes on foot, so every tower, trap and slow reaches them. A flyer cannot be grounded again for ${STATUSES.grounded.immunity}s after.`,
      },
    ],
  },
  hextower: {
    name: 'Hex Tower',
    text: `Casts magic hexes that ignore armor: the answer to Knights. Cannot hit flyers.`,
    upgrades: ['Greater Hex'],
    trait: { name: 'Unravelling', text: `Its magic hits ignore ${percent(trait('hextower').ward!)}% more ward, on top of Unweaving.` },
    awakening: { name: 'Hexbind', text: `Every ${awakening('hextower').every}s, Marks the hero in range with the most HP for ${awakening('hextower').mark}s. No cleanse lifts this Mark, not even a Battle Mage's.` },
    branches: [
      { name: 'Curse Spire', mastery: `Its hexes deal ${masteredAttack('hextower', 0).damage} damage. Every Mark it puts on a hero also lands on the nearest other hero within ${masteredAttack('hextower', 0).markSpread} tiles.`, text: `Its hexes Mark heroes for ${curse.mark}s: Marked heroes take ${percent(CONFIG.markDamageMul - 1)}% more damage from everything, towers, crews, traps, spells, fire and poison alike. A Marked hero that dies rises as a skeleton and fights for you for ${CONFIG.raiseDeadTime}s with ${percent(CONFIG.raiseDeadShare)}% of its max HP and damage, unless it falls within ${CONFIG.raiseDeadPriestRange} tiles of a living Sun Priest.` },
      { name: 'Storm Siphon', mastery: `Its lightning deals ${masteredAttack('hextower', 1).damage} damage and jumps ${masteredAttack('hextower', 1).chain} times, and Wet heroes count double: they take ${masteredAttack('hextower', 1).wetMul}× its damage.`, text: `Lightning arcs between up to ${siphon.chain! + 1} heroes and stuns each for ${siphon.stun}s.` },
    ],
  },
  mortar: {
    name: 'Spore Mortar',
    ...live('mortar', ({ attack }) => `Lobs spore shells that burst over groups, strongest at choke points (the large arrows on the red road) where heroes jam. Cannot hit flyers or anyone within ${attack!.minRange} tiles of it. Next to mud its spores spread ${mudBoost.splash} tile wider and poison with ${mudBoost.poison} more stack.`),
    upgrades: ['Heavy Mortar'],
    trait: { name: 'Close Lob', text: `Can hit heroes from ${trait('mortar').minRange} tiles away instead of ${BUILDINGS.mortar.attack!.minRange}.` },
    awakening: { name: 'Barrage', text: `Every ${awakening('mortar').every}s, fires ${awakening('mortar').shells} shells at once at the densest groups of heroes in range, each a full shot.` },
    branches: [
      {
        name: 'Plague Mortar', mastery: `Every hit puts ${masteredAttack('mortar', 0).poison} poison stacks on each hero.`,
        text: `Wide spore clouds that poison everyone caught with ${BUILDINGS.mortar.branches![0].attack.poison} stacks. ${poisonRule}`,
      },
      {
        name: 'Boulder Thrower', mastery: `Its shells deal ${masteredAttack('mortar', 1).damage} damage and splash ${masteredAttack('mortar', 1).splash} tiles.`,
        text: `Crushing shells for packed, armored columns: every hero hit takes ${boulder.acid} Acid, and siege engines are stunned for ${boulder.siegeStun}s. ${acidRule}`,
      },
    ],
  },
  totem: {
    name: 'Gloom Totem',
    ...live('totem', ({ attack }) => `Deals no damage, but every ${attack!.cooldown}s Fears every hero within ${attack!.range} tiles for ${attack!.fear}s, flyers too, and works on Unslowable waves. ${fearRule}`),
    upgrades: ['Deep Gloom'],
    trait: { name: 'Spreading Gloom', text: `+${trait('totem').range} radius.` },
    awakening: {
      name: 'Pall of Terror',
      text: `Once a wave, as soon as ${awakening('totem').pall!.heroes} heroes stand in its reach, Fears every one of them for ${awakening('totem').pall!.seconds}s, even those only just out of a fear. Heroes that cannot be feared still shrug it off.`,
    },
    branches: [
      { name: 'Dread Totem', mastery: `While it stands, feared heroes take ${percent(masteredAttack('totem', 0).fearedDamage!)}% more damage from everything.`, text: `Fears for ${dread.fear}s every ${dread.cooldown}s, over ${dread.range} tiles.` },
      { name: 'Hush Totem', mastery: `Heroes it silences take ${percent(masteredAttack('totem', 1).silencedDamage!)}% more damage from everything.`, text: `Fears for only ${BUILDINGS.totem.branches![1].attack.fear}s, but Sun Priests in range cannot heal, and Mother Elune can use neither her once-only heal at half HP nor her Mending Light.` },
    ],
  },
  drum: {
    name: 'Quake Drum',
    ...live('drum', ({ attack }) => `Must stand next to granite: the beat carries through the stone. It does not aim: every ${attack!.cooldown}s its pulse hits every hero on foot within ${attack!.range} tiles, Burrowers underground too, and shakes them up to the surface. Cannot hit flyers unless they are grounded.`),
    upgrades: ['War Drum'],
    trait: { name: 'Deep Resonance', text: `+${trait('drum').range} radius.` },
    awakening: { name: 'Drumroll', text: `Every ${awakening('drum').beat!.every}th pulse hits ${awakening('drum').beat!.mul}× as hard and stuns ${awakening('drum').beat!.mul}× as long.` },
    branches: [
      {
        name: 'Quake Anvil',
        mastery: `Its pulse deals ${masteredAttack('drum', 0).damage} damage and reaches ${masteredAttack('drum', 0).range} tiles.`,
        text: `Its pulse stuns every hero it hits for ${quake.quake}s and wipes out their digging, so a tunnel or a widening choke point starts over. The quake is not lightning: Wet does not lengthen it, heroes weak to lightning take no extra damage and Varro's Stormward does not stop it. Heroes immune to stuns still shrug it off.`,
      },
      { name: 'Bone Burst', mastery: `Its pulse deals ${masteredAttack('drum', 1).damage} damage.`, text: `A heavier pulse of ${boneBurst.damage} damage over ${boneBurst.range} tiles that hits flyers too.` },
    ],
  },
  geyser: {
    name: 'Geyser Tower',
    ...live('geyser', ({ attack }) => `Must stand on water. Blasts groups with scalding water, slowing them to ${percent(attack!.slowMul!)}% speed for ${attack!.slow}s and leaving them Wet for ${attack!.wet}s: lightning stuns Wet heroes ${CONFIG.wetStunMul}× as long and leaps ${CONFIG.wetExtraJumps} more times from them. Cannot hit flyers.`),
    upgrades: ['Great Geyser'],
    trait: { name: 'Soaking Spray', text: `Heroes it hits stay Wet ${trait('geyser').wet}s longer.` },
    awakening: { name: 'Torrent', text: `Every ${awakening('geyser').every}s, its blast washes every hero on foot in its splash ${awakening('geyser').push!.tiles} tiles back along its road, siege engines ${awakening('geyser').push!.siege}.` },
    branches: [
      { name: 'Steam Vent', mastery: `Its blasts deal ${masteredAttack('geyser', 0).damage} damage, and heroes it hits stay Wet for ${masteredAttack('geyser', 0).wet}s.`, text: 'Scalding blasts that ignore armor.' },
      { name: 'Whirlpool', mastery: `Its blasts deal ${masteredAttack('geyser', 1).damage} damage, and it roots heroes every ${masteredAttack('geyser', 1).rootEvery}s.`, text: `Every ${whirlpool.rootEvery}s holds a whole column in place for ${whirlpool.root}s, and keeps it slowed in between.` },
    ],
  },
  magma: {
    name: 'Magma Cannon',
    text: `Must stand on lava, with open ground beside it for the Diglings who build it. Fires molten shells into groups and sets every hero hit on fire: ${CONFIG.burnDamage} damage a second for ${CONFIG.burnTime}s, through armor and ward. Burning heroes cannot regenerate and set heroes packed against them alight, so it is strongest at choke points (the large arrows on the red road) where heroes jam. Cannot hit flyers.`,
    upgrades: ['Magma Battery'],
    trait: { name: 'Slag', text: `A hero burning from its fire loses ${trait('magma').slag!.acid} armor for every ${trait('magma').slag!.seconds}s it burns, as Acid. ${acidRule}` },
    awakening: { name: 'Caldera', text: `Every ${awakening('magma').every}s, sets the ground within ${awakening('magma').burn!.radius} tiles of it burning for ${awakening('magma').burn!.seconds}s, setting heroes who walk on it alight. Flyers pass over it.` },
    branches: [
      { name: 'Eruption', mastery: `Its shells deal ${masteredAttack('magma', 0).damage} damage.`, text: 'Huge molten blasts.' },
      { name: 'Lava Flow', mastery: `The ground it hits burns for ${masteredAttack('magma', 1).burningGround}s.`, text: `Shorter reach, but its shells deal ${BUILDINGS.magma.branches![1].attack.damage} damage and leave the ground burning for ${BUILDINGS.magma.branches![1].attack.burningGround}s, setting heroes who walk on it alight. Flyers pass over it.` },
    ],
  },
  flue: {
    name: 'Wyrm Flue',
    ...live('flue', ({ attack }) => `Must stand next to lava. Turns to its target and every ${attack!.cooldown}s breathes fire over every hero in a ${attack!.cone}° cone up to ${attack!.range} tiles out, setting them alight: ${CONFIG.burnDamage} damage a second for ${CONFIG.burnTime}s, through armor and ward. Heroes tarred by a Tar Pit burn ${CONFIG.tarredFireMul}× as hot, so build one on the road in front of it. Its short reach makes it a choke-point tower that gets hit back. Cannot hit flyers.`),
    upgrades: ['Great Flue'],
    trait: { name: 'Pitch Breath', text: `Tarred heroes it sets alight keep their tar instead of burning it away, and stay tarred for ${trait('flue').tar! * CONFIG.tarredTime}s after its last breath instead of ${CONFIG.tarredTime}s, so every breath burns ${CONFIG.tarredFireMul}× as hot.` },
    awakening: { name: 'Wyrmfire', text: `Its cone widens to ${awakening('flue').cone}°.` },
    branches: [
      { name: 'Inferno Breath', mastery: `The ground it sweeps burns for ${masteredAttack('flue', 0).burningGround}s.`, text: `A ${infernoBreath.cone}° cone that leaves the ground it sweeps burning for ${infernoBreath.burningGround}s, setting heroes who walk on it alight. Flyers pass over it.` },
      {
        name: 'Rot Breath', mastery: `Every breath puts ${masteredAttack('flue', 1).poison} poison stacks on each hero.`,
        text: `Breathes rot instead of fire: nothing burns, but every breath puts ${rotBreath.poison} poison stack on each hero in the cone. The answer to heroes fire cannot touch: Salamander Knights, Dwarves and the Warden's wave. ${poisonRule}`,
      },
    ],
  },
  prism: {
    name: 'Prism Tower',
    ...live('prism', ({ attack }) => `Must stand on crystal floor, which a crystal vein leaves behind once it is dug out. Magic light that chains between heroes, flyers included, and blinds every hero it hits for ${attack!.blind}s: blind heroes miss every second attack.`),
    upgrades: ['Focused Prism'],
    trait: { name: 'Split Beam', text: `Its light jumps to ${trait('prism').chain} more hero. Sun Lance does not chain, so it gains nothing.` },
    awakening: { name: 'Sunburst', text: `Every ${awakening('prism').every}s, blinds every hero in range for ${awakening('prism').blind}s, flyers included.` },
    branches: [
      { name: 'Refractor', mastery: `Blinds every hero it hits for ${masteredAttack('prism', 0).blind}s.`, text: `Light splits across up to ${BUILDINGS.prism.branches![0].attack.chain! + 1} heroes, leaping to flyers first.` },
      { name: 'Sun Lance', mastery: `Deals ${masteredAttack('prism', 1).flyerMul}× damage to flyers.`, text: `A searing beam that fells the mightiest from ${sunLance.range} tiles away, dealing ${sunLance.flyerMul}× damage to flyers.` },
    ],
  },
  spear: {
    name: 'Ember Spear',
    text: `Hurls its spear in a straight line towards its target and on to the end of its range, hitting every hero on that line, but no further than the first rock. Dig a long, straight corridor towards it: heroes queuing in a narrow way are its ideal prey. Hits on many heroes are not single-target hits, so a Shieldbearer's shield does not stop it. Cannot hit flyers.`,
    upgrades: ['Long Spear'],
    trait: { name: 'Long Throw', text: `+${trait('spear').range} range.` },
    awakening: { name: 'Rail Breaker', text: `Its line passes through ${awakening('spear').pierceRock} tile of rock, ore or fortified earth, never bedrock, and it aims at heroes just behind it.` },
    branches: [
      {
        name: 'Railspear', mastery: `Charges up to ${masteredAttack('spear', 0).charge!.max}× damage.`,
        text: `Slow, crushing shots out to ${railspear.range} tiles. While it has no target it charges: after ${railspear.charge!.time}s its next shot deals ${railspear.charge!.max}× damage, less if it waited less.`,
      },
      {
        name: 'Searing Beam', mastery: `Burns up to ${masteredAttack('spear', 1).ramp!.max}× hotter.`,
        text: `A steady magic beam that ignores armor, burning every hero on its line every ${searingBeam.cooldown}s. The longer it holds the same target, the hotter it burns: up to ${searingBeam.ramp!.max}× damage after ${searingBeam.ramp!.time}s. It stays on that hero until it dies or leaves its reach, then starts again at 1×.`,
      },
    ],
  },
  eye: {
    name: 'Abyssal Eye',
    text: 'Must stand at the edge of a chasm. Watches from very far away and blasts heroes with magic, flyers included.',
    upgrades: ['Open Eye'],
    trait: { name: 'All-Seeing', text: 'Reveals stealthy heroes within its range, so every tower can target them; the Shadow Queen is one.' },
    awakening: {
      name: "Reaper's Gaze",
      text: `A hero it hits and leaves below ${percent(awakening('eye').execute!)}% of its max HP dies outright, yielding ${percent(CONFIG.reapSoulMul - 1)}% more souls as a reaping kill does. Champions are spared.`,
    },
    branches: [
      {
        name: 'Doom Gaze', mastery: `Blasts every ${masteredAttack('eye', 0).cooldown}s.`,
        text: `Sees the whole map: every ${doomGaze.cooldown}s it blasts the hero with the most HP left, wherever it is, for ${doomGaze.damage} magic damage. It reaps: +1% damage for every 1% of HP the target is missing, and a kill on a hero below ${percent(CONFIG.reapSoulBelow)}% HP yields ${percent(CONFIG.reapSoulMul - 1)}% more souls.`,
      },
      { name: 'Storm Eye', mastery: `Hits for ${masteredAttack('eye', 1).damage} and stuns every hero it hits for ${masteredAttack('eye', 1).stun}s.`, text: 'Lightning that leaps through a whole wave, stunning every hero it hits.' },
    ],
  },
  maw: {
    name: 'Bog Maw',
    ...live('maw', ({ attack }) => `Must stand on mud, with open ground beside it for the Diglings who build it. Swallows a hero on foot that comes within reach whole: the hero leaves the map, drops any Core shard it carries, gives back a thief's loot, and loses ${percent(attack!.digest!)}% of its max HP a second, past armor and ward. A hero that dies inside is its kill. While full it swallows nothing else, and after letting a hero out it waits ${attack!.cooldown}s for the next. Cannot swallow siege engines, flyers or champions. If it falls, the heroes inside come out with the HP they have left.`),
    upgrades: ['Deep Maw'],
    trait: { name: 'Sharp Juices', text: `Digests ${percent(trait('maw').digest!)}% faster.` },
    awakening: { name: 'Glutton', text: `Swallows champions too, but lets each one go after at most ${awakening('maw').champions}s.` },
    branches: [
      { name: 'Gorge', mastery: `Holds ${masteredAttack('maw', 0).swallow} heroes at once and digests ${percent(masteredAttack('maw', 0).digest!)}% of their max HP a second.`, text: `Holds ${gorge.swallow} heroes at once and digests ${percent(gorge.digest!)}% of their max HP a second.` },
      {
        name: 'Spit', mastery: `Digests ${percent(masteredAttack('maw', 1).digest!)}% of their max HP a second.`,
        text: `Holds ${spit.swallow} heroes at once and digests ${percent(spit.digest!)}% of their max HP a second. After ${spit.spit}s it spits any still alive ${spit.spitTiles} tiles back along its road with ${spit.acid} Acid and ${spit.fear}s of Fear, which makes room again. ${acidRule}`,
      },
    ],
  },
  spikes: { name: 'Spike Trap', text: `Hidden until it goes off, then heroes attack it until it re-arms. Impales the hero who steps on it, then re-arms. ${trapRule}`, upgrades: ['Barbed Spikes'] },
  tar: {
    name: 'Tar Pit',
    text: `Hidden until it goes off, then heroes attack it. Heroes wading through it slow to ${percent(tarTrap.slowMul!)}% speed for ${tarTrap.slow}s and stay tarred for ${CONFIG.tarredTime}s after leaving: the next fire they catch burns away the tar and does ${CONFIG.tarredFireMul}× damage. ${trapRule}`,
    upgrades: ['Deep Tar'],
  },
  vent: { name: 'Fire Vent', text: `Hidden until it goes off, then heroes attack it until it re-arms. Bursts into flame, setting every hero within ${BUILDINGS.vent.trap!.radius} tiles on fire. Slow to re-arm. ${trapRule}`, upgrades: ['Roaring Vent'] },
  spore: {
    name: 'Spore Pod',
    text: `Hidden until it goes off, then heroes attack it until it re-arms. Bursts into a spore cloud that poisons every hero on foot within ${sporeTrap.radius} tiles with ${sporeTrap.poison} stacks, then re-arms in ${sporeTrap.rearm}s. ${poisonRule} ${trapRule}`,
    upgrades: ['Bursting Pod'],
  },
  pitfall: {
    name: 'Pitfall',
    text: `Hidden until it goes off, then heroes attack it. Only heroes of at least ${pit.minMaxHp} max HP are heavy enough to fall in: held for ${pit.root}s and losing ${percent(pit.hpShare)}% of their max HP, past armor. Works once, then a Digling must dig it out again before it arms again. ${trapRule}`,
    upgrades: ['Deep Pit'],
  },
  shrine: {
    name: 'Ember Shrine',
    ...live('shrine', (now) => `Does not attack and needs no crew. Powered towers within ${now.shrine!.range} tiles fire ${percent(shrine.haste)}% faster. Several Shrines never add up on one tower: it takes only the best of what they lend. Bone and Hex Towers keep their link bonus.`),
    upgrades: ['Greater Shrine'],
    branches: [
      { name: 'Shrine of Reach', mastery: `Towers in range reach ${masteredShrine('shrine', 0).reach} tiles further.`, text: `Instead of the speed, towers within ${shrine.range} tiles reach ${reach} tiles further.` },
      { name: 'Shrine of Plunder', mastery: `Every soul a hero killed in range is worth ${masteredShrine('shrine', 1).plunder} gold.`, text: `Instead of the speed, every hero killed within ${shrine.range} tiles also pays ${plunder} gold for each soul it is worth.` },
    ],
  },
  watch: {
    name: 'Watch Post',
    text: `When a thief comes within ${watch.reveal} tiles, every idle creature within ${watch.rally} tiles goes after it. Within that reach it also reveals stealthy heroes, the Shadow Queen too, so every tower can target them.`,
  },
  mine: {
    name: 'Ore Mine',
    text: `Stands within ${BUILDINGS.mine.mine!.reach} tiles of iron, or of crystal from the Inferno Core on. While powered it draws ${oreRate(CONFIG.mineGrowth, 'iron')} iron or ${oreRate(CONFIG.mineGrowth, 'crystal')} crystal a minute out of a vein, up to ${CONFIG.mineStock}, and a Digling fetches it once it is full. An emptied vein turns back into plain rock instead of opening a tunnel. A lode never runs out but gives only ${oreRate(CONFIG.mineLodeGrowth, 'iron')} iron or ${oreRate(CONFIG.mineLodeGrowth, 'crystal')} crystal a minute.`,
    upgrades: ['Deep Mine'],
  },
};

const units: Record<UnitKind, { name: string; text: string }> = {
  digling: {
    name: 'Digling',
    text: `Digs, builds, farms, repairs and hauls. Cannot fight. Takes no population, but every Digling you have makes the next one cost ${CONFIG.diglingCostStep} more fungus.`,
  },
  gnasher: { name: 'Gnasher', text: 'Cheap, sturdy melee brute.' },
  shade: { name: 'Shade', text: 'Fast, hard-hitting but fragile.' },
  warlock: { name: 'Warlock', text: 'Casts magic bolts from range: they ignore armor and can hit flyers.' },
  horror: { name: 'Horror', text: `A slow, enormous wall of flesh. Takes ${UNIT_STATS.horror.pop} population.` },
  fiend: { name: 'Fiend', text: `An elite demon. Takes ${UNIT_STATS.fiend.pop} population.` },
  skeleton: { name: 'Skeleton', text: `A Marked hero risen from the dead. Fights for you for ${CONFIG.raiseDeadTime}s, then crumbles. Takes no population and eats nothing.` },
  squire: { name: 'Squire', text: 'Plain foot soldier: the bulk of every wave.' },
  archer: { name: 'Archer', text: `Shoots your creatures and buildings from range. Fights in loose order: takes ${percent(UNIT_STATS.archer.skirmish!)}% less from splash, chains, piercing lines, cones and pulses.` },
  priest: { name: 'Sun Priest', text: 'Heals other heroes.' },
  dwarf: { name: 'Dwarf', text: 'Tunnels through earth very quickly, and leaves its route to tear down the towers that shoot it.' },
  paladin: { name: 'Paladin', text: 'Holy warrior: shrugs off half of all magic damage.' },
  knight: { name: 'Knight', text: 'Heavily armored: physical attacks barely scratch it. Use magic.' },
  scout: { name: 'Scout', text: `Very fast and fragile: slow it down or it slips past. Fights in loose order: takes ${percent(UNIT_STATS.scout.skirmish!)}% less from splash, chains, piercing lines, cones and pulses.` },
  gryphon: { name: 'Gryphon Rider', text: 'Follows the red road, but flies over traps and anything in its way. Only anti-air towers, ranged creatures and the Ember Bolt can hit it.' },
  ram: { name: 'Battering Ram', text: `Siege engine: ignores your creatures and batters buildings, the most tightly packed towers first, and every blow shakes the buildings around too. Its ${UNIT_STATS.ram.armor} armor blunts plain arrows and claws.` },
  thief: {
    name: 'Thief',
    text: 'Fast and fragile. Skips the fighting, steals your rarest stored resource from the nearest store and runs back to the portal. Kill it to get the loot back.',
  },
  pillager: {
    name: 'Pillager',
    text: `Goes for your nearest farm, quarry, Mine, Burrow or brazier that no tower reaches, grabs what it has grown and smashes it. Below ${percent(CONFIG.producerDamagedShare)}% HP a building produces nothing until Diglings mend it. Kill the Pillager to get the loot back.`,
  },
  shieldbearer: { name: 'Shieldbearer', text: `Armored, and holds a great shield over every hero within ${shieldAura.radius} tiles, itself included: they take ${percent(shieldAura.guard!)}% less from single-target physical hits.` },
  standardbearer: { name: 'Standard-bearer', text: `Fast and fragile. Its banner lends every hero within ${banner.radius} tiles +${percent(banner.speed!)}% speed and +${banner.armor} armor.` },
  battlemage: {
    name: 'Battle Mage',
    text: `Casts magic, heals and shrugs off ${percent(UNIT_STATS.battlemage.ward!)}% of magic. Every ${mageCleanse.every}s it strips slows, Marks, poison and fire off every hero within ${mageCleanse.radius} tiles. Its spells on a building scorch the buildings around too. Cannot be feared, but wears no armor.`,
  },
  salamander: { name: 'Salamander Knight', text: `Cannot catch fire, but takes ${CONFIG.weaknessMul}× poison damage. Its blows on a building scorch the buildings around too.` },
  plaguedoctor: { name: 'Plague Doctor', text: `Immune to poison, and every ${cure.every}s cures every hero within ${cure.radius} tiles of it. Takes ${CONFIG.weaknessMul}× burn damage.` },
  golem: { name: 'Iron Golem', text: 'Dwarven siege engine: ignores your creatures, batters buildings, the most tightly packed towers first, with blows that shake the buildings around too, and cannot be stunned. Fills a narrow way like the Battering Ram.' },
  wraith: { name: 'Wraith', text: 'A restless spirit: arrows, claws, boulders and every other physical hit pass right through it, and it drifts over Pitfalls. Only magic, fire and poison hurt it. Its touch is magic, and nothing can root it.' },
  spellbreaker: { name: 'Spellbreaker', text: 'Wears runes that swallow magic: hexes, lightning and magic bolts do nothing to it. Fire and poison still burn and eat at it.' },
  disruptor: { name: 'Disruptor', text: `Carries a humming rune-engine: none of your towers within ${UNIT_STATS.disruptor.jam} tiles of it can fire while it lives.` },
  burrower: { name: 'Burrower', text: `Tunnels up from the portal underground, where only the Quake Drum's pulse, traps and spells reach it, and comes up ${CONFIG.burrowSurfaceRange} tiles from the Ember Core.` },
  berserker: { name: 'Berserker', text: `Heals ${percent(UNIT_STATS.berserker.regen!)}% of its max HP every second unless it is burning or poisoned.` },
};

const counterHints: Partial<Record<UnitKind, string>> = {
  ram: `The Ram ignores creatures, batters buildings and its ${UNIT_STATS.ram.armor} armor blunts arrows. Boulder Throwers stun it for ${boulder.siegeStun}s with every hit and, like Marrow Snipers, eat its armor away with Acid. A Pitfall on its road swallows it for ${pit.root}s and ${percent(pit.hpShare)}% of its max HP.`,
  gryphon: 'Gryphons follow the red road, but fly over traps and anything in their way. Only Bone Towers, other anti-air towers, ranged creatures and the Ember Bolt can hit them.',
  priest: `The Sun Priest heals the others. Kill it first: the Hex Tower outranges it. A Hush Totem stops Sun Priests healing in its range, Mother Elune included. Poison from the Plague Mortar or Spore Pods leaves a hero only ${percent(CONFIG.poisonHealMul)}% of every heal, from Sun Priests, champions and Regenerating waves alike.`,
  paladin: 'Paladins shrug off half of all magic. Hit them with Bone Towers and Gnashers.',
  knight: 'Knights shrug off arrows and claws. Hex Towers and Warlocks deal magic that ignores armor.',
  dwarf: 'Dwarves tunnel through earth fast. Earth on the road barely slows them, and when jammed they break a choke point open by digging its sides away, so stop them with towers, not walls.',
  scout: 'Scouts are fast and fragile, and shrug off much of any area attack. Tar Pits slow them long enough for single-shot towers like the Bone Tower.',
  archer: `Archers shoot from ${UNIT_STATS.archer.range} tiles and shrug off much of any area attack. Bone Towers reach ${BUILDINGS.bonetower.attack!.range} and hit them first, one arrow at a time.`,
  thief: 'Thieves ignore your creatures and raid your nearest store for your rarest resources. Put Storage Pits deep inside and keep fast Shades nearby to run them down. A Watch Post sends idle creatures after every thief that comes close.',
  squire: 'Squires are plain foot soldiers. Bone Towers along the red road thin them out.',
  shieldbearer: `The Shieldbearer halves every single-target physical hit on the heroes within ${shieldAura.radius} tiles. Splash from Spore Mortars and Magma Cannons, the line of an Ember Spear, chain lightning and magic from Hex Towers and Warlocks go straight through.`,
  standardbearer: 'The Standard-bearer speeds up and armors the heroes around it, but is fragile itself. Long-range towers like the Marrow Sniper and the Abyssal Eye pick it off before the column reaches you.',
  battlemage: `The Battle Mage strips slows, Marks, poison and fire off the heroes around it every ${mageCleanse.every}s and cannot be feared. A Hush Totem stops its cleanse and its heals. It wears no armor: heavy physical hits from Bone Towers and Gnashers bring it down fast.`,
  salamander: `Salamander Knights cannot burn, so Magma Cannons and Fire Vents only hit them. Poison from the Plague Mortar or Spore Pods does ${CONFIG.weaknessMul}× damage to them.`,
  plaguedoctor: `The Plague Doctor is immune to poison and cures the heroes within ${cure.radius} tiles every ${cure.every}s; a Hush Totem stops the cure. Fire does ${CONFIG.weaknessMul}× damage to it: a Magma Cannon or Fire Vent burns it down.`,
  golem: `The Iron Golem ignores creatures, batters buildings and cannot be stunned: Boulder Throwers and lightning still damage it as much as ever, but never hold it. Acid from Marrow Snipers and Boulder Throwers eats its ${UNIT_STATS.golem.armor} armor, and a Pitfall swallows it for ${pit.root}s.`,
  wraith: 'Physical hits pass through the Wraith. Hex Towers, Prism Towers and Warlocks hurt it with magic; Magma Cannons, Wyrm Flues and Fire Vents burn it, and Plague Mortars and Spore Pods poison it.',
  spellbreaker: 'The Spellbreaker shrugs off all magic. Bone Towers, Spore Mortars, Ember Spears, Quake Drums and Gnashers bring it down, and fire and poison still work. A Warlock in a tower’s crew turns its shot magic, so keep Warlocks out of the towers meant for it.',
  disruptor: `Towers within ${UNIT_STATS.disruptor.jam} tiles of the Disruptor fall silent. Kill it from further away: Spore Mortars, Ember Spears, Marrow Snipers and the Abyssal Eye outrange it. Spread your towers along the road so it cannot silence them all at once.`,
  burrower: `The Burrower passes your choke points underground and comes up ${CONFIG.burrowSurfaceRange} tiles from the Ember Core. Keep towers near the Core, or shake it up early with a Quake Drum by the road; Spike Traps catch it too.`,
  berserker: 'The Berserker heals fast unless it is burning or poisoned. Magma Cannons, Wyrm Flues and Fire Vents set it alight; Plague Mortars and Spore Pods poison it.',
};

const shaken = `Kill the champion and the buff breaks: the wave is Shaken, ${percent(CONFIG.shakenSlow)}% slower for ${CONFIG.shakenTime} s.`;

const champions: Record<ChampionId, { name: string; trait?: string; buff: string; ability: string }> = {
  aldric: {
    name: 'Sir Aldric the Siege-breaker',
    trait: `Smashes walls and buildings ${CHAMPIONS.aldric.siegeMul}× as fast.`,
    buff: `While he lives, every hero of his wave has +${CHAMPIONS.aldric.buff.strength} armour. ${shaken}`,
    ability: `Shield Wall: every ${shieldWall.every} s, he and the heroes within ${shieldWall.radius} tiles take ${percent(1 - shieldWall.damageMul)}% less damage for ${shieldWall.duration} s.`,
  },
  elune: {
    name: 'Mother Elune',
    trait: 'Once, at half HP, fully heals every hero around her.',
    buff: `While she lives, every hero of her wave regenerates ${Math.round(CHAMPIONS.elune.buff.strength * 1000) / 10}% of its max HP a second. ${shaken}`,
    ability: `Mending Light: every ${mendingLight.every} s, heals the heroes around her by ${percent(mendingLight.heal)}% of their max HP.`,
  },
  kestrel: {
    name: 'Swift Kestrel',
    buff: `While she lives, her whole wave marches ${percent(CHAMPIONS.kestrel.buff.strength)}% faster. ${shaken}`,
    ability: `Smoke: the first time she drops below ${percent(smoke.below)}% HP, nothing can target her for ${smoke.duration} s and she runs ${percent(smoke.speedMul - 1)}% faster.`,
  },
  stormcaller: {
    name: 'Varro the Stormcaller',
    trait: `Hurls magic from ${UNIT_STATS.battlemage.range} tiles that ignores armour.`,
    buff: `While he lives, no hero of his wave can be stunned, except by a Quake Drum's quake. ${shaken}`,
    ability: 'Stormward: the moment he falls, your stuns take hold of his wave again.',
  },
  warden: {
    name: 'Ysolde, the Hallowed Warden',
    trait: `Shrugs off ${percent(UNIT_STATS.paladin.ward!)}% of magic damage.`,
    buff: `While she lives, no hero of her wave can be poisoned or set alight. ${shaken}`,
    ability: 'Hallowed Ground: the moment she falls, poison and fire take hold of her wave again.',
  },
  beastmaster: {
    name: 'Brannoc the Beastmaster',
    trait: 'Rides a gryphon over walls, traps, lava and chasms.',
    buff: `While he lives, the flyers of his wave have +${percent(CHAMPIONS.beastmaster.buff.strength)}% max HP and cannot be grounded, and its heroes on foot walk through Tar Pits untouched. ${shaken}`,
    ability: 'Wild Bond: the moment he falls, his flyers lose the extra HP and can be grounded again.',
  },
  shadow: {
    name: 'Nyx, the Shadow Queen',
    trait: 'Invisible: nothing can target her unless a Hardened Abyssal Eye, a Watch Post or an Unveil reveals her.',
    buff: `While she lives, every hero of her wave more than ${CHAMPIONS.shadow.buff.strength} tiles from your nearest tower is stealthed: nothing can target it unless a Hardened Abyssal Eye, a Watch Post or an Unveil reveals it. ${shaken}`,
    ability: 'Veil of Night: the moment she falls, her wave can be seen again.',
  },
};

const relics: Record<RelicKind, { name: string; text: string }> = {
  ember: { name: 'Ember Stone', text: `+${Math.round((RELICS.ember.damageMul - 1) * 100)}% damage.` },
  hawkeye: { name: 'Hawkeye Lens', text: `+${RELICS.hawkeye.range} range.` },
  quicksilver: { name: 'Quicksilver Vial', text: `${Math.round((1 - RELICS.quicksilver.cooldownMul) * 100)}% less time between shots.` },
  frost: { name: 'Frost Shard', text: `Its hits slow heroes for ${RELICS.frost.slow}s.` },
  piercer: { name: 'Rending Fang', text: `Its hits ignore ${RELICS.piercer.armor} armor.` },
  skyhook: { name: 'Skyhook', text: 'It can hit flyers.' },
};

const modifiers: Record<WaveModifier, { name: string; text: string }> = {
  armored: { name: 'Armored', text: `Every hero has ${CONFIG.armoredArmor} more armor.` },
  warded: { name: 'Warded', text: `Every hero shrugs off at least ${Math.round(CONFIG.wardedWard * 100)}% of magic damage.` },
  unslowable: { name: 'Unslowable', text: 'Heroes ignore every slow. Roots still hold them.' },
  regenerating: { name: 'Regenerating', text: `Heroes heal ${Math.round(CONFIG.regeneratingRate * 100)}% of their max HP every second, except while carrying a shard.` },
  hasted: { name: 'Hasted', text: `Heroes march ${Math.round((CONFIG.hastedSpeedMul - 1) * 100)}% faster.` },
  shielded: { name: 'Shielded', text: `A shield absorbs the first ${CONFIG.shieldedAbsorb} damage each hero takes.` },
  purified: { name: 'Purified', text: 'Heroes are immune to poison. Poison hits still deal their damage.' },
};

const techs: Record<TechId, { name: string; text: string }> = {
  era2: { name: 'Blaze Awakening', text: 'Your Core grows into the Blaze Core. Unlocks the Archive, the Gloom Totem, the Quake Drum, the Geyser Tower, the Shade, the Warlock and tower upgrades' },
  era3: { name: 'Inferno Awakening', text: 'Your Core grows into the Inferno Core. Unlocks the Magma Cannon, the Horror, more research and more tower specialisations' },
  era4: { name: 'Abyssal Awakening', text: 'Your Core grows into the Abyssal Core. Unlocks the Abyssal Eye and the Fiend' },
  tireless: { name: 'Tireless Diglings', text: 'Diglings work 25% faster' },
  bigPacks: { name: 'Bigger Packs', text: 'Diglings carry 50% more' },
  ladenPacks: { name: 'Laden Packs', text: 'Diglings carry twice as much as without packs' },
  fungalBloom: { name: 'Fungal Bloom', text: 'Farms grow fungus 50% faster' },
  sporecraft: { name: 'Sporecraft', text: 'Unlocks the Spore Mortar' },
  runecraft: { name: 'Runecraft', text: 'Unlocks the Prism Tower' },
  claws1: { name: 'Sharpened Claws', text: '+3 damage for creatures' },
  hide1: { name: 'Iron Hide', text: '+1 armor for creatures' },
  claws2: { name: 'Rending Claws', text: '+3 more damage for creatures' },
  hide2: { name: 'Obsidian Hide', text: '+2 more armor for creatures' },
  drilledCrews: { name: 'Drilled Crews', text: `Crews lend ${percent(CONFIG.garrisonDamageShare + fx.drilledCrews.share)}% of their damage to their tower's shots instead of ${percent(CONFIG.garrisonDamageShare)}%` },
  veterans: { name: 'Veterans', text: `Creatures manning a tower count as at least rank ${fx.veterans.rank}` },
  bondedCrews: { name: 'Bonded Crews', text: `Crew perks are ${percent(fx.bondedCrews.perkMul - 1)}% stronger` },
  battleLore: { name: 'Battle Lore', text: `Towers gain ${percent(fx.battleLore.xpMul - 1)}% more experience` },
  serratedBolts: { name: 'Serrated Bolts', text: `Physical towers ignore ${fx.serratedBolts.armor} armor` },
  heavyShells: { name: 'Heavy Shells', text: `The splash of physical towers reaches ${fx.heavyShells.splash} tiles further` },
  skyBarbs: { name: 'Sky Barbs', text: `Physical towers deal ${percent(fx.skyBarbs.flyerMul - 1)}% more damage to flyers` },
  focus: { name: 'Focus', text: `Magic towers reach ${fx.focus.range} tile further` },
  unweaving: { name: 'Unweaving', text: `Magic towers ignore ${percent(fx.unweaving.ward)}% of ward` },
  lingeringHex: { name: 'Lingering Hex', text: `Mark, poison and fire last ${percent(fx.lingeringHex.durationMul - 1)}% longer` },
  venomBolts: { name: 'Venom Bolts', text: `Every Bone Tower hit adds ${fx.venomBolts.poison} poison stack` },
  virulence: { name: 'Virulence', text: `Poison stacks up to ${fx.virulence.maxStacks} instead of ${poisonCap}` },
  contagion: { name: 'Contagion', text: 'A poisoned hero that dies passes its poison stacks to the nearest hero' },
  pitch: { name: 'Pitch', text: `Fire lasts ${fx.pitch.burnTime}s instead of ${CONFIG.burnTime}s` },
  wildfire: { name: 'Wildfire', text: `Burning heroes set heroes up to ${fx.wildfire.burnSpread} tiles away alight instead of ${CONFIG.burnSpread}` },
  inferno: { name: 'Inferno', text: `Burning heroes take ${percent(fx.inferno.damageMul - 1)}% more damage from physical towers` },
  stormRods: { name: 'Storm Rods', text: `Every Hex Tower and Prism Tower hit stuns for ${fx.stormRods.stun}s` },
  conductors: { name: 'Conductors', text: `Lightning towers jump on to ${fx.conductors.jumps} more hero` },
  overcharge: { name: 'Overcharge', text: `A stunned hero can be stunned again after ${fx.overcharge.immunity}s instead of ${STATUSES.stun.immunity}s` },
  corrodedSpikes: { name: 'Corroded Spikes', text: `Spike Traps put ${fx.corrodedSpikes.acid} Acid on every hero they hit` },
  deepRot: { name: 'Deep Rot', text: `Acid eats up to ${fx.deepRot.cap} armor instead of ${acidCap}` },
  soulHarvest: { name: 'Soul Harvest', text: 'Every magic tower reaps: it hits harder the more HP the target is missing, and reaps extra souls from the nearly dead' },
  graveCall: { name: 'Grave Call', text: `Risen skeletons last ${fx.graveCall.raiseDeadTime}s instead of ${CONFIG.raiseDeadTime}s` },
  deeperTar: { name: 'Deeper Tar', text: `Tar Pits slow heroes to ${percent(fx.deeperTar.slowMul)}% speed instead of ${percent(tarTrap.slowMul!)}%` },
  resonance: { name: 'Resonance', text: `Ember Shrines reach ${fx.resonance.range} tiles further` },
  quicksand: { name: 'Quicksand', text: `Every root lasts ${fx.quicksand.root}s longer` },
  boneMastery: { name: 'Bone Mastery', text: 'Lets specialised Bone Towers, Spore Mortars, Wyrm Flues and Magma Cannons be mastered' },
  arcaneMastery: { name: 'Arcane Mastery', text: 'Lets specialised Hex Towers, Prism Towers and Abyssal Eyes be mastered' },
  earthMastery: { name: 'Earth Mastery', text: 'Lets specialised Gloom Totems, Quake Drums, Geyser Towers and Ember Shrines be mastered' },
  bedrock: { name: 'Bedrock', text: `Heroes take ${fx.bedrock.fortifiedDigMul}× as long to dig through fortified earth instead of ${CONFIG.fortifiedDigMul}×` },
};

/** Why an element line of research is still closed. */
const requiresLine: Record<TowerLine, string> = {
  poison: 'Build a poison tower first',
  fire: 'Build a fire tower first',
  lightning: 'Build a lightning tower first',
  acid: 'Build an acid tower first',
  reap: 'Build a reaping tower first',
};

const spells: Record<SpellKind, string> = { bolt: 'Ember Bolt', cavein: 'Cave-in', snare: 'Soul Snare', unveil: 'Unveil', reclaim: 'Hoard Call', deluge: 'Deluge', surge: 'Ember Surge', upheaval: 'Upheaval', heartfire: 'Heartfire' };
/** What level 3 adds to each spell, shown after its text from level 3 on. */
const spellLevel3: Record<SpellKind, string> = {
  bolt: 'Level 3: the bolt is real fire and sets the hero alight. Fire immunity and weakness count, tar makes it burn hotter, and your fire research applies.',
  cavein: `Level 3: the earth comes down fortified, so heroes take ${CONFIG.fortifiedDigMul}× as long to tunnel through it.`,
  snare: 'Level 3: while snared, heroes can neither heal nor be healed, as if silenced by a Hush Totem.',
  unveil: 'Level 3: it Marks every hero in its reach, not only the stealthed ones.',
  reclaim: `Level 3: every shard it brings home also heals the Core for ${percent(SPELLS.reclaim.level3.shardBonus!)}% of the shard's worth.`,
  deluge: `Level 3: the slow takes ${percent(SPELLS.deluge.level3.slow!)}% of a hero's speed instead of ${percent(CONFIG.delugeSlow)}%.`,
  surge: `Level 3: while it surges, the tower's hits also ignore ${SPELLS.surge.level3.pierce} armor.`,
  upheaval: `Level 3: every hero it throws is stunned for ${SPELLS.upheaval.level3.stun}s as it lands, unless it shrugs off stuns.`,
  heartfire: `Level 3: the ground within its reach burns for ${SPELLS.heartfire.level3.burningGround}s, setting heroes on foot alight; flyers pass over it.`,
};

const activities: Record<Activity, string> = {
  idle: 'idle',
  dig: 'dig',
  build: 'build',
  farm: 'farm',
  deliver: 'deliver',
  fight: 'fight',
  guard: 'guard',
  retreat: 'retreat',
  recover: 'recover',
  raid: 'raid',
  enter: 'enter',
  repair: 'repair',
  fill: 'fill',
  fortify: 'fortify',
  flee: 'flee',
  mend: 'mend',
  fetch: 'fetch',
  redig: 're-dig',
};

const stances: Record<Stance, string> = { aggressive: 'aggressive', guard: 'guard' };

const tiles: Record<Tile, string> = {
  [Tile.Bedrock]: 'Impenetrable bedrock',
  [Tile.Rock]: `Earth · ${CONFIG.digYield.rock} stone`,
  [Tile.Gold]: `Gold seam · ${CONFIG.digYield.gold} gold`,
  [Tile.Iron]: `Iron vein · ${CONFIG.digYield.iron} iron`,
  [Tile.Floor]: 'Floor',
  [Tile.Fortified]: `Fortified wall · heroes need ${CONFIG.fortifiedDigMul}× as long to tunnel through`,
  [Tile.Granite]: `Granite · very slow to dig; heroes need ${CONFIG.graniteDigMul}× as long; the Quake Drum stands next to it`,
  [Tile.Crystal]: `Crystal vein · ${CONFIG.digYield.crystal} crystal; leaves crystal floor behind`,
  [Tile.Lava]: 'Lava · impassable; burns walkers within two tiles; the Magma Cannon stands on it, the Wyrm Flue beside it',
  [Tile.Water]: 'Water · slows walkers; only the Geyser Tower stands on it',
  [Tile.Mud]: 'Mud · slows walkers; only the Bog Maw stands on it; strengthens a Spore Mortar next to it',
  [Tile.Chasm]: 'Chasm · impassable, but towers shoot across it; the Abyssal Eye stands at its edge',
  [Tile.CrystalFloor]: 'Crystal floor · the only ground a Prism Tower stands on',
  [Tile.IronLode]: `Iron lode · ${CONFIG.digYield.ironLode} iron each time it is mined; slow work, but it never runs out`,
  [Tile.CrystalLode]: `Crystal lode · ${CONFIG.digYield.crystalLode} crystal each time it is mined; slow work, but it never runs out`,
};

const objectives: Record<ObjectiveId, string> = {
  dig: `Dig out ${DIG_GOAL} earth tiles near your Core`,
  tower: 'Build a Bone Tower beside the red road',
  burrow: 'Build a Burrow for gold and housing',
  gnasher: 'Train a Gnasher in the Core and send it into a tower',
  spell: `Cast a ${spells.snare} on the red road: key 1`,
  wave: 'Survive the first wave',
  economy: 'Build a Fungus Farm and a Quarry for a steady supply',
  brazier: 'Build an Ember Brazier to carry power further from your Core',
  hextower: 'Build a Hex Tower beside the red road: its magic ignores armor',
  call: 'Call a wave early from the wave panel at the top right, for gold',
  era: 'Grow your Core into the Blaze Core: research it in the Core',
};

/** Why each goal matters, shown under it while it is the one to do. */
const objectiveWhy: Record<ObjectiveId, string> = {
  dig: 'Every tile you dig out is room to build and stone in your stores; Diglings haul home whatever they find.',
  burrow: 'A powered Burrow earns gold for as long as it stands and houses the creatures you train.',
  gnasher: `From the ${eras[CONFIG.crewNeededFromEra]} on, a tower no creature mans hits at only ${percent(CONFIG.unmannedDamageMul)}%, and a crew adds its own strength: select the Gnasher, then right-click a tower.`,
  tower: 'Heroes march along the red road: a tower beside it shoots every one that passes.',
  wave: 'The first heroes are on their way. Point at the wave counter at the top right to see who comes.',
  spell: 'Spells cost mana, not resources, and reach anywhere on the map: hold heroes where your towers hit them.',
  economy: 'Every creature eats fungus and most buildings cost stone: a farm and a quarry keep both coming without digging.',
  brazier: 'Buildings work only within reach of the Core’s power; a Brazier carries it further, so you can build along the whole road.',
  hextower: 'Armored heroes shrug off most physical hits, but magic ignores armor.',
  call: 'Calling the next wave before its time pays gold for every hero in it.',
  era: 'A new era opens new buildings, towers and spells.',
};

/** The goals one chapter at a time: its name and what it is about. */
const chapters: Record<ChapterId, { name: string; text: string }> = {
  dig: { name: 'Dig in', text: 'Carve out room around your Core and start earning gold.' },
  road: { name: 'Hold the road', text: 'Put a manned tower where the heroes walk, beat the first wave and strike with a spell.' },
  spread: { name: 'Spread out', text: 'Keep fungus and stone coming and carry your power further from the Core.' },
  rise: { name: 'Rise', text: 'Answer armor with magic, earn gold by calling waves early and grow your Core into its next era.' },
};

/** The statuses towers, traps and spells put on heroes, as the Grimoire explains them. */
const statuses: Record<Exclude<StatusKind, ChampionBuff>, { name: string; text: string }> = {
  slow: { name: 'Slowed', text: 'Walks slower for a while. Slows do not add up: only the strongest one on a hero counts.' },
  root: { name: 'Rooted', text: 'Held in place for a while, but still strikes whatever is in reach. Only the strongest root counts.' },
  fire: { name: 'Burning', text: `${CONFIG.burnDamage} damage a second for ${CONFIG.burnTime}s, through armor and ward. Burning heroes cannot regenerate and set heroes packed against them alight. Wet heroes cannot catch fire.` },
  tarred: { name: 'Tarred', text: `Stays sticky for ${CONFIG.tarredTime}s after leaving a Tar Pit: the next fire the hero catches burns away the tar and does ${CONFIG.tarredFireMul}× damage.` },
  stun: { name: 'Stunned', text: `Cannot move or attack. Once it ends, the hero cannot be stunned again for ${STATUSES.stun.immunity}s. Lightning stuns Wet heroes ${CONFIG.wetStunMul}× as long.` },
  wet: { name: 'Wet', text: `Lightning stuns Wet heroes ${CONFIG.wetStunMul}× as long and leaps ${CONFIG.wetExtraJumps} more times from them, and Wet heroes cannot catch fire.` },
  poison: { name: 'Poisoned', text: poisonRule },
  grounded: { name: 'Grounded', text: `A grounded flyer counts as a hero on foot, so every tower, trap and slow reaches it. It cannot be grounded again for ${STATUSES.grounded.immunity}s after.` },
  blind: { name: 'Blind', text: 'Misses every second attack.' },
  exposed: { name: 'Exposed', text: `Set off a trap: takes ${percent(CONFIG.exposedDamageMul - 1)}% more damage from towers.` },
  mark: { name: 'Marked', text: `Takes ${percent(CONFIG.markDamageMul - 1)}% more damage from everything: towers, crews, traps, spells, fire and poison alike.` },
  fear: { name: 'Feared', text: fearRule },
  acid: { name: 'Acid', text: acidRule },
  shaken: { name: 'Shaken', text: `When a champion falls, its whole wave is ${percent(CONFIG.shakenSlow)}% slower for ${CONFIG.shakenTime}s.` },
  unveiled: { name: 'Unveiled', text: 'Seen through stealth as if a Watch Post stood by, so towers and spells can strike it.' },
  hushed: { name: 'Hushed', text: 'Cannot heal or be healed, as under a Hush Totem.' },
};

const nudges: Record<NudgeId, { title: string; text: string }> = {
  shard: { title: 'A shard is getting away', text: 'A hero has torn a shard out of your Core and runs for its portal. Kill it on the way and the shard drifts home; let it through and the Core loses HP.' },
  thief: { title: 'A thief', text: 'Thieves raid your stores and run off with the loot. A Watch Post sends your idle creatures after any thief that comes near it.' },
  unmanned: { title: 'An empty tower', text: `From the ${eras[CONFIG.crewNeededFromEra]} on, a tower no creature mans hits at only ${percent(CONFIG.unmannedDamageMul)}%. Select fighters and right-click the tower to send them in.` },
  unpowered: { title: 'No power', text: 'This building is cut off from your Core’s power and does nothing. Build an Ember Brazier within reach to link it.' },
  popFull: { title: 'No room for more creatures', text: 'Your creatures fill every place you have. Build a Burrow, or deepen one, to train more.' },
  champion: {
    title: 'A champion is coming',
    text: 'A named champion leads the next wave and strengthens all of it. Kill it and its wave is Shaken, and it leaves a relic for one of your towers. Point at the wave counter to see what it does.',
  },
  modifier: { title: 'Modified waves', text: 'From now on every wave has a modifier, like Armored or Hasted. The chips at the wave counter name them: point at one to see what it does.' },
  relic: { title: 'A relic', text: 'A champion’s relic is waiting in your Core. Select a tower and socket it there to make that tower stronger.' },
  empower: { title: 'Empower your spells', text: 'You have souls to spare: right-click a spell button, or hold it, to empower that spell for good.' },
  grimoire: { title: 'More spells than slots', text: 'You know more spells than you have slots for. Click a spell button to choose which spell sits in it; a spell still cooling down stays in its slot. The Core grows more slots with its eras.' },
  spellSlot: { title: 'A new spell slot', text: 'Your Core has grown a new spell slot. Click the empty socket under the map to put a spell in it.' },
  command: {
    title: 'A tower command',
    text: 'Since the Blaze Core, every tower has a command that charges while heroes are in its reach. It shimmers when ready. Left on auto, the tower uses it itself; select the tower to use it by hand when you like. It is a bonus: you never have to.',
  },
};

/** Every player-facing text of the game in English; the other languages mirror its shape. */
export const en = {
  eras,
  towerRanks: ['Raw', 'Blooded', 'Scarred', 'Hardened', 'Dread', 'Ancient'],
  resisted: 'Resisted',
  immune: 'Immune',
  buffBroken: 'Buff broken!',
  combo: 'Combo!',
  perfect: (streak: number): string => (streak > 1 ? `Perfect ×${streak}!` : 'Perfect!'),
  towersFreed: 'Towers free!',
  relicFloat: 'Relic!',
  resources,
  resourceAmount: (amount: number, r: Resource): string => `${amount} ${resources[r].toLowerCase()}`,
  masteryName: (branch: string): string => `${branch} Mastery`,
  resourceText: {
    gold: 'Every powered Burrow earns gold for as long as it stands; gold seams (glowing yellow) run out, so use them to get going early.',
    stone: 'Dig plain earth, or let Diglings work a Stone Quarry.',
    iron: 'Dig iron veins (bluish speckled), or build an Ore Mine beside them for a steady trickle.',
    fungus: `Grown in Fungus Farms, more with every farm, and a little by the Core itself (${Math.round(CONFIG.coreFungus * 60)} a minute). Every creature eats ${Math.round(CONFIG.fighterUpkeep * 60)} per minute for each population slot; without fungus they hit only half as hard.`,
    souls: `Harvested from slain heroes; a fallen champion brings ${CONFIG.championBounty} more.`,
    crystal: 'Dig crystal veins (glowing pink), or build an Ore Mine beside them from the Inferno Core on.',
  } satisfies Record<Resource, string>,
  buildings,
  units,
  counterHints,
  champions,
  relics,
  commands: {
    volley: { name: 'Volley', text: `Fires ${COMMAND.volley.haste + 1}× as fast for ${COMMAND.volley.seconds}s.` },
    bind: { name: 'Bind', text: `Roots the toughest hero in reach for ${COMMAND.bind.root}s.` },
    barrage: { name: 'Barrage', text: `Lobs ${COMMAND.barrage.shells} shells at once onto a spot you pick, hitting every hero within ${COMMAND.barrage.aim} tiles of it.` },
    terror: { name: 'Terror', text: `Frightens every hero in reach for ${COMMAND.terror.fear}s.` },
    tremor: { name: 'Tremor', text: `An extra pulse reaching ${COMMAND.tremor.reach}× as far, shaking every Burrower in it up to the surface.` },
    flood: { name: 'Flood', text: `Soaks every hero within ${COMMAND.flood.aim} tiles of a spot you pick: Wet for ${COMMAND.flood.wet}s and slowed for ${COMMAND.flood.slow}s.` },
    eruption: { name: 'Eruption', text: `Sets the ground within ${COMMAND.eruption.aim} tiles of a spot you pick burning for ${COMMAND.eruption.seconds}s.` },
    breath: { name: 'Long Breath', text: `Breathes ${COMMAND.breath.haste + 1}× as often for ${COMMAND.breath.seconds}s.` },
    flash: { name: 'Flash', text: `Blinds every hero in reach for ${COMMAND.flash.blind}s.` },
    overcharge: { name: 'Overcharge', text: `Its next ${COMMAND.overcharge.shots} throws hit ${COMMAND.overcharge.mul}× as hard.` },
    doom: { name: 'Doom', text: `Marks the toughest hero anywhere on the map for ${COMMAND.doom.mark}s.` },
    spew: { name: 'Spew', text: `Spits every hero it holds ${COMMAND.spew.tiles} tiles back up the road.` },
  } as Record<CommandId, { name: string; text: string }>,
  modifiers,
  techs,
  spells,
  spellText: {
    bolt: (power: number): string => `Click a hero: a bolt of fire deals ${power} magic damage.`,
    cavein: (power: number, wide: boolean): string =>
      `Click open floor: the ceiling comes down${wide ? ' over a wide area' : ' on it and the tiles around it'}. Heroes under it take ${power} damage, less their armour, and are shoved aside (flyers escape it), and the heroes must tunnel through the new earth.`,
    snare: (seconds: number, radius: number): string =>
      `Click open ground: every hero within ${radius} tiles, flyers too, is held in place for ${seconds}s. Snared heroes still strike whatever is in reach. Cast it ahead of them to catch them on the way.`,
    unveil: (seconds: number, radius: number, mark: number): string =>
      `Click open ground: every stealthed hero within ${radius} tiles is revealed for ${seconds}s, wherever it walks, so your towers and spells can strike it as if a Watch Post stood by, and is Marked for ${mark}s: it takes ${percent(CONFIG.markDamageMul - 1)}% more damage from everything.`,
    reclaim: (seconds: number, radius: number): string =>
      `Click open ground: every hero within ${radius} tiles carrying a Core shard or stolen loot is stunned for ${seconds}s and drops it, the loot straight back into your stores. Then every Core shard lying within reach flies home to the Core at once. Battering Rams and Iron Golems shrug off the stun but still drop what they carry.`,
    deluge: (wet: number, radius: number, slow: number, share: number): string =>
      `Click open ground: every hero within ${radius} tiles, flyers too, is Wet for ${wet}s and slowed by ${percent(share)}% for ${slow}s. Lightning stuns Wet heroes ${CONFIG.wetStunMul}× as long and leaps ${CONFIG.wetExtraJumps} more times from them, a Storm Siphon's mastery deals double damage to them, and they cannot catch fire.`,
    surge: (haste: number, seconds: number): string =>
      `Click one of your attacking towers: for ${seconds}s it fires ${percent(haste)}% faster and earns ${CONFIG.surgeXpMul}× the experience. Not for traps, the Shrine or the Watch Post.`,
    upheaval: (tiles: number, radius: number): string =>
      `Click open ground: every hero on foot within ${radius} tiles is thrown ${tiles} tiles back along its road, Battering Rams and Iron Golems half as far. A hero running home with a Core shard or loot is thrown back towards the Core instead. Flyers are not affected.`,
    heartfire: (power: number, radius: number, fear: number): string =>
      `Press its key, or click the Core: the Core erupts. Every hero within ${radius} tiles of it, flyers too, takes ${power} magic damage plus ${percent(CONFIG.heartfireHpShare)}% of its own max HP and is Feared for ${fear}s. Ready again when the second wave after the cast starts.`,
  },
  spellLevel3,
  activities,
  stances,
  tiles,
  objectives,
  objectiveWhy,
  chapters,
  statuses,
  nudges,
  traySections: ['Buildings', 'Towers', 'Traps'],
  trayText: [
    'Housing, farms, storage, power and research.',
    'Defences that shoot or slow heroes. Man them with creatures to make them strong.',
    'Traps hidden on the floor that strike heroes who step on them.',
  ],
  trayNote: 'Everything goes inside your domain (green border), as far as your power reaches; Diglings build it.',

  problems: {
    cannotBuild: 'You cannot build that.',
    requiresEra: (era: string): string => `Requires the ${era}.`,
    unlocksWithWave: (wave: number): string => `Unlocks once wave ${wave} marches.`,
    requiresResearch: (tech: string): string => `Requires ${tech} research.`,
    onlyOne: (building: string): string => `You can only have one ${building}.`,
    needsFloor: 'Needs free open floor.',
    near: {
      [Tile.Chasm]: 'Must stand at the edge of a chasm.',
      [Tile.Lava]: 'Must stand next to lava.',
      [Tile.Granite]: 'Must stand next to granite.',
    } as Partial<Record<Tile, string>>,
    on: {
      [Tile.Water]: 'Must stand on free water.',
      [Tile.Lava]: 'Must stand on free lava.',
      [Tile.Mud]: 'Must stand on free mud.',
      [Tile.CrystalFloor]: 'Must stand on free crystal floor: dig out a crystal vein first.',
    } as Partial<Record<Tile, string>>,
    unreachable: 'Needs open ground beside it, so Diglings can reach it.',
    noOre: (reach: number, era: string): string => `Must stand within ${reach} tiles of iron, or of crystal from the ${era} on.`,
    noPower: (core: string): string => `Needs power: build near the ${core} or an Ember Brazier.`,
    noResources: 'Not enough resources.',
    noMoveResources: 'Not enough basic resources to move it.',
    spellNotReady: (spell: string, seconds: number): string => `${spell} is not ready yet (${seconds}s).`,
    spellNotReadyUntil: (spell: string, wave: number): string => `${spell} is not ready until wave ${wave} starts.`,
    noMana: (spell: string): string => `Not enough mana for ${spell}.`,
    spellNotSlotted: (spell: string): string => `${spell} is not in a spell slot: click a spell button to slot it.`,
    spellUnknown: (spell: string): string => `You do not know ${spell} yet.`,
    spellLocked: (spell: string): string => `${spell} is cooling down and stays in its slot until it is ready.`,
    spellSlotClosed: (era: string): string => `That spell slot opens with the ${era}.`,
    boltTarget: 'The Ember Bolt must strike a hero.',
    caveinTarget: 'A Cave-in needs open floor with no building on it.',
    groundTarget: (spell: string): string => `The ${spell} must be cast on open ground.`,
    surgeTarget: 'The Ember Surge must be cast on one of your attacking towers.',
    heartfireTarget: (core: string): string => `Heartfire must be cast on the ${core}.`,
    underConstruction: 'It is still under construction.',
    ruined: 'It lies in ruins until it has mended itself, which it only does while powered.',
    unpowered: 'It has no power.',
    queueFull: 'Its queue is full.',
    researched: 'Already researched.',
    lastEra: 'Your Core is fully grown.',
    locked: 'Not unlocked yet, or not enough resources.',
    handFull: 'Your hand is full. Drop someone first.',
    dropFloor: 'You can only drop units on open floor in your domain.',
    dropFloorHint: 'You can only drop units on open floor in your domain. Right-click there to drop them.',
    rallySpot: 'Rally points must be on open ground or one of your towers.',
    coreDemolish: (core: string): string => `The ${core} cannot be demolished.`,
    towerFull: 'No tower nearby has room for them.',
    cannotGo: 'Your creatures cannot go there.',
    noCommand: 'This building has no command.',
    commandIdle: 'The tower must stand, have power and not be silenced to use its command.',
    commandCharging: (pct: number): string => `The command is charging: ${pct}%. It charges while heroes are in reach.`,
    commandNothingToSpew: 'There is no hero in its belly to spit out.',
    commandOutOfRange: 'Pick a spot within the tower’s range.',
    commandNoTarget: 'No hero there for it to hit; the charge is kept.',
  },

  log: {
    lineCut: 'A power line was cut!',
    lostPower: (building: string): string => `${building} has lost power!`,
    moving: (building: string): string => `${building} is being moved.`,
    spellMaxed: (spell: string): string => `${spell} is already at full strength.`,
    empowerCost: (spell: string, souls: number): string => `Empowering ${spell} takes ${souls} souls.`,
    empowered: (spell: string, level: number): string => `${spell} grows stronger (level ${level}).`,
    spellSlotOpened: 'A new spell slot has opened: click the empty socket under the map to fill it.',
    coreDestroyed: (core: string): string => `Your ${core} has been destroyed!`,
    abandoned: 'You left your dungeon to the heroes.',
    completed: (building: string): string => `${building} completed.`,
    shardTorn: (hero: string, amount: number, core: string): string => `A ${hero} tore a shard out of the ${core}! Kill it before it escapes, or the Core loses ${amount}.`,
    thiefStole: (loot: string[]): string => `A Thief stole ${loot.join(' and ')}! Catch it before it escapes!`,
    thiefEmpty: 'A Thief found your stores empty and slinks off.',
    shardSnatched: (hero: string): string => `A ${hero} snatched up the Core shard and runs for the portal!`,
    shardHome: (core: string): string => `A shard has drifted safely back into your ${core}.`,
    shardEscaped: (hero: string, amount: number, core: string): string => `A ${hero} escaped with a shard of your ${core}! (-${amount})`,
    thiefEscaped: (loot: string[]): string => `A Thief escaped with ${loot.join(' and ')}.`,
    plundered: (hero: string, building: string, loot: string): string => `${hero} plundered your ${building} of ${loot}! Kill it to get it back.`,
    shardDropped: (hero: string): string => `The ${hero} dropped its Core shard! It drifts home slowly; keep other heroes away from it.`,
    heroBuildingDestroyed: (building: string): string => `The heroes' ${building} has been destroyed!`,
    buildingDestroyed: (building: string): string => `Your ${building} was destroyed!`,
    towerRuined: (building: string): string => `Your ${building} lies in ruins! While powered it mends itself and rises again at ${percent(CONFIG.towerReviveShare)}% HP.`,
    repaired: (building: string): string => `${building} repaired.`,
    unlocked: (what: string): string => `New with this wave: ${what}.`,
    towerRankUp: (building: string, rank: string): string => `Your ${building} has risen to ${rank}.`,
    championFallen: (champion: string, souls: number): string => `${champion} has fallen! +${souls} souls.`,
    heroSlain: (hero: string): string => `A ${hero} has been slain.`,
    creatureKilled: (creature: string): string => `Your ${creature} was killed!`,
    healingLight: (champion: string): string => `${champion} calls down a healing light on her wave!`,
    shieldWall: (champion: string): string => `${champion} raises a Shield Wall!`,
    mendingLight: (champion: string): string => `${champion} casts Mending Light on the heroes around her!`,
    smoke: (champion: string): string => `${champion} vanishes in a cloud of smoke!`,
    popLimit: 'Population limit reached. Build more Burrows.',
    upgraded: (building: string, upgrade: string): string => `${building} upgraded to ${upgrade}.`,
    specialised: (building: string, branch: string): string => `${building} became a ${branch}.`,
    mastered: (building: string, mastery: string): string => `${building} reached ${mastery}.`,
    newEra: (era: string): string => `Your Core has grown into the ${era}!`,
    researched: (tech: string): string => `${tech} researched.`,
    diglingGrown: (core: string): string => `The ${core} grew a new Digling.`,
    goalReached: (goal: string, reward: string): string => `Goal reached: ${goal}. +${reward}`,
    goalsDone: 'Your dungeon stands. Now hold it against every wave!',
    starving: 'Your creatures are starving! Without fungus they hit only half as hard.',
    fed: 'Your creatures are fed again.',
    calledEarly: (wave: number, gold: number): string => `You called wave ${wave} early: +${gold} gold.`,
    waveMarching: (wave: number): string => `Wave ${wave} is marching on your dungeon!`,
    championWave: (wave: number, champions: string[]): string => `Wave ${wave} is marching on your dungeon, led by ${champions.join(' and ')}!`,
    modifiedWave: (modifiers: string): string => `This wave is ${modifiers}!`,
    nextWaveWarning: (wave: number, warning: string): string => `Wave ${wave}: ${warning}`,
    linkFailed: (seed: number, href: string): string => `Could not copy the link. Share map #${seed}: ${href}`,
    perfectWave: (wave: number, streak: number, gold: number): string => `Wave ${wave} perfect: no shard got away. ${streak > 1 ? `${streak} in a row! ` : ''}+${gold} gold.`,
    relicDropped: (champion: string, relic: string): string => `${champion} dropped a relic: the ${relic}! A Digling carries it home once no hero is near.`,
    relicFetched: (relic: string, core: string): string => `A Digling brought the relic ${relic} into your ${core}. Select a tower to socket it.`,
    relicSocketed: (relic: string, tower: string): string => `${relic} socketed into your ${tower}.`,
    rallyCleared: (building: string): string => `Rally point of the ${building} cleared: new units stay at it.`,
  },

  hud: {
    close: 'Close',
    attack: 'Attack',
    guardHere: 'Guard here',
    controls: [
      {
        title: 'Dig and build',
        rows: [
          ['Drag over earth', 'mark it for digging · Diglings dig and haul'],
          [MENU_KEYS.map(kbd).join(' '), 'build menus for buildings, towers and traps · <kbd>Tab</kbd>: the next menu'],
          [`${kbd(GRID[0])} … ${kbd(GRID.at(-1)!)}`, 'the slots of an open build menu or building card, in three rows of five like the keys · <kbd>Tab</kbd>: next page'],
          ['<kbd>⇧</kbd> + click', 'keep placing the same building'],
          [kbd(WALL_KEY), 'walls: fill up ground or fortify earth'],
          ['Click a building', `train, research, upgrade, move (${kbd(MOVE_KEY)}) or demolish (<kbd>Del</kbd> twice)`],
        ],
      },
      {
        title: 'Command creatures',
        rows: [
          ['Click a creature or drag over floor', 'select · right-click: move / attack / man a tower'],
          ['Drag a creature', 'carry it in your hand · release in your domain to drop'],
          [[STANCE_KEYS.aggressive, STANCE_KEYS.guard, RETREAT_KEY].map(kbd).join(' '), 'selected creatures attack / stand guard / flee when hurt'],
          [kbd(SELECT_ALL_KEY), 'select all creatures in the field'],
          [`<kbd>Ctrl</kbd>+${kbd('Digit5')} … ${kbd('Digit0')}`, `save the selection as a group · <kbd>⇧</kbd>: add to it · ${kbd('Digit5')} … ${kbd('Digit0')}: select it, twice quickly: jump to it`],
        ],
      },
      {
        title: 'Towers',
        rows: [
          [kbd(TARGET_KEY), 'selected tower: switch which hero it shoots first'],
          ['Right-click ground or a tower', 'rally point, with the Core selected · right-click the Core itself: clear it'],
        ],
      },
      {
        title: 'Spells',
        rows: [[`${kbd(SPELL_KEYS[0])} … ${kbd(SPELL_KEYS.at(-1)!)}`, 'spell slots: ready a spell for mana, then click a target · click a spell button: choose its spell · right-click: empower it with souls']],
      },
      {
        title: 'View and time',
        rows: [
          ['Arrow keys · screen edge · middle drag · minimap', 'move the view · wheel: zoom'],
          [`<kbd>Home</kbd> ${kbd(IDLE_KEY)} ${kbd(CALL_KEY)}`, 'jump to the Core · show the next idle Digling · call the next wave early'],
          [`<kbd>Space</kbd> ${kbd(SPEED_KEY)}`, 'pause · game speed 1× / 2× / 3×'],
          ['<kbd>Esc</kbd> <kbd>H</kbd> <kbd>F1</kbd>', 'menu · this guide · the Grimoire, open at whatever the pointer rests on'],
        ],
      },
    ] as { title: string; rows: [string, string][] }[],
    touchHelp: [
      ['Tap', 'acts as a click: select, build, cast, press buttons'],
      ['Drag one finger', 'acts as a mouse drag: mark earth, select an area, carry a creature'],
      ['Hold on the map', 'acts as a right-click once the ring fills: move / attack, rally point, cancel'],
      ['Two fingers', 'drag to move the view · pinch to zoom'],
      ['Hold a button', 'shows what it does · hold a spell one second longer to empower it'],
      ['Small knobs at the map', 'left: the Field Guide · right: menu, pause and interface size'],
    ],
    uiScale: 'Interface size',
    audio: 'Audio',
    display: 'Display',
    mapSeed: (seed: number): string => `Map #${seed}`,
    copyLinkShort: 'Copy link',
    newMap: 'New map',
    resume: 'Resume',
    paused: 'Paused',
    music: 'Music',
    sounds: 'Sounds',
    musicVolume: 'Music volume',
    soundVolume: 'Sound volume',
    language: 'Language',
    showGoals: 'Show goals',
    seedTitle: 'The same number always makes the same map and waves.',
    linkCopied: '✓ Link copied',
    saveGame: 'Save game…',
    gameSaved: '✓ Saved',
    saveFailed: 'Could not save',
    loadGame: 'Load game…',
    saveTitle: 'Save game',
    loadTitle: 'Load game',
    saveName: 'Name',
    save: 'Save',
    load: 'Load',
    back: 'Back',
    deleteSave: 'Delete',
    overwriteSub: 'Or overwrite',
    noSaves: 'Nothing saved yet.',
    savedGames: (n: number): string => `${n} saved ${n === 1 ? 'game' : 'games'}`,
    defaultSaveName: (wave: number, seed: number): string => (wave > 0 ? `Wave ${wave} · Map #${seed}` : `Map #${seed}`),
    savesWaveStart: (wave: number, ago: string): string => `Saves the <em>start of wave ${wave}</em>, ${ago} before now: loading it sends wave ${wave} again.`,
    savesNow: 'No wave has been sent yet, so this saves the run as it is now.',
    loadHint: 'Each save starts at the beginning of its wave.',
    loadReplaces: 'Each save starts at the beginning of its wave. Loading replaces the run you are playing.',
    restart: 'Restart this map',
    quit: 'End run',
    credits: 'Credits',
    creditsText: 'Piano: Salamander Grand Piano by Alexander Holm, licensed CC BY 3.0.',
    clickAgain: 'Click again to confirm',
    walls: 'Walls',
    wallText:
      `Drag over open floor to wall it up again, or over earth to fortify it (both cost stone). Walls go anywhere, even on the red road to force a detour; heroes can still tunnel through, just slowly. Heroes jammed in a narrow way dig its sides wider; fortified sides take them ${CONFIG.fortifiedDigMul}× as long, so the choke stays narrow. Diglings do the work; drag again to cancel. Right-click when done.`,
    wallCost: (fortify: string, fill: string): string => `Fortify ${fortify} · fill ${fill} per tile`,
    goalsDone: 'Your dungeon stands.',
    guide: {
      title: 'Field Guide',
      ask: 'Ask',
      controls: 'Controls',
      goal: (n: number, total: number): string => `Goal ${n} of ${total}`,
      showMe: 'Show me',
      readMore: 'Read more',
      askLead: 'Look anything up in the Grimoire: every hero, tower, spell and rule of the dungeon.',
      search: 'Search, or “how do I…”',
      point: 'Point at something',
      pointHint: 'Click anything on the map or the HUD to look it up · <kbd>Esc</kbd> to stop',
      openBook: 'Open the Grimoire',
      noResults: 'Nothing found.',
      keyboard: 'Keyboard',
      touch: 'Touch',
    },
    codex: {
      title: 'Grimoire',
      chapters: {
        basics: 'Basics',
        heroes: 'Heroes',
        champions: 'Champions & relics',
        modifiers: 'Wave modifiers',
        towers: 'Towers',
        traps: 'Traps',
        buildings: 'Buildings',
        creatures: 'Your creatures',
        spells: 'Spells',
        statuses: 'Statuses',
        ground: 'Ground',
        atlas: 'Counter Atlas',
        journal: 'Journal',
      },
      search: 'Search the Grimoire…',
      sealed: 'Not met yet',
      sealedText: 'You have not met this one yet. Its page fills in the first time it marches on your dungeon.',
      showSealed: 'Show pages not met yet',
      back: 'Back',
      close: 'Close',
      strongHere: 'Strong against it',
      cantHitHere: 'Cannot hit it',
      weakHere: 'Resisted by it',
      grows: 'As it grows',
      champion: 'Leads',
      atlasText: 'Which tower answers which hero, from their traits: a tower is strong against a hero when it counters one of its traits, cannot hit it when the hero flies and the tower shoots only the ground, and is resisted when a ward blunts its magic. Click a square to see why.',
      atlasLegend: { strong: 'Strong', weak: 'Resisted', cantHit: 'Cannot hit', even: 'Even' },
      atlasWhy: (tower: string, hero: string, verdict: string, traits: string): string => `${tower} against ${hero}: ${verdict}${traits ? ` · ${traits}` : ''}`,
      explain: {
        manned: 'Manned',
        empty: 'Empty',
        base: 'Damage of a shot',
        flyer: (mul: number): string => `Against flyers ×${mul}`,
        crew: (pct: number): string => `Without a creature inside, from the ${eras[CONFIG.crewNeededFromEra]} on: ${pct}%`,
        armor: (armor: number): string => `Armor ${armor}: that much less, at least 1`,
        ward: (pct: number): string => `Ward ${pct}%: magic loses that share`,
        loose: (pct: number): string => `Loose order: ${pct}% less from area attacks`,
        shots: (hp: number): string => `Shots for ${hp} HP`,
        seconds: (cooldown: number): string => `Seconds, a shot every ${cooldown}s`,
        note: 'A level-1 tower against a single hero of the base kind. The crew’s own hits, links, ranks, research, auras, statuses and the wave’s extra HP come on top or are left out.',
        noDamage: 'This tower deals no direct damage: what it does is in its page.',
      },
      journalText: 'Every tip you have read, to read again.',
      journalEmpty: 'Tips you read during a run appear here.',
      heroStats: (hp: number, damage: number, armor: number, speed: number): string => `HP ${hp} · Dmg ${damage} · Armor ${armor} · Speed ${speed}`,
    },
    menu: 'Menu',
    pause: 'Pause',
    speedTitle: 'Game speed',
    speedText: 'Runs the game up to three times as fast. Pausing keeps the speed.',
    introGoal: 'Dig deep. Hold out.',
    begin: 'Begin',
    guidedRun: 'Guided run',
    freeRun: 'Free run',
    guidedText: 'Goals take you through your first run one step at a time, each with why it matters and where to do it.',
    freeText: `No goals. The Field Guide (${kbd('KeyH')}) and the Grimoire (<kbd>F1</kbd>) are there whenever you need them.`,
    difficulty: 'Difficulty',
    difficulties: {
      easy: { name: 'Easy', text: `Heroes have ${percent(1 - DIFFICULTY.easy.heroHp)}% less HP and are slower to hit harder, your Ember Core has ${DIFFICULTY.easy.coreHp} HP instead of ${DIFFICULTY.medium.coreHp}, and you start with ${percent(DIFFICULTY.easy.resources - 1)}% more, beside a longer gold seam. For learning the game.` },
      medium: { name: 'Medium', text: 'The waves and the start as the game is balanced.' },
      hard: { name: 'Hard', text: `Heroes have ${percent(DIFFICULTY.hard.heroHp - 1)}% more HP and are quicker to hit harder, your Ember Core has ${DIFFICULTY.hard.coreHp} HP instead of ${DIFFICULTY.medium.coreHp}, and you start with ${percent(1 - DIFFICULTY.hard.resources)}% less, beside a shorter gold seam.` },
    },
    howTitle: 'How it works',
    how: [
      ['Your Ember Core', 'Heroes come out of their portal in waves and march on your Core. Each one that reaches it tears out a shard and runs back: catch it on the way, or the Core loses HP. When the Core falls, the run is over.'],
      ['The red road', 'Heroes take the red road, the shortest way to your Core. Dig out earth and the road changes with it: lead them past your towers, and make the way long.'],
      ['Diglings and resources', 'Drag over earth to mark it: Diglings dig it out and haul what they find home. Gold seams run out; powered Burrows earn gold for good and house more creatures, Farms and Quarries bring fungus and stone, and Ember Braziers carry power to buildings far from the Core.'],
      ['Towers and creatures', 'Build towers beside the road and keep them powered. Train fighters at the Core and send them into a tower: manned, it hits much harder. Every tower is strong against some heroes and cannot touch others; its tooltip tells you which.'],
      ['The waves', 'The waves never stop, and each is harder than the last. Point at the wave counter at the top right to see what comes next and what your defence lacks; call a wave early for gold. Every wave beaten scores, so hold out as long as you can.'],
    ],
    howNext: 'Next',
    howBack: 'Back',
    howSkip: 'Skip',
    howDone: 'To the dungeon',
    tips: 'Tips',
    tipsModes: { all: 'All', new: 'New things only', off: 'Off' } satisfies Record<TipsMode, string>,
    on: 'On',
    off: 'Off',
    advice: { newDefence: 'You can build this now', tip: 'Tip', showMe: 'Show me', gotIt: 'Got it' },
    continueRun: 'Continue',
    savedRun: (seed: number, wave: number, difficulty: string): string => `Map #${seed}, wave ${wave}, ${difficulty}`,
    orNewRun: 'Or start a new run',
    newRun: 'New run',
    unpowered: (n: number): string => `${n} unpowered`,
    cut: (n: number): string => `${n} cut`,
    raidersLeft: (n: number): string => `${n} left`,
    selectKind: 'Click: select only these',
    retreatWhenHurt: 'Retreat when hurt',
    holding: (names: string): string => `Holding ${names}`,
    handHint: 'right-click in your domain to drop · drag more creatures to pick them up',
    go: 'go',
    runEnded: 'Run ended',
    defeat: 'Defeat',
    abandonedText: (waves: number): string => `You left your dungeon to the heroes after ${waves} ${waves === 1 ? 'wave' : 'waves'}.`,
    lostText: (core: string, waves: number): string => `The heroes destroyed your ${core}. You survived ${waves} ${waves === 1 ? 'wave' : 'waves'}.`,
    stats: { score: 'Score', waves: 'Waves', time: 'Time', map: 'Map', difficulty: 'Difficulty' },
    report: {
      copyResult: 'Copy result',
      copied: '✓ Copied!',
      copyManually: 'Copy this text:',
      share: (seed: number, difficulty: string, score: number, wave: number, url: string): string => `Burrowlord · map #${seed} · ${difficulty} · ${score} points (wave ${wave}) · ${url}`,
      best: (score: number): string => `Best on this map: ${score}`,
      newBest: 'New best!',
      worstWave: (wave: number, hp: number): string => `worst: wave ${wave} (−${hp})`,
      coreHp: 'Core HP',
      noLoss: 'no loss',
      shards: 'Shards recovered',
      slain: 'Heroes slain',
      earned: 'Earned',
      spells: 'Spells cast',
      mostLost: (hero: string, wave: number): string => `Most Core lost to ${hero} (wave ${wave})`,
    },

    heroes: 'heroes',
    upgradeTo: (name: string): string => `Upgrade to ${name}`,
    buildX: (name: string): string => `Build ${name}`,
    trainX: (name: string): string => `Train ${name}`,
    researchX: (name: string): string => `Research ${name}`,
    specialiseInto: (name: string): string => `Specialise into ${name}`,
    master: (name: string): string => `Master as ${name}`,
    garrison: 'Garrison',
    train: 'Train',
    rallyHint: 'right-click ground or a tower: rally point · this building: clear it',
    research: 'Research',
    researchTree: {
      title: 'Research',
      open: 'Research tree',
      hint: 'Click a research to pick it, click it again or press Enter to research it. The arrow keys move through the tree.',
      slots: (busy: number, total: number): string => `Researching ${busy} / ${total}`,
      start: 'Research',
      cancel: 'Cancel',
      running: 'Researching',
      queued: 'Queued',
      done: 'Researched',
      needsArchive: 'Build a Dark Archive first',
      ruined: 'Your Archive lies in ruins: its research waits until it has mended itself, which it only does while powered',
      groups: { economy: 'Economy', creatures: 'Creatures', towers: 'Towers', earthworks: 'Traps & Shrines' } as Record<ResearchGroup, string>,
      lanes: {
        diglings: 'Diglings',
        farms: 'Farms & crafts',
        claws: 'Claws',
        hide: 'Hide',
        crews: 'Crews',
        physical: 'Physical towers',
        arcane: 'Magic towers',
        poison: 'Poison',
        fire: 'Fire',
        lightning: 'Lightning',
        acid: 'Acid',
        reaping: 'Reaping',
        earthworks: 'Earthworks',
      } as Record<ResearchLane, string>,
    },
    queue: 'Queue',
    clickToCancel: 'Click to cancel',
    move: 'Move',
    demolish: 'Demolish',
    demolishAgain: (refund: string): string => `Click again to demolish (+${refund} refund)`,
    demolishText: (refund: string, pct: number): string => `Refunds ${refund}: ${pct}% of the building cost plus anything queued. Upgrades are not refunded. Click or press Del twice to confirm.`,
    release: 'Release',
    belly: 'Swallowed',
    crewRank: (unit: string, rank: number): string => (rank ? `${unit} · rank ${rank}` : unit),
    perks: {
      hp: (pct: number): string => `+${pct}% HP`,
      repair: (pct: number): string => `repairs ${pct}%/s when no hero is near`,
      haste: (pct: number): string => `+${pct}% attack speed`,
      leap: 'chases fast heroes and thieves',
      range: (r: number): string => `+${r} range`,
      magic: 'magic main shot',
      taunt: 'draws siege engines',
      heavy: (every: number, mul: number): string => `every ${every}th shot ×${mul}`,
      mixed: (pct: number): string => `mixed crew · perks at ${pct}%`,
    },
    rearming: (s: number): string => ` · re-arming ${s}s`,
    armed: ' · armed',
    sprung: ' · sprung: a Digling must dig it out',
    underConstruction: (pct: number): string => `Building · ${pct}%`,
    jammed: 'Silenced by a Disruptor',
    ruined: (pct: number): string => `Ruin · ${pct}% repaired`,
    revives: (pct: number): string => `Rises again at ${pct}% HP while powered`,
    unmanned: (pct: number): string => `unmanned · ${pct}% damage`,
    rankProgress: (xp: number, next: number, rank: string): string => `${xp} / ${next} XP to ${rank}`,
    rankEnough: (xp: number, rank: string): string => `${xp} XP · enough for ${rank}`,
    rankMax: (xp: number): string => `${xp} XP`,
    rankBonus: (damage: number, hp: number): string => (hp ? `+${damage}% damage · +${hp}% HP` : `+${damage}% damage`),
    rankNoBonus: 'no bonus yet',
    rankCapped: 'the next era raises the cap',
    traitLocked: (rank: string): string => `Unlocks at ${rank}`,
    linesCut: (n: number): string => `${n} line${n > 1 ? 's' : ''} cut`,
    noPower: 'No power',
    exhausted: 'No ore left in reach',
    crumbling: ' · crumbling',
    target: (mode: string): string => `Target: ${mode}`,
    priority: (on: boolean): string => `Priority: ${on ? 'on' : 'off'}`,
    targetModes: {
      nearest: { name: 'Nearest', text: 'Shoots the hero closest to this tower.' },
      first: { name: 'First', text: 'Shoots heroes running for their portal with a shard or loot first, those closest to escaping before the rest, then the heroes closest to the Core.' },
      strongest: { name: 'Strongest', text: 'Shoots the hero with the most HP left.' },
      weakest: { name: 'Weakest', text: 'Shoots the hero with the least HP left, to finish it off.' },
      champion: { name: 'Champion', text: 'Shoots champions first, then the hero with the most HP left.' },
      flyers: { name: 'Flyers', text: 'Shoots flying heroes first, then the hero closest to this tower.' },
    },
    targetHint: `Click or press ${kbd(TARGET_KEY)} to switch. Ties go to the nearest hero.`,
    socketRelic: 'Socket relic',
    relicsTitle: 'Relics',
    commandAuto: 'Auto',
    commandManual: 'By hand',
    commandAim: 'Then click a spot in the tower’s range; right-click or Esc cancels.',
    commandCharge: (seconds: number): string => `Charges over ${seconds}s while heroes are in reach. Using it is up to you: towers are just as strong without it.`,
    commandAutoText: (heroes: number): string =>
      `On auto, the tower uses its command itself once ${heroes} heroes or a champion are in reach; the Abyssal Eye counts every hero it can hit, and the Bog Maw also waits until its belly is full. By hand, you pick the moment, and the spot for an aimed one. Click to switch.`,
    streakTitle: 'Perfect streak',
    streakText: (gold: number, max: number, share: number): string =>
      `Waves cleared in a row without a Core shard getting away. Each pays ${gold} gold for every wave of the streak, up to ${max}, and calling a wave early pays ${share}% more for each.`,
    relicsText: 'Champions drop a relic when they fall. Diglings carry it home once no hero is near; then select a tower and socket it for a lasting boost. One per tower.',
    socketHint: 'Click to socket it into this tower for good.',
    relicKept: 'Socketed for good: it stays through moves, upgrades and ruin. Demolishing the tower returns it.',
    championRelic: 'Drops a relic when slain.',

    chips: {
      eraTitle: (level: string, max: string, era: string): string => `Level ${level} of ${max} · ${era}`,
      eraText: 'Growing the Core unlocks new buildings, towers and creatures.',
      levelTitle: (level: number, max: number): string => `Level ${level} of ${max}`,
      fullyUpgraded: 'Fully upgraded.',
      specialiseToFinish: 'Specialise it into one of two kinds to finish it.',
      masterToFinish: 'Master its specialisation to finish it.',
      upgradeForStrength: 'Upgrade it to make it stronger.',
      damageTitle: 'Damage',
      damageText: `Per shot, with upgrades and crew included. A damaged tower hits softer, down to ${percent(CONFIG.woundedDamageMin)}% with no HP left; powered towers mend themselves slowly. Every tower deals +${percent(CONFIG.comboBonus)}% to heroes that another tower or trap has slowed, rooted, stunned, soaked, grounded, blinded, Marked or frightened.`,
      rangeTitle: 'Range',
      rangeText: (r: number): string => `Shoots heroes within ${r} tiles.`,
      priorityTitle: 'Priority',
      priorityText: 'While on, Diglings fetch what grew here ahead of building, repairs and digging. Click to switch.',
      stockTitle: 'Stock',
      stockText: (perMinute: number, cap: number, resource: string): string => `Grows ${perMinute} ${resource} a minute while powered, up to ${cap}. A Digling fetches it once there is a full pack.`,
      housingTitle: 'Housing',
      housingText: 'Room for this many creatures.',
      healingTitle: 'Healing',
      healingText: (r: number): string => `Creatures within ${r} tiles slowly heal.`,
      powerTitle: 'Power',
      powerText: (supply: number, link: number | undefined, lines: number, cut: number): string =>
        `Powers buildings within ${supply} tiles${link ? ` and links to braziers within ${link}` : ''}. ${lines} power lines${cut ? `, <span class="warn">${cut} cut</span>; Diglings repair them` : ''}.`,
      domainTitle: 'Domain',
      domainText: (r: number, lines: number, cut: number): string =>
        `Within ${r} tiles you can build, buildings get power and creatures and Diglings slowly heal.${lines ? ` ${lines} power lines${cut ? `, <span class="warn">${cut} cut</span>; Diglings repair them` : ''}.` : ''}`,
      unpoweredTitle: 'No power',
      unpoweredText: (built: boolean, core: string): string => `Out of reach of the ${core} and every Ember Brazier.${built ? ' It does nothing and slowly crumbles.' : ''}`,
      seatTitle: 'Empty seat',
      seatText: (pct: number): string =>
        `Select creatures and right-click this tower to man it, or select the Core and right-click this tower to send its recruits here. From the ${eras[CONFIG.crewNeededFromEra]} on, unmanned towers deal ${pct}% damage.`,
      rankTitle: (rank: string, n: number, max: number): string => `${rank} · rank ${n} of ${max}`,
      rankNextEra: 'next era',
      rankText: (damage: number, hp: number, hpRanks: string[], champion: number): string =>
        `The tower learns its stretch of road. It gains XP for the damage it deals (a hero's whole HP is 1 XP), for every second its statuses hold a hero, and ${champion} XP for every champion it helped slay. Each rank adds +${damage}% damage; ${hpRanks.join(' and ')} also add +${hp}% max HP. A tower ranks at most one above the Core's era. Moving it halves its XP; a ruin keeps it all.`,
      crewTitle: 'Crew perks',
      crewText: (pct: number, ranks: number[]): string =>
        `Each creature inside lends the tower its own perk, and creatures of the same kind add up. A crew of mixed kinds lends each perk at ${pct}%. Creatures share in the tower's kills and rise a rank at ${ranks.join(', ')} kills; each rank strengthens their perk.`,
    },

    traits: {
      magic: 'magic (ignores armor)',
      air: 'hits flyers',
      ground: 'ground only',
      splash: (r: number): string => `splash ${r}`,
      chain: (n: number): string => `chains to ${n} more`,
      multi: (n: number): string => `${n} targets`,
      slow: (s: number): string => `slows ${s}s`,
      root: (s: number): string => `roots ${s}s`,
      stun: (s: number): string => `stuns ${s}s`,
      quake: (s: number): string => `quakes ${s}s, undoes digging`,
      wet: (s: number): string => `wets ${s}s`,
      minRange: (r: number): string => `not within ${r}`,
      aura: 'affects everyone in range',
      cone: (degrees: number): string => `${degrees}° cone`,
      silence: 'stops healing',
      poison: (n: number): string => `poisons ×${n}`,
      grounds: (s: number): string => `grounds flyers ${s}s`,
      blind: (s: number): string => `blinds ${s}s`,
      flyerMul: (m: number): string => `${m}× vs flyers`,
      preferFlyers: 'leaps to flyers first',
      mark: (s: number): string => `marks ${s}s`,
      fear: (s: number): string => `fears ${s}s`,
      global: 'whole map',
      reap: 'reaps',
      acid: (n: number): string => `acid ×${n}`,
      siegeStun: (s: number): string => `stuns siege ${s}s`,
      pierce: 'hits every hero on its line',
      swallow: (n: number): string => (n > 1 ? `swallows ${n} heroes` : 'swallows a hero'),
      digest: (pct: number): string => `digests ${pct}%/s`,
      spit: (s: number, tiles: number): string => `spits ${tiles} tiles after ${s}s`,
    },

    heroTraits: {
      armored: 'Armored',
      warded: 'Warded',
      flying: 'Flying',
      healer: 'Healer',
      siege: 'Siege',
      fast: 'Fast',
      thief: 'Thief',
      tunneller: 'Tunneler',
      ethereal: 'Ethereal',
      spellproof: 'Spellproof',
      skirmisher: 'Loose order',
      jammer: 'Silences towers',
      regenerating: 'Regenerates',
      burrowing: 'Burrows',
      groups: 'Groups',
    },
    immunities: { poison: 'poison', stun: 'stun', root: 'root', fire: 'fire', ground: 'ground effects while flying', fear: 'fear' } as Partial<Record<Immunity, string>>,
    elements: { fire: 'fire', poison: 'poison', lightning: 'lightning' },
    immuneTo: (what: string): string => `Immune to ${what}`,
    weakTo: (element: string, mul: number): string => `takes ${mul}× ${element} damage`,
    counters: {
      strong: 'Strong vs',
      weak: 'Weak vs',
      cantHit: "Can't hit",
    },
    waveWarnings: {
      unhurt: (heroes: string): string => `Nothing you have can hurt these heroes: ${heroes}. Build a tower beside their road and man it, or train fighters.`,
      flyersUnguarded: 'Flyers are coming and no anti-air tower covers their road.',
      stealthUnrevealed: 'The Shadow Queen is coming: your towers cannot see her or the heroes around her unless a Watch Post or a revealing tower stands near their road, or an Unveil is slotted.',
      slowsWasted: 'This wave is Unslowable: your slowing towers and Tar Pits will do nothing.',
    },

    requiresEra: (era: string): string => `Requires the ${era}`,
    unlocksWithWave: (wave: number): string => `Unlocks once wave ${wave} marches`,
    spellsUnlocked: 'spells (key 1)',
    requiresResearch: (tech: string): string => `Requires ${tech} research`,
    requiresTech: (tech: string): string => `Requires ${tech}`,
    requiresLine,
    requiresUpgrade: (upgrade: string): string => `Requires the ${upgrade} upgrade`,
    upgradeFirst: 'Upgrade it first',

    wave: (n: number | string): string => `Wave ${n}`,
    tougher: (pct: number): string => `Heroes have ${pct > 0 ? '+' : '−'}${Math.abs(pct)}% HP.`,
    callTitle: 'Call the wave now',
    callText: (gold: number, perSecond: number): string =>
      `Send the next wave at once, on top of any heroes still marching, and get ${gold} gold for every hero of the latest wave still alive on the map. Before the first wave and in the break between waves, get ${perSecond} gold for every second you skip instead. A perfect streak raises it.`,
    whenCleared: 'when cleared',
    nextWave: (n: number): string => `Next · wave ${n}`,
    nextIn: (time: string): string => `in ${time}`,
    nextAfterCleared: (pause: number, max: string): string => `Comes ${pause} s after this wave is cleared, at the latest in ${max}.`,
    scoreTitle: 'Score',
    scoreText: (core: string): string => `100 for every wave beaten, plus what is left of your ${core}. Same map seed, same waves: compare with friends.`,
    coreText:
      'Every hero that reaches the Core tears out a shard and runs back to its portal. If it gets through, the Core loses that much for good. Kill it and it drops the shard, which drifts slowly home; other heroes can snatch it up on the way. At zero the dungeon falls.',
    shardsAtLarge: (n: number, amount: number): string => `${n} shard${n > 1 ? 's' : ''} at large: the Core loses ${amount} if they reach the portal.`,
    idleTitle: 'Idle Diglings',
    idleText: 'They have had nothing to do for a while. Click to jump to them one by one; mark earth for digging or place buildings to keep them busy.',
    popTitle: 'Population',
    popText: 'Every creature takes room; Diglings do not. Build or upgrade Burrows to house more.',
    powerTitle: 'Power',
    powerText: (core: string): string =>
      `The ${core} powers everything near it; its reach grows as the Core grows. Ember Braziers carry it further and link to every brazier in reach, so extra links make the grid harder to cut. Heroes hack at power lines; Diglings repair them. Unpowered buildings stop working and slowly crumble.`,
    basicResource: 'Basic resource: never runs out.',
    rareResource: (era: string): string => `Rare resource: needed from the ${era} on.`,
    burrowIncome: (powered: number, perMinute: number, unpowered: number): string =>
      `Burrows: <b>${powered}</b> powered → <b>+${perMinute}</b> gold/min${unpowered > 0 ? ` (${unpowered} unpowered earn nothing)` : ''}.`,
    perMinute: (amount: string): string => `${amount}/min`,
    manaTitle: 'Mana',
    manaText: (regen: number, core: string): string => `The ${core} makes ${regen} mana per second, more as the Core grows. Spend it on the spells in your slots (keys 1 to 4).`,
    fullyEmpowered: 'Fully empowered.',
    empower: (level: number, cost: string, text: string): string => `Right-click: empower to level ${level} for ${cost}: ${text}`,
    level: (n: number): string => `level ${n}`,
    spellCost: (mana: number, cooldown: number): string => `${mana} mana · ${cooldown}s cooldown`,
    spellCostWaves: (mana: number, waves: number): string => `${mana} mana · cooldown: ${waves} wave starts`,
    readyAtWave: (wave: number): string => `ready at wave ${wave}`,
    waveShort: (wave: number): string => `W${wave}`,
    manaCost: (mana: number): string => `${mana} mana`,
    spellSlot: (key: string): string => `Spell slot <kbd>${key}</kbd>`,
    nextPage: 'Next page',
    homeKey: 'Home',
    spellLocked: 'locked while cooling down',
    pickEmpower: (cost: string): string => `Right-click: empower for ${cost}`,
    emptySlot: 'Empty spell slot',
    emptySlotText: 'Click to put one of your spells in it.',
    swapSpell: 'Click: ready it and choose another spell for this slot.',
    powerReach: (supply: number, link: number): string => `powers within ${supply}, links within ${link}`,
    damageRange: (damage: number, range: number): string => `Damage ${damage} · Range ${range}`,
    specialisesInto: (names: string[]): string => `Specialises into ${names.join(' or ')}`,
    unitStats: (hp: number, damage: number, armor: number, ranged: boolean, pop: number): string =>
      `HP ${hp} · Dmg ${damage} · Armor ${armor}${ranged ? ' · ranged' : ''} · Pop ${pop}`,
    workerStats: (hp: number, pop: number): string => `HP ${hp} · Pop ${pop}`,
    gains: {
      damage: (pct: number): string => `+${pct}% damage`,
      range: (r: number): string => `+${r} range`,
      trains: (units: string[]): string => `trains ${units.map((u) => u + 's').join(' and ')}`,
      housing: (n: number): string => `+${n} housing`,
      healReach: (r: number): string => `+${r} healing reach`,
      healing: (pct: number): string => `+${pct}% healing`,
      harvest: (pct: number): string => `+${pct}% growth and stock`,
      gold: (pct: number): string => `+${pct}% gold`,
      hp: (pct: number): string => `+${pct}% HP`,
      slowTime: (s: number): string => `slows ${s}s`,
      rootTime: (s: number): string => `holds ${s}s`,
    },
    keepsWorking: 'It keeps working while it upgrades.',
    moveText: (pct: number): string => `Pick a new spot in your domain. Costs ${pct}% of its base cost in basic resources, paid now, and Diglings must rebuild it there; until then it does not work.`,
    champion: 'CHAMPION',
    bounty: 'Bounty:',
    souls: (n: number): string => `${n} souls`,
    callNow: 'Call now',
    placeHint: (moving: boolean, name: string): string => `Click to ${moving ? 'move the' : 'place the'} <b>${name}</b> · right-click to cancel`,
    championTag: 'champion',
    heroTag: 'hero',
    raiding: 'raiding',
    underground: 'underground',
    guarding: 'guarding',
    crowded: 'crowded',
    carrying: (cargo: string): string => `carrying ${cargo}`,
    retreatsWhenHurt: 'retreats when hurt',
    buildingProgress: (pct: number): string => `under construction (${pct}%)`,
    ruinProgress: (pct: number): string => `ruin (${pct}% repaired)`,
    hpShort: (hp: number, max: number): string => `HP ${hp}/${max}`,
    marked: ' · marked for digging',
    chokePoint: ' · choke point: the red road narrows and heroes jam here',
  },
};

export type Strings = typeof en;
