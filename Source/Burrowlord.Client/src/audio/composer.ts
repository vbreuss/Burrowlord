import type { Rng } from '../sim/rng';
import type { ChampionId } from '../sim/types';
import { DEFAULT_STYLE, type Style } from './style';

/** D natural minor, D4 upwards (MIDI note numbers). Over the dominant A the C is raised to C♯, as in harmonic minor, so A stays major and pulls home. */
export const SCALE = [62, 64, 65, 67, 69, 70, 72];
const DOMINANT = 4;
const LEADING = 6;

export type SectionName = 'theme' | 'lift' | 'descent' | 'pedal' | 'hollow' | 'interlude';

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
  /** A quiet interlude, only when calm: the drum and perhaps the drone go on alone, so the music never turns into wallpaper. */
  interlude: { progression: [0, 0, 3, 3], melody: 'none', next: ['theme'] },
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
  /** How hard the note is played relative to its part, from the phrase's and section's swell; 1 when unshaped. */
  velocity?: number;
}

const PHRASE_BEATS = BEATS_PER_BAR * MOTIF_BARS;

/** How loud a note is at `phraseBeat` (0–16) of a phrase starting at bar `inSection`: each phrase starts soft, swells to its middle and fades, and the section swells a little towards its middle, as a player shapes a line. */
export function swell(phraseBeat: number, inSection: number): number {
  const phrase = 0.8 + 0.3 * Math.sin((Math.PI * phraseBeat) / PHRASE_BEATS);
  const section = 0.9 + 0.15 * Math.sin((Math.PI * (inSection + 0.5)) / SECTION_BARS);
  return phrase * section;
}

/** The instrument carrying the melody; the style's main lead is now and then relieved by another so the motif keeps sounding fresh. */
export type Lead = 'piano' | 'bell' | 'flute' | 'violin';
export const LEADS: readonly Lead[] = ['piano', 'bell', 'flute', 'violin'];
const OTHER_LEAD = 0.35;
/** The theme stays intimate; the high strings join once the piece moves away from it. */
const DESCANT: readonly SectionName[] = ['lift', 'descent', 'pedal', 'hollow'];

/** Who plays a section in a chamber style: the piano alone, the strings alone, or both together. */
export type Ensemble = 'full' | 'piano' | 'strings';
export const ENSEMBLES: readonly Ensemble[] = ['full', 'piano', 'strings'];
/** Which strings carry the bass line in a chamber style: plucked cello, plucked contrabass or bowed contrabass. */
export type BassVoice = 'pizzicato' | 'contrabassPizzicato' | 'contrabass';
export const BASS_VOICES: readonly BassVoice[] = ['pizzicato', 'contrabassPizzicato', 'contrabass'];

/** How the bass moves under a bar: one held root, root and fifth, a bouncing octave, or walking up the chord towards the next one. */
export type BassPattern = 'held' | 'pulse' | 'octave' | 'walk';
export const BASS_PATTERNS: readonly BassPattern[] = ['held', 'pulse', 'octave', 'walk'];

/** How the piano's left hand breaks the chord: flowing up and back one beat at a time, rocking between root, fifth and tenth, a slow rolled chord each half bar, or lilting in uneven 3 + 3 + 2 groups. */
export type Accompaniment = 'flowing' | 'rocking' | 'rolled' | 'lilting';
export const ACCOMPANIMENTS: readonly Accompaniment[] = ['flowing', 'rocking', 'rolled', 'lilting'];

/** How much a bar slows towards its end, as a fraction of its length: a little at the end of a phrase, more at the end of a section and into a cadence. */
export const PHRASE_RIT = 0.05;
export const SECTION_RIT = 0.12;
const CADENCE_RIT = 0.15;

/** Bars over which the music, coming back after a quiet interlude, eases from slow and soft to its usual tempo and level. */
export const WAKE_BARS = 4;

