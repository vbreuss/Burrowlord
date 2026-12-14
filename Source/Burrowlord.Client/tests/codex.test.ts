import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../src/i18n';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS, SPELL_KINDS, UNIT_STATS } from '../src/sim/config';
import { OBJECTIVES } from '../src/sim/objectives';
import type { UnitKind } from '../src/sim/types';
import { codexEntries, entryForPick, entryForTip, shotSteps, STEP_ENTRY, verdict } from '../src/ui/codex';
import { HOME, makeGame } from './helpers';

describe('the Grimoire', () => {
  afterEach(() => setLanguage('en'));

  it('has a page for every hero, creature, defence, building and spell, each under its own id', () => {
    const ids = codexEntries().map((e) => e.id);
    expect(new Set(ids).size, 'ids are unique').toBe(ids.length);
    for (const kind of Object.keys(UNIT_STATS)) expect(ids).toContain(`u:${kind}`);
    for (const kind of KEEPER_BUILDINGS) expect(ids).toContain(`b:${kind}`);
    for (const kind of SPELL_KINDS) expect(ids).toContain(`spell:${kind}`);
  });

  it.each(['en', 'de'] as const)('writes every page in %s without gaps', (lang) => {
    setLanguage(lang);
    const game = makeGame(HOME);
    for (const entry of codexEntries()) {
      const body = entry.body(game);
      expect(entry.name, entry.id).toBeTruthy();
      expect(body, entry.id).not.toMatch(/undefined|NaN/);
    }
  });

  it("opens every goal's Read more on a page that exists", () => {
    const ids = codexEntries().map((e) => e.id);
    for (const o of OBJECTIVES) expect(ids, o.id).toContain(STEP_ENTRY[o.id]);
  });

  it('rates towers against heroes by the traits the HUD counters by', () => {
    const hero = (pick: (k: UnitKind) => boolean) => (Object.keys(UNIT_STATS) as UnitKind[]).find((k) => UNIT_STATS[k].faction === 'hero' && pick(k))!;
    const flyer = hero((k) => !!UNIT_STATS[k].flying);
    const armored = hero((k) => UNIT_STATS[k].armor > 0 && !UNIT_STATS[k].flying && !UNIT_STATS[k].ward);
    const groundOnly = KEEPER_BUILDINGS.find((k) => BUILDINGS[k].attack && !BUILDINGS[k].trap && !BUILDINGS[k].attack!.air)!;
    expect(verdict(groundOnly, flyer).verdict).toBe('cantHit');
    expect(BUILDINGS.hextower.attack!.magic).toBe(true);
    expect(verdict('hextower', armored).verdict).toBe('strong');
  });

  it('works a shot out the way the game does: armor off physical hits, at least 1; ward off magic; an empty tower at its share', () => {
    const per = (tower: 'bonetower' | 'hextower', hero: UnitKind) => shotSteps(tower, hero).at(-3)!;
    const bone = BUILDINGS.bonetower.attack!.damage;
    const knight = UNIT_STATS.knight;
    expect(per('bonetower', 'knight')).toMatchObject({ manned: String(Math.max(1, bone - knight.armor)), empty: String(+Math.max(1, bone * CONFIG.unmannedDamageMul - knight.armor).toFixed(1)) });
    const hex = BUILDINGS.hextower.attack!.damage;
    expect(per('hextower', 'knight').manned).toBe(String(+(hex * (1 - (knight.ward ?? 0))).toFixed(1)));
    const shots = shotSteps('hextower', 'knight').at(-2)!;
    expect(shots.manned).toBe(String(Math.ceil(knight.hp / (hex * (1 - (knight.ward ?? 0))))));
  });

  it('finds the page for what a HUD element or the map points at', () => {
    const game = makeGame(HOME);
    expect(entryForTip('b:bonetower', game, null)).toBe('b:bonetower');
    expect(entryForTip('hero:knight', game, null)).toBe('u:knight');
    expect(entryForTip('r:gold', game, null)).toBe('res:gold');
    expect(entryForTip('r:power', game, null)).toBe('rule:power');
    expect(entryForTip('r:core', game, null)).toBe('b:heart');
    expect(entryForPick({ unit: null, building: game.heart, tile: -1 }, game)).toBe('b:heart');
    const ids = codexEntries().map((e) => e.id);
    expect(ids).toContain(entryForPick({ unit: null, building: null, tile: 0 }, game));
  });
});
