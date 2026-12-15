/** VSCO 2 Community Edition string notes in public/audio/strings/<instrument>, by MIDI note: about every third, from each instrument's lowest open string up. */
export const STRING_SAMPLES = {
  cello: { C2: 36, E2: 40, G2: 43, B2: 47, D3: 50, F3: 53, A3: 57, C4: 60, E4: 64, G4: 67, B4: 71, D5: 74, F5: 77 },
  pizzicato: { C2: 36, E2: 40, G2: 43, B2: 47, D3: 50, F3: 53, A3: 57, C4: 60, E4: 64, G4: 67, B4: 71, D5: 74, F5: 77 },
  violin: { G3: 55, C4: 60, E4: 64, G4: 67, A4: 69, C5: 72, E5: 76, G5: 79, A5: 81, C6: 84, E6: 88 },
  contrabass: { Fs1: 30, G1: 31, As1: 34, C2: 36, D2: 38, E2: 40, Fs2: 42, Gs2: 44, A2: 45, Cs3: 49, E3: 52, Gs3: 56, B3: 59 },
  contrabassPizzicato: { E1: 28, Fs1: 30, G1: 31, As1: 34, C2: 36, D2: 38, E2: 40, Fs2: 42, Gs2: 44, A2: 45, Cs3: 49, E3: 52, Gs3: 56, B3: 59 },
  tremolo: { G3: 55, B3: 59, D4: 62, Fs4: 66, A4: 69, C5: 72, E5: 76, G5: 79, B5: 83, D6: 86 },
} satisfies Record<string, Record<string, number>>;

export type StringInstrument = keyof typeof STRING_SAMPLES;
