import { describe, expect, it } from 'vitest';
import { BUILDINGS, CONFIG, ERA_TECHS, TECHS } from '../src/sim/config';
import type { Game } from '../src/sim/game';
import { restoreGame, serializeGame } from '../src/sim/save';
import type { TechId } from '../src/sim/types';
import { RESEARCH_TREE, researchLevel } from '../src/ui/research';
import { addArchive, makeGame, RICH, run, runUntil } from './helpers';

const MAP = [
  '####################',
  '#Hccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '#cccccccccccccccccc#',
  '####################',
];

function game(...eras: TechId[]): Game {
  const g = makeGame(MAP, { resources: RICH, heroAI: false });
  for (const era of eras) g.techs.add(era);
  return g;
}

describe('the Dark Archive', () => {
  it('researches everything but the eras', () => {
    const all = (Object.keys(TECHS) as TechId[]).filter((t) => !ERA_TECHS.includes(t));
    expect([...BUILDINGS.archive.researches!].sort()).toEqual(all.sort());
  });

  it('can only be built once, and its ruin still counts', () => {
    const g = game('era2');
    expect(g.placementProblem('archive', 10, 2)).toBeNull();
    const archive = addArchive(g, 10, 2, 1);
    expect(g.placementProblem('archive', 20, 6)).toBe('You can only have one Dark Archive.');
    g.damage(archive, archive.hp + 1);
    expect(archive.ruined).toBe(true);
    expect(g.placementProblem('archive', 20, 6)).toBe('You can only have one Dark Archive.');
  });

  it('opens research only up to its level, and each upgrade waits for the matching awakening of the Core', () => {
    const g = game('era2', 'era3');
    expect(g.canResearch('tireless'), 'nothing without an Archive').toBe(false);
    const archive = addArchive(g, 10, 2, 1);
    g.techs.add('bigPacks');
    expect(g.canResearch('tireless')).toBe(true);
    expect(g.canResearch('ladenPacks'), 'Inferno Core research needs a level II Archive').toBe(false);
    expect(g.queueUpgrade(archive.id)).toBe(true);
    run(g, BUILDINGS.archive.upgrades![0].time + 0.5);
    expect(archive.level).toBe(2);
    expect(g.canResearch('ladenPacks')).toBe(true);
    expect(g.canUpgrade(archive), 'level III waits for the Abyssal Core').toBe(false);
    g.techs.add('era4');
    expect(g.canUpgrade(archive)).toBe(true);
  });

  it('researches one thing at a time per level', () => {
    const progress = (level: number) => {
      const g = game('era2');
      const archive = addArchive(g, 10, 2, level);
      g.queueTech(archive.id, 'tireless');
      g.queueTech(archive.id, 'fungalBloom');
      run(g, TECHS.tireless.time + 0.5);
      return ['tireless', 'fungalBloom'].filter((t) => g.techs.has(t as TechId));
    };
    expect(progress(1)).toEqual(['tireless']);
    expect(progress(2)).toEqual(['tireless', 'fungalBloom']);
  });

  it('falls into ruin when wrecked, and its research waits until it has mended itself', () => {
    const g = game('era2');
    const archive = addArchive(g, 10, 2, 1);
    g.queueTech(archive.id, 'tireless');
    run(g, 5);
    const left = archive.queue[0].remaining;
    g.damage(archive, archive.hp + 1);
    expect(archive.ruined).toBe(true);
    expect(g.buildings).toContain(archive);
    run(g, 10);
    expect(archive.queue[0].remaining, 'paused while in ruins').toBe(left);
    expect(g.canResearch('fungalBloom')).toBe(false);
    expect(runUntil(g, () => archive.built, CONFIG.towerReviveShare / CONFIG.towerRegen)).not.toBeNull();
    run(g, left + 0.5);
    expect(g.techs.has('tireless')).toBe(true);
  });

  it('takes the Forge and the Bone Sanctum out of older saves and refunds them with their research', () => {
    const g = game('era2');
    const old = addArchive(g, 10, 2, 1);
    g.queueTech(old.id, 'tireless');
    const before = { ...g.resources };
    const saved = JSON.stringify(serializeGame(g)).replace('"kind":"archive"', '"kind":"forge"');
    expect(saved).toContain('"kind":"forge"');
    const loaded = restoreGame(JSON.parse(saved), 2);
    expect(loaded.buildings.some((b) => (b.kind as string) === 'forge')).toBe(false);
    expect(loaded.grid.occupant[loaded.grid.idx(10, 2)]).toBe(-1);
    expect(loaded.resources.stone).toBe(before.stone + 120);
    expect(loaded.resources.iron).toBe(before.iron + 50 + TECHS.tireless.cost.iron!);
    expect(loaded.resources.fungus).toBe(before.fungus + TECHS.tireless.cost.fungus!);
  });
});

describe('the research tree', () => {
  const chains = RESEARCH_TREE.flatMap(([, lanes]) => lanes.flatMap(([, c]) => c));

  it('shows every research of the Archive once', () => {
    expect(chains.flat().sort()).toEqual([...BUILDINGS.archive.researches!].sort());
  });

  it('chains each research after the one it needs, never in an earlier column', () => {
    for (const chain of chains) {
      chain.forEach((tech, k) => {
        expect(TECHS[tech].requires, tech).toBe(chain[k - 1]);
        if (k) expect(researchLevel(tech), tech).toBeGreaterThanOrEqual(researchLevel(chain[k - 1]));
      });
    }
  });
});