/** Steps above the root (8 is the ninth, 9 the tenth); every note rings to the end of the bar, as if the sustain pedal were down. */
const BROKEN: Record<Accompaniment, { beat: number; step: number }[]> = {
  flowing: [0, 4, 7, 8, 9, 8, 7, 4].map((step, beat) => ({ beat, step })),
  rocking: [0, 4, 9, 4].map((step, i) => ({ beat: 2 * i, step })),
  rolled: [
    ...[0, 4, 7, 9].map((step, i) => ({ beat: i / 4, step })),
    ...[4, 7, 9].map((step, i) => ({ beat: 4 + i / 4, step })),
  ],
  lilting: [0, 4, 9, 7, 8, 4].map((step, i) => ({ beat: [0, 1.5, 3, 4.5, 6, 7][i], step })),
};

/** The left hand over the chord on `root`, starting from the pad's lowest note. */
export function brokenChord(pattern: Accompaniment, root: number): Note[] {
  const shift = voicing(root)[0] - note(root, root);
  return BROKEN[pattern].map(({ beat, step }) => ({ beat, midi: note(root + step, root) + shift, length: BEATS_PER_BAR - beat }));
}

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

/** The drum is always there and quickens as raiders close in: from the intensity in each entry it strikes every so many beats, from a slow pulse each half bar to running eighths at the door. */
const DRUM_STEPS: [number, number][] = [
  [0, 4],
  [0.4, 2],
  [0.65, 1],
  [0.85, 0.5],
];
/** How loud the drum is when calm, relative to its full strength once the drum layer has faded in. */
export const CALM_DRUM = 0.35;

/** The drumming changes with the section: a straight war drum, taiko with a pickup into each half bar, a frame drum's low thump and dry tek, or alternating low and high toms. */
export type DrumStyle = 'war' | 'taiko' | 'frame' | 'toms';
export const DRUM_STYLES: readonly DrumStyle[] = ['war', 'taiko', 'frame', 'toms'];
export type DrumVoice = 'low' | 'mid' | 'tek';

export interface DrumStroke {
  beat: number;
  strength: number;
  voice: DrumVoice;
}

/** The drum strokes of a bar at `intensity` in `style`, loudest on the downbeats, so the quicker strokes fill in around a steady pulse. */
export function drumBeats(intensity: number, style: DrumStyle = 'war'): DrumStroke[] {
  const step = DRUM_STEPS.filter(([from]) => intensity >= from).at(-1)![1];
  const volume = CALM_DRUM + (1 - CALM_DRUM) * layerGains(intensity).drums;
  const strokes = Array.from({ length: BEATS_PER_BAR / step }, (_, i): DrumStroke => {
    const beat = i * step;
    const offbeat = beat % 4 !== 0;
    const voice = style === 'frame' && offbeat ? 'tek' : style === 'toms' && offbeat && i % 2 === 1 ? 'mid' : 'low';
    return { beat, strength: volume * (beat % 4 === 0 ? 1 : beat % 2 === 0 ? 0.7 : beat % 1 === 0 ? 0.5 : 0.35), voice };
  });
  // Running eighths already land on the pickups.
  if (style === 'taiko' && step >= 1) strokes.push(...[3.5, 7.5].map((beat): DrumStroke => ({ beat, strength: volume * 0.45, voice: 'low' })));
  return strokes.sort((a, b) => a.beat - b.beat);
}

/** How many sections play between quiet interludes, about four minutes. */
export const INTERLUDE_EVERY = 4;

/** How often the dark drone joins a section other than those built on it, so it comes and goes instead of droning all the time. */
const DRONE_CHANCE = 0.3;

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
  /** The style this bar is played in; it changes between sections when the style is a mix. */
  style: Style;
  lead: Lead;
  chord: number[];
  /** The pad's voicing of the chord: the inversion closest to the bar before, so its voices move by small steps. */
  pad: number[];
  bass: Note[];
  accompaniment: Note[];
  /** How much the bar slows towards its end (rubato), as a fraction of its length. */
  stretch: number;
  /** A quiet interlude bar: melody, left hand, bass and pad rest. */
  quiet: boolean;
  /** How far from its usual tempo and level the music still is after an interlude, from 1 (its first bar back) to 0. */
  waking: number;
  drums: DrumStyle;
  /** Whether the dark drone sounds under this bar; it comes and goes with the sections. */
  drone: boolean;
  /** Whether a high string line sounds over this bar, in styles that have one. */
  descant: boolean;
  ensemble: Ensemble;
  bassVoice: BassVoice;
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
/** The pad's lowest and highest notes (G2 to G4). */
const PAD_LOW = 43;
const PAD_HIGH = 67;

