import { describe, expect, it, vi } from 'vitest';
import { t } from '../src/i18n';
import { CONFIG, SPELL_KINDS } from '../src/sim/config';
import { chapterOf, CHAPTERS, DIG_GOAL, OBJECTIVES, type ObjectiveId } from '../src/sim/objectives';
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
const goal = (id: ObjectiveId) => OBJECTIVES.findIndex((o) => o.id === id);

describe('first-session goals', () => {
  it('teach the tower right after the Burrow, the spell once the first wave is beaten, then the economy, calling early, power, a second tower, a crew and the next era', () => {
    expect(OBJECTIVES.map((o) => o.id)).toEqual(['dig', 'burrow', 'tower', 'wave', 'spell', 'economy', 'call', 'brazier', 'hextower', 'gnasher', 'era']);
  });

  it('are shown a chapter at a time, every goal in exactly one chapter and in the order they are taught', () => {
    expect(CHAPTERS.flatMap((c) => c.steps)).toEqual(OBJECTIVES.map((o) => o.id));
    expect(chapterOf(goal('dig'))).toBe(0);
    expect(chapterOf(goal('wave'))).toBe(1);
    expect(chapterOf(goal('era'))).toBe(CHAPTERS.length - 1);
    expect(chapterOf(OBJECTIVES.length), 'past the last goal').toBe(-1);
  });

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
    g.addBuilding('burrow', 10, 10, true);
    step(g);
    expect(g.objective).toBe(0);
    expect(g.resources.gold).toBe(0);
    g.tilesDug = DIG_GOAL;
    g.objective = goal('burrow');
    step(g);
    expect(g.objective).toBe(goal('burrow') + 1);
    expect(g.resources.gold).toBe(OBJECTIVES[goal('burrow')].reward.amount);
  });

  it('counts earth that Diglings dig out and pays its stone reward in full', () => {
    const g = makeGame(DUNGEON, { heroAI: false, objectives: true, diglings: 3, resources: { stone: 2000 } });
    g.markDigRect(14, 16, 41, 17);
    expect(runUntil(g, () => g.objective === 1, 200)).not.toBeNull();
    expect(g.tilesDug).toBeGreaterThanOrEqual(DIG_GOAL);
    expect(g.messages.some((m) => m.text.includes(t().resourceAmount(OBJECTIVES[0].reward.amount, 'stone'))), 'no storage limit trims the reward').toBe(true);
    expect(g.messages.some((m) => m.text.startsWith('Goal reached: Dig out'))).toBe(true);
  });

  it('wants a Bone Tower beside the red road, not anywhere', () => {
    const g = dungeon({ gold: 0 });
    g.objective = goal('tower');
    g.addBuilding('bonetower', 6, 14, true);
    step(g);
    expect(g.objective, 'a tower far from the road guards nothing').toBe(goal('tower'));
    g.addBuilding('bonetower', 20, 6, true);
    step(g);
    expect(g.objective, 'in the first era an empty tower fights at full strength').toBe(goal('tower') + 1);
    expect(g.resources.gold).toBe(50);
  });

  it('wants a Gnasher sent into a tower, and pays each reward only once', () => {
    const g = dungeon({ fungus: 0 });
    g.objective = goal('gnasher');
    const tower = g.addBuilding('bonetower', 20, 6, true);
    const gnasher = g.spawnUnit('gnasher', g.grid.idx(12, 10));
    step(g);
    expect(g.objective, 'trained is not enough: it must man a tower').toBe(goal('gnasher'));
    g.units.splice(g.units.indexOf(gnasher), 1);
    tower.garrison.push(gnasher);
    run(g, 3);
    expect(g.earned.fungus, 'fighters eat fungus, so count what was paid rather than what is left').toBe(OBJECTIVES[goal('gnasher')].reward.amount);
    expect(g.objective).toBe(goal('gnasher') + 1);
  });

  it('completes the spell goal on a successful cast and pays souls for empowering', () => {
    const g = dungeon({ souls: 0 });
    g.objective = goal('spell');
    g.mana = CONFIG.manaMax;
    const hero = g.spawnUnit('paladin', g.grid.idx(20, 8));
    step(g);
    expect(g.objective).toBe(goal('spell'));
    g.slotSpell(0, 'bolt');
    expect(g.castSpell('bolt', hero.id)).toBe(true);
    step(g);
    expect(g.objective).toBe(goal('spell') + 1);
    expect(g.resources.souls).toBe(30);
  });

  it('asks to survive the first wave, then for the spell', () => {
    const g = makeGame(DUNGEON, { objectives: true, resources: { gold: 0 } });
    g.objective = goal('wave');
    step(g);
    expect(g.objective).toBe(goal('wave'));
    vi.spyOn(g.waves!, 'cleared').mockReturnValue(1);
    g.waves!.sent = CONFIG.spellsUnlockWave;
    step(g);
    expect(g.objective).toBe(goal('spell'));
    g.mana = CONFIG.manaMax;
    expect(g.castSpell('snare', g.grid.idx(20, 8))).toBe(true);
    step(g);
    expect(g.objective).toBe(goal('spell') + 1);
  });

  it('then wants both a Fungus Farm and a Quarry, finished', () => {
    const g = dungeon();
    g.objective = goal('economy');
    g.addBuilding('farm', 8, 8, true);
    step(g);
    expect(g.objective, 'a farm alone is not enough').toBe(goal('economy'));
    const quarry = g.addBuilding('quarry', 16, 8, false);
    step(g);
    expect(g.objective, 'the quarry is not finished').toBe(goal('economy'));
    quarry.built = true;
    step(g);
    expect(g.objective).toBe(goal('economy') + 1);
  });

  it('wants an Ember Brazier, then a Hex Tower beside the red road', () => {
    const g = dungeon({ gold: 0, stone: 0 });
    g.objective = goal('brazier');
    g.addBuilding('relay', 12, 8, true);
    step(g);
    expect(g.objective).toBe(goal('hextower'));
    expect(g.resources.stone).toBe(OBJECTIVES[goal('brazier')].reward.amount);
    g.addBuilding('hextower', 4, 16, true);
    step(g);
    expect(g.objective, 'far from the road').toBe(goal('hextower'));
    const road = g.raidRoute()[4];
    g.addBuilding('hextower', g.grid.x(road), g.grid.y(road) + 3, true);
    step(g);
    expect(g.objective).toBe(goal('gnasher'));
  });

  it('has a wave called early, then ends with a Gnasher in a tower and the next era, and the dungeon stands', () => {
    const g = makeGame(DUNGEON, { objectives: true });
    g.objective = goal('call');
    step(g);
    expect(g.objective).toBe(goal('call'));
    expect(g.waves!.callEarly(g)).toBe(true);
    step(g);
    expect(g.objective, 'calling early comes before the Brazier, so the wave that unlocks it can come sooner').toBe(goal('brazier'));
    g.objective = goal('gnasher');
    const tower = g.addBuilding('bonetower', 20, 6, true);
    tower.garrison.push(g.spawnUnit('gnasher', g.grid.idx(12, 10)));
    g.units.splice(g.units.length - 1, 1);
    step(g);
    expect(g.objective).toBe(goal('era'));
    g.techs.add('era2');
    step(g);
    expect(goal('era'), 'the era is the last goal').toBe(OBJECTIVES.length - 1);
    expect(g.objective).toBe(OBJECTIVES.length);
    expect(g.messages.some((m) => m.text.startsWith('Your dungeon stands'))).toBe(true);
  });

  it('names a spell for the spell goal that can be cast with no hero on the map', () => {
    const g = dungeon();
    g.mana = CONFIG.manaMax;
    const castable = SPELL_KINDS.filter((k) => g.spellProblem(k, g.grid.idx(20, 8)) === null);
    expect(g.heroes(), 'between waves the road is empty').toHaveLength(0);
    expect(
      castable.some((k) => t().objectives.spell.includes(t().spells[k])),
      `the goal text "${t().objectives.spell}" should name one of ${castable.join(', ')}`,
    ).toBe(true);
  });

  it('points the camera somewhere useful for every goal', () => {
    const g = dungeon();
    for (const o of OBJECTIVES) expect(o.focus(g), o.id).not.toBeNull();
  });
});
