import { describe, expect, it } from 'vitest';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { applyStatus, hasStatus, statusStrength } from '../src/sim/status';
import type { Building, TechId, Unit, UnitKind } from '../src/sim/types';
import { addArchive, makeGame, RICH } from './helpers';

const MAP = [
  '####################',
  '#Hccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '####################',
];

/** The same cave with a lava pool at tiles 14–17 × 8–11. */
const LAVA_MAP = MAP.map((row, k) => (k === 4 || k === 5 ? `${row.slice(0, 7)}ll${row.slice(9)}` : row));

function game(eras: TechId[] = ['era2', 'era3', 'era4'], map = MAP): Game {
  const g = makeGame(map, { resources: RICH, heroAI: false });
  for (const tech of eras) g.techs.add(tech);
  return g;
}

/** A Flue at tiles 12–13 × 8–9, centred on 12.5/8.5, that breathes at the hero with the most HP. */
function flue(g: Game, { rank = 0, level = 1, branch = -1 } = {}): Building {
  const b = g.addBuilding('flue', 12, 8, true);
  b.xp = rank === 0 ? 0 : CONFIG.towerRankXp[rank - 1];
  b.level = level;
  b.branch = branch;
  b.target = 'strongest';
  return b;
}

/** A hero held at x/y with HP to spare; `hp` decides which one the Flue turns to. */
function hero(g: Game, x: number, y: number, kind: UnitKind = 'squire', hp = 1e5): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(Math.round(x), Math.round(y)));
  u.x = x;
  u.y = y;
  u.hp = u.maxHp = hp;
  applyStatus(u, 'root', 1000);
  return u;
}

