import type { Grid } from '../sim/grid';
import type { BuildingKind, GameEffect, Resource } from '../sim/types';
import { midiToFreq } from './composer';
import { placeSound, VoiceLimiter, type Hearing } from './mix';

type FireSound = 'twang' | 'hum' | 'thump' | 'boom' | 'whoosh' | 'roar' | 'zing' | 'zap' | 'rail';

const FIRE_SOUND: Partial<Record<BuildingKind, FireSound>> = {
  bonetower: 'twang',
  hextower: 'hum',
  mortar: 'thump',
  drum: 'boom',
  magma: 'whoosh',
  flue: 'roar',
  geyser: 'whoosh',
  prism: 'zing',
  eye: 'zap',
  spear: 'rail',
};

/** Notes from the soundtrack's D minor, so deliveries chime along with the music. */
const CLINK_MIDI: Record<Resource, number> = { stone: 74, fungus: 77, iron: 79, souls: 81, gold: 86, crystal: 93 };

/** Short synthesized sound effects, placed in the stereo field by where on the map they happen. */
export class Sfx {
  private readonly limiter = new VoiceLimiter();
  private readonly noiseBuffer: AudioBuffer;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
    private readonly hear: (x: number, y: number) => Hearing,
  ) {
    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  effect(e: GameEffect, grid: Pick<Grid, 'x' | 'y'>): void {
    const t = this.ctx.currentTime;
    switch (e.type) {
      case 'pickup': {
        const v = this.voice('pickup', 0.12, e.x, e.y);
        if (v) this.sweep(v, 'square', 700, 1500, t, 0.12, 0.12);
        return;
      }
      case 'drop': {
        const v = this.voice('drop', 0.1, e.x, e.y);
        if (v) this.sweep(v, 'square', 500, 220, t, 0.1, 0.12);
        return;
      }
      case 'spell': {
        if (e.spell === 'heartfire') {
          const v = this.voice('heartfire', 1.5);
          if (!v) return;
          this.burst(v, t, 0.9, 0.5, 'lowpass', 2000, 120, 0.05);
          this.sweep(v, 'sine', 160, 35, t, 1.4, 0.5, 600);
          this.sweep(v, 'sawtooth', 300, 1200, t, 0.4, 0.08);
          return;
        }
        const v = this.voice('spell', 0.4, e.x, e.y);
        if (!v) return;
        this.burst(v, t, e.spell === 'cavein' || e.spell === 'upheaval' ? 0.4 : e.spell === 'deluge' ? 0.6 : 0.15, 0.4, 'lowpass', 6000);
        if (e.spell === 'unveil') this.sweep(v, 'sine', 600, 1800, t, 0.5, 0.12);
        else if (e.spell === 'reclaim') this.sweep(v, 'triangle', 1200, 300, t, 0.35, 0.14);
        else if (e.spell === 'deluge') this.sweep(v, 'sine', 900, 200, t, 0.6, 0.12);
        else if (e.spell === 'upheaval') this.sweep(v, 'sawtooth', 120, 40, t, 0.5, 0.16);
        else if (e.spell === 'surge') this.sweep(v, 'sawtooth', 200, 900, t, 0.4, 0.1);
        else this.sweep(v, 'square', e.spell === 'snare' ? 500 : 1400, e.spell === 'snare' ? 150 : 200, t, 0.3, 0.1);
        return;
      }
      case 'broke': {
        const v = this.voice('broke', 0.35, grid.x(e.tile), grid.y(e.tile));
        if (!v) return;
        this.burst(v, t, 0.35, 0.3, 'lowpass', 900);
        this.burst(v, t, 0.12, 0.15, 'bandpass', 2200);
        this.sweep(v, 'sine', 140, 50, t, 0.25, 0.25, 400);
        return;
      }
      case 'deliver': {
        const v = this.voice('deliver', 0.25, e.x, e.y);
        if (!v) return;
        const f = midiToFreq(CLINK_MIDI[e.resource]);
        this.sweep(v, 'sine', f, f, t, 0.25, 0.05, 8000);
        this.sweep(v, 'sine', f * 2.76, f * 2.76, t, 0.12, 0.02, 8000);
        return;
      }
      case 'strike':
        if (e.tower) this.fire(e.tower, e.x, e.y, t);
        return;
      case 'pulse':
        this.fire('drum', e.x, e.y, t);
        return;
      case 'awakening': {
        const v = this.voice('awakening', 0.9, e.x, e.y);
        if (!v) return;
        this.fire(e.tower, e.x, e.y, t);
        this.sweep(v, 'sawtooth', 220, 880, t, 0.5, 0.06, 3000);
        this.sweep(v, 'sine', 110, 55, t + 0.1, 0.7, 0.3, 600);
        this.burst(v, t, 0.5, 0.2, 'bandpass', 600, 3000, 0.1);
        return;
      }
      case 'hit': {
        const v = this.voice('hit', 0.1, e.x, e.y);
        if (!v) return;
        this.burst(v, t, 0.08, 0.25, 'lowpass', 1200);
        this.sweep(v, 'sine', 180, 70, t, 0.1, 0.2, 800);
        return;
      }
      case 'death': {
        if (e.faction !== 'hero') return;
        const v = this.voice('death', 0.3, e.x, e.y);
        if (!v) return;
        this.sweep(v, 'square', 420, 90, t, 0.3, 0.1);
        this.burst(v, t, 0.12, 0.15, 'lowpass', 6000);
        return;
      }
      case 'coreHit': {
        const v = this.voice('coreHit', 0.5);
        if (!v) return;
        this.sweep(v, 'sine', 110, 38, t, 0.5, 0.63, 600);
        this.burst(v, t, 0.35, 0.3, 'lowpass', 6000);
        return;
      }
      case 'waveStart': {
        const v = this.voice('waveStart', 2.2);
        if (!v) return;
        this.horn(v, 146.83, t);
        this.horn(v, 220, t + 0.05);
        return;
      }
      case 'waveCleared': {
        if (!e.perfect) return;
        const v = this.voice('perfect', 1.2);
        if (!v) return;
        [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => this.sweep(v, 'triangle', f, f, t + k * 0.09, 0.5, 0.12, 4000));
        return;
      }
      case 'command': {
        const v = this.voice('command', 0.8, e.x, e.y);
        if (!v) return;
        this.sweep(v, 'triangle', 330, 660, t, 0.35, 0.12, 3000);
        this.burst(v, t, 0.15, 0.2, 'bandpass', 1500);
        return;
      }
      case 'relicDropped': {
        const v = this.voice('relic', 1.4, e.x, e.y);
        if (!v) return;
        [880, 1174.66, 1567.98].forEach((f, k) => this.sweep(v, 'sine', f, f * 1.01, t + k * 0.12, 0.9, 0.1, 6000));
        return;
      }
      case 'buffBroken': {
        const v = this.voice('buffBroken', 1.2, e.x, e.y);
        if (!v) return;
        this.burst(v, t, 0.3, 0.35, 'highpass', 2500);
        this.sweep(v, 'sawtooth', 880, 220, t, 0.9, 0.08, 3000);
        this.sweep(v, 'sawtooth', 1320, 330, t + 0.04, 0.9, 0.05, 3000);
        this.sweep(v, 'sine', 110, 40, t, 0.6, 0.4, 600);
        return;
      }
      case 'swallow': {
        const v = this.voice('swallow', 0.45, e.x, e.y);
        if (!v) return;
        this.burst(v, t, 0.15, 0.3, 'lowpass', 1400, 300);
        this.sweep(v, 'sine', 260, 70, t + 0.05, 0.35, 0.35, 700);
        return;
      }
      case 'gulp': {
        const v = this.voice('gulp', 0.5, e.x, e.y);
        if (!v) return;
        this.sweep(v, 'sine', 90, 180, t, 0.12, 0.35, 600);
        this.sweep(v, 'sine', 160, 55, t + 0.14, 0.3, 0.35, 500);
        this.burst(v, t + 0.14, 0.2, 0.15, 'lowpass', 500);
        return;
      }
      case 'spit': {
        const v = this.voice('spit', 0.3, e.x, e.y);
        if (!v) return;
        this.burst(v, t, 0.25, 0.25, 'bandpass', 2400, 700);
        this.sweep(v, 'square', 200, 420, t, 0.12, 0.05, 1200);
        return;
      }
      case 'built': {
        const v = this.voice('built', 0.6, e.x, e.y);
        if (!v) return;
        this.note(v, 1318.5, t, 0.4, 0.06, 'sine');
        this.note(v, 1975.5, t + 0.09, 0.5, 0.05, 'sine');
        return;
      }
    }
  }

  /** A pick striking rock, timed to the Digling's swing. */
  dig(x: number, y: number): void {
    const v = this.voice('dig', 0.05, x, y);
    if (!v) return;
    const t = this.ctx.currentTime;
    this.burst(v, t, 0.05, 0.12, 'highpass', 1800);
    this.sweep(v, 'triangle', 1400, 900, t, 0.04, 0.05, 6000);
  }

  click(): void {
    const v = this.voice('click', 0.03);
    if (v) this.sweep(v, 'triangle', 1800, 1200, this.ctx.currentTime, 0.03, 0.05, 6000);
  }

  sting(): void {
    const v = this.voice('sting', 2);
    if (!v) return;
    const t = this.ctx.currentTime;
    [62, 61, 58].forEach((midi, k) => this.note(v, midiToFreq(midi), t + k * 0.25, 0.4, 0.08));
    this.note(v, midiToFreq(38), t + 0.75, 1.4, 0.18, 'sine');
  }

  private fire(tower: BuildingKind, x: number, y: number, t: number): void {
    const sound = FIRE_SOUND[tower];
    if (!sound) return;
    const v = this.voice(`fire:${sound}`, 0.4, x, y);
    if (!v) return;
    switch (sound) {
      case 'twang':
        this.sweep(v, 'sawtooth', 420, 380, t, 0.18, 0.07, 1800);
        return;
      case 'hum':
        this.sweep(v, 'sawtooth', 140, 120, t, 0.3, 0.06, 600);
        this.sweep(v, 'sine', 282, 240, t, 0.3, 0.04, 2000);
        return;
      case 'thump':
        this.sweep(v, 'sine', 120, 40, t, 0.35, 0.35, 600);
        this.burst(v, t, 0.2, 0.2, 'lowpass', 400);
        return;
      case 'boom':
        this.sweep(v, 'sine', 75, 32, t, 0.6, 0.5, 300);
        this.sweep(v, 'triangle', 150, 60, t, 0.12, 0.15, 500);
        this.burst(v, t, 0.3, 0.25, 'lowpass', 220);
        return;
      case 'whoosh':
        this.burst(v, t, 0.4, 0.25, 'bandpass', 400, 1800, 0.08);
        return;
      case 'roar':
        this.sweep(v, 'sawtooth', 70, 50, t, 0.45, 0.1, 500);
        this.burst(v, t, 0.45, 0.3, 'lowpass', 300, 1400, 0.06);
        return;
      case 'zing':
        this.sweep(v, 'sine', 1800, 2600, t, 0.15, 0.06, 8000);
        this.sweep(v, 'sine', 3600, 5200, t, 0.1, 0.02, 8000);
        return;
      case 'zap':
        this.sweep(v, 'square', 1400, 180, t, 0.12, 0.06, 4000);
        this.burst(v, t, 0.06, 0.08, 'highpass', 3000);
        return;
      case 'rail':
        this.burst(v, t, 0.05, 0.2, 'highpass', 2500);
        this.sweep(v, 'sawtooth', 900, 260, t, 0.22, 0.05, 3000);
        return;
    }
  }

  private horn(to: AudioNode, freq: number, t: number): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq * 0.94, t);
    osc.frequency.linearRampToValueAtTime(freq, t + 0.12);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.07, t + 0.15);
    env.gain.setTargetAtTime(0, t + 1, 0.25);
    osc.connect(filter).connect(env).connect(to);
    osc.start(t);
    osc.stop(t + 2.2);
  }

  /** A gain and panner for one sound, or null when it is out of earshot or too many like it are playing. Without a position it plays centred at full volume. */
  private voice(kind: string, length: number, x?: number, y?: number): AudioNode | null {
    const place = x === undefined || y === undefined ? { pan: 0, gain: 1 } : placeSound(this.hear(x, y));
    if (!place || !this.limiter.allow(kind, this.ctx.currentTime, length)) return null;
    const gain = this.ctx.createGain();
    gain.gain.value = place.gain;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = place.pan;
    gain.connect(panner).connect(this.out);
    return gain;
  }

  private sweep(to: AudioNode, type: OscillatorType, from: number, end: number, t: number, length: number, peak: number, cutoff = 2500): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(end, t + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(peak, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + length);
    const filter = ctx.createBiquadFilter();
    filter.frequency.value = cutoff;
    osc.connect(filter).connect(env).connect(to);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  /** Filtered noise from the shared buffer, started at a random point so repeats don't sound identical. */
  private burst(to: AudioNode, t: number, length: number, peak: number, type: BiquadFilterType, freq: number, freqEnd = freq, attack = 0): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    filter.frequency.exponentialRampToValueAtTime(freqEnd, t + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(attack > 0 ? 0.001 : peak, t);
    if (attack > 0) env.gain.exponentialRampToValueAtTime(peak, t + attack);
    env.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(filter).connect(env).connect(to);
    src.start(t, Math.random() * (this.noiseBuffer.duration - length));
    src.stop(t + length + 0.05);
  }

  private note(to: AudioNode, freq: number, t: number, length: number, peak: number, type: OscillatorType = 'triangle'): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.exponentialRampToValueAtTime(peak, t + 0.02);
    env.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(env).connect(to);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }
}
