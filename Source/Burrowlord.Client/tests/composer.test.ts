import { describe, expect, it } from 'vitest';
import { BASS_PATTERNS, BEATS_PER_BAR, Composer, LEADS, makeMotif, midiToFreq, MOTIF_BARS, note, SCALE, SECTION_BARS, SECTIONS, voicing, type Bar, type SectionName } from '../src/audio/composer';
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
    expect(note(-1)).toBe(60);
  });

  it('raise C to C♯ only over the dominant A', () => {
    expect(note(6, 4)).toBe(73);
    expect(note(6, 0)).toBe(72);
    expect(note(6, 11)).toBe(73);
  });

  it('voice the theme as Dm – B♭ – Gm – A and the lift as F – C – Dm – A in the low register', () => {
    expect(SECTIONS.theme.progression.map(voicing)).toEqual([
      [50, 53, 57],
      [46, 50, 53],
      [43, 46, 50],
      [45, 49, 52],
    ]);
    expect(SECTIONS.lift.progression.map(voicing)).toEqual([
      [53, 57, 60],
      [48, 52, 55],
      [50, 53, 57],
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
  it("plays each section's progression for a whole section, with the bass an octave below the root", () => {
    const all = bars(1, 80);
    expect(all[0].section).toBe('theme');
    all.forEach((bar, k) => {
      const inSection = k % SECTION_BARS;
      expect(bar.section).toBe(all[k - inSection].section);
      const progression = SECTIONS[bar.section].progression;
      expect(bar.chord).toEqual(voicing(progression[inSection % progression.length]));
      expect(bar.bass[0]).toEqual(expect.objectContaining({ beat: 0, midi: bar.chord[0] - 12 }));
    });
  });

  it('changes the lead instrument with every section and lets the bass move in its own patterns', () => {
    const all = bars(4, 8 * 40);
    const leads = new Set(all.map((b) => b.lead));
    const patterns = new Set(all.map((b) => b.bass.length));
    expect(all[0].lead).toBe('pluck');
    expect([...leads].sort()).toEqual([...LEADS].sort());
    expect(patterns.size, 'held, pulse, walk and octave have different note counts').toBe(BASS_PATTERNS.length);
    all.forEach((bar, k) => {
      if (k % SECTION_BARS === 0 && k > 0) expect(bar.lead).not.toBe(all[k - 1].lead);
      else if (k > 0) expect(bar.lead).toBe(all[k - 1].lead);
      if (bar.section === 'hollow') expect(bar.bass).toHaveLength(1);
      expect(bar.bass.reduce((end, n) => (expect(n.beat).toBe(end), n.beat + n.length), 0), 'bass notes fill the bar without overlapping').toBe(BEATS_PER_BAR);
      for (const n of bar.bass) expect(n.midi, 'the bass stays at or below the pad').toBeLessThanOrEqual(bar.chord[0]);
    });
  });

  it('wanders through every section, never repeats one back to back and keeps returning to the theme', () => {
    const seen = new Set<SectionName>();
    for (let seed = 0; seed < 10; seed++) {
      const sections = bars(seed, 8 * 40).filter((_, k) => k % SECTION_BARS === 0).map((b) => b.section);
      let sinceTheme = 0;
      sections.forEach((name, i) => {
        seen.add(name);
        if (i > 0) expect(SECTIONS[sections[i - 1]].next).toContain(name);
        sinceTheme = name === 'theme' ? 0 : sinceTheme + 1;
        expect(sinceTheme).toBeLessThanOrEqual(4);
      });
    }
    expect([...seen].sort()).toEqual(Object.keys(SECTIONS).sort());
  });

  it('leaves the hollow section to the drone and pad', () => {
    for (const bar of bars(3, 8 * 40).filter((b) => b.section === 'hollow')) expect(bar.melody).toEqual([]);
  });

  it('keeps melodies in key, on distinct beats inside the bar', () => {
    for (const bar of bars(2, 100, (k) => k % 3 === 0)) {
      const beats = bar.melody.map((n) => n.beat);
      expect(new Set(beats).size).toBe(beats.length);
      expect([...beats].sort((a, b) => a - b)).toEqual(beats);
      for (const n of bar.melody) {
        expect(n.beat).toBeGreaterThanOrEqual(0);
        expect(n.beat).toBeLessThan(BEATS_PER_BAR);
        expect([...SCALE, 73].map(pitchClass)).toContain(pitchClass(n.midi));
        if (pitchClass(n.midi) === 1) expect(bar.chord, 'C♯ only over A').toEqual([45, 49, 52]);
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
      const all = bars(seed, SECTION_BARS * 2).filter((b) => SECTIONS[b.section].melody === 'full');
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
