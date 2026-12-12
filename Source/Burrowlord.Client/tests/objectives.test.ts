import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../src/sim/config';
import { DIG_GOAL, OBJECTIVES } from '../src/sim/objectives';
import { makeGame, run, runUntil } from './helpers';

const DUNGEON = [
  '######################',
  '#Hcccccccccccccc.G...#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccc....#',
  '#cccccccccccccccccccc#',
  '#cccccccccccccccccccc#',
  '#cccccccccccccccccccc#',
  '#cccccccccccccccccccc#',
  '#ccccccrrrrrrrrrrrrrr#',
  '######################',
];

const dungeon = (resources = {}) => makeGame(DUNGEON, { heroAI: false, objectives: true, resources });
const step = (g: ReturnType<typeof dungeon>) => run(g, 0.1);
const goal = (text: string) => OBJECTIVES.findIndex((o) => o.text.includes(text));

describe('first-session goals', () => {
  it('stay off unless the game asks for them, and can be switched on later', () => {
    const g = makeGame(DUNGEON, { heroAI: false });
    g.tilesDug = DIG_GOAL;
    step(g);
    expect(g.objective, 'tests and replays must not get surprise rewards').toBe(-1);
    g.showObjectives();
    step(g);
    expect(g.objective).toBe(1);
  });

  it('are taught in order: a later goal met early only counts once its turn comes', () => {
    const g = dungeon({ gold: 0 });
    g.addBuilding('burrow', 5, 5, true);
    step(g);
    expect(g.objective).toBe(0);
    expect(g.resources.gold).toBe(0);
    g.tilesDug = DIG_GOAL;
    g.objective = goal('Burrow');
    step(g);
    expect(g.objective).toBe(goal('Burrow') + 1);
    expect(g.resources.gold).toBe(OBJECTIVES[goal('Burrow')].reward.amount);
  });

  it('counts earth that Diglings dig out and pays stone, never past the stone cap', () => {
    const g = makeGame(DUNGEON, { heroAI: false, objectives: true, diglings: 3, resources: { stone: CONFIG.stoneCap - 10 } });
    g.markDigRect(7, 8, 20, 8);
    expect(runUntil(g, () => g.objective === 1, 200)).not.toBeNull();
    expect(g.tilesDug).toBeGreaterThanOrEqual(DIG_GOAL);
    expect(g.resources.stone, 'the reward fills the store but cannot overflow it').toBeLessThanOrEqual(CONFIG.stoneCap);
    expect(g.messages.some((m) => m.text.startsWith('Goal reached: Dig out'))).toBe(true);
  });

  it('wants the Bone Tower beside the red road, not anywhere', () => {
    const g = dungeon({ gold: 0 });
    g.objective = goal('Bone Tower');
    g.addBuilding('bonetower', 3, 7, true);
    step(g);
    expect(g.objective, 'a tower far from the road guards nothing').toBe(goal('Bone Tower'));
    g.addBuilding('bonetower', 10, 3, true);
    step(g);
    expect(g.objective).toBe(goal('Bone Tower') + 1);
    expect(g.resources.gold).toBe(50);
  });

  it('pays each reward only once', () => {
    const g = dungeon({ fungus: 0 });
    g.objective = goal('Gnasher');
    g.spawnUnit('gnasher', g.grid.idx(6, 5));
    run(g, 3);
    expect(g.earned.fungus, 'fighters eat fungus, so count what was paid rather than what is left').toBe(OBJECTIVES[goal('Gnasher')].reward.amount);
    expect(g.objective).toBe(goal('Gnasher') + 1);
  });

  it('completes the spell goal on a successful cast and pays souls for empowering', () => {
    const g = dungeon({ souls: 0 });
    g.objective = goal('spell');
    g.mana = CONFIG.manaMax;
    const hero = g.spawnUnit('paladin', g.grid.idx(10, 4));
    step(g);
    expect(g.objective).toBe(goal('spell'));
    expect(g.castSpell('bolt', hero.id)).toBe(true);
    step(g);
    expect(g.objective).toBe(goal('spell') + 1);
    expect(g.resources.souls).toBe(30);
  });

  it('ends with surviving the first wave, then the dungeon stands', () => {
    const g = makeGame(DUNGEON, { objectives: true, resources: { gold: 0 } });
    g.objective = goal('first wave');
    step(g);
    expect(g.objective).toBe(goal('first wave'));
    vi.spyOn(g.waves!, 'cleared').mockReturnValue(1);
    step(g);
    expect(g.objective).toBe(OBJECTIVES.length);
    expect(g.messages.some((m) => m.text.startsWith('Your dungeon stands'))).toBe(true);
  });

  it('points the camera somewhere useful for every goal', () => {
    const g = dungeon();
    for (const o of OBJECTIVES) expect(o.focus(g), o.text).not.toBeNull();
  });
});
