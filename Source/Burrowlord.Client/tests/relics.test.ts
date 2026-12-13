import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, RELICS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { RELIC_KINDS, type Building, type BuildingKind, type RelicKind } from '../src/sim/types';
import { makeGame, RICH, run, runUntil } from './helpers';

const HALL = [
  '########################################',
  '#Hcccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '#cccccccccccccccccccccccccccccccccccccc#',
  '########################################',
];

const FAR = { x: 60, y: 6 };

function game(seed = 1): Game {
  const g = makeGame(HALL, { seed, resources: RICH, heroAI: false });
  for (const t of ['era2', 'era3', 'era4'] as const) g.techs.add(t);
  return g;
}

function killChampion(g: Game): void {
  const aldric = g.spawnUnit('knight', g.grid.idx(FAR.x, FAR.y));
  aldric.champion = 'aldric';
  g.damage(aldric, aldric.hp);
}

function tower(g: Game, kind: BuildingKind, relic?: RelicKind): Building {
  const b = g.addBuilding(kind, 12, 4, true);
  if (relic) {
    g.relics.push(relic);
    expect(g.socketRelic(b.id, relic)).toBe(true);
  }
  return b;
}

describe('relic drops', () => {
  it('drops exactly one relic where a champion dies, the same kind for the same seed', () => {
    const g = game(7);
    killChampion(g);
    expect(g.relicDrops).toHaveLength(1);
    expect(g.relicDrops[0]).toMatchObject(FAR);
    expect(RELIC_KINDS).toContain(g.relicDrops[0].kind);
    expect(g.messages.some((m) => /relic/i.test(m.text))).toBe(true);

    const again = game(7);
    killChampion(again);
    expect(again.relicDrops[0].kind).toBe(g.relicDrops[0].kind);
  });

  it('picks the kind at random from the whole pool', () => {
    const kinds = new Set(
      Array.from({ length: 30 }, (_, seed) => {
        const g = game(seed + 1);
        killChampion(g);
        return g.relicDrops[0].kind;
      }),
    );
    expect(kinds.size).toBeGreaterThan(2);
  });

  it('drops nothing for an ordinary hero', () => {
    const g = game();
    const squire = g.spawnUnit('squire', g.grid.idx(FAR.x, FAR.y));
    g.damage(squire, squire.hp);
    expect(g.relicDrops).toHaveLength(0);
  });
});

describe('fetching relics', () => {
  it('has a Digling carry a dropped relic to the Core, where it joins the inventory', () => {
    const g = game();
    const digling = g.spawnUnit('digling', g.grid.idx(9, 6));
    killChampion(g);
    expect(runUntil(g, () => digling.activity === 'fetch', 2)).not.toBeNull();
    expect(runUntil(g, () => g.relics.length === 1, 60)).not.toBeNull();
    expect(g.relicDrops).toHaveLength(0);
    expect(digling.relic).toBeUndefined();
    expect(g.messages.filter((m) => /relic/i.test(m.text))).toHaveLength(2);
  });

  it('leaves a relic alone while a hero stands near it, and heroes never take it', () => {
    const g = game();
    const digling = g.spawnUnit('digling', g.grid.idx(9, 6));
    killChampion(g);
    const hero = g.spawnUnit('squire', g.grid.idx(FAR.x + 1, FAR.y));
    hero.stance = 'guard';
    hero.anchor = g.tileOf(hero);
    run(g, 15);
    expect(g.relicDrops, 'heroes walk past relics').toHaveLength(1);
    expect(digling.activity, 'Diglings keep out of the danger range').not.toBe('fetch');
    expect(g.relics).toHaveLength(0);

    hero.dead = true;
    expect(runUntil(g, () => g.relics.length === 1, 60)).not.toBeNull();
  });

  it('drops a carried relic again when the Digling is killed', () => {
    const g = game();
    const digling = g.spawnUnit('digling', g.grid.idx(FAR.x, FAR.y));
    digling.relic = 'ember';
    g.damage(digling, digling.hp);
    expect(g.relicDrops.map((d) => d.kind)).toEqual(['ember']);
  });
});

