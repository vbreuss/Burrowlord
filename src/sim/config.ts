import { Room, type Faction, type Unit, type UnitKind } from './types';

export interface UnitStats {
  name: string;
  faction: Faction;
  hp: number;
  damage: number;
  speed: number;
  cooldown: number;
  wage: number;
}

export const UNIT_STATS: Record<UnitKind, UnitStats> = {
  digling: { name: 'Digling', faction: 'keeper', hp: 60, damage: 0, speed: 2.6, cooldown: 1, wage: 0 },
  gnasher: { name: 'Gnasher', faction: 'keeper', hp: 220, damage: 22, speed: 1.8, cooldown: 1.1, wage: 60 },
  shade: { name: 'Shade', faction: 'keeper', hp: 140, damage: 16, speed: 2.8, cooldown: 0.7, wage: 90 },
  squire: { name: 'Squire', faction: 'hero', hp: 160, damage: 14, speed: 1.6, cooldown: 1, wage: 0 },
  paladin: { name: 'Paladin', faction: 'hero', hp: 360, damage: 28, speed: 1.4, cooldown: 1.3, wage: 0 },
};

export function unitName(u: Unit): string {
  return UNIT_STATS[u.kind].name;
}

export const ROOM_COST: Record<Room, number> = {
  [Room.None]: 0,
  [Room.Treasury]: 50,
  [Room.Lair]: 75,
  [Room.Hatchery]: 100,
  [Room.Training]: 150,
};

export const ROOM_NAME: Record<Room, string> = {
  [Room.None]: '',
  [Room.Treasury]: 'Treasury',
  [Room.Lair]: 'Lair',
  [Room.Hatchery]: 'Hatchery',
  [Room.Training]: 'Training Room',
};

export interface WaveDef {
  at: number;
  squire: number;
  paladin: number;
}

export const CONFIG = {
  startGold: 2500,
  startDiglings: 4,
  heartHp: 2500,
  heartStorage: 3000,
  visionRadius: 2,
  treasuryTileStorage: 1000,

  rockDigWork: 3,
  goldDigWork: 4,
  claimWork: 1.5,
  goldPerTile: 300,

  diglingBaseCost: 100,
  diglingCostStep: 50,
  maxDiglings: 16,
  sellRefund: 0.5,

  firstSpawnDelay: 10,
  portalSpawnInterval: 30,
  maxCreatures: 20,
  shadeChance: 0.4,

  paydayInterval: 120,
  unpaidPenalty: 30,

  startHappiness: 80,
  happinessGain: 1,
  noBedPenalty: 2,
  starvingPenalty: 3,
  hungerRate: 1,
  hungerThreshold: 70,
  eatTime: 3,
  energyRate: 0.8,
  sleepThreshold: 25,
  sleepRestore: 12,
  sleepHealRate: 0.04,
  retreatThreshold: 0.3,
  guardRadius: 4,
  bannerCost: 100,
  bannerUpkeep: 4,
  bannerGatherRadius: 2,

  trainXpRate: 10,
  xpPerLevel: 100,
  levelBonus: 0.15,
  maxLevel: 10,

  aggroRange: 7,
  heroAggroRange: 5,
  attackRange: 1.3,
  heroDigWork: 4,

  slapDuration: 8,
  slapSpeedMul: 1.6,
  slapDamageFrac: 0.05,
  slapHappinessLoss: 5,
  handCapacity: 8,

  idleSearchInterval: 0.5,
  repathInterval: 0.5,

  waves: [
    { at: 300, squire: 2, paladin: 0 },
    { at: 480, squire: 3, paladin: 1 },
    { at: 660, squire: 4, paladin: 2 },
    { at: 840, squire: 5, paladin: 3 },
    { at: 1020, squire: 6, paladin: 4 },
  ] as WaveDef[],
};
