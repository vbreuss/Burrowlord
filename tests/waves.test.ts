import { describe, expect, it } from 'vitest';
import { CONFIG, UNIT_STATS } from '../src/sim/config';
import { Game } from '../src/sim/game';
import { parseAscii } from '../src/sim/map';
import { waveFor } from '../src/sim/waves';
import { run, runUntil } from './helpers';

const WORLD = [
  '########################',
  '#Hccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr.G......#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '#cccccrrrrrrrrr........#',
  '########################',
];

const world = () => new Game(parseAscii(WORLD), { diglings: 0 });

describe('wave plan', () => {
  it('is fixed in advance and grows with every wave', () => {
    expect(waveFor(4)).toEqual(waveFor(4));
    const size = (n: number) => waveFor(n).groups.reduce((s, g) => s + g.count, 0);
    expect(size(10)).toBeGreaterThan(size(1));
    expect(waveFor(10).hpMul).toBeGreaterThan(waveFor(1).hpMul);
  });

  it('introduces each new hero type as the theme of its own wave', () => {
    expect(waveFor(1).groups.map((g) => g.kind)).toEqual(['squire']);
    expect(waveFor(5).groups[0].kind).toBe('knight');
    expect(waveFor(7).groups[0].kind).toBe('gryphon');
    expect(waveFor(10).groups[0].kind).toBe('ram');
    for (let n = 1; n <= 9; n++) expect(waveFor(n).groups.some((g) => g.kind === 'ram')).toBe(false);
  });
});

describe('wave director', () => {
  it('previews the next wave, then sends exactly that from the start of the raid route', () => {
    const g = world();
    const w = g.waves!;
    const plan = w.next;
    const start = g.raidRoute()[0];
    w.nextAt = 1;
    run(g, 1 + CONFIG.waveSpawnInterval * 10);
    expect(w.sent).toBe(1);
    const raiders = g.heroes().filter((h) => h.stance === 'aggressive');
    for (const group of plan.groups) expect(raiders.filter((h) => h.kind === group.kind).length).toBe(group.count);
    expect(raiders.every((h) => h.maxHp === Math.round(UNIT_STATS[h.kind].hp * plan.hpMul))).toBe(true);
    expect(g.messages.some((m) => m.text.includes('Wave 1'))).toBe(true);
    expect(w.next.number).toBe(2);
    expect(w.nextAt).toBeCloseTo(1 + CONFIG.waveInterval, 0);
    expect(start).toBeDefined();
  });

  it('marches the wave to the Heart', () => {
    const g = world();
    g.waves!.nextAt = 1;
    expect(runUntil(g, () => g.heart.hp < g.heart.maxHp, 200)).not.toBeNull();
  });
});
