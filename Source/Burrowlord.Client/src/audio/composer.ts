import type { Rng } from '../sim/rng';

/** D natural minor, D4 upwards (MIDI note numbers). Over the dominant A the C is raised to C♯, as in harmonic minor, so A stays major and pulls home. */
export const SCALE = [62, 64, 65, 67, 69, 70, 72];
const DOMINANT = 4;
const LEADING = 6;

export type SectionName = 'theme' | 'lift' | 'descent' | 'pedal' | 'hollow';

/** A stretch of the piece with its own chords (scale degrees of the roots) and how much melody it carries. */
export interface Section {
  progression: number[];
  melody: 'full' | 'sparse' | 'none';
  /** Sections that may follow, so the piece wanders but always finds its way back to the theme. */
  next: SectionName[];
}

export const SECTIONS: Record<SectionName, Section> = {
  /** Dm – B♭ – Gm – A: the brooding home loop. */
  theme: { progression: [0, 5, 3, 4], melody: 'full', next: ['lift', 'descent', 'pedal', 'hollow'] },
  /** F – C – Dm – A: a brief turn to the relative major. */
  lift: { progression: [2, 6, 0, 4], melody: 'full', next: ['theme', 'descent'] },
  /** Dm – C – B♭ – A: the falling Andalusian cadence. */
  descent: { progression: [0, 6, 5, 4], melody: 'full', next: ['theme', 'hollow'] },
  /** Dm – Gm – Dm – A: a slow rocking between tonic and subdominant with only fragments of the motif. */
  pedal: { progression: [0, 3, 0, 4], melody: 'sparse', next: ['theme', 'lift'] },
  /** Dm – Dm – Gm – Gm with no melody: a breather that lets the drone carry the room before the theme returns. */
  hollow: { progression: [0, 0, 3, 3], melody: 'none', next: ['theme'] },
};

/** Bars per section: the progression twice, about 48 seconds. */
export const SECTION_BARS = 8;

export const BEATS_PER_BAR = 8;
/** A motif spans two bars, so it states an idea over one chord and answers it over the next. */
export const MOTIF_BARS = 2;
const STRONG_BEAT = 4;
/** Lowest and highest melody degree (B♭3 to F5), so variations that climb or mirror stay in a singable range. */
const LOWEST = -2;
const HIGHEST = 9;

export interface Note {
  beat: number;
  midi: number;
  length: number;
}

/** The instrument carrying the melody; it changes with the section so the motif keeps sounding fresh. */
export type Lead = 'pluck' | 'bell' | 'flute';
export const LEADS: readonly Lead[] = ['pluck', 'bell', 'flute'];

/** How the bass moves under a bar: one held root, root and fifth, a bouncing octave, or walking up the chord towards the next one. */
export type BassPattern = 'held' | 'pulse' | 'octave' | 'walk';
export const BASS_PATTERNS: readonly BassPattern[] = ['held', 'pulse', 'octave', 'walk'];

/** Layers that fade in as the threat grows, by the intensity at which each starts; each reaches full volume LAYER_FADE later. */
export const LAYER_START = { heartbeat: 0.05, drums: 0.3, arpeggio: 0.5, tremolo: 0.75 } as const;
export const LAYER_FADE = 0.15;
export type Layer = keyof typeof LAYER_START;

/** How loud each threat layer plays at an intensity from 0 (calm) to 1 (the heart under siege). */
export function layerGains(intensity: number): Record<Layer, number> {
  const gains = {} as Record<Layer, number>;
  for (const [layer, start] of Object.entries(LAYER_START) as [Layer, number][]) gains[layer] = clamp01((intensity - start) / LAYER_FADE);
  return gains;
}

/** Tiles from the heart at which a raiding hero starts to raise the music, and at which it counts as at the door. */
const FAR = 54;
const NEAR = 4;

/** The music's intensity from the distances of the raiding heroes to the heart: a wave far off keeps a quiet heartbeat going, and it builds as they close in. */
export function threatIntensity(distances: number[]): number {
  if (distances.length === 0) return 0;
  const nearness = clamp01((FAR - Math.min(...distances)) / (FAR - NEAR));
  return Math.min(1, 0.15 + 0.7 * nearness + Math.min(0.15, 0.015 * distances.length));
}

/** Chord tones climbing and falling in half beats, two octaves above the pad, as a restless ostinato. */
export function arpeggio(chord: number[]): Note[] {
  const up = [...chord, chord[0] + 12].map((m) => m + 24);
  const line = [...up, ...up.slice(1, -1).reverse()];
  return Array.from({ length: BEATS_PER_BAR * 2 }, (_, i) => ({ beat: i / 2, midi: line[i % line.length], length: 0.5 }));
}

export interface Bar {
  section: SectionName;
  lead: Lead;
  chord: number[];
  bass: Note[];
  melody: Note[];
}

/** A note of a motif: `beat` counts across both bars, `step` is in scale degrees above the root of the chord it lands on. */
export interface MotifNote {
  beat: number;
  step: number;
  length: number;
}

/** The MIDI note of a scale degree over the chord on `root`; 0 is D4, 7 is D5, negative degrees go below D4. */
export function note(degree: number, root = 0): number {
  const octave = Math.floor(degree / SCALE.length);
  const within = degree - octave * SCALE.length;
  const raised = within === LEADING && mod7(root) === DOMINANT ? 1 : 0;
  return SCALE[within] + raised + 12 * octave;
}

/** Root, third and fifth of the triad on `root`, voiced low (lowest note G2 to F♯3) for the pad. */
export function voicing(root: number): number[] {
  const chord = [0, 2, 4].map((i) => note(root + i, root) - 24);
  return chord[0] < 43 ? chord.map((m) => m + 12) : chord;
}

