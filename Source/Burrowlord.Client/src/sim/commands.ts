import { t } from '../i18n';
import { frighten, washBack } from './ai';
import { COMMAND, TOWER_COMMANDS } from './config';
import type { Game } from './game';
import { applyStatus } from './status';
import type { Building, CommandId, Unit } from './types';

type Point = { x: number; y: number };

export function commandOf(b: Building): CommandId | undefined {
  return b.faction === 'keeper' ? TOWER_COMMANDS[b.kind] : undefined;
}

/** The radius an aimed command hits around its spot, or 0 for one that needs no aim. */
export function commandAim(id: CommandId): number {
  return (COMMAND[id] as { aim?: number }).aim ?? 0;
}

/** Whether the tower can use its command at all right now: the era has come, it stands, is powered and is not silenced. */
function usable(g: Game, b: Building): boolean {
  return !!commandOf(b) && g.era() >= COMMAND.fromEra && b.built && !b.dead && !b.ruined && g.isPowered(b) && !g.jammed(b);
}

export function commandReady(g: Game, b: Building): boolean {
  return usable(g, b) && (b.commandCharge ?? 0) >= COMMAND.charge;
}

/** Heroes the tower could hit now: in range and in sight. */
export function heroesInReach(g: Game, b: Building, reach = g.towerRange(b)): Unit[] {
  const from = g.center(b);
  return g.units.filter((u) => !u.dead && u.faction === 'hero' && g.canHit(b, u) && g.distanceTo(u, b) <= reach && g.canSee(from, u));
}

/** The heroes a command reaches: Doom and a tower that fires anywhere count every hero they can hit, the rest those in reach. */
function commandTargets(g: Game, b: Building): Unit[] {
  return commandOf(b) === 'doom' || g.towerAttack(b)?.global ? g.heroes().filter((h) => g.canHit(b, h)) : heroesInReach(g, b);
}

/** Whether any hero is in reach, cheaper than listing them: it stops at the first and checks sight last. */
function anyInReach(g: Game, b: Building): boolean {
  if (commandOf(b) === 'doom' || g.towerAttack(b)?.global) return g.heroes().some((h) => g.canHit(b, h));
  const from = g.center(b);
  const reach = g.towerRange(b);
  return g.units.some((u) => !u.dead && u.faction === 'hero' && g.distanceTo(u, b) <= reach && g.canHit(b, u) && g.canSee(from, u));
}

/**
 * Gathers charge while heroes are in reach, and lets a tower left on auto use its command at a good moment: `COMMAND.autoHeroes` heroes or a champion in reach,
 * and for the Bog Maw also a full belly, so that on auto it never spits out a hero it could have digested in peace.
 */
export function updateCommand(g: Game, b: Building, dt: number): void {
  if (!usable(g, b)) return;
  const ready = (b.commandCharge ?? 0) >= COMMAND.charge;
  if (!ready) {
    if (anyInReach(g, b)) b.commandCharge = Math.min(COMMAND.charge, (b.commandCharge ?? 0) + dt);
    return;
  }
  if (b.commandManual || !anyInReach(g, b)) return;
  const id = commandOf(b)!;
  if (id === 'spew' && (b.belly?.length ?? 0) < (g.towerAttack(b)?.swallow ?? 1)) return;
  const heroes = commandTargets(g, b);
  if (heroes.length >= COMMAND.autoHeroes || heroes.some((u) => u.champion)) useCommand(g, b, commandAim(id) ? bestSpot(heroes, commandAim(id)) : undefined);
}

/** The hero with the most others within `radius` of it. */
function bestSpot(heroes: Unit[], radius: number): Point {
  const crowd = (u: Unit) => heroes.filter((o) => Math.hypot(o.x - u.x, o.y - u.y) <= radius).length;
  const best = heroes.reduce((p, q) => (crowd(q) > crowd(p) ? q : p));
  return { x: best.x, y: best.y };
}

/** Commands that do nothing without a hero to hit, so they are refused rather than wasting the charge. */
const TARGETED: CommandId[] = ['bind', 'flash', 'terror', 'tremor', 'doom', 'barrage', 'flood'];

function hitsAnyone(g: Game, b: Building, id: CommandId, at?: { x: number; y: number }): boolean {
  if (id === 'tremor') return heroesInReach(g, b, g.towerRange(b) * COMMAND.tremor.reach).length > 0;
  if (at && commandAim(id)) return g.units.some((u) => !u.dead && u.faction === 'hero' && g.canHit(b, u) && Math.hypot(u.x - at.x, u.y - at.y) <= commandAim(id));
  return commandTargets(g, b).length > 0;
}