/**
 * The close voicing of `chord` (in any inversion and octave within the pad's range) whose voices move least from `from`,
 * so chord changes glide instead of the whole hand jumping, as a pianist or string section would play them.
 */
export function leadVoices(from: number[], chord: number[]): number[] {
  let best = chord;
  let bestMove = Infinity;
  for (let inversion = 0; inversion < chord.length; inversion++) {
    const tones = [...chord.slice(inversion), ...chord.slice(0, inversion).map((m) => m + 12)];
    for (const shift of [-24, -12, 0, 12]) {
      const candidate = tones.map((m) => m + shift);
      if (candidate[0] < PAD_LOW || candidate.at(-1)! > PAD_HIGH) continue;
      const move = candidate.reduce((sum, m, i) => sum + Math.abs(m - from[i]), 0);
      if (move < bestMove) [best, bestMove] = [candidate, move];
    }
  }
  return best;
}

export function voicing(root: number): number[] {
  const chord = [0, 2, 4].map((i) => note(root + i, root) - 24);
  return chord[0] < 43 ? chord.map((m) => m + 12) : chord;
}

/** How often a restated phrase also changes its rhythm. */
const RHYTHM_CHANCE = 0.6;
/** How often a leap is filled with a run, a long note gets a turn, and a phrase ends with a run into the next one. */
const RUN_CHANCE = 0.5;
const TURN_CHANCE = 0.3;
const BRIDGE_CHANCE = 0.6;
/** How often a restated phrase leaves out its answer, so the melody rests for a bar and phrases don't all run two bars. */
const REST_CHANCE = 0.2;
/** How much earlier a phrase that does not run into the next one lets go of its last note, so the line takes a breath. */
const BREATH = 1;

/** A melody note placed on its chord: `degree` is the absolute scale degree (0 is D4), `beat` counts across the phrase's two bars. */
interface Placed {
  beat: number;
  degree: number;
  length: number;
}

/** Quick notes stepping towards `to` from the side of `from`, filling `count` slots of `unit` beats that end at `end`. */
function run(from: number, to: number, count: number, unit: number, end: number): Placed[] {
  const dir = Math.sign(to - from);
  return Array.from({ length: count }, (_, k) => ({ beat: end - (count - k) * unit, degree: to - dir * (count - k), length: unit }));
}

/**
 * Ways to change a phrase's rhythm while keeping its notes, so a restatement doesn't march in step with the last one.
 * Each leaves the phrase as it is where it does not apply, and never moves a note into the other bar, whose chord it was not written for.
 */
const RHYTHM_VARIATIONS: ((m: MotifNote[], rng: Rng) => MotifNote[])[] = [
  // Dotted: of two equal notes, the first takes half the second's time.
  (m, rng) => {
    const at = candidates(m, (n, o) => n.length >= 1 && o.length === n.length && sameBar(o.beat, o.beat + n.length / 2));
    if (at === null) return m;
    const i = pick(rng, at);
    return m.map((n, k) => (k === i ? { ...n, length: n.length * 1.5 } : k === i + 1 ? { ...n, beat: n.beat + n.length / 2, length: n.length / 2 } : n));
  },
  // Anticipation: the note due in the middle of a bar arrives half a beat early.
  (m, rng) => {
    const at = candidates(m, (n, o) => n.length >= 1 && o.beat % BEATS_PER_BAR === STRONG_BEAT);
    if (at === null) return m;
    const i = pick(rng, at);
    return m.map((n, k) => (k === i ? { ...n, length: n.length - 0.5 } : k === i + 1 ? { ...n, beat: n.beat - 0.5, length: n.length + 0.5 } : n));
  },
  // Ornament: the half beat before a long note becomes its upper neighbour.
  (m, rng) => {
    const at = candidates(m, (n, o) => n.length >= 1 && o.length >= 3 && o.beat % BEATS_PER_BAR !== 0);
    if (at === null) return m;
    const i = pick(rng, at);
    const o = m[i + 1];
    return [...m.slice(0, i), { ...m[i], length: m[i].length - 0.5 }, { beat: o.beat - 0.5, step: o.step + 1, length: 0.5 }, ...m.slice(i + 1)];
  },
  // Breath: the phrase comes in a beat late.
  (m) => (m[0].beat === 0 && m[0].length >= 2 ? [{ ...m[0], beat: 1, length: m[0].length - 1 }, ...m.slice(1)] : m),
];

