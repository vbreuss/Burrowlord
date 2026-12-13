import { describe, expect, it } from 'vitest';
import { BEATS_PER_BAR, Composer, makeMotif, midiToFreq, MOTIF_BARS, note, PROGRESSION, SCALE, voicing, type Bar } from '../src/audio/composer';
import { createRng } from '../src/sim/rng';

function bars(seed: number, count: number, tension = (_: number) => false): Bar[] {
  const composer = new Composer(createRng(seed));
  return Array.from({ length: count }, (_, k) => composer.next(tension(k)));
}

const pitchClass = (midi: number) => ((midi % 12) + 12) % 12;

describe('note and voicing', () => {
  it('walk the scale across octaves', () => {
    expect(note(0)).toBe(62);
    expect(note(7)).toBe(74);
    expect(note(-1)).toBe(61);
  });

  it('voice the progression as Dm – B♭ – Gm – A in the low register', () => {
    expect(PROGRESSION.map(voicing)).toEqual([
      [50, 53, 57],
      [46, 50, 53],
      [43, 46, 50],
      [45, 49, 52],
    ]);
  });
});

describe('makeMotif', () => {
  it('opens on the downbeat and stays within its two bars', () => {
    for (let seed = 0; seed < 30; seed++) {
      const motif = makeMotif(createRng(seed));
      expect(motif[0].beat).toBe(0);
      expect(motif.length).toBeGreaterThanOrEqual(3);
      for (const n of motif) expect(n.beat).toBeLessThan(BEATS_PER_BAR * MOTIF_BARS);
    }
  });
});

describe('Composer', () => {
  it('cycles through the chord progression with the bass an octave below the root', () => {
    bars(1, 8).forEach((bar, k) => {
      expect(bar.chord).toEqual(voicing(PROGRESSION[k % PROGRESSION.length]));
      expect(bar.bass).toBe(bar.chord[0] - 12);
    });
  });

  it('keeps melodies in key, on distinct beats inside the bar', () => {
    for (const bar of bars(2, 100, (k) => k % 3 === 0)) {
      const beats = bar.melody.map((n) => n.beat);
      expect(new Set(beats).size).toBe(beats.length);
      expect([...beats].sort((a, b) => a - b)).toEqual(beats);
      for (const n of bar.melody) {
        expect(n.beat).toBeGreaterThanOrEqual(0);
        expect(n.beat).toBeLessThan(BEATS_PER_BAR);
        expect(SCALE.map(pitchClass)).toContain(pitchClass(n.midi));
      }
    }
  });

  it('lands on a chord tone on every strong beat', () => {
    for (let seed = 0; seed < 10; seed++) {
      for (const bar of bars(seed, 64)) {
        for (const n of bar.melody.filter((n) => n.beat % 4 === 0)) expect(bar.chord.map(pitchClass)).toContain(pitchClass(n.midi));
      }
    }
  });

  it('restates its motif rather than inventing every phrase afresh', () => {
    for (let seed = 0; seed < 20; seed++) {
      const all = bars(seed, 16);
      const rhythms = new Set<string>();
      for (let p = 0; p < all.length; p += MOTIF_BARS) rhythms.add(JSON.stringify(all.slice(p, p + MOTIF_BARS).map((b) => b.melody.map((n) => n.beat))));
      expect(rhythms.size, `seed ${seed}`).toBeLessThan(all.length / MOTIF_BARS);
    }
  });

  it('plays busier melodies under tension and is reproducible', () => {
    const count = (tense: boolean) => bars(5, 64, () => tense).reduce((sum, b) => sum + b.melody.length, 0);
    expect(count(true)).toBeGreaterThan(count(false) * 1.5);
    for (const bar of bars(5, 16, () => true)) expect(bar.melody.length).toBeGreaterThanOrEqual(3);
    expect(bars(9, 12)).toEqual(bars(9, 12));
  });
});

describe('midiToFreq', () => {
  it('maps A4 to 440 Hz and octaves to doubling', () => {
    expect(midiToFreq(69)).toBeCloseTo(440);
    expect(midiToFreq(81)).toBeCloseTo(880);
  });
});