/** Why the command cannot be used now, at `at` for an aimed one, or null. */
export function commandProblem(g: Game, b: Building, at?: Point): string | null {
  const id = commandOf(b);
  const tx = t().problems;
  if (!id) return tx.noCommand;
  if (g.era() < COMMAND.fromEra) return tx.requiresEra(t().eras[COMMAND.fromEra]);
  if (!usable(g, b)) return tx.commandIdle;
  if ((b.commandCharge ?? 0) < COMMAND.charge) return tx.commandCharging(Math.floor((100 * (b.commandCharge ?? 0)) / COMMAND.charge));
  if (id === 'spew' && !b.belly?.length) return tx.commandNothingToSpew;
  if (commandAim(id) && (!at || g.distanceTo(at, b) > g.towerRange(b))) return tx.commandOutOfRange;
  if (TARGETED.includes(id) && !hitsAnyone(g, b, id, at)) return tx.commandNoTarget;
  return null;
}

/** Uses the tower's command, aimed at `at` if it needs aiming; false if it cannot be used now. */
export function useCommand(g: Game, b: Building, at?: Point): boolean {
  if (commandProblem(g, b, at)) return false;
  const id = commandOf(b)!;
  b.commandCharge = 0;
  const from = g.center(b);
  const spot = at ?? from;
  const reach = heroesInReach(g, b);
  const strongest = (heroes: Unit[]) => heroes.reduce<Unit | undefined>((p, q) => (!p || q.hp > p.hp ? q : p), undefined);
  const near = (radius: number) => g.units.filter((u) => !u.dead && u.faction === 'hero' && g.canHit(b, u) && Math.hypot(u.x - spot.x, u.y - spot.y) <= radius);
  const hold = (u: Unit, kind: 'root' | 'blind' | 'mark' | 'wet', seconds: number) => {
    applyStatus(u, kind, seconds);
    g.claim(u, kind, b.id);
  };
  switch (id) {
    case 'volley':
    case 'breath':
      b.quickened = COMMAND[id].seconds;
      break;
    case 'overcharge':
      b.overcharge = COMMAND.overcharge.shots;
      break;
    case 'bind': {
      const u = strongest(reach);
      if (u) hold(u, 'root', g.rootTime(COMMAND.bind.root));
      break;
    }
    case 'doom': {
      const u = strongest(g.heroes().filter((h) => g.canHit(b, h)));
      if (u) hold(u, 'mark', COMMAND.doom.mark);
      break;
    }
    case 'flash':
      for (const u of reach) hold(u, 'blind', COMMAND.flash.blind);
      break;
    case 'terror':
      for (const u of reach) {
        frighten(g, u, COMMAND.terror.fear);
        g.claim(u, 'fear', b.id);
      }
      break;
    case 'tremor':
      for (const u of heroesInReach(g, b, g.towerRange(b) * COMMAND.tremor.reach)) {
        g.land(u, g.towerDamage(b, true), g.towerDamage(b, true, u), false, 1, undefined, b);
        g.surface(u);
      }
      break;
    case 'barrage':
      for (const u of near(COMMAND.barrage.aim)) {
        const shells = COMMAND.barrage.shells;
        g.land(u, g.towerDamage(b, false) * shells, g.towerDamage(b, false, u) * shells, !!g.towerAttack(b)?.magic, 1, undefined, b, g.comboed(u, b));
      }
      break;
    case 'flood':
      for (const u of near(COMMAND.flood.aim)) {
        hold(u, 'wet', COMMAND.flood.wet);
        applyStatus(u, 'slow', COMMAND.flood.slow, 1 - COMMAND.flood.slowMul);
        g.claim(u, 'slow', b.id);
      }
      break;
    case 'eruption':
      g.scorch(spot, COMMAND.eruption.aim, COMMAND.eruption.seconds, b);
      break;
    case 'spew':
      for (const u of [...b.belly!]) {
        g.disgorge(b, u);
        washBack(g, u, COMMAND.spew.tiles);
      }
      break;
  }
  g.effect({ type: 'command', command: id, building: b.id, x: from.x, y: from.y, at: spot, radius: commandAim(id) });
  return true;
}
