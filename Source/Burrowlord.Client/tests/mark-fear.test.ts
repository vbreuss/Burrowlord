import { describe, expect, it } from 'vitest';
import { isCrowded, updateTower } from '../src/sim/ai';
import { BUILDINGS, CHAMPIONS, CONFIG, STATUSES, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii } from '../src/sim/map';
import { applyStatus, hasStatus, ignite } from '../src/sim/status';
import type { Building, Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH, run } from './helpers';

const MAP = [
  '##################',
  '#Hccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '#cccccccccccccccc#',
  '##################',
];

function game(): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4'] as const) g.techs.add(t);
  return g;
}

function fire(g: Game, b: Building): void {
  b.cooldown = 0;
  updateTower(g, b, 0);
}

function specialised(g: Game, kind: 'hextower' | 'totem', branch: number, x: number, y: number): Building {
  const b = g.addBuilding(kind, x, y, true);
  b.level = 3;
  b.branch = branch;
  return b;
}

const exactStep = 1 / 16;

describe('Mark', () => {
  /** What the hero loses to `act`, first unmarked, then Marked. */
  function taken(act: (g: Game, u: Unit) => void): [number, number] {
    const lost = (marked: boolean) => {
      const g = game();
      const u = g.spawnUnit('knight', g.grid.idx(20, 8));
      u.hp = u.maxHp = 1e5;
      u.rootTimer = 99;
      if (marked) applyStatus(u, 'mark', 4);
      act(g, u);
      return u.maxHp - u.hp;
    };
    return [lost(false), lost(true)];
  }

  const manned = (g: Game) => {
    const b = g.addBuilding('bonetower', 14, 8, true);
    g.enterTower(g.spawnUnit('gnasher', g.grid.idx(4, 4)), b);
    return b;
  };

  const SOURCES: [string, (g: Game, u: Unit) => void][] = [
    ['a tower', (g, u) => g.hit(g.addBuilding('bonetower', 14, 8, true), u)],
    ['a crewed tower', (g, u) => g.hit(manned(g), u)],
    ['a creature', (g, u) => g.hit(g.spawnUnit('gnasher', g.grid.idx(21, 8)), u)],
    ['a trap', (g) => (g.addBuilding('spikes', 20, 8, true), g.step(exactStep))],
    ['a spell', (g, u) => (g.slotSpell(0, 'bolt'), g.castSpell('bolt', u.id))],
    ['poison', (g, u) => (applyStatus(u, 'poison', CONFIG.poisonDuration), run(g, 1, exactStep))],
    ['fire', (g, u) => (ignite(u), run(g, 1, exactStep))],
  ];

  it.each(SOURCES)('adds 25%% to the damage from %s', (_, act) => {
    const [plain, marked] = taken(act);
    expect(plain, 'the source does hurt').toBeGreaterThan(0);
    expect(marked).toBeCloseTo(plain * CONFIG.markDamageMul);
    expect(CONFIG.markDamageMul).toBe(1.25);
  });

  it('adds 25% to the crew’s share of a manned tower’s shot too', () => {
    const [bare] = taken((g, u) => g.hit(g.addBuilding('bonetower', 14, 8, true), u));
    const [crewed, crewedMarked] = taken((g, u) => g.hit(manned(g), u));
    const [, bareMarked] = taken((g, u) => g.hit(g.addBuilding('bonetower', 14, 8, true), u));
    expect(crewed - bare, 'the crew adds to the shot').toBeGreaterThan(0);
    expect(crewedMarked - bareMarked).toBeCloseTo((crewed - bare) * CONFIG.markDamageMul);
  });

  it('is what the Curse Spire puts on heroes, for 4 s, instead of a slow', () => {
    const g = game();
    const spire = specialised(g, 'hextower', 0, 12, 8);
    expect(g.towerAttack(spire)).toMatchObject({ mark: 4 });
    expect(g.towerAttack(spire)!.slow).toBeUndefined();
    const u = g.spawnUnit('squire', g.grid.idx(18, 8));
    fire(g, spire);
    spire.cooldown = 99;
    expect(hasStatus(u, 'mark')).toBe(true);
    expect(u.statuses.mark!.time).toBe(4);
    expect(hasStatus(u, 'slow'), 'no slow any more').toBe(false);
    run(g, 4.05);
    expect(hasStatus(u, 'mark'), 'wears off after 4 s').toBe(false);
  });
});

const WIDTH = 60;
const CORRIDOR = { start: 11, end: 49 };
const MID = 7;

