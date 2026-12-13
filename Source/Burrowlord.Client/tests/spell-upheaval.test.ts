import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { SPELLS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import type { Unit, UnitKind } from '../src/sim/types';
import { makeGame, RICH } from './helpers';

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

/** An era-3 Core with the Upheaval slotted and a full pool of mana. */
function field(): Game {
  const g = makeGame(MAP, { heroAI: false, resources: RICH });
  g.techs.add('era2');
  g.techs.add('era3');
  expect(g.slotSpell(0, 'upheaval')).toBe(true);
  g.mana = g.manaCap();
  return g;
}

function hero(g: Game, x: number, y: number, kind: UnitKind = 'knight'): Unit {
  const u = g.spawnUnit(kind, g.grid.idx(x, y));
  u.hp = u.maxHp = 1e5;
  return u;
}

const cast = (g: Game, x: number, y: number) => g.castSpell('upheaval', g.grid.idx(x, y));
const at = (u: Unit) => ({ x: u.x, y: u.y });

describe('Upheaval', () => {
  it('throws heroes on foot back along their road, siege engines half as far, and leaves flyers and heroes outside alone', () => {
    const g = field();
    const knight = hero(g, 40, 4);
    const ram = hero(g, 40, 5, 'ram');
    const golem = hero(g, 39, 4, 'golem');
    const gryphon = hero(g, 41, 4, 'gryphon');
    const far = hero(g, 40, 8);
    const before = [knight, ram, golem, gryphon, far].map(at);
    expect(cast(g, 40, 4)).toBe(true);
    expect(g.effects).toContainEqual({ type: 'spell', spell: 'upheaval', x: 40, y: 4 });
    const tiles = SPELLS.upheaval.power![0];
    expect(knight.x - before[0].x, 'back east, towards the portal').toBe(tiles);
    expect(knight.y).toBe(before[0].y);
    expect(ram.x - before[1].x).toBe(Math.floor(tiles / 2));
    expect(golem.x - before[2].x).toBe(Math.floor(tiles / 2));
    expect(at(gryphon)).toEqual(before[3]);
    expect(at(far), 'four tiles off, beyond the radius').toEqual(before[4]);
  });

  it('throws a hero running home with a shard back towards the Core, away from the portal', () => {
    const g = field();
    const runner = hero(g, 40, 4);
    runner.shard = 10;
    runner.escaping = true;
    const portal = g.buildings.find((b) => b.kind === 'portal')!;
    const before = g.distanceTo(runner, portal);
    const x = runner.x;
    expect(cast(g, 40, 4)).toBe(true);
    expect(runner.x).toBeLessThan(x);
    expect(g.distanceTo(runner, portal) - before).toBeCloseTo(SPELLS.upheaval.power![0], 0);
  });

  it('is known from the third era only', () => {
    const g = makeGame(MAP, { heroAI: false, resources: RICH });
    expect(SPELLS.upheaval.era).toBe(3);
    g.techs.add('era2');
    expect(g.knownSpells()).not.toContain('upheaval');
    expect(g.slotSpell(0, 'upheaval')).toBe(false);
    expect(g.messages.at(-1)!.text).toBe(t().problems.spellUnknown(t().spells.upheaval));
    g.techs.add('era3');
    expect(g.knownSpells()).toContain('upheaval');
    expect(g.slotSpell(0, 'upheaval')).toBe(true);
  });

  it('empowered, it costs less, cools down sooner, reaches further and throws further', () => {
    const g = field();
    expect(g.empowerSpell('upheaval')).toBe(true);
    expect(g.empowerSpell('upheaval')).toBe(true);
    expect(g.spellLevel.upheaval).toBe(3);
    const knight = hero(g, 40, 4);
    const ram = hero(g, 40, 5, 'ram');
    const before = [knight, ram].map(at);
    const mana = g.mana;
    expect(cast(g, 40, 8), 'four tiles off the knight: beyond level 1, within level 3').toBe(true);
    expect(mana - g.mana).toBe(40);
    expect(g.spellCooldown.upheaval).toBe(28);
    expect(knight.x - before[0].x).toBe(7);
    expect(ram.x - before[1].x).toBe(3);
  });
});
