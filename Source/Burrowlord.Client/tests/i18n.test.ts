import { afterEach, describe, expect, it } from 'vitest';
import { language, setLanguage, upgradeName } from '../src/i18n';
import { de } from '../src/i18n/de';
import { en } from '../src/i18n/en';
import deSource from '../src/i18n/de.ts?raw';
import enSource from '../src/i18n/en.ts?raw';
import { BUILDINGS } from '../src/sim/config';
import type { BuildingKind } from '../src/sim/types';
import { HOME, makeGame, RICH } from './helpers';

/** Keys, array lengths and which entries are functions, with the texts themselves left out. */
function shape(value: unknown): unknown {
  if (typeof value === 'function') return 'function';
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)]));
  return typeof value;
}

describe('languages', () => {
  afterEach(() => setLanguage('en'));

  it('start in English', () => {
    expect(language()).toBe('en');
  });

  it('give German a text for everything English has', () => {
    expect(shape(de), 'the types cannot check upgrade and branch lists or optional entries').toEqual(shape(en));
  });

  it.each([
    ['en', en],
    ['de', de],
  ])('name every upgrade and specialisation of every building in %s', (_, strings) => {
    for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
      expect(strings.buildings[kind].upgrades?.length, `${kind} upgrades are looked up by position`).toBe(BUILDINGS[kind].upgrades?.length);
      expect(strings.buildings[kind].branches?.length, `${kind} branches are looked up by position`).toBe(BUILDINGS[kind].branches?.length);
    }
  });

  it.each([
    ['en', enSource],
    ['de', deSource],
  ])('call buildable floor your domain in %s, never red', (_, source) => {
    expect(source, 'the domain is drawn green-grey with a soulfire border; only the road is red').not.toMatch(/red floor|rote[mnr]? Boden/i);
  });

  it('make the game speak German once switched', () => {
    setLanguage('de');
    const game = makeGame(HOME, { resources: RICH });
    expect(game.placementProblem('archive', 5, 1)).toBe('Erfordert den Flammenkern.');
    game.placeBuilding('burrow', 8, 1);
    expect(game.messages.at(-1)?.text).toBe('Braucht freien, offenen Boden.');
    expect(upgradeName('burrow', BUILDINGS.burrow.upgrades![0])).toBe('Tiefe Höhle');
  });
});