/** Portal room on the left, Core room on the right, joined by a corridor `lanes` tiles wide; below it, across a chasm, a ledge for a Totem that sees into it. */
function hall(lanes = 1): Game {
  const top = MID - Math.floor(lanes / 2);
  const rows = Array.from({ length: 14 }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => {
      const room = y >= 1 && y <= 12 && ((x >= 1 && x < CORRIDOR.start) || (x >= CORRIDOR.end && x <= WIDTH - 2));
      const corridor = x >= CORRIDOR.start && x < CORRIDOR.end && y >= top && y < top + lanes;
      const inCorridor = x >= CORRIDOR.start && x < CORRIDOR.end;
      if (inCorridor && y === top + lanes) return 'v';
      const ledge = x > CORRIDOR.start + 2 && x < CORRIDOR.end - 3;
      if (ledge && (y === top + lanes + 1 || y === top + lanes + 2)) return '.';
      if (y === 4 && x === 2) return 'G';
      if (y === 4 && x === 52) return 'H';
      return room || corridor ? '.' : '#';
    }).join(''),
  );
  return new Game(parseAscii(rows), { diglings: 0, heroAI: false });
}

function raider(g: Game, x: number, kind: UnitKind = 'squire'): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, MID));
  u.stance = 'aggressive';
  u.anchor = -1;
  return u;
}

/** A Gloom Totem on the ledge, reaching every hero in the corridor near x. */
const totemAt = (g: Game, x: number) => g.addBuilding('totem', x, MID + 2, true);

describe('Fear', () => {
  it('is what the Gloom Totem puts on every hero in reach every 5 s, flyers too; Deep Gloom adds 2 range, the Dread Totem fears for 2.5 s instead of 1.5 s, every 4.5 s over 12 tiles, the Hush Totem for 1 s', () => {
    const g = hall();
    const totem = totemAt(g, 24);
    expect(g.towerAttack(totem)).toMatchObject({ damage: 0, cooldown: 5, range: 9, fear: 1.5, aura: true, air: true });
    expect(g.towerAttack(totem)!.slow, 'no slow any more').toBeUndefined();
    const heroes = [raider(g, 22), raider(g, 26), raider(g, 24, 'gryphon')];
    fire(g, totem);
    expect(heroes.map((u) => hasStatus(u, 'fear'))).toEqual([true, true, true]);
    expect(totem.cooldown).toBe(5);
    totem.level = 2;
    expect(g.towerRange(totem)).toBe(11);
    totem.level = 3;
    totem.branch = 0;
    expect(g.towerAttack(totem)).toMatchObject({ cooldown: 4.5, range: 12, fear: 2.5 });
    totem.branch = 1;
    expect(g.towerAttack(totem)).toMatchObject({ cooldown: 5, silence: true, fear: 1 });
    expect(g.towerAttack(totem)!.slow, 'the Hush Totem keeps its silence but loses the slow').toBeUndefined();
  });

  it('works on an Unslowable wave', () => {
    const g = hall();
    const u = raider(g, 24);
    u.modifiers = ['unslowable'];
    fire(g, totemAt(g, 24));
    expect(hasStatus(u, 'fear')).toBe(true);
  });

  it('turns a raider back along its road towards its portal for 1.5 s, after which it marches on', () => {
    const g = hall();
    const u = raider(g, 24);
    run(g, 0.5);
    const before = u.x;
    expect(before, 'it marches on the Core').toBeGreaterThan(24);
    fire(g, totemAt(g, Math.round(u.x)));
    run(g, 1.45);
    expect(hasStatus(u, 'fear')).toBe(true);
    expect(before - u.x, 'it walked back towards the portal').toBeGreaterThan(1);
    const back = u.x;
    run(g, 1);
    expect(hasStatus(u, 'fear')).toBe(false);
    expect(u.x, 'once the fear ends it marches on the Core again').toBeGreaterThan(back);
  });

  it('cannot be laid on again for 2 s after it ends, and a running fear is not extended', () => {
    const g = hall();
    const u = raider(g, 24);
    u.rootTimer = 99;
    const totem = totemAt(g, 24);
    fire(g, totem);
    run(g, 1, exactStep);
    fire(g, totem);
    expect(u.statuses.fear!.time, 'a second Totem does not stretch the fear').toBeCloseTo(0.5);
    run(g, 0.5, exactStep);
    expect(hasStatus(u, 'fear')).toBe(false);
    expect(u.statuses.fear!.immune).toBe(STATUSES.fear.immunity);
    expect(STATUSES.fear.immunity).toBe(2);
    run(g, 1.9, exactStep);
    fire(g, totem);
    expect(hasStatus(u, 'fear'), 'still immune').toBe(false);
    run(g, 0.2, exactStep);
    fire(g, totem);
    expect(hasStatus(u, 'fear'), 'the immunity has run out').toBe(true);
  });

  it('never takes hold of a champion', () => {
    const g = hall();
    const aldric = raider(g, 24, 'knight');
    aldric.champion = 'aldric';
    const squire = raider(g, 26);
    fire(g, totemAt(g, 24));
    expect(hasStatus(aldric, 'fear')).toBe(false);
    expect(hasStatus(squire, 'fear')).toBe(true);
  });

  it('makes a hero drop its Core shard, which it cannot snatch back while afraid, and the shard drifts home', () => {
    const g = hall();
    const u = raider(g, 30, 'knight');
    u.shard = 10;
    u.escaping = true;
    run(g, 1.25 / UNIT_STATS.knight.speed);
    const at = { x: u.x, y: u.y };
    fire(g, totemAt(g, 30));
    expect(u.shard).toBe(0);
    expect(g.shards).toHaveLength(1);
    expect(g.shards[0]).toMatchObject({ amount: 10, ...at });
    expect(g.messages.at(-1)?.level).toBe('info');
    run(g, 1);
    expect(g.shards, 'a feared hero cannot pick the shard up again').toHaveLength(1);
    expect(g.shards[0].x, 'it drifts home towards the Core').toBeGreaterThan(at.x);
    expect(u.x, 'a hero running home turns back towards the Core').toBeGreaterThan(at.x);
  });

  it('jams a packed column behind a feared hero in a one-tile corridor', () => {
    const crowded = (feared: boolean) => {
      const g = hall(1);
      const [lead, ...rest] = [26, 25, 25, 24, 24, 23, 23].map((x) => raider(g, x));
      for (const u of rest) u.statuses.fear = { time: 0, stacks: 1, strength: 1, immune: 99 };
      run(g, 0.3);
      if (feared) fire(g, totemAt(g, Math.round(lead.x)));
      const fearedLead = hasStatus(lead, 'fear') === feared;
      const start = rest.map((u) => u.x);
      let jammed = false;
      for (let t = 0; t < 1.5; t += 0.05) {
        g.step(0.05);
        jammed ||= rest.some((u) => isCrowded(g, u));
      }
      const advanced = Math.max(...rest.map((u, k) => u.x - start[k]));
      return { jammed, fearedLead, advanced };
    };
    const free = crowded(false);
    expect(free.jammed, 'a packed column flows').toBe(false);
    const { jammed, fearedLead, advanced } = crowded(true);
    expect(advanced, 'none of the heroes behind slips past it').toBeLessThan(free.advanced / 2);
    expect(fearedLead).toBe(true);
    expect(jammed, 'the hero turning back blocks the ones behind it').toBe(true);
  });
});