/** The indices of notes that run straight into the next one and, with it, fit `fits`; null when none do. */
function candidates(m: MotifNote[], fits: (n: MotifNote, o: MotifNote) => boolean): number[] | null {
  const at = m.flatMap((n, i) => (i + 1 < m.length && n.beat + n.length === m[i + 1].beat && fits(n, m[i + 1]) ? [i] : []));
  return at.length > 0 ? at : null;
}

function sameBar(a: number, b: number): boolean {
  return Math.floor(a / BEATS_PER_BAR) === Math.floor(b / BEATS_PER_BAR);
}

const motif = (...notes: [beat: number, step: number, length: number][]): MotifNote[] => notes.map(([beat, step, length]) => ({ beat, step, length }));

/**
 * The soundtrack's own written themes, which the composer develops over every chord. The names in the comments are the notes over Dm – B♭, the theme's first two chords.
 * Strong beats sit on chord tones, so the harmony never has to bend them.
 */
export const THEMES = {
  /** D – A | F – E | F | D: rises a fifth, sighs back down and holds; over Gm – A it ends on the C♯ that pulls home. */
  main: motif([0, 0, 2], [2, 4, 2], [4, 2, 3], [7, 1, 1], [8, -3, 4], [12, -5, 4]),
  /** F – G – A | B♭ – A – F: a warmer climb that settles, for the return after a wave is cleared. */
  home: motif([0, 2, 3], [3, 3, 1], [4, 4, 4], [8, 0, 2], [10, -1, 2], [12, -3, 4]),
  /** A – D | F | D – C – B♭: falls a fifth and turns darker; over A it becomes C♯ – B♭ – A. */
  dusk: motif([0, 4, 2], [2, 0, 2], [4, 2, 4], [8, 2, 2], [10, 1, 2], [12, 0, 4]),
  /** A – G – F – D | A – F – D: a slow fall that sinks onto the root, then falls again down the chord. */
  lament: motif([0, 4, 1], [1, 3, 1], [2, 2, 2], [4, 0, 4], [8, 4, 2], [10, 2, 2], [12, 0, 4]),
  /** D – F – A – F – E | A – F – E – F – D: rocks in uneven 3 + 3 + 2 like a cradle song. */
  cradle: motif([0, 0, 1.5], [1.5, 2, 1.5], [3, 4, 1], [4, 2, 2], [6, 1, 2], [8, 4, 1.5], [9.5, 2, 1.5], [11, 1, 1], [12, 2, 2], [14, 0, 2]),
  /** D – B♭ – A | A – F: opens with a wide leap up a sixth and sinks back like a held breath. */
  vigil: motif([0, 0, 2], [2, 5, 2], [4, 4, 4], [8, 4, 4], [12, 2, 4]),
};

/** The themes a section may take up; the warm return theme is kept for after a wave is cleared. */
const MELODIES = [THEMES.main, THEMES.dusk, THEMES.lament, THEMES.cradle, THEMES.vigil];
/** How often a section other than the theme brings a theme of its own, for contrast. */
const CONTRAST_CHANCE = 0.4;

