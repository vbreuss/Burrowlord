export enum Tile {
  Bedrock,
  Rock,
  Gold,
  Floor,
  Claimed,
  Heart,
  Portal,
  HeroGate,
}

export enum Room {
  None,
  Treasury,
  Lair,
  Hatchery,
  Training,
}

export type UnitKind = 'digling' | 'gnasher' | 'shade' | 'squire' | 'paladin';
export type Faction = 'keeper' | 'hero';
export type Activity =
  | 'idle'
  | 'wander'
  | 'eat'
  | 'sleep'
  | 'train'
  | 'fight'
  | 'leave'
  | 'dig'
  | 'claim'
  | 'deliver'
  | 'guard'
  | 'retreat'
  | 'rally';

export type Stance = 'aggressive' | 'guard';

export interface Unit {
  id: number;
  kind: UnitKind;
  faction: Faction;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  damage: number;
  cooldown: number;
  /** Tile indices to walk through; the first entry is the tile the unit is heading to next. */
  path: number[];
  activity: Activity;
  /** Tile the current activity is about (dig/claim target, tile a hero is tunnelling into), or -1. */
  target: number;
  timer: number;
  thinkTimer: number;
  carrying: number;
  hunger: number;
  energy: number;
  happiness: number;
  bed: number;
  xp: number;
  level: number;
  slapTimer: number;
  digProgress: number;
  stance: Stance;
  /** Tile a guarding creature holds, or -1. */
  anchor: number;
  /** Whether the creature runs to its bed to heal when badly hurt. */
  retreat: boolean;
  /** Id of the enemy the player ordered this unit to attack, or -1. */
  attackTarget: number;
  dead: boolean;
}
