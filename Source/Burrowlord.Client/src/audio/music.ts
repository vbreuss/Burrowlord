import { createRng } from '../sim/rng';
import type { Grid } from '../sim/grid';
import type { GameEffect } from '../sim/types';
import { BEATS_PER_BAR, Composer, midiToFreq, type Bar } from './composer';
import type { Hearing } from './mix';
import { loadAudioSettings, saveAudioSettings, type AudioSettings } from './settings';
import { Sfx } from './sfx';

const BEAT = 0.75;
const BAR_SECONDS = BEAT * BEATS_PER_BAR;
const VOLUME = 0.55;

/** Procedural ambient soundtrack and sound effects on separate volume buses; everything is synthesized, so there are no audio assets to ship. */
export class Music {
  readonly settings: AudioSettings = loadAudioSettings(localStorage);
  private tension = false;
  private ctx: AudioContext | null = null;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private sfx: Sfx | null = null;
  private dry!: GainNode;
  private wet!: GainNode;
  private nextBarTime = 0;
  /** Seeded per session, so each game gets its own motifs. */
  private readonly composer = new Composer(createRng(Math.floor(Math.random() * 2 ** 32)));

  constructor(private readonly hear: (x: number, y: number) => Hearing) {}

  /** Must be called from a user gesture, otherwise browsers keep the audio context suspended. */
  start(): void {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = VOLUME;
    const compressor = ctx.createDynamicsCompressor();
    master.connect(compressor).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.musicBus.connect(master);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(master);
    this.applyVolumes(0);
    this.sfx = new Sfx(ctx, this.sfxBus, this.hear);
    this.dry = ctx.createGain();
    this.dry.connect(this.musicBus);
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(3.5);
    this.wet = ctx.createGain();
    this.wet.connect(reverb).connect(this.musicBus);
    this.startDrone();
    this.nextBarTime = ctx.currentTime + 0.2;
    window.setInterval(() => this.schedule(), 250);
  }

  toggleMusic(): void {
    this.update({ musicMuted: !this.settings.musicMuted });
  }

  toggleSfx(): void {
    this.update({ sfxMuted: !this.settings.sfxMuted });
  }

  setVolume(bus: 'music' | 'sfx', volume: number): void {
    this.update({ [bus]: volume });
  }

  setTension(on: boolean): void {
    this.tension = on;
  }

  /** The sound effects, or null before audio has started or while they are silent, so callers can skip building sounds nobody hears. */
  sounds(): Sfx | null {
    return this.settings.sfxMuted || this.settings.sfx === 0 ? null : this.sfx;
  }

  effect(e: GameEffect, grid: Pick<Grid, 'x' | 'y'>): void {
    this.sounds()?.effect(e, grid);
  }

  private update(change: Partial<AudioSettings>): void {
    Object.assign(this.settings, change);
    saveAudioSettings(localStorage, this.settings);
    if (this.ctx) this.applyVolumes(0.05);
  }

  private applyVolumes(fade: number): void {
    const s = this.settings;
    const t = this.ctx!.currentTime;
    this.musicBus.gain.setTargetAtTime(s.musicMuted ? 0 : s.music, t, fade);
    this.sfxBus.gain.setTargetAtTime(s.sfxMuted ? 0 : s.sfx, t, fade);
  }

  private schedule(): void {
    const ctx = this.ctx!;
    while (this.nextBarTime < ctx.currentTime + 1.5) {
      this.playBar(this.composer.next(this.tension), this.nextBarTime, this.tension);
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