/** Ways to restate a motif so it is recognisably the same idea without repeating verbatim. */
const VARIATIONS: ((m: MotifNote[], rng: Rng) => MotifNote[])[] = [
  (m) => m,
  (m) => m.map((n) => ({ ...n, step: n.step + 2 })),
  (m) => m.map((n) => ({ ...n, step: 2 * m[0].step - n.step })),
  (m, rng) => m.filter((_, i) => i === 0 || rng() < 0.7),
  // The same question with another theme's answer.
  (m, rng) => [...m.filter((n) => n.beat < BEATS_PER_BAR), ...pick(rng, Object.values(THEMES)).filter((n) => n.beat >= BEATS_PER_BAR)],
  // Backwards: the same rhythm with the notes in reverse order.
  (m) => m.map((n, i) => ({ ...n, step: m[m.length - 1 - i].step })),
  // Sequence: the first bar answered by itself a step lower.
  (m) => {
    const first = m.filter((n) => n.beat < BEATS_PER_BAR);
    return [...first, ...first.map((n) => ({ ...n, beat: n.beat + BEATS_PER_BAR, step: n.step - 1 }))];
  },
];

/** Writes the soundtrack one bar at a time, moving through sections and developing a motif over their chords instead of scattering random notes. */
/** Each champion's own two-bar tune, which takes over the melody while the champion lives, so the player hears who has come. */
export const LEITMOTIFS: Record<ChampionId, MotifNote[]> = {
  /** Aldric: a knight's fanfare rising by fourths and fifths. */
  aldric: [
    { beat: 0, step: 0, length: 2 },
    { beat: 2, step: 4, length: 1 },
    { beat: 3, step: 4, length: 1 },
    { beat: 4, step: 7, length: 3 },
    { beat: 8, step: 4, length: 2 },
    { beat: 10, step: 7, length: 4 },
  ],
  /** Elune: a gentle stepwise arch. */
  elune: [
    { beat: 0, step: 2, length: 2 },
    { beat: 2, step: 3, length: 1 },
    { beat: 3, step: 4, length: 3 },
    { beat: 8, step: 3, length: 2 },
    { beat: 10, step: 2, length: 4 },
  ],
  /** Kestrel: quick repeated notes, like wingbeats. */
  kestrel: [
    { beat: 0, step: 4, length: 1 },
    { beat: 1, step: 4, length: 1 },
    { beat: 2, step: 5, length: 1 },
    { beat: 3, step: 4, length: 1 },
    { beat: 4, step: 2, length: 2 },
    { beat: 8, step: 0, length: 2 },
  ],
  /** Varro the Stormcaller: wide leaps, like lightning. */
  stormcaller: [
    { beat: 0, step: 0, length: 1 },
    { beat: 1, step: 7, length: 2 },
    { beat: 4, step: 4, length: 2 },
    { beat: 6, step: -1, length: 2 },
    { beat: 8, step: 0, length: 4 },
  ],
  /** Ysolde the Hallowed Warden: slow and solemn, like a hymn. */
  warden: [
    { beat: 0, step: 0, length: 4 },
    { beat: 4, step: 2, length: 4 },
    { beat: 8, step: 2, length: 2 },
    { beat: 10, step: 1, length: 2 },
    { beat: 12, step: 0, length: 4 },
  ],
  /** Brannoc the Beastmaster: a low, stomping rhythm. */
  beastmaster: [
    { beat: 0, step: -3, length: 1 },
    { beat: 1, step: -3, length: 1 },
    { beat: 2, step: 0, length: 2 },
    { beat: 6, step: -3, length: 1 },
    { beat: 8, step: -3, length: 1 },
    { beat: 9, step: 0, length: 3 },
  ],
  /** Nyx the Shadow Queen: sparse notes off the beat, never landing where expected. */
  shadow: [
    { beat: 1, step: 4, length: 2 },
    { beat: 5, step: 3, length: 1 },
    { beat: 7, step: 4, length: 2 },
    { beat: 11, step: 1, length: 3 },
    { beat: 14, step: 0, length: 2 },
  ],
};

/** The bar that leads home after a wave is cleared: a falling line onto C♯ over A, so the theme's D minor arrives as a resolution. */
const CADENCE: MotifNote[] = [
  { beat: 0, step: 4, length: 2 },
  { beat: 2, step: 3, length: 1 },
  { beat: 3, step: 4, length: 1 },
  { beat: 4, step: 2, length: 4 },
];