function breathe(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

const hurt = (u: Unit) => u.hp < u.maxHp;

/** A spot `tiles` from the Flue's centre, `degrees` off due east, its aim at the target placed by `east`. */
function off(degrees: number, tiles: number): [number, number] {
  const a = (degrees * Math.PI) / 180;
  return [12.5 + Math.cos(a) * tiles, 8.5 + Math.sin(a) * tiles];
}

const east = (g: Game) => hero(g, 16.5, 8.5, 'squire', 2e5);

describe('Wyrm Flue', () => {
  it('turns to its target and hits every hero inside its cone, none outside its angle or range, and no flyers', () => {
    const g = game();
    const b = flue(g);
    const { range } = BUILDINGS.flue.attack!;
    const cone = BUILDINGS.flue.attack!.cone!;
    const target = east(g);
    const inside = hero(g, ...off(cone / 2 - 5, 3.5));
    const wide = hero(g, ...off(cone / 2 + 10, 3.5));
    const far = hero(g, ...off(0, range + 2));
    const gryphon = hero(g, ...off(0, 3), 'gryphon');
    breathe(g, b);
    expect(b.aim).toBeCloseTo(Math.atan2(target.x - 12.5, target.y - 8.5));
    expect(hurt(target)).toBe(true);
    expect(hurt(inside), 'inside the cone').toBe(true);
    expect(hurt(wide), 'outside its angle').toBe(false);
    expect(hurt(far), 'out of range').toBe(false);
    expect(hurt(gryphon), 'flyers').toBe(false);
  });

  it('sets every hero in the cone on fire', () => {
    const g = game();
    const target = east(g);
    const inside = hero(g, ...off(20, 3));
    const wide = hero(g, ...off(60, 3));
    breathe(g, flue(g));
    expect(hasStatus(target, 'fire')).toBe(true);
    expect(hasStatus(inside, 'fire')).toBe(true);
    expect(hasStatus(wide, 'fire')).toBe(false);
  });

  it('burns tarred heroes with the tar multiplier, which burns the tar away', () => {
    const g = game();
    const tarred = east(g);
    const plain = hero(g, ...off(20, 3));
    applyStatus(tarred, 'tarred', CONFIG.tarredTime);
    breathe(g, flue(g));
    expect(statusStrength(tarred, 'fire')).toBe(CONFIG.tarredFireMul);
    expect(statusStrength(plain, 'fire')).toBe(1);
    expect(hasStatus(tarred, 'tarred')).toBe(false);
  });

  it('keeps the tar on tarred heroes it ignites once Hardened, for twice as long', () => {
    const g = game();
    const tarred = east(g);
    const plain = hero(g, ...off(20, 3));
    applyStatus(tarred, 'tarred', 1);
    const b = flue(g, { rank: CONFIG.traitRank });
    breathe(g, b);
    expect(tarred.statuses.tarred!.time).toBe(BUILDINGS.flue.trait!.tar! * CONFIG.tarredTime);
    expect(statusStrength(tarred, 'fire')).toBe(CONFIG.tarredFireMul);
    expect(hasStatus(plain, 'tarred'), 'it does not tar anyone itself').toBe(false);
    breathe(g, b);
    expect(statusStrength(tarred, 'fire'), 'every breath burns hotter').toBe(CONFIG.tarredFireMul);
  });

  it('Rot Breath poisons instead of burning, fire-immune heroes too, and its mastery adds a stack', () => {
    const g = game();
    const target = east(g);
    const salamander = hero(g, ...off(20, 3), 'salamander');
    const b = flue(g, { level: 3, branch: 1 });
    breathe(g, b);
    for (const u of [target, salamander]) {
      expect(u.statuses.poison?.stacks).toBe(BUILDINGS.flue.branches![1].attack.poison);
      expect(hasStatus(u, 'fire')).toBe(false);
    }
    b.level = 4;
    breathe(g, b);
    expect(target.statuses.poison!.stacks).toBe(BUILDINGS.flue.branches![1].attack.poison! + BUILDINGS.flue.branches![1].mastery!.attack!.poison!);
  });

  it('Inferno Breath leaves the tiles in its cone burning, and longer once mastered', () => {
    const g = game();
    east(g);
    const b = flue(g, { level: 3, branch: 0 });
    const ahead = g.grid.idx(16, 8);
    const behind = g.grid.idx(9, 8);
    breathe(g, b);
    expect(g.towerAttack(b)!.cone).toBe(BUILDINGS.flue.branches![0].attack.cone);
    expect(g.burningGround.get(ahead)).toBe(BUILDINGS.flue.branches![0].attack.burningGround);
    expect(g.burningGround.has(behind)).toBe(false);
    b.level = 4;
    breathe(g, b);
    expect(g.burningGround.get(ahead)).toBe(BUILDINGS.flue.branches![0].mastery!.attack!.burningGround);
  });

  it('opens the fire research line from Era 2, and Rot Breath the poison line instead', () => {
    const g = game(['era2']);
    addArchive(g, 30, 2, 1);
    expect(g.canResearch('pitch')).toBe(false);
    const b = flue(g);
    expect(g.canResearch('pitch')).toBe(true);
    expect(g.canResearch('venomBolts')).toBe(false);
    b.level = 3;
    b.branch = 1;
    expect(g.canResearch('pitch')).toBe(false);
    expect(g.canResearch('venomBolts')).toBe(true);
  });

  it('widens its cone to 120° once Ancient, Inferno Breath included', () => {
    const g = game();
    const b = flue(g, { rank: CONFIG.awakeningRank - 1 });
    east(g);
    const flank = hero(g, ...off(50, 3));
    breathe(g, b);
    expect(g.towerAttack(b)!.cone).toBe(BUILDINGS.flue.attack!.cone);
    expect(hurt(flank)).toBe(false);
    b.xp = CONFIG.towerRankXp[CONFIG.awakeningRank - 1];
    breathe(g, b);
    expect(g.towerAttack(b)!.cone).toBe(BUILDINGS.flue.awakening!.cone);
    expect(hurt(flank)).toBe(true);
    b.level = 3;
    b.branch = 0;
    expect(g.towerAttack(b)!.cone).toBe(BUILDINGS.flue.awakening!.cone);
  });

  it('must stand next to lava', () => {
    const g = game(['era2'], LAVA_MAP);
    expect(g.placementProblem('flue', 12, 8)).toBeNull();
    expect(g.placementProblem('flue', 6, 14)).toMatch(/next to lava/);
  });
});
