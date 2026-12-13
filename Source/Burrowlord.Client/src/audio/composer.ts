import type { Rng } from '../sim/rng';

/** D harmonic minor, D4 upwards (MIDI note numbers). */
export const SCALE = [62, 64, 65, 67, 69, 70, 73];

/** Dm – B♭ – Gm – A as the scale degrees of the chord roots: a brooding loop that resolves back to D minor through the dominant. */
export const PROGRESSION = [0, 5, 3, 4];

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

export interface Bar {
  chord: number[];
  bass: number;
  melody: Note[];
}

/** A note of a motif: `beat` counts across both bars, `step` is in scale degrees above the root of the chord it lands on. */
export interface MotifNote {
  beat: number;
  step: number;
  length: number;
}

/** The MIDI note of a scale degree; 0 is D4, 7 is D5, negative degrees go below D4. */
export function note(degree: number): number {
  const octave = Math.floor(degree / SCALE.length);
  return SCALE[degree - octave * SCALE.length] + 12 * octave;
}

/** Root, third and fifth of the triad on `root`, voiced low (lowest note G2 to F♯3) for the pad. */
export function voicing(root: number): number[] {
  const chord = [0, 2, 4].map((i) => note(root + i) - 24);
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

/** Writes the soundtrack one bar at a time, developing a motif over the chord loop instead of scattering random notes. */
export class Composer {
  private bar = 0;
  private motif: MotifNote[];
  private phrase: MotifNote[] = [];

  constructor(private readonly rng: Rng) {
    this.motif = makeMotif(rng);
  }

  next(tension: boolean): Bar {
    const index = this.bar++;
    const root = PROGRESSION[index % PROGRESSION.length];
    const half = index % MOTIF_BARS;
    if (half === 0) this.phrase = this.nextPhrase(index / MOTIF_BARS);
    const from = half * BEATS_PER_BAR;
    const melody = this.phrase
      .filter((n) => n.beat >= from && n.beat < from + BEATS_PER_BAR)
      .map((n) => ({ beat: n.beat - from, midi: note(fold(root + harmonise(n.step, n.beat))), length: n.length }));
    if (tension) this.fill(melody, root);
    const chord = voicing(root);
    return { chord, bass: chord[0] - 12, melody };
  }

  private nextPhrase(phrase: number): MotifNote[] {
    // Every eight bars the motif may give way to a fresh one, so long sessions don't circle a single idea.
    if (phrase > 0 && phrase % 4 === 0 && this.rng() < 0.5) this.motif = makeMotif(this.rng);
    if (phrase % 4 === 0) return this.motif;
    return pick(this.rng, VARIATIONS)(this.motif, this.rng);
  }

  /** Adds chord tones on free beats, so tension sounds busier while the motif still leads. */
  private fill(melody: Note[], root: number): void {
    const target = 3 + Math.floor(this.rng() * 3);
    while (melody.length < target) {
      const beat = Math.floor(this.rng() * BEATS_PER_BAR);
      if (melody.some((n) => n.beat === beat)) continue;
      melody.push({ beat, midi: note(fold(root + pick(this.rng, [0, 2, 4, 7]))), length: 1 });
    }
    melody.sort((a, b) => a.beat - b.beat);
  }
}

/** Pulls a step on a strong beat onto the nearest chord tone, so the melody agrees with the harmony where the ear listens hardest. */
function harmonise(step: number, beat: number): number {
  if (beat % STRONG_BEAT !== 0) return step;
  const within = ((step % 7) + 7) % 7;
  return step + [0, -1, 0, -1, 0, -1, 1][within];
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
