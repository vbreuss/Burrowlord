import type { Accompaniment, Lead } from './composer';

/** A direction the soundtrack can take; the composition stays generative, the style only picks its instruments, pace and how it reacts to danger. */
export interface Style {
  label: string;
  /** Seconds per beat when calm. */
  beat: number;
  /** How much faster the beat gets at full threat, as a fraction of `beat`. */
  rush: number;
  /** The first lead carries most sections; the others take a section now and then. */
  leads: Lead[];
  /** The piano left-hand patterns to choose from; none leaves the harmony to the pad. */
  accompaniments: Accompaniment[];
  motif: 'lyrical' | 'scattered';
  pad: 'synth' | 'strings';
  drone: number;
  /** How rising threat is heard: synth drums and arpeggios, or the piano itself striking low and running faster. */
  urgency: 'layers' | 'piano';
  /** A mix moves on to its next part at every section change, so the soundtrack switches between directions; the mix's own fields are its first part's. */
  parts?: Style[];
}

export type StyleName = 'before' | 'piano' | 'sparse' | 'strings' | 'musicbox' | 'mix';

const piano: Style = { label: 'Piano', beat: 0.75, rush: 0, leads: ['piano', 'bell', 'flute'], accompaniments: ['flowing', 'rocking', 'rolled'], motif: 'lyrical', pad: 'synth', drone: 0.05, urgency: 'layers' };
const strings: Style = { label: 'Piano and strings', beat: 0.8, rush: 0.15, leads: ['piano', 'flute'], accompaniments: ['flowing', 'rocking'], motif: 'lyrical', pad: 'strings', drone: 0.03, urgency: 'piano' };
const musicbox: Style = { label: 'Music box', beat: 0.7, rush: 0.1, leads: ['bell'], accompaniments: ['rolled', 'flowing'], motif: 'lyrical', pad: 'synth', drone: 0.05, urgency: 'layers' };

export const STYLES: Record<StyleName, Style> = {
  before: { label: 'Before: synth leads', beat: 0.75, rush: 0, leads: ['pluck', 'bell', 'flute'], accompaniments: [], motif: 'scattered', pad: 'synth', drone: 0.05, urgency: 'layers' },
  piano,
  sparse: { label: 'Slow, sparse piano', beat: 0.95, rush: 0.25, leads: ['piano'], accompaniments: ['rolled', 'rocking'], motif: 'lyrical', pad: 'synth', drone: 0.02, urgency: 'piano' },
  strings,
  musicbox,
  mix: { ...musicbox, label: 'Music box, piano, piano and strings', parts: [musicbox, piano, strings] },
};

/** The style the game plays. */
export const DEFAULT_STYLE = STYLES.mix;
