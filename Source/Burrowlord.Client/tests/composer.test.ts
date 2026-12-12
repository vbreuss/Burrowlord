import { describe, expect, it } from 'vitest';
import { BEATS_PER_BAR, composeBar, midiToFreq, PROGRESSION, SCALE } from '../src/audio/composer';
import { createRng } from '../src/sim/rng';

describe('composeBar', () => {
  it('cycles through the chord progression with the bass an octave below the root', () => {
    const rng = createRng(1);
    for (let k = 0; k < 8; k++) {
      const bar = composeBar(k, rng, false);
      expect(bar.chord).toEqual(PROGRESSION[k % PROGRESSION.length]);
      expect(bar.bass).toBe(bar.chord[0] - 12);
    }
  });

  it('keeps melodies in key, on distinct beats inside the bar', () => {
    const rng = createRng(2);
    for (let k = 0; k < 50; k++) {
      const { melody } = composeBar(k, rng, k % 2 === 0);
      const beats = melody.map((n) => n.beat);
      expect(new Set(beats).size).toBe(beats.length);
      expect([...beats].sort((a, b) => a - b)).toEqual(beats);
      for (const n of melody) {
        expect(n.beat).toBeGreaterThanOrEqual(0);
        expect(n.beat).toBeLessThan(BEATS_PER_BAR);
        expect(SCALE.includes(n.midi) || SCALE.includes(n.midi - 12)).toBe(true);
      }
    }
  });

  it('plays busier melodies under tension and is reproducible', () => {
    const calm = Array.from({ length: 20 }, (_, k) => composeBar(k, createRng(k), false).melody.length);
    const tense = Array.from({ length: 20 }, (_, k) => composeBar(k, createRng(k), true).melody.length);
    expect(Math.max(...calm)).toBeLessThanOrEqual(2);
    expect(Math.min(...tense)).toBeGreaterThanOrEqual(3);
    expect(composeBar(3, createRng(9), true)).toEqual(composeBar(3, createRng(9), true));
  });
});

describe('midiToFreq', () => {
  it('maps A4 to 440 Hz and octaves to doubling', () => {
    expect(midiToFreq(69)).toBeCloseTo(440);
    expect(midiToFreq(81)).toBeCloseTo(880);
  });
});