/** Writes the soundtrack one bar at a time, moving through sections and developing a motif over their chords instead of scattering random notes. */
export class Composer {
  private inSection = 0;
  private inPhrase = 0;
  /** Phrases since the last champion arrived, so its leitmotif opens and then alternates with the soundtrack's own motif. */
  private phrases = 0;
  private heralded = 0;
  private section: SectionName = 'theme';
  private lead: Lead;
  private bassPattern: BassPattern = 'held';
  private accompaniment: Accompaniment;
  private motif: MotifNote[];
  private phrase: Placed[] = [];
  private champions: ChampionId[] = [];
  private cadence = false;
  private drone = false;
  private pad: number[] | null = null;
  /** Sections since the last quiet interlude. */
  private sinceInterlude = 0;
  /** Bars left until the music is fully back after an interlude. */
  private wake = 0;
  private drums: DrumStyle = 'war';
  private readonly parts: Style[];
  private part = 0;
  private style: Style;
  private ensemble: Ensemble = 'full';
  private bassVoice: BassVoice = 'pizzicato';

  constructor(
    private readonly rng: Rng,
    style: Style = DEFAULT_STYLE,
  ) {
    this.motif = THEMES.main;
    this.parts = style.parts ?? [style];
    this.style = this.parts[0];
    this.lead = this.style.leads[0];
    this.accompaniment = this.style.accompaniments[0];
    // A chamber piece opens on the piano alone.
    if (this.style.pad === 'chamber') this.ensemble = 'piano';
  }

  /** The champions alive right now; a newly arrived one is announced with its leitmotif from the next phrase, at most a bar away. */
  setChampions(ids: readonly ChampionId[]): void {
    const newcomer = ids.find((id) => !this.champions.includes(id));
    this.champions = [...new Set(ids)];
    if (!newcomer) return;
    this.phrases = 0;
    this.heralded = this.champions.indexOf(newcomer);
  }

  /** A wave was cleared: the next bar is a cadence that leads back into the theme. */
  resolve(): void {
    this.cadence = true;
  }

  /** The next bar; `intensity` (0–1) decides how busy the melody gets. */
  next(intensity: number): Bar {
    if (this.cadence) return this.cadenceBar();
    // Danger ends an interlude, and the slow return after one, at once.
    if (intensity >= LAYER_START.drums) this.wake = 0;
    if (this.section === 'interlude' && intensity >= LAYER_START.drums) this.enterSection('theme');
    if (this.inSection === SECTION_BARS) {
      // Only a calm return wakes slowly; danger breaking an interlude comes in at once.
      if (this.section === 'interlude') this.wake = WAKE_BARS;
      this.enterSection(this.following(intensity));
    }
    const { progression, melody: density } = SECTIONS[this.section];
    const root = progression[this.inSection % progression.length];
    if (this.inPhrase === 0) {
      const line = this.nextPhrase(density);
      const roots = [root, progression[(this.inSection + 1) % progression.length]];
      this.phrase = place(line, roots);
      // Leitmotifs stay plain, so they are recognised.
      if (!Object.values(LEITMOTIFS).includes(line)) {
        const after = this.inSection + MOTIF_BARS < SECTION_BARS ? progression[(this.inSection + MOTIF_BARS) % progression.length] : 0;
        this.phrase = this.ornament(this.phrase, after);
      }
    }
    const melody = this.render(this.phrase, this.inPhrase, root, this.inSection - this.inPhrase);
    if (intensity >= LAYER_START.drums) this.fill(melody, root, intensity);
    const chord = voicing(root);
    const pad = (this.pad = this.pad ? leadVoices(this.pad, chord) : chord);
    const next = progression[(this.inSection + 1) % progression.length];
    const stretch = this.inSection === SECTION_BARS - 1 ? SECTION_RIT : this.inPhrase === MOTIF_BARS - 1 ? PHRASE_RIT : 0;
    const bar = { section: this.section, style: this.style, lead: this.lead, chord, pad, bass: bassLine(this.bassPattern, chord, next), accompaniment: brokenChord(this.accompaniment, root).map((n) => ({ ...n, velocity: swell(this.inPhrase * BEATS_PER_BAR + n.beat, this.inSection - this.inPhrase) })), stretch, quiet: this.section === 'interlude', waking: this.wake / WAKE_BARS, drone: this.drone, descant: DESCANT.includes(this.section) && this.lead !== 'violin' && this.ensemble === 'full', ensemble: this.ensemble, bassVoice: this.bassVoice, drums: this.drums, melody };
    this.inSection++;
    this.inPhrase = (this.inPhrase + 1) % MOTIF_BARS;
    this.wake = Math.max(0, this.wake - 1);
    return bar;
  }

