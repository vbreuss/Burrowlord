import { describe, expect, it } from 'vitest';
import { makeGame, RICH, run } from './helpers';
import { updateTower } from '../src/sim/ai';
import { BUILDINGS, CONFIG, STATUSES, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { restoreGame, serializeGame } from '../src/sim/save';
import { applyStatus, hasStatus } from '../src/sim/status';
import type { Building, BuildingKind, TechId, Unit, UnitKind } from '../src/sim/types';
import { WaveDirector } from '../src/sim/waves';

/** The Core in the top-left corner, the portal far to the east of it, open floor all around. */
const MAP = [
  '########################################',
  '#HccccccccccccccccccccccccccccccGcccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '########################################',
];

const ERAS: TechId[] = ['era2', 'era3', 'era4'];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const tech of ERAS) g.techs.add(tech);
  return g;
}

function tower(g: Game, kind: BuildingKind, rank: number, x = 12, y = 6): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.xp = rank === 0 ? 0 : CONFIG.towerRankXp[rank - 1];
  return b;
}

/** A hero held in place with HP to spare. */
function hero(g: Game, x: number, y: number, kind: UnitKind = 'knight'): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.hp = u.maxHp = 1e5;
  applyStatus(u, 'root', 1000);
  return u;
}

/** Lets the tower shoot right now. */
function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

const awakening = (kind: BuildingKind) => BUILDINGS[kind].awakening!;

/** Three groups of heroes for the Barrage, each farther from the others than a shell splashes. */
const GROUPS = [
  [24, 6],
  [24, 14],
  [16, 14],
];

