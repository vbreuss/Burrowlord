/** Salamander Grand Piano notes in public/audio/piano, by MIDI note: every minor third from C2 up, sparser below where only the low threat octaves play. */
export const PIANO_SAMPLES: Record<string, number> = {
  A0: 21,
  Ds1: 27,
  A1: 33,
  C2: 36,
  Ds2: 39,
  Fs2: 42,
  A2: 45,
  C3: 48,
  Ds3: 51,
  Fs3: 54,
  A3: 57,
  C4: 60,
  Ds4: 63,
  Fs4: 66,
  A4: 69,
  C5: 72,
  Ds5: 75,
  Fs5: 78,
  A5: 81,
  C6: 84,
};

/** The recorded note closest to `midi` (which may be fractional), and how much faster to play it to land on `midi`. */
export function pianoSample(midi: number): { name: string; rate: number } {
  let best = '';
  for (const [name, note] of Object.entries(PIANO_SAMPLES)) if (!best || Math.abs(note - midi) < Math.abs(PIANO_SAMPLES[best] - midi)) best = name;
  return { name: best, rate: 2 ** ((midi - PIANO_SAMPLES[best]) / 12) };
}