  private cadenceBar(): Bar {
    this.cadence = false;
    const root = DOMINANT;
    const chord = voicing(root);
    const pad = (this.pad = this.pad ? leadVoices(this.pad, chord) : chord);
    const bar = { section: this.section, style: this.style, lead: this.lead, chord, pad, bass: bassLine('held', chord, 0), accompaniment: brokenChord('rolled', root), stretch: CADENCE_RIT, quiet: false, waking: 0, drone: this.drone, descant: DESCANT.includes(this.section) && this.lead !== 'violin' && this.ensemble === 'full', ensemble: this.ensemble, bassVoice: this.bassVoice, drums: this.drums, melody: this.render(place(CADENCE, [root, root]), 0, root, 0) };
    this.enterSection('theme');
    this.motif = THEMES.home;
    return bar;
  }

  private render(phrase: Placed[], half: number, root: number, phraseStart: number): Note[] {
    const from = half * BEATS_PER_BAR;
    return phrase
      .filter((n) => n.beat >= from && n.beat < from + BEATS_PER_BAR)
      .map((n) => ({ beat: n.beat - from, midi: note(n.degree, root), length: n.length, velocity: swell(n.beat, phraseStart) }));
  }

  /**
   * Decorates a phrase the way a pianist would, with quick notes between its main ones: a run of eighths or sixteenths across a leap, a turn on a long note,
   * and a short run at the end that leads into the chord after it (`after`); a phrase that does not run on takes a breath instead.
   * Quick notes only take time from the end of the note before them and never fall on a strong beat.
   */
  private ornament(notes: Placed[], after: number): Placed[] {
    const out: Placed[] = [];
    notes.forEach((n, i) => {
      const o = notes[i + 1];
      const gap = o ? o.degree - n.degree : 0;
      const leap = o && Math.abs(gap) >= 2 && n.beat + n.length === o.beat && sameBar(n.beat, o.beat - 0.25);
      const count = Math.min(Math.abs(gap) - 1, 3);
      const unit = count === 1 ? 0.5 : 0.25;
      if (leap && o.beat - count * unit >= n.beat + 1 && this.rng() < RUN_CHANCE) {
        const fill = run(n.degree, o.degree, count, unit, o.beat);
        if (fill.every(offBeat)) return out.push({ ...n, length: fill[0].beat - n.beat }, ...fill);
      }
      if (n.length >= 3 && offBeat({ ...n, beat: n.beat + 1 }) && this.rng() < TURN_CHANCE) {
        const b = n.beat + 1;
        return out.push({ ...n, length: 1 }, { beat: b, degree: n.degree + 1, length: 0.25 }, { beat: b + 0.25, degree: n.degree, length: 0.25 }, { beat: b + 0.5, degree: n.degree - 1, length: 0.25 }, { beat: b + 0.75, degree: n.degree, length: n.length - 1.75 });
      }
      const last = !o;
      if (last && n.length >= 2 && n.beat + n.length === PHRASE_BEATS && this.rng() < BRIDGE_CHANCE) {
        const target = nearestChordTone(n.degree, after);
        const steps = Math.min(Math.abs(target - n.degree), 3);
        const end = n.beat + n.length;
        if (steps > 0) {
          const fill = run(n.degree, target, steps, steps === 1 ? 0.5 : 0.25, end);
          if (fill.every(offBeat)) return out.push({ ...n, length: fill[0].beat - n.beat }, ...fill);
        }
      }
      out.push(last && n.length >= BREATH + 1 ? { ...n, length: n.length - BREATH } : n);
    });
    return out;
  }

