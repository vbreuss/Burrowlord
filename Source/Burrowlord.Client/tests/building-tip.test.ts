import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../src/i18n';
import { BUILDINGS, CONFIG } from '../src/sim/config';
import { buildingName, buildingText } from '../src/ui/text';
import { HOME, makeGame, RICH } from './helpers';

describe('the tip on a selected building', () => {
  afterEach(() => setLanguage('en'));

  it('names a deepened Burrow by its upgrade and quotes what it houses and earns now', () => {
    setLanguage('de');
    const game = makeGame(HOME, { resources: RICH });
    const burrow = game.addBuilding('burrow', 4, 4, true);
    burrow.level = 2;
    const deep = BUILDINGS.burrow.upgrades![0];
    expect(buildingName(game, burrow)).toBe('Tiefe Höhle');
    expect(buildingText(game, burrow), 'the upgrade adds places, so the base text undersells it').toContain(`Bietet ${BUILDINGS.burrow.pop! + deep.pop!} weiteren Kreaturen Platz`);
    expect(buildingText(game, burrow)).toContain(`${Math.round(CONFIG.burrowGold * deep.goldMul! * 60)} Gold pro Minute`);
  });

  it('quotes an upgraded tower’s current reach', () => {
    const game = makeGame(HOME, { resources: RICH });
    const drum = game.addBuilding('drum', 4, 4, true);
    drum.level = 2;
    expect(buildingText(game, drum), 'upgrades add range, which the text quotes').toContain(`within ${+game.towerRange(drum).toFixed(1)} tiles`);
    expect(game.towerRange(drum)).toBeGreaterThan(BUILDINGS.drum.attack!.range);
  });
});