describe('Hush Totem against Mother Elune', () => {
  function setup(): { g: Game; hush: Building; elune: Unit; hurt: Unit } {
    const g = game();
    const hush = specialised(g, 'totem', 1, 8, 6);
    const elune = g.spawnUnit('priest', g.grid.idx(12, 8));
    elune.champion = 'elune';
    elune.rootTimer = elune.cooldown = 99;
    const hurt = g.spawnUnit('squire', g.grid.idx(14, 8));
    hurt.rootTimer = 99;
    hurt.hp = 10;
    return { g, hush, elune, hurt };
  }

  it('blocks her Mending Light while she stands in its range, and she casts it as soon as she is free', () => {
    const { g, hush, elune, hurt } = setup();
    expect(g.distanceTo(elune, hush)).toBeLessThanOrEqual(g.towerRange(hush));
    elune.abilityTimer = 0.01;
    run(g, 1);
    expect(hurt.hp, 'silenced').toBe(10);
    hush.dead = true;
    g.step(0.05);
    expect(hurt.hp).toBeCloseTo(10 + hurt.maxHp * CHAMPIONS.elune.mendingLight!.heal);
  });

  it('blocks her once-only rally while she stands in its range, and keeps it for a hit once she is free', () => {
    const { g, hush, elune, hurt } = setup();
    g.damage(elune, elune.maxHp * 0.6);
    expect(elune.championSpent, 'silenced, the rally is not spent').toBeFalsy();
    expect(hurt.hp).toBe(10);
    hush.dead = true;
    g.damage(elune, 1);
    expect(elune.championSpent).toBe(true);
    expect(hurt.hp).toBe(hurt.maxHp);
  });

  it('is the Hush Totem’s silence only: a plain Gloom Totem does not stop her', () => {
    const g = game();
    g.addBuilding('totem', 8, 6, true);
    const elune = g.spawnUnit('priest', g.grid.idx(12, 8));
    elune.champion = 'elune';
    const hurt = g.spawnUnit('squire', g.grid.idx(14, 8));
    hurt.hp = 10;
    g.damage(elune, elune.maxHp * 0.6);
    expect(hurt.hp).toBe(hurt.maxHp);
    expect(BUILDINGS.totem.attack!.silence).toBeUndefined();
  });
});