/** A short stepwise idea of three to five notes that opens on a chord tone on the downbeat. */
export function makeMotif(rng: Rng): MotifNote[] {
  const count = 3 + Math.floor(rng() * 3);
  const beats = new Set([0]);
  while (beats.size < count) beats.add(Math.floor(rng() * BEATS_PER_BAR * MOTIF_BARS));
  let step = pick(rng, [0, 2, 4]);
  return [...beats]
    .sort((a, b) => a - b)
    .map((beat, i) => {
      if (i > 0) step += pick(rng, [-2, -1, -1, 1, 1, 2]);
      return { beat, step, length: 1 + Math.floor(rng() * 2) };
    });
}

/** Ways to restate a motif so it is recognisably the same idea without repeating verbatim. */
const VARIATIONS: ((m: MotifNote[], rng: Rng) => MotifNote[])[] = [
  (m) => m,
  (m) => m.map((n) => ({ ...n, step: n.step + 2 })),
  (m) => m.map((n) => ({ ...n, step: 2 * m[0].step - n.step })),
  (m, rng) => m.filter((_, i) => i === 0 || rng() < 0.7),
  (m, rng) => [...m.filter((n) => n.beat < BEATS_PER_BAR), ...makeMotif(rng).filter((n) => n.beat >= BEATS_PER_BAR)],
];

/** Writes the soundtrack one bar at a time, moving through sections and developing a motif over their chords instead of scattering random notes. */
export class Composer {
  private bar = 0;
  private section: SectionName = 'theme';
  private lead: Lead = 'pluck';
  private bassPattern: BassPattern = 'held';
  private motif: MotifNote[];
  private phrase: MotifNote[] = [];

  constructor(private readonly rng: Rng) {
    this.motif = makeMotif(rng);
  }

  /** The next bar; `intensity` (0–1) decides how busy the melody gets. */
  next(intensity: number): Bar {
    const index = this.bar++;
    const inSection = index % SECTION_BARS;
    if (index > 0 && inSection === 0) this.enterSection(pick(this.rng, SECTIONS[this.section].next));
    const { progression, melody: density } = SECTIONS[this.section];
    const root = progression[inSection % progression.length];
    const half = index % MOTIF_BARS;
    if (half === 0) this.phrase = this.nextPhrase(inSection / MOTIF_BARS, density);
    const from = half * BEATS_PER_BAR;
    const melody = this.phrase
      .filter((n) => n.beat >= from && n.beat < from + BEATS_PER_BAR)
      .map((n) => ({ beat: n.beat - from, midi: note(fold(root + harmonise(n.step, n.beat)), root), length: n.length }));
    if (intensity >= LAYER_START.drums) this.fill(melody, root, intensity);
    const chord = voicing(root);
    const next = progression[(inSection + 1) % progression.length];
    return { section: this.section, lead: this.lead, chord, bass: bassLine(this.bassPattern, chord, next), melody };
  }

  private enterSection(name: SectionName): void {
    // The theme may come back with a fresh motif, so long sessions don't circle a single idea.
    if (name === 'theme' && this.rng() < 0.5) this.motif = makeMotif(this.rng);
    this.section = name;
    this.lead = pick(this.rng, LEADS.filter((l) => l !== this.lead));
    this.bassPattern = name === 'hollow' ? 'held' : pick(this.rng, BASS_PATTERNS);
  }

  private nextPhrase(phrase: number, density: Section['melody']): MotifNote[] {
    if (density === 'none') return [];
    const line = phrase === 0 ? this.motif : pick(this.rng, VARIATIONS)(this.motif, this.rng);
    return density === 'sparse' ? line.filter((_, i) => i % 2 === 0) : line;
  }

  /** Adds chord tones on free beats, so tension sounds busier while the motif still leads. */
  private fill(melody: Note[], root: number, intensity: number): void {
    const target = 2 + Math.ceil(intensity * 3);
    while (melody.length < target) {
      const beat = Math.floor(this.rng() * BEATS_PER_BAR);
      if (melody.some((n) => n.beat === beat)) continue;
      melody.push({ beat, midi: note(fold(root + pick(this.rng, [0, 2, 4, 7])), root), length: 1 });
    }
    melody.sort((a, b) => a.beat - b.beat);
  }
}

/** The bass notes of a bar over `chord`, an octave below the pad; `next` is the root of the following chord, which a walking line leads into. */
function bassLine(pattern: BassPattern, chord: number[], next: number): Note[] {
  const [root, third, fifth] = chord.map((m) => m - 12);
  switch (pattern) {
    case 'held':
      return [{ beat: 0, midi: root, length: 8 }];
    case 'pulse':
      return [
        { beat: 0, midi: root, length: 4 },
        { beat: 4, midi: fifth, length: 4 },
      ];
    case 'octave':
      return [
        { beat: 0, midi: root, length: 3 },
        { beat: 3, midi: root + 12, length: 1 },
        { beat: 4, midi: root, length: 4 },
      ];
    case 'walk':
      return [
        { beat: 0, midi: root, length: 2 },
        { beat: 2, midi: third, length: 2 },
        { beat: 4, midi: fifth, length: 2 },
        { beat: 6, midi: voicing(next + 1)[0] - 12, length: 2 },
      ];
  }
}

/** Pulls a step on a strong beat onto the nearest chord tone, so the melody agrees with the harmony where the ear listens hardest. */
function harmonise(step: number, beat: number): number {
  if (beat % STRONG_BEAT !== 0) return step;
  return step + [0, -1, 0, -1, 0, -1, 1][mod7(step)];
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function mod7(n: number): number {
  return ((n % 7) + 7) % 7;
}

function fold(degree: number): number {
  while (degree < LOWEST) degree += 7;
  while (degree > HIGHEST) degree -= 7;
  return degree;
}

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

export function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
