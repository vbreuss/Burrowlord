import type { Rng } from '../sim/rng';

/** D harmonic minor, D4 upwards (MIDI note numbers). */
export const SCALE = [62, 64, 65, 67, 69, 70, 73];

/** Dm – B♭ – Gm – A: a brooding loop that resolves back to D minor through the dominant. */
export const PROGRESSION = [
  [50, 53, 57],
  [46, 50, 53],
  [43, 46, 50],
  [45, 49, 52],
];

export const BEATS_PER_BAR = 8;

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

export function composeBar(index: number, rng: Rng, tension: boolean): Bar {
  const chord = PROGRESSION[index % PROGRESSION.length];
  const count = tension ? 3 + Math.floor(rng() * 3) : Math.floor(rng() * 3);
  const beats = new Set<number>();
  while (beats.size < count) beats.add(Math.floor(rng() * BEATS_PER_BAR));
  const melody = [...beats]
    .sort((a, b) => a - b)
    .map((beat) => {
      const octave = rng() < 0.2 ? 12 : 0;
      return { beat, midi: SCALE[Math.floor(rng() * SCALE.length)] + octave, length: 1 + Math.floor(rng() * 2) };
    });
  return { chord, bass: chord[0] - 12, melody };
}

export function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