describe('socketing relics', () => {
  it.each<[RelicKind, BuildingKind, (before: Building, after: Building, g: Game) => void]>([
    ['ember', 'bonetower', (a, b, g) => expect(g.towerAttack(b)!.damage).toBeCloseTo(g.towerAttack(a)!.damage * RELICS.ember.damageMul)],
    ['hawkeye', 'bonetower', (a, b, g) => expect(g.towerAttack(b)!.range).toBe(g.towerAttack(a)!.range + RELICS.hawkeye.range)],
    ['quicksilver', 'bonetower', (a, b, g) => expect(g.towerAttack(b)!.cooldown).toBeCloseTo(g.towerAttack(a)!.cooldown * RELICS.quicksilver.cooldownMul)],
    ['frost', 'bonetower', (_, b, g) => expect(g.towerAttack(b)).toMatchObject({ slow: RELICS.frost.slow, slowMul: RELICS.frost.slowMul })],
    ['skyhook', 'hextower', (a, b, g) => expect([g.towerAttack(a)!.air, g.towerAttack(b)!.air]).toEqual([undefined, true])],
    [
      'piercer',
      'bonetower',
      (a, b, g) => {
        const knight = g.spawnUnit('knight', g.grid.idx(20, 6));
        const raw = BUILDINGS.bonetower.attack!.damage * CONFIG.unmannedDamageMul;
        expect(g.towerDamage(a, true, knight)).toBe(Math.max(1, raw - g.armorOf(knight)));
        expect(g.towerDamage(b, true, knight)).toBeCloseTo(raw - (g.armorOf(knight) - RELICS.piercer.armor));
      },
    ],
  ])('applies %s to the tower it is socketed in', (relic, kind, check) => {
    const g = game();
    const plain = g.addBuilding(kind, 24, 8, true);
    const socketed = tower(g, kind, relic);
    expect(socketed.relic).toBe(relic);
    expect(g.relics, 'socketing uses the relic up').toHaveLength(0);
    check(plain, socketed, g);
  });

  it('applies piercer to splash hits too', () => {
    const g = game();
    const mortar = tower(g, 'mortar', 'piercer');
    const knight = g.spawnUnit('knight', g.grid.idx(20, 6));
    expect(g.towerDamage(mortar, false, knight)).toBeCloseTo(BUILDINGS.mortar.attack!.damage * CONFIG.unmannedDamageMul - (g.armorOf(knight) - RELICS.piercer.armor));
  });

  it('only offers an aura tower the relics that do something for it', () => {
    const g = game();
    const totem = g.addBuilding('totem', 12, 4, true);
    expect(RELIC_KINDS.filter((r) => g.relicFits(totem, r)), 'an aura deals no damage and already reaches flyers').toEqual(['hawkeye', 'frost']);
  });

  it('only goes into a built keeper tower, never a trap or a site, and needs the relic in the inventory', () => {
    const g = game();
    g.relics.push('hawkeye');
    const trap = g.addBuilding('spikes', 12, 8, true);
    const site = g.addBuilding('bonetower', 16, 8, false);
    const ready = g.addBuilding('bonetower', 12, 4, true);
    expect(g.socketRelic(trap.id, 'hawkeye')).toBe(false);
    expect(g.socketRelic(site.id, 'hawkeye')).toBe(false);
    expect(g.socketRelic(ready.id, 'ember'), 'no ember in the inventory').toBe(false);
    expect(g.relics).toEqual(['hawkeye']);
  });

  it('takes only one relic per tower', () => {
    const g = game();
    const b = tower(g, 'bonetower', 'ember');
    g.relics.push('hawkeye');
    expect(g.socketRelic(b.id, 'hawkeye')).toBe(false);
    expect(b.relic).toBe('ember');
    expect(g.relics).toEqual(['hawkeye']);
  });

  it('logs the socketing', () => {
    const g = game();
    tower(g, 'bonetower', 'ember');
    expect(g.messages.some((m) => /relic|ember/i.test(m.text))).toBe(true);
  });
});

describe('socketed relics last', () => {
  const emberDamage = (b: Building, level: number) =>
    BUILDINGS[b.kind].attack!.damage * (level > 1 ? CONFIG.upgradeDamageMul : 1) * RELICS.ember.damageMul;

  it('survives moving, upgrading and specialising', () => {
    const g = game();
    const b = tower(g, 'bonetower', 'ember');
    g.spawnUnit('digling', g.grid.idx(9, 6));
    expect(g.moveBuilding(b.id, 12, 8)).toBe(true);
    expect(runUntil(g, () => b.built, 30)).not.toBeNull();
    expect(b.relic).toBe('ember');

    expect(g.queueUpgrade(b.id)).toBe(true);
    expect(runUntil(g, () => b.level === 2, 40)).not.toBeNull();
    expect(g.towerAttack(b)!.damage).toBeCloseTo(emberDamage(b, 2));

    expect(g.queueBranch(b.id, 0)).toBe(true);
    expect(runUntil(g, () => b.level === 3, 40)).not.toBeNull();
    expect(b.relic).toBe('ember');
    expect(g.towerAttack(b)!.damage).toBeCloseTo(BUILDINGS.bonetower.branches![0].attack.damage! * RELICS.ember.damageMul);
  });

  it('stays with a ruin and works again once it is rebuilt', () => {
    const g = game();
    const b = tower(g, 'bonetower', 'ember');
    g.damage(b, 1e6);
    expect(b.ruined).toBe(true);
    expect(b.relic).toBe('ember');
    expect(g.relics).toHaveLength(0);
    g.spawnUnit('digling', g.grid.idx(9, 6));
    expect(runUntil(g, () => b.built, CONFIG.towerRepairTime + 10)).not.toBeNull();
    expect(g.towerAttack(b)!.damage).toBeCloseTo(emberDamage(b, 1));
  });

  it('returns to the inventory when the tower is demolished', () => {
    const g = game();
    const b = tower(g, 'bonetower', 'ember');
    expect(g.demolish(b.id)).toBe(true);
    expect(g.relics).toEqual(['ember']);
  });
});
