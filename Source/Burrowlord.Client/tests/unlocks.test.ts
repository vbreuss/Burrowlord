import { describe, expect, it } from 'vitest';
import { t } from '../src/i18n';
import { BUILDINGS, CONFIG, KEEPER_BUILDINGS } from '../src/sim/config';
import { MIGRATIONS } from '../src/sim/migrations';
import { OBJECTIVES } from '../src/sim/objectives';
import { makeGame, RICH } from './helpers';

const DUNGEON = [
  '######################',
  '#Hcccccccccccccc.G...#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccccccc#',
  '#cccccccccccccccccccc#',
  '######################',
];

const game = () => makeGame(DUNGEON, { resources: RICH });

describe('a gentler start', () => {
  it('opens a run with only a few buildings and unlocks the rest of the first era wave by wave', () => {
    const open = KEEPER_BUILDINGS.filter((k) => BUILDINGS[k].era === 1 && !BUILDINGS[k].unlockWave);
    expect(open.sort()).toEqual(['bonetower', 'burrow', 'farm', 'spikes', 'storage']);
    expect([BUILDINGS.quarry, BUILDINGS.tar, BUILDINGS.relay, BUILDINGS.hextower, BUILDINGS.vent, BUILDINGS.watch].map((d) => d.unlockWave)).toEqual([1, 1, 2, 3, 4, 4]);
  });

  it('lets a building be placed only once its wave has marched', () => {
    const g = game();
    expect(g.placementProblem('hextower', 10, 8)).toBe(t().problems.unlocksWithWave(3));
    expect(g.placementProblem('bonetower', 10, 8)).toBeNull();
    g.waves!.sent = 3;
    expect(g.placementProblem('hextower', 10, 8)).toBeNull();
  });

  it('opens the spells with the first wave', () => {
    const g = game();
    g.mana = CONFIG.manaMax;
    expect(g.spellProblem('snare', g.grid.idx(20, 8))).toBe(t().problems.unlocksWithWave(CONFIG.spellsUnlockWave));
    g.waves!.sent = CONFIG.spellsUnlockWave;
    expect(g.spellProblem('snare', g.grid.idx(20, 8))).toBeNull();
  });

  it('marks a goal whose building still waits for its wave', () => {
    const g = game();
    const hex = OBJECTIVES.find((o) => o.id === 'hextower')!;
    expect(hex.needs).toBe('hextower');
    expect(g.waveSent(BUILDINGS[hex.needs!].unlockWave!)).toBe(false);
  });

  it('says what a wave unlocks when it marches', () => {
    const g = game();
    g.waves!.callEarly(g);
    const names = [t().buildings.quarry.name, t().buildings.tar.name, t().hud.spellsUnlocked].join(', ');
    expect(g.messages.some((m) => m.text === t().log.unlocked(names))).toBe(true);
  });

  it('moves a saved goal index to where its goal went: the Gnasher goal now comes second to last and the call before the Brazier', () => {
    const migrate = MIGRATIONS[3];
    const at = (objective: number) => {
      const saved = { objective };
      migrate(saved);
      return saved.objective;
    };
    expect([-1, 0, 1, 2, 3, 6, 7, 9, 10, 11].map(at)).toEqual([-1, 0, 1, 2, 2, 5, 6, 6, 10, 11]);
  });
});
