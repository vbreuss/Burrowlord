import { describe, expect, it } from 'vitest';
import { CONFIG, TECHS, UNIT_STATS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { Tile, type TechId } from '../src/sim/types';
import { HOME, makeGame, RICH, run, runUntil } from './helpers';

const research = (game: Game, tech: TechId) => game.techs.add(tech);

describe('eras', () => {
  it('the heart researches the next era, which unlocks new buildings', () => {
    const game = makeGame(HOME, { resources: RICH });
    expect(game.era()).toBe(1);
    expect(game.coreName()).toBe('Ember Core');
    expect(game.placementProblem('archive', 10, 2)).not.toBeNull();
    expect(game.queueTech(game.heart.id, 'era2')).toBe(true);
    expect(game.resources.gold).toBe(RICH.gold - TECHS.era2.cost.gold!);
    run(game, TECHS.era2.time + 0.5);
    expect(game.era()).toBe(2);
    expect(game.coreName(), 'the Core is renamed as it grows').toBe('Blaze Core');
    expect(game.placementProblem('archive', 10, 2)).toBeNull();
    expect(game.messages.some((m) => m.text.includes('Blaze Core'))).toBe(true);
  });

  it('eras must be taken in order and only once', () => {
    const game = makeGame(HOME, { resources: RICH });
    expect(game.queueTech(game.heart.id, 'era3')).toBe(false);
    expect(game.queueTech(game.heart.id, 'era2')).toBe(true);
    expect(game.queueTech(game.heart.id, 'era2')).toBe(false);
  });

  it('upgrades need their era, their prerequisite and an Archive of their level, which only the Archive researches', () => {
    const game = makeGame(['############', '#HccAcccccc#', '#cccccccccc#', '#cccccccccc#', '############'], { resources: RICH });
    const archive = game.buildings.find((b) => b.kind === 'archive')!;
    expect(game.queueTech(archive.id, 'tireless')).toBe(false);
    research(game, 'era2');
    expect(game.queueTech(game.heart.id, 'tireless'), 'the Core only advances eras').toBe(false);
    expect(game.queueTech(archive.id, 'tireless')).toBe(true);
    research(game, 'era3');
    research(game, 'claws1');
    expect(game.queueTech(archive.id, 'claws2'), 'a level I Archive only opens Blaze Core research').toBe(false);
    archive.level = 2;
    expect(game.queueTech(archive.id, 'claws2')).toBe(true);
  });

  it('the fiend needs the Abyssal Core', () => {
    const game = makeGame(HOME, { resources: RICH });
    expect(game.canTrain('fiend')).toBe(false);
    ['era2', 'era3', 'era4'].forEach((t) => research(game, t as TechId));
    expect(game.canTrain('fiend')).toBe(true);
  });
});

describe('upgrade effects', () => {
  it('Tireless Diglings dig faster', () => {
    const timeToDig = (tireless: boolean) => {
      const game = makeGame(HOME, { diglings: 0 });
      if (tireless) research(game, 'tireless');
      game.spawnUnit('digling', game.grid.idx(17, 2));
      game.markDigRect(18, 2, 19, 3);
      return runUntil(game, () => game.grid.tilesInRect(18, 2, 19, 3).every((i) => game.grid.tiles[i] !== Tile.Rock), 10)!;
    };
    expect(timeToDig(true)).toBeLessThan(timeToDig(false) * 0.85);
  });

  it('economy upgrades raise carrying and how fast farms grow fungus, but not quarries', () => {
    const game = makeGame(HOME);
    const farm = game.addBuilding('farm', 8, 2, true);
    const quarry = game.addBuilding('quarry', 12, 2, true);
    const before = [game.carryCap('stone'), game.farmGrowth(farm), game.farmGrowth(quarry)];
    research(game, 'bigPacks');
    research(game, 'fungalBloom');
    expect(game.carryCap('stone')).toBe(before[0] * 1.5);
    expect(game.farmGrowth(farm)).toBe(before[1] * 1.5);
    expect(game.farmGrowth(quarry), 'Fungal Bloom only touches fungus').toBe(before[2]);
  });

  it('laden packs double what diglings carry', () => {
    const game = makeGame(HOME);
    const before = game.carryCap('fungus');
    research(game, 'bigPacks');
    research(game, 'ladenPacks');
    expect(game.carryCap('fungus')).toBe(before * 2);
  });

  it('forge upgrades add damage and armor to fighters but not diglings', () => {
    const game = makeGame(HOME);
    const g = game.spawnUnit('gnasher', game.grid.idx(10, 4));
    const d = game.spawnUnit('digling', game.grid.idx(12, 4));
    research(game, 'claws1');
    research(game, 'claws2');
    research(game, 'hide1');
    research(game, 'hide2');
    expect(game.damageOf(g)).toBe(UNIT_STATS.gnasher.damage + 6);
    expect(game.armorOf(g)).toBe(UNIT_STATS.gnasher.armor + 3);
    expect(game.armorOf(d)).toBe(UNIT_STATS.digling.armor);
  });

  it('heroes grow stronger over time', () => {
    const game = makeGame(HOME);
    const h = game.spawnUnit('squire', game.grid.idx(10, 4));
    expect(game.damageOf(h)).toBe(UNIT_STATS.squire.damage);
    game.time = 1 / CONFIG.heroDamageGrowth;
    expect(game.damageOf(h)).toBe(UNIT_STATS.squire.damage + 1);
  });
});