  private enterSection(name: SectionName): void {
    // The theme may come back as another theme, and other sections may bring their own, so long sessions don't circle a single idea.
    if ((name === 'theme' && this.rng() < 0.5) || (name !== 'theme' && SECTIONS[name].melody === 'full' && this.rng() < CONTRAST_CHANCE)) this.motif = pick(this.rng, MELODIES.filter((m) => m !== this.motif));
    this.section = name;
    this.sinceInterlude = name === 'interlude' ? 0 : this.sinceInterlude + 1;
    this.inSection = 0;
    this.part = (this.part + 1) % this.parts.length;
    this.style = this.parts[this.part];
    this.inPhrase = 0;
    const [main, ...others] = this.style.leads;
    this.lead = this.lead === main && others.length > 0 && this.rng() < OTHER_LEAD ? pick(this.rng, others) : main;
    if (this.style.pad === 'chamber') {
      // The piano and the strings take sections on their own now and then, but never twice in a row.
      this.ensemble = pick(this.rng, ENSEMBLES.filter((e) => e === 'full' || e !== this.ensemble));
      if (this.ensemble !== 'full') this.lead = this.ensemble === 'piano' ? 'piano' : 'violin';
      this.bassVoice = pick(this.rng, BASS_VOICES);
    } else this.ensemble = 'full';
    this.bassPattern = name === 'hollow' ? 'held' : pick(this.rng, BASS_PATTERNS);
    this.drone = name === 'hollow' || name === 'pedal' || this.rng() < DRONE_CHANCE;
    this.drums = pick(this.rng, DRUM_STYLES.filter((d) => d !== this.drums));
    const patterns = this.style.accompaniments;
    this.accompaniment = name === 'hollow' && patterns.includes('rolled') ? 'rolled' : pick(this.rng, patterns);
  }

  /** The section after this one: a quiet interlude once enough calm sections have played, otherwise one of the section's own successors. */
  private following(intensity: number): SectionName {
    if (this.sinceInterlude >= INTERLUDE_EVERY && intensity < LAYER_START.drums) return 'interlude';
    return pick(this.rng, SECTIONS[this.section].next);
  }

  private nextPhrase(density: Section['melody']): MotifNote[] {
    // Leitmotifs play whole and unvaried even in quiet sections, since recognising them is the point; several champions take turns.
    if (this.champions.length > 0 && this.phrases++ % 2 === 0) return LEITMOTIFS[this.champions[this.heralded++ % this.champions.length]];
    if (density === 'none') return [];
    let line = this.inSection === 0 ? this.motif : pick(this.rng, VARIATIONS)(this.motif, this.rng);
    if (this.inSection > 0 && this.rng() < RHYTHM_CHANCE) line = pick(this.rng, RHYTHM_VARIATIONS)(line, this.rng);
    if (this.inSection > 0 && this.rng() < REST_CHANCE) line = line.filter((n) => n.beat < BEATS_PER_BAR);
    return density === 'sparse' ? line.filter((_, i) => i % 2 === 0) : line;
  }

  /** Adds chord tones on free beats, so tension sounds busier while the motif still leads. */
  private fill(melody: Note[], root: number, intensity: number): void {
    const target = 3 + Math.ceil(intensity * 3);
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

/** A phrase's notes on the chords of its two bars, pulled onto chord tones on the strong beats and folded into the melody's range. */
function place(line: MotifNote[], roots: number[]): Placed[] {
  return line.map((n) => ({ beat: n.beat, degree: fold(roots[Math.floor(n.beat / BEATS_PER_BAR)] + harmonise(n.step, n.beat)), length: n.length }));
}

/** The chord tone of the triad on `root` closest to `degree` but not on it, within the melody's range: where a phrase-ending run should lead. */
function nearestChordTone(degree: number, root: number): number {
  let best = degree;
  for (let d = LOWEST; d <= HIGHEST; d++) if (d !== degree && [0, 2, 4].includes(mod7(d - root)) && (best === degree || Math.abs(d - degree) < Math.abs(best - degree))) best = d;
  return best;
}

function offBeat(n: { beat: number }): boolean {
  return n.beat % STRONG_BEAT !== 0;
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
