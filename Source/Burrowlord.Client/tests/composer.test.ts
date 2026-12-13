import { describe, expect, it } from 'vitest';
import { arpeggio, BASS_PATTERNS, BEATS_PER_BAR, Composer, LAYER_FADE, LAYER_START, layerGains, LEADS, LEITMOTIFS, makeMotif, midiToFreq, MOTIF_BARS, note, SCALE, SECTION_BARS, SECTIONS, threatIntensity, voicing, type Bar, type SectionName } from '../src/audio/composer';
import { createRng } from '../src/sim/rng';

function bars(seed: number, count: number, intensity = (_: number) => 0): Bar[] {
  const composer = new Composer(createRng(seed));
  return Array.from({ length: count }, (_, k) => composer.next(intensity(k)));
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
    for (const bar of bars(2, 100, (k) => (k % 3) / 2)) {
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

  it('plays busier melodies as the intensity rises and is reproducible', () => {
    const count = (intensity: number) => bars(5, 64, () => intensity).reduce((sum, b) => sum + b.melody.length, 0);
    expect(count(0.2), 'below the drums the melody is left alone').toBe(count(0));
    expect(count(0.4)).toBeGreaterThan(count(0) * 1.5);
    expect(count(1)).toBeGreaterThan(count(0.4));
    for (const bar of bars(5, 16, () => 1)) expect(bar.melody.length).toBeGreaterThanOrEqual(5);
    expect(bars(9, 12)).toEqual(bars(9, 12));
  });
});

describe('champion leitmotifs', () => {
  const rhythm = (bars: Bar[]) => bars.flatMap((b, k) => b.melody.map((n) => n.beat + k * BEATS_PER_BAR));
  const beatsOf = (id: keyof typeof LEITMOTIFS) => LEITMOTIFS[id].map((n) => n.beat);
  const play = (composer: Composer, count: number) => Array.from({ length: count }, () => composer.next(0));

  it('each have their own rhythm within two bars', () => {
    const rhythms = Object.values(LEITMOTIFS).map((m) => JSON.stringify(m.map((n) => n.beat)));
    expect(new Set(rhythms).size).toBe(rhythms.length);
    for (const m of Object.values(LEITMOTIFS)) for (const n of m) expect(n.beat + n.length).toBeLessThanOrEqual(BEATS_PER_BAR * MOTIF_BARS);
  });

  it('announce a champion from the next phrase, then alternate with the own motif', () => {
    const composer = new Composer(createRng(3));
    play(composer, 3);
    composer.setChampions(['aldric']);
    const heard = play(composer, 9);
    expect(rhythm(heard.slice(1, 3)), 'the phrase under way finishes first').toEqual(beatsOf('aldric'));
    expect(rhythm(heard.slice(5, 7))).toEqual(beatsOf('aldric'));
    expect(rhythm(heard.slice(3, 5))).not.toEqual(beatsOf('aldric'));
  });

  it('do not restart while the same champions live, and take turns when there are several', () => {
    const composer = new Composer(createRng(4));
    composer.setChampions(['elune']);
    play(composer, 1);
    composer.setChampions(['elune']);
    expect(rhythm(play(composer, 1))).toEqual(beatsOf('elune').filter((b) => b >= BEATS_PER_BAR).map((b) => b - BEATS_PER_BAR));
    play(composer, 2);
    composer.setChampions(['elune', 'kestrel']);
    const heard = play(composer, 8);
    expect(rhythm(heard.slice(0, 2)), 'the newcomer first').toEqual(beatsOf('kestrel'));
    expect(rhythm(heard.slice(4, 6))).toEqual(beatsOf('elune'));
  });

  it('keep chord tones on strong beats over every section', () => {
    const composer = new Composer(createRng(6));
    composer.setChampions(Object.keys(LEITMOTIFS) as (keyof typeof LEITMOTIFS)[]);
    for (const bar of play(composer, 8 * 20)) {
      for (const n of bar.melody.filter((n) => n.beat % 4 === 0)) expect(bar.chord.map(pitchClass)).toContain(pitchClass(n.midi));
    }
  });
});

describe('wave cleared', () => {
  it('plays a cadence onto C♯ over A, then starts the theme on D minor', () => {
    const composer = new Composer(createRng(8));
    for (let k = 0; k < 13; k++) composer.next(0);
    composer.resolve();
    const [cadence, home, after] = [composer.next(0), composer.next(0), composer.next(0)];
    expect(cadence.chord).toEqual([45, 49, 52]);
    expect(cadence.melody.at(-1)!.midi).toBe(73);
    expect(home.section).toBe('theme');
    expect(home.chord).toEqual(voicing(0));
    expect(after.chord).toEqual(voicing(SECTIONS.theme.progression[1]));
  });
});

describe('threat layers', () => {
  it('stay silent when calm, fade in one after another and are all full at the top', () => {
    expect(Object.values(layerGains(0))).toEqual([0, 0, 0, 0]);
    expect(Object.values(layerGains(1))).toEqual([1, 1, 1, 1]);
    const halfway = layerGains(LAYER_START.drums + LAYER_FADE / 2);
    expect(halfway.heartbeat).toBe(1);
    expect(halfway.drums).toBeCloseTo(0.5);
    expect([halfway.arpeggio, halfway.tremolo]).toEqual([0, 0]);
  });

  it('rise as raiders close in on the heart and with their number', () => {
    expect(threatIntensity([])).toBe(0);
    const far = threatIntensity([90]);
    expect(far, 'a wave far off keeps only the heartbeat going').toBeGreaterThan(LAYER_START.heartbeat);
    expect(far).toBeLessThan(LAYER_START.drums);
    expect(threatIntensity([30])).toBeGreaterThan(far);
    expect(threatIntensity([2]), 'at the door every layer plays').toBeGreaterThan(LAYER_START.tremolo);
    expect(threatIntensity([30, 30, 30, 30, 30])).toBeGreaterThan(threatIntensity([30]));
    expect(threatIntensity(Array(50).fill(0))).toBe(1);
  });

  it('arpeggiate the chord up and down in half beats across the whole bar', () => {
    const notes = arpeggio([50, 53, 57]);
    expect(notes).toHaveLength(BEATS_PER_BAR * 2);
    expect(notes.slice(0, 6).map((n) => n.midi)).toEqual([74, 77, 81, 86, 81, 77]);
    expect(notes.at(-1)!.beat).toBe(BEATS_PER_BAR - 0.5);
  });
});

describe('midiToFreq', () => {
  it('maps A4 to 440 Hz and octaves to doubling', () => {
    expect(midiToFreq(69)).toBeCloseTo(440);
    expect(midiToFreq(81)).toBeCloseTo(880);
  });
});