describe('Ancient tower awakenings', () => {
  it('turn on at Ancient, rank 5, and not before', () => {
    const g = game();
    expect(CONFIG.awakeningRank).toBe(5);
    expect(g.towerAwakening(tower(g, 'bonetower', 4))).toBeUndefined();
    expect(g.towerAwakening(tower(g, 'bonetower', 5, 20))).toBe(awakening('bonetower'));
  });

  describe('Bone Tower: Frenzy', () => {
    it('cuts the cooldown by 10% of it with every shot in a row, down to 2.5× attack speed, at Ancient only', () => {
      const g = game();
      hero(g, 16, 12);
      const ancient = tower(g, 'bonetower', 5);
      const veteran = tower(g, 'bonetower', 4, 12, 16);
      const base = g.towerAttack(ancient)!.cooldown;
      fire(g, ancient);
      fire(g, veteran);
      expect(g.towerCooldown(ancient)).toBeCloseTo(base * 0.9);
      for (let k = 0; k < 10; k++) {
        fire(g, ancient);
        fire(g, veteran);
      }
      expect(g.towerCooldown(ancient)).toBeCloseTo(base / 2.5);
      expect(g.towerCooldown(veteran)).toBeCloseTo(g.towerAttack(veteran)!.cooldown);
    });

    it('winds down after 2 s without a target', () => {
      const g = game();
      const u = hero(g, 16, 12);
      const b = tower(g, 'bonetower', 5);
      const base = g.towerAttack(b)!.cooldown;
      for (let k = 0; k < 6; k++) fire(g, b);
      u.dead = true;
      run(g, b.cooldown + 1.8);
      expect(g.towerCooldown(b), 'still spun up').toBeCloseTo(base / 2.5);
      run(g, 0.4);
      expect(g.towerCooldown(b)).toBeCloseTo(base);
    });
  });

  describe('Hex Tower: Hexbind', () => {
    it('Marks the hero in range with the most HP for 6 s, at Ancient only', () => {
      for (const rank of [4, 5]) {
        const g = game();
        const weak = hero(g, 16, 12);
        const strong = hero(g, 18, 12);
        weak.hp = 5e4;
        fire(g, tower(g, 'hextower', rank));
        expect(hasStatus(strong, 'mark')).toBe(rank === 5);
        expect(hasStatus(weak, 'mark')).toBe(false);
        if (rank === 5) expect(strong.statuses.mark!.time).toBe(awakening('hextower').mark);
      }
    });

    it('cannot be cleansed by a Battle Mage, though other Marks can', () => {
      const g = game();
      const bound = hero(g, 16, 12);
      const marked = hero(g, 17, 13);
      const mage = hero(g, 17, 12, 'battlemage');
      mage.hp = 10;
      fire(g, tower(g, 'hextower', 5));
      applyStatus(marked, 'mark', 6);
      mage.abilityTimer = 0.01;
      run(g, 0.05);
      expect(hasStatus(marked, 'mark'), 'the Battle Mage cleansed the ordinary Mark').toBe(false);
      expect(hasStatus(bound, 'mark')).toBe(true);
    });
  });

  it('Spore Mortar: Barrage fires 3 shells at the 3 densest groups, at Ancient only', () => {
    const shells = (rank: number) => {
      const g = game();
      for (const [x, y] of GROUPS) for (let k = 0; k < 3; k++) hero(g, x + k * 0.5, y);
      const lone = hero(g, 8, 16);
      const b = tower(g, 'mortar', rank, 18, 6);
      fire(g, b);
      return { hits: g.shots.filter((s) => s.source === b.id), lone };
    };
    expect(shells(4).hits).toHaveLength(1);
    const { hits, lone } = shells(5);
    expect(hits).toHaveLength(awakening('mortar').shells!);
    for (const [x, y] of GROUPS) expect(hits.filter((s) => Math.hypot(s.toX - x, s.toY - y) <= 2), `one shell on the group at ${x},${y}`).toHaveLength(1);
    expect(lone.hp, 'the lone hero is no group').toBe(lone.maxHp);
  });

  describe('Gloom Totem: Pall of Terror', () => {
    /** Four heroes in reach of a Totem whose own fear pulse is far off, all just out of a fear. */
    function crowd(rank: number, kinds: UnitKind[] = ['knight', 'knight', 'knight', 'knight']) {
      const g = game();
      const heroes = kinds.map((kind, k) => hero(g, 14 + k, 12, kind));
      for (const u of heroes) u.statuses.fear = { time: 0, stacks: 1, strength: 1, immune: STATUSES.fear.immunity! };
      const b = tower(g, 'totem', rank);
      b.cooldown = 99;
      updateTower(g, b, 0);
      return { g, b, heroes };
    }

    it('fears every hero in reach for 3 s once 4 stand there, at Ancient only', () => {
      expect(crowd(4).heroes.some((u) => hasStatus(u, 'fear'))).toBe(false);
      const { heroes } = crowd(5);
      expect(heroes.every((u) => u.statuses.fear?.time === awakening('totem').pall!.seconds), 'the immunity window does not stop it').toBe(true);
    });

    it('waits for 4 heroes', () => {
      const { heroes } = crowd(5, ['knight', 'knight', 'knight']);
      expect(heroes.some((u) => hasStatus(u, 'fear'))).toBe(false);
    });

    it('is shrugged off by heroes that cannot be feared, like the Battle Mage and the Stormcaller', () => {
      const { g, heroes } = crowd(5, ['knight', 'knight', 'knight', 'battlemage']);
      const mage = heroes[3];
      expect(hasStatus(mage, 'fear')).toBe(false);
      expect(mage.shrugged).toBe(true);
      expect(UNIT_STATS.battlemage.immune).toContain('fear');
      const stormcaller = hero(g, 14, 14, 'battlemage');
      stormcaller.champion = 'stormcaller';
      const b = tower(g, 'totem', 5, 20, 16);
      b.cooldown = 99;
      updateTower(g, b, 0);
      expect(hasStatus(stormcaller, 'fear')).toBe(false);
    });

    it('goes off once a wave, and again once the next wave starts', () => {
      const { g, b, heroes } = crowd(5);
      for (const u of heroes) delete u.statuses.fear;
      updateTower(g, b, 0);
      expect(heroes.some((u) => hasStatus(u, 'fear')), 'spent for this wave').toBe(false);
      expect(new WaveDirector().callEarly(g)).toBe(true);
      updateTower(g, b, 0);
      expect(heroes.every((u) => hasStatus(u, 'fear'))).toBe(true);
    });
  });

  describe('Geyser Tower: Torrent', () => {
    /** A knight and a Ram side by side, on the straight road east to the portal, and a gryphon above them. */
    function soak(rank: number) {
      const g = game();
      const knight = hero(g, 40, 4);
      const ram = hero(g, 40, 5, 'ram');
      const gryphon = hero(g, 41, 4, 'gryphon');
      const at = [knight, ram, gryphon].map((u) => ({ x: u.x, y: u.y }));
      const b = tower(g, 'geyser', rank, 36, 8);
      b.target = 'strongest';
      knight.hp = 2e5;
      fire(g, b);
      return { knight, ram, gryphon, at };
    }

    it('washes heroes on foot 2 tiles back along their road and siege engines 1, at Ancient only', () => {
      const still = soak(4);
      expect(still.knight.x).toBe(still.at[0].x);
      const { knight, ram, at } = soak(5);
      expect(knight.x - at[0].x, 'back east, towards the portal').toBe(awakening('geyser').push!.tiles);
      expect(knight.y).toBe(at[0].y);
      expect(ram.x - at[1].x).toBe(awakening('geyser').push!.siege);
    });

    it('cannot reach flyers, which shrug it off', () => {
      const { gryphon, at } = soak(5);
      expect(gryphon.x).toBe(at[2].x);
      expect(gryphon.shrugged).toBe(true);
    });
  });

  it('Magma Cannon: Caldera sets the ground within 4 tiles burning for 5 s, at Ancient only', () => {
    const burning = (rank: number) => {
      const g = game();
      hero(g, 20, 12);
      const b = tower(g, 'magma', rank);
      fire(g, b);
      return { g, b };
    };
    expect(burning(4).g.burningGround.size).toBe(0);
    const { g, b } = burning(5);
    const { radius, seconds } = awakening('magma').burn!;
    const c = g.center(b);
    expect(g.burningGround.size).toBeGreaterThan(0);
    for (const [i, left] of g.burningGround) {
      expect(Math.hypot(g.grid.x(i) - Math.round(c.x), g.grid.y(i) - Math.round(c.y))).toBeLessThanOrEqual(radius);
      expect(left).toBe(seconds);
    }
    expect(g.burningGround.has(g.grid.idx(Math.round(c.x) + radius, Math.round(c.y)))).toBe(true);
  });

  it('Prism Tower: Sunburst blinds every hero in range for 3 s, flyers included, at Ancient only', () => {
    const blinded = (rank: number) => {
      const g = game();
      const heroes = [hero(g, 16, 12), hero(g, 22, 12, 'gryphon'), hero(g, 12, 16), hero(g, 20, 6, 'gryphon')];
      fire(g, tower(g, 'prism', rank));
      return heroes.map((u) => u.statuses.blind?.time ?? 0);
    };
    expect(blinded(4).every((time) => time < awakening('prism').blind!)).toBe(true);
    expect(blinded(5)).toEqual([3, 3, 3, 3]);
  });

  describe("Abyssal Eye: Reaper's Gaze", () => {
    /** A hero the Eye's hit leaves at 10% of its max HP. */
    function gaze(rank: number, champion = false) {
      const g = game();
      const u = hero(g, 24, 12);
      if (champion) u.champion = 'aldric';
      const b = tower(g, 'eye', rank);
      u.hp = u.maxHp * 0.1 + g.towerDamage(b, true, u);
      const souls = g.resources.souls;
      fire(g, b);
      return { u, souls: g.resources.souls - souls };
    }

    it('kills a hero it leaves below 15% of its max HP, for the souls of a reaping kill, at Ancient only', () => {
      const veteran = gaze(4);
      expect(veteran.u.dead).toBe(false);
      expect(veteran.u.hp / veteran.u.maxHp).toBeCloseTo(0.1);
      const { u, souls } = gaze(5);
      expect(u.dead).toBe(true);
      expect(souls).toBe(Math.round(UNIT_STATS.knight.souls * CONFIG.reapSoulMul));
    });

    it('spares champions', () => {
      const { u } = gaze(5, true);
      expect(u.dead).toBe(false);
    });
  });

  it('keep their timers through a save and load', () => {
    const g = game();
    hero(g, 16, 12);
    const hex = tower(g, 'hextower', 5);
    fire(g, hex);
    const totem = tower(g, 'totem', 5, 20, 16);
    totem.awakeningSpent = true;
    const bone = tower(g, 'bonetower', 5, 12, 16);
    for (let k = 0; k < 3; k++) fire(g, bone);
    bone.idle = 1.5;
    const restored = restoreGame(JSON.parse(JSON.stringify(serializeGame(g))));
    const by = (b: Building) => restored.building(b.id)!;
    expect(by(hex).awakeningTimer).toBe(awakening('hextower').every);
    expect(by(totem).awakeningSpent).toBe(true);
    expect(by(bone).frenzy).toBe(3);
    expect(by(bone).idle).toBe(1.5);
    expect(restored.heroes()[0].statuses.mark!.bound).toBe(true);
  });
});
