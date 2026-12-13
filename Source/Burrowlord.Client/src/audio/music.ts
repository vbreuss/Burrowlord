import { createRng } from '../sim/rng';
import type { GameEffect } from '../sim/types';
import { BEATS_PER_BAR, composeBar, midiToFreq, type Bar } from './composer';

const BEAT = 0.75;
const BAR_SECONDS = BEAT * BEATS_PER_BAR;
const VOLUME = 0.55;
const MUTED_KEY = 'burrowlord.musicMuted';
const CUE_GAP = 0.08;

/** Procedural ambient soundtrack; everything is synthesized, so there are no audio assets to ship. */
export class Music {
  muted = localStorage.getItem(MUTED_KEY) === '1';
  private tension = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private dry!: GainNode;
  private wet!: GainNode;
  private bar = 0;
  private nextBarTime = 0;
  private readonly rng = createRng(7);
  private readonly lastCue = new Map<GameEffect['type'], number>();
  private noiseBuffer: AudioBuffer | null = null;

  /** Must be called from a user gesture, otherwise browsers keep the audio context suspended. */
  start(): void {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : VOLUME;
    const compressor = ctx.createDynamicsCompressor();
    this.master.connect(compressor).connect(ctx.destination);
    this.dry = ctx.createGain();
    this.dry.connect(this.master);
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(3.5);
    this.wet = ctx.createGain();
    this.wet.connect(reverb).connect(this.master);
    this.startDrone();
    this.nextBarTime = ctx.currentTime + 0.2;
    window.setInterval(() => this.schedule(), 250);
  }

  toggleMute(): void {
    this.muted = !this.muted;
    localStorage.setItem(MUTED_KEY, this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : VOLUME, this.ctx.currentTime, 0.3);
  }

  setTension(on: boolean): void {
    this.tension = on;
  }

  /** A short cue for what just happened: a squeak when a creature is grabbed, a pop when dropped, a boom when the Core is hit, and so on. */
  effect(e: GameEffect): void {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    if (e.type === 'pickup') this.chirp(700, 1500, t, 0.12, 0.12);
    else if (e.type === 'drop') this.chirp(500, 220, t, 0.1, 0.12);
    else if (e.type === 'spell') {
      this.noise(t, e.spell === 'cavein' ? 0.4 : 0.15, 0.4);
      this.chirp(e.spell === 'snare' ? 500 : 1400, e.spell === 'snare' ? 150 : 200, t, 0.3, 0.1);
    } else if (e.type === 'death' && e.faction === 'hero' && this.due('death', t)) {
      this.chirp(420, 90, t, 0.3, 0.1);
      this.noise(t, 0.12, 0.15);
    } else if (e.type === 'coreHit' && this.due('coreHit', t)) {
      this.drum(t, 1.8);
      this.noise(t, 0.35, 0.3);
    } else if (e.type === 'waveStart' && this.due('waveStart', t)) {
      this.horn(146.83, t);
      this.horn(220, t + 0.05);
    } else if (e.type === 'built' && this.due('built', t)) {
      this.tone('sine', 1318.5, t, 0.4, 0.06, 0.005, 0.4, 0.6);
      this.tone('sine', 1975.5, t + 0.09, 0.5, 0.05, 0.005, 0.5, 0.6);
    }
  }

  /** Throttles a cue so a burst of the same event plays it once. */
  private due(cue: GameEffect['type'], t: number): boolean {
    if (t - (this.lastCue.get(cue) ?? -Infinity) < CUE_GAP) return false;
    this.lastCue.set(cue, t);
    return true;
  }

  private horn(freq: number, t: number): void {
    const ctx = this.ctx!;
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
    osc.connect(filter).connect(env);
    env.connect(this.dry);
    env.connect(this.wet);
    osc.start(t);
    osc.stop(t + 2.2);
  }

  private chirp(from: number, to: number, t: number, length: number, peak: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(peak, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + length);
    const filter = ctx.createBiquadFilter();
    filter.frequency.value = 2500;
    osc.connect(filter).connect(env).connect(this.dry);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  private noise(t: number, length: number, peak: number): void {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) {
      this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const env = ctx.createGain();
    env.gain.setValueAtTime(peak, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(env).connect(this.dry);
    src.start(t);
    src.stop(t + length);
  }

  private schedule(): void {
    const ctx = this.ctx!;
    while (this.nextBarTime < ctx.currentTime + 1.5) {
      this.playBar(composeBar(this.bar++, this.rng, this.tension), this.nextBarTime, this.tension);
      this.nextBarTime += BAR_SECONDS;
    }
  }

  private playBar(bar: Bar, t: number, tension: boolean): void {
    for (const midi of bar.chord) this.pad(midiToFreq(midi), t, BAR_SECONDS);
    this.tone('sine', midiToFreq(bar.bass), t, BAR_SECONDS * 0.9, 0.09, 0.4, 1.5);
    for (const n of bar.melody) this.pluck(midiToFreq(n.midi), t + n.beat * BEAT, n.length * BEAT);
    if (tension) {
      for (let beat = 0; beat < BEATS_PER_BAR; beat += 2) this.drum(t + beat * BEAT, beat % 4 === 0 ? 1 : 0.6);
    }
  }

  private pad(freq: number, t: number, length: number): void {
    this.tone('triangle', freq, t, length, 0.025, 1.8, 2.5, 0.6);
    this.tone('sine', freq * 1.003, t, length, 0.02, 1.8, 2.5, 0.6);
  }

  private pluck(freq: number, t: number, length: number): void {
    this.tone('triangle', freq, t, length, 0.07, 0.01, length, 0.9);
    this.tone('sine', freq * 2, t, length * 0.5, 0.02, 0.01, length * 0.5, 0.9);
  }

  private tone(type: OscillatorType, freq: number, t: number, length: number, peak: number, attack: number, release: number, wet = 0.3): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + attack);
    env.gain.setTargetAtTime(0, t + Math.max(attack, length - release), release / 3);
    osc.connect(env);
    env.connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = wet;
    env.connect(send).connect(this.wet);
    osc.start(t);
    osc.stop(t + length + release + 1);
  }

  private drum(t: number, strength: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.35 * strength, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    osc.connect(env).connect(this.dry);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  private startDrone(): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const depth = ctx.createGain();
    depth.gain.value = 140;
    lfo.connect(depth).connect(filter.frequency);
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    filter.connect(gain).connect(this.dry);
    gain.connect(this.wet);
    for (const [freq, detune] of [[36.71, 0], [73.42, 7], [73.42, -7]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start();
    }
    lfo.start();
  }

  private impulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
    return buffer;
  }
}
