import { describe, expect, it } from 'vitest';
import { ACCOMPANIMENTS, arpeggio, BASS_PATTERNS, BASS_VOICES, ENSEMBLES, BEATS_PER_BAR, brokenChord, CALM_DRUM, Composer, DRUM_STYLES, drumBeats, LAYER_FADE, LAYER_START, layerGains, leadVoices, LEITMOTIFS, midiToFreq, PHRASE_RIT, SECTION_RIT, MOTIF_BARS, note, SCALE, SECTION_BARS, SECTIONS, swell, INTERLUDE_EVERY, WAKE_BARS, threatIntensity, THEMES, voicing, type Bar, type SectionName } from '../src/audio/composer';
import { STYLES, type Style } from '../src/audio/style';
import { createRng } from '../src/sim/rng';

/** The pitches of the notes starting on `beats`: a theme's main notes, which ornaments only add to. */
function on(bar: Bar, beats: number[]): (number | undefined)[] {
  return beats.map((b) => bar.melody.find((n) => n.beat === b)?.midi);
}

function bars(seed: number, count: number, intensity = (_: number) => 0, style?: Style): Bar[] {
  const composer = new Composer(createRng(seed), style);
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

describe('themes', () => {
  it('open on the downbeat and fill their two bars with notes that do not overlap', () => {
    for (const theme of Object.values(THEMES)) {
      expect(theme[0].beat).toBe(0);
      for (let i = 1; i < theme.length; i++) expect(theme[i].beat).toBe(theme[i - 1].beat + theme[i - 1].length);
      expect(theme.at(-1)!.beat + theme.at(-1)!.length).toBe(BEATS_PER_BAR * MOTIF_BARS);
    }
  });

  it('each have their own rhythm', () => {
    const rhythms = Object.values(THEMES).map((m) => JSON.stringify(m.map((n) => n.beat)));
    expect(new Set(rhythms).size).toBe(rhythms.length);
  });

  it('are written on chord tones on the strong beats, so the harmony never bends them', () => {
    for (const theme of Object.values(THEMES)) for (const n of theme.filter((n) => n.beat % 4 === 0)) expect([0, 2, 4]).toContain(((n.step % 7) + 7) % 7);
  });

  it('sound as written over the theme’s first chords: the main theme opens D – A – F – E, then F – D over B♭', () => {
    const [first, second] = bars(1, 2);
    expect(on(first, [0, 2, 4, 7])).toEqual([62, 69, 65, 64]);
    expect(on(second, [0, 4])).toEqual([65, 62]);
  });
});

describe('voice leading', () => {
  it('moves the pad to the nearest inversion, so Dm to B♭ shifts one voice by a step and holds the others', () => {
    expect(leadVoices([50, 53, 57], [46, 50, 53])).toEqual([50, 53, 58]);
  });

  it('keeps the pad on the chord, inside its range, with every voice moving a few semitones at most', () => {
    for (const bar of bars(3, SECTION_BARS * 10)) {
      expect(bar.pad.map(pitchClass).sort()).toEqual(bar.chord.map(pitchClass).sort());
      for (const m of bar.pad) {
        expect(m).toBeGreaterThanOrEqual(43);
        expect(m).toBeLessThanOrEqual(67);
      }
    }
    const all = bars(3, SECTION_BARS * 10);
    for (let k = 1; k < all.length; k++) all[k].pad.forEach((m, i) => expect(Math.abs(m - all[k - 1].pad[i])).toBeLessThanOrEqual(5));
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

  it('lets the piano lead, relieved for a section at a time by the other leads, and lets the bass move in its own patterns', () => {
    const all = bars(4, 8 * 40, () => 0, STYLES.piano);
    const leads = new Set(all.map((b) => b.lead));
    const patterns = new Set(all.map((b) => b.bass.length));
    expect(all[0].lead).toBe('piano');
    expect([...leads].sort()).toEqual([...STYLES.piano.leads].sort());
    expect(all.filter((b) => b.lead === 'piano').length, 'the piano carries most sections').toBeGreaterThan(all.length / 2);
    expect(patterns.size, 'held, pulse, walk and octave have different note counts').toBe(BASS_PATTERNS.length);
    all.forEach((bar, k) => {
      if (k % SECTION_BARS === 0 && k > 0 && all[k - 1].lead !== 'piano') expect(bar.lead, 'back to the piano after a guest lead').toBe('piano');
      else if (k % SECTION_BARS !== 0) expect(bar.lead).toBe(all[k - 1].lead);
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
        if (i > 0 && name !== 'interlude') expect(SECTIONS[sections[i - 1]].next).toContain(name);
        sinceTheme = name === 'theme' ? 0 : sinceTheme + 1;
        expect(sinceTheme).toBeLessThanOrEqual(5);
      });
    }
    expect([...seen].sort()).toEqual(Object.keys(SECTIONS).sort());
  });

  it('rests in a quiet interlude after every few calm sections, then returns to the theme', () => {
    const sections = bars(2, SECTION_BARS * 30);
    const starts = sections.filter((_, k) => k % SECTION_BARS === 0);
    starts.forEach((bar, i) => {
      if (bar.section !== 'interlude') return;
      expect(i).toBeGreaterThanOrEqual(INTERLUDE_EVERY);
      expect(starts.slice(i - INTERLUDE_EVERY, i).map((b) => b.section)).not.toContain('interlude');
      expect(starts[i + 1]?.section ?? 'theme').toBe('theme');
    });
    expect(starts.filter((b) => b.section === 'interlude').length).toBeGreaterThanOrEqual(4);
    for (const bar of sections) expect(bar.quiet).toBe(bar.section === 'interlude');
  });

  it('comes back slow and soft after an interlude, easing to normal over a few bars', () => {
    const calm = bars(2, SECTION_BARS * 30);
    const back = calm.findIndex((b, k) => k > 0 && calm[k - 1].section === 'interlude' && b.section !== 'interlude');
    expect(back).toBeGreaterThan(0);
    expect(calm.slice(back, back + WAKE_BARS + 1).map((b) => b.waking)).toEqual([1, 0.75, 0.5, 0.25, 0]);
    expect(calm.slice(0, back).every((b) => b.waking === 0)).toBe(true);
    const broken = bars(2, back + 2, (k) => (k >= back - 2 ? 0.5 : 0));
    expect(broken.every((b) => b.waking === 0), 'danger comes in at full tempo').toBe(true);
  });

  it('never rests during a wave, and danger ends an interlude at once', () => {
    expect(bars(2, SECTION_BARS * 30, () => LAYER_START.drums).some((b) => b.section === 'interlude')).toBe(false);
    const calm = bars(2, SECTION_BARS * 30);
    const first = calm.findIndex((b) => b.section === 'interlude');
    const broken = bars(2, first + 3, (k) => (k > first ? 0.5 : 0));
    expect(broken[first].section).toBe('interlude');
    expect(broken[first + 1].section, 'the next bar').toBe('theme');
  });

  it('leaves the hollow section to the drone, the pad and a slowly rolled chord', () => {
    for (const bar of bars(3, 8 * 40, () => 0, STYLES.piano).filter((b) => b.section === 'hollow')) {
      expect(bar.melody).toEqual([]);
      expect(bar.accompaniment.map((n) => n.beat)).toEqual(brokenChord('rolled', 0).map((n) => n.beat));
    }
  });

  it('breaks each chord in the left hand in key, from the pad’s lowest note', () => {
    for (const bar of bars(7, 8 * 20)) {
      expect(bar.accompaniment[0].midi).toBe(bar.chord[0]);
      for (const n of bar.accompaniment) {
        expect([...SCALE, 73].map(pitchClass)).toContain(pitchClass(n.midi));
        if (pitchClass(n.midi) === 1) expect(bar.chord, 'C♯ only over A').toEqual([45, 49, 52]);
        expect(n.beat + n.length, 'rings to the end of the bar, as if pedalled').toBe(BEATS_PER_BAR);
      }
    }
    expect(new Set(bars(7, 8 * 40, () => 0, STYLES.piano).map((b) => b.accompaniment.length)).size, 'every pattern turns up').toBe(ACCOMPANIMENTS.length);
  });

  it("follows a style's own leads", () => {
    for (const bar of bars(2, 8 * 20, () => 0, STYLES.musicbox)) expect(bar.lead).toBe('bell');
  });

  it('lets the dark drone come and go: always under the hollow and pedal sections, only sometimes elsewhere', () => {
    const all = bars(5, 8 * 60);
    all.forEach((bar, k) => {
      expect(bar.drone).toBe(all[k - (k % SECTION_BARS)].drone);
      if (bar.section === 'hollow' || bar.section === 'pedal') expect(bar.drone).toBe(true);
    });
    const others = all.filter((b, k) => k % SECTION_BARS === 0 && b.section !== 'hollow' && b.section !== 'pedal');
    expect(others.some((b) => b.drone)).toBe(true);
    expect(others.filter((b) => b.drone).length).toBeLessThan(others.length / 2);
  });

  it('changes the drum style with every section', () => {
    const all = bars(6, 8 * 40);
    expect(new Set(all.map((b) => b.drums)).size).toBe(DRUM_STYLES.length);
    all.forEach((bar, k) => {
      if (k % SECTION_BARS !== 0) expect(bar.drums).toBe(all[k - 1].drums);
      else if (k > 0) expect(bar.drums).not.toBe(all[k - 1].drums);
    });
  });

  it('moves a mix on to its next part at every section change', () => {
    const all = bars(2, SECTION_BARS * 4, () => 0, STYLES.mix);
    expect(all.filter((_, k) => k % SECTION_BARS === 0).map((b) => b.style)).toEqual([STYLES.musicbox, STYLES.piano, STYLES.strings, STYLES.musicbox]);
    all.forEach((bar, k) => {
      expect(bar.style).toBe(all[k - (k % SECTION_BARS)].style);
      expect(bar.style.leads).toContain(bar.lead);
    });
  });

  it('opens a chamber piece on the piano alone, then lets piano and strings take sections on their own, never twice in a row', () => {
    const sections = bars(3, SECTION_BARS * 60, () => 0, STYLES.chamber).filter((_, k) => k % SECTION_BARS === 0);
    expect(sections[0].ensemble).toBe('piano');
    expect(new Set(sections.map((b) => b.ensemble)), 'every line-up turns up').toEqual(new Set(ENSEMBLES));
    expect(new Set(sections.map((b) => b.bassVoice)), 'every bass voice turns up').toEqual(new Set(BASS_VOICES));
    sections.forEach((bar, k) => {
      if (bar.ensemble === 'piano') expect(bar.lead, 'the piano alone carries its own tune').toBe('piano');
      if (bar.ensemble === 'strings') expect(bar.lead, 'the strings alone give the tune to the violin').toBe('violin');
      if (bar.descant) expect(bar.ensemble, 'the violin descant only joins the full ensemble').toBe('full');
      if (k > 0 && bar.ensemble !== 'full') expect(bar.ensemble).not.toBe(sections[k - 1].ensemble);
    });
  });

  it('keeps styles without recorded strings on the full ensemble', () => {
    for (const bar of bars(3, SECTION_BARS * 10, () => 0, STYLES.mix)) expect(bar.ensemble).toBe('full');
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

  it('develops its theme rather than inventing every phrase afresh', () => {
    const opening = THEMES.main.filter((n) => n.beat < BEATS_PER_BAR).map((n) => n.beat);
    let phrases = 0;
    let restated = 0;
    for (let seed = 0; seed < 20; seed++) {
      const theme = bars(seed, SECTION_BARS);
      for (let p = 0; p < SECTION_BARS; p += MOTIF_BARS, phrases++) if (on(theme[p], opening).every((m) => m !== undefined)) restated++;
    }
    expect(restated / phrases, 'the opening comes back often enough to recognise').toBeGreaterThan(0.4);
    expect(restated / phrases, 'but not every time in the same rhythm').toBeLessThan(0.9);
  });

  it('decorates its themes with quick runs and turns that move by step and never take a strong beat', () => {
    let quick = 0;
    for (let seed = 0; seed < 10; seed++) {
      for (const bar of bars(seed, SECTION_BARS * 3)) {
        bar.melody.forEach((n, i) => {
          if (n.length > 0.5) return;
          quick++;
          expect(n.beat % 4).not.toBe(0);
          const prev = bar.melody[i - 1];
          if (prev && prev.length <= 0.5) expect(Math.abs(n.midi - prev.midi), 'quick notes step, an augmented second at most').toBeLessThanOrEqual(3);
        });
      }
    }
    expect(quick, 'eighths and sixteenths are heard').toBeGreaterThan(100);
  });

  it('shapes each phrase: soft at the start, fuller in the middle, fading at the end, and the section swells towards its middle', () => {
    expect(swell(8, 0)).toBeGreaterThan(swell(0, 0));
    expect(swell(8, 0)).toBeGreaterThan(swell(15, 0));
    expect(swell(8, 4)).toBeGreaterThan(swell(8, 0));
    for (const bar of bars(4, SECTION_BARS)) for (const n of [...bar.melody, ...bar.accompaniment]) expect(n.velocity).toBeGreaterThan(0.6);
  });

  it('lets the melody breathe between phrases and sometimes rest for a whole bar', () => {
    let phrases = 0;
    let breaths = 0;
    let rests = 0;
    for (let seed = 0; seed < 20; seed++) {
      const all = bars(seed, SECTION_BARS * 4);
      for (let p = 0; p < all.length; p += MOTIF_BARS) {
        if (SECTIONS[all[p].section].melody !== 'full') continue;
        phrases++;
        const answer = all[p + 1].melody;
        if (answer.length === 0) rests++;
        const lastEnd = Math.max(...[...all[p].melody, ...answer.map((n) => ({ ...n, beat: n.beat + BEATS_PER_BAR }))].map((n) => n.beat + n.length));
        if (lastEnd <= 2 * BEATS_PER_BAR - 1) breaths++;
      }
    }
    expect(breaths / phrases, 'a beat or more of silence before the next phrase').toBeGreaterThan(0.25);
    expect(rests / phrases, 'an answer left out now and then').toBeGreaterThan(0.05);
    expect(rests / phrases).toBeLessThan(0.3);
  });

  it('breathes: slows at the end of each phrase, more at the end of a section, and is back in tempo after', () => {
    bars(3, SECTION_BARS * 3).forEach((bar, k) => {
      const expected = k % SECTION_BARS === SECTION_BARS - 1 ? SECTION_RIT : k % MOTIF_BARS === MOTIF_BARS - 1 ? PHRASE_RIT : 0;
      expect(bar.stretch, `bar ${k}`).toBe(expected);
    });
  });

  it('varies the rhythm of restated phrases without moving notes between bars or letting them overlap', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (const bar of bars(seed, SECTION_BARS * 4)) {
        for (let i = 1; i < bar.melody.length; i++) expect(bar.melody[i].beat).toBeGreaterThanOrEqual(bar.melody[i - 1].beat + Math.min(bar.melody[i - 1].length, 0.5));
        for (const n of bar.melody) expect(n.beat + Math.min(n.length, 0.5)).toBeLessThanOrEqual(BEATS_PER_BAR);
      }
    }
  });

  it('plays busier melodies as the intensity rises and is reproducible', () => {
    const count = (intensity: number) => bars(5, 64, () => intensity).reduce((sum, b) => sum + b.melody.length, 0);
    expect(count(0.2), 'below the drums the melody is left alone').toBe(count(0));
    expect(count(0.4)).toBeGreaterThan(count(0));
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
    expect(on(home, THEMES.home.filter((n) => n.beat < BEATS_PER_BAR).map((n) => n.beat)), 'the warmer home theme greets the calm').not.toContain(undefined);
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

  it('beat a drum that quickens as raiders close in, loudest on the downbeats', () => {
    expect(drumBeats(0), 'a soft pulse each half bar even when calm').toEqual([
      { beat: 0, strength: CALM_DRUM, voice: 'low' },
      { beat: 4, strength: CALM_DRUM, voice: 'low' },
    ]);
    expect([0, 0.4, 0.65, 0.85, 1].map((i) => drumBeats(i).length)).toEqual([2, 4, 8, 16, 16]);
    expect(drumBeats(1)[0].strength).toBe(1);
    for (const { beat, strength } of drumBeats(1)) if (beat % 4 !== 0) expect(strength).toBeLessThan(1);
    expect(drumBeats(threatIntensity([30])).length, 'closing in').toBeLessThan(drumBeats(threatIntensity([2])).length);
  });

  it('drum in different styles that all quicken the same way', () => {
    for (const intensity of [0, 0.5, 0.7, 1]) {
      const war = drumBeats(intensity, 'war');
      for (const style of DRUM_STYLES) {
        const strokes = drumBeats(intensity, style);
        expect(strokes.filter((s) => s.beat % 4 === 0).map((s) => s.voice), `${style} keeps a low downbeat`).toEqual(['low', 'low']);
        expect([...strokes].sort((a, b) => a.beat - b.beat)).toEqual(strokes);
        if (style !== 'taiko') expect(strokes.map((s) => s.beat)).toEqual(war.map((s) => s.beat));
      }
    }
    expect(drumBeats(0.5, 'frame').filter((s) => s.beat % 4 !== 0).every((s) => s.voice === 'tek')).toBe(true);
    expect(drumBeats(0.7, 'toms').map((s) => s.voice).slice(0, 4)).toEqual(['low', 'mid', 'low', 'mid']);
    expect(drumBeats(0, 'taiko').map((s) => s.beat), 'a pickup into each half bar').toEqual([0, 3.5, 4, 7.5]);
    expect(drumBeats(1, 'taiko')).toHaveLength(16);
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
