import { createRng } from '../sim/rng';
import type { Grid } from '../sim/grid';
import type { ChampionId, GameEffect } from '../sim/types';
import { arpeggio, BEATS_PER_BAR, Composer, layerGains, midiToFreq, type Bar, type Lead } from './composer';
import type { Hearing } from './mix';
import { loadAudioSettings, saveAudioSettings, type AudioSettings } from './settings';
import { Sfx } from './sfx';

const BEAT = 0.75;
const BAR_SECONDS = BEAT * BEATS_PER_BAR;
const VOLUME = 0.55;
/** Up to 12 ms early or late and up to 20 % softer per note, so melody and bass don't sound quantised. */
const JITTER = 0.012;
const SOFTEST = 0.8;
/** How far the intensity may move per bar, so layers swell in and ebb away over a few bars instead of switching. */
const INTENSITY_STEP = 0.2;

/** Procedural ambient soundtrack and sound effects on separate volume buses; everything is synthesized, so there are no audio assets to ship. */
export class Music {
  readonly settings: AudioSettings = loadAudioSettings(localStorage);
  private threat = 0;
  private intensity = 0;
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
    this.update(bus === 'music' ? { music: volume, musicMuted: false } : { sfx: volume, sfxMuted: false });
  }

  /** The threat from 0 (calm) to 1 (the heart under siege); the music follows it over the next few bars. */
  setThreat(intensity: number): void {
    this.threat = intensity;
  }

  /** The sound effects, or null before audio has started or while they are silent, so callers can skip building sounds nobody hears. */
  sounds(): Sfx | null {
    return this.settings.sfxMuted || this.settings.sfx === 0 ? null : this.sfx;
  }

  /** The champions alive right now, whose leitmotifs join the melody. */
  setChampions(ids: readonly ChampionId[]): void {
    this.composer.setChampions(ids);
  }

  effect(e: GameEffect, grid: Pick<Grid, 'x' | 'y'>): void {
    if (e.type === 'waveCleared') this.composer.resolve();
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
      this.intensity += Math.max(-INTENSITY_STEP, Math.min(INTENSITY_STEP, this.threat - this.intensity));
      this.playBar(this.composer.next(this.intensity), this.nextBarTime, this.intensity);
      this.nextBarTime += BAR_SECONDS;
    }
  }

  private playBar(bar: Bar, t: number, intensity: number): void {
    for (const midi of bar.chord) this.pad(midiToFreq(midi), t, BAR_SECONDS);
    for (const n of bar.bass) {
      const length = n.length * BEAT * 0.9;
      this.tone('sine', midiToFreq(n.midi), this.humanize(t + n.beat * BEAT), length, 0.09 * this.velocity(), Math.min(0.4, length / 4), Math.min(1.5, length * 0.6));
    }
    for (const n of bar.melody) this.lead(bar.lead, midiToFreq(n.midi), this.humanize(t + n.beat * BEAT), n.length * BEAT, this.velocity());
    const layers = layerGains(intensity);
    if (layers.heartbeat > 0) {
      // Lub-dub on the first beat of each half bar, low enough to be felt more than heard.
      for (const beat of [0, 4]) {
        this.thump(t + beat * BEAT, 0.12 * layers.heartbeat);
        this.thump(t + (beat + 0.35) * BEAT, 0.07 * layers.heartbeat);
      }
    }
    if (layers.drums > 0) {
      for (let beat = 0; beat < BEATS_PER_BAR; beat += 2) this.drum(this.humanize(t + beat * BEAT), layers.drums * (beat % 4 === 0 ? 1 : 0.6));
    }
    if (layers.arpeggio > 0) {
      for (const n of arpeggio(bar.chord)) this.tone('triangle', midiToFreq(n.midi), this.humanize(t + n.beat * BEAT), n.length * BEAT, 0.018 * layers.arpeggio * this.velocity(), 0.005, n.length * BEAT, 0.5);
    }
    if (layers.tremolo > 0) this.tremolo(midiToFreq(bar.chord[2] + 24), t, BAR_SECONDS, 0.02 * layers.tremolo);
  }

  /** A soft, very low sine knock for the heartbeat. */
  private thump(t: number, peak: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(60, t);
    osc.frequency.exponentialRampToValueAtTime(35, t + 0.15);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(env).connect(this.dry);
    osc.start(t);
    osc.stop(t + 0.35);
  }

  /** Bowed-string trembling: two detuned saws through a lowpass, pulsed in volume eight times a second. */
  private tremolo(freq: number, t: number, length: number, peak: number): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq * 3;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.5);
    env.gain.setTargetAtTime(0, t + length - 0.3, 0.2);
    const pulse = ctx.createGain();
    pulse.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 8;
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(pulse.gain);
    filter.connect(pulse).connect(env).connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = 0.6;
    env.connect(send).connect(this.wet);
    const stop = t + length + 1;
    for (const detune of [-6, 6]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(t);
      osc.stop(stop);
    }
    lfo.start(t);
    lfo.stop(stop);
  }

  private pad(freq: number, t: number, length: number): void {
    this.tone('triangle', freq, t, length, 0.025, 1.8, 2.5, 0.6);
    this.tone('sine', freq * 1.003, t, length, 0.02, 1.8, 2.5, 0.6);
  }

  private humanize(t: number): number {
    return t + (Math.random() * 2 - 1) * JITTER;
  }

  private velocity(): number {
    return SOFTEST + Math.random() * (1 - SOFTEST);
  }

  private lead(lead: Lead, freq: number, t: number, length: number, velocity: number): void {
    switch (lead) {
      case 'pluck':
        this.tone('triangle', freq, t, length, 0.07 * velocity, 0.01, length, 0.9);
        this.tone('sine', freq * 2, t, length * 0.5, 0.02 * velocity, 0.01, length * 0.5, 0.9);
        break;
      case 'bell':
        // An inharmonic partial (×2.76) is what makes a sine sound struck rather than played.
        this.tone('sine', freq, t, length, 0.06 * velocity, 0.005, length * 1.5, 0.9);
        this.tone('sine', freq * 2.76, t, length * 0.5, 0.012 * velocity, 0.005, length * 0.5, 0.9);
        break;
      case 'flute': {
        const osc = this.tone('sine', freq, t, length, 0.055 * velocity, 0.12, 0.3, 0.7);
        this.tone('triangle', freq * 2, t, length, 0.006 * velocity, 0.15, 0.3, 0.7);
        this.vibrato(osc, freq, t, length);
        break;
      }
    }
  }

  private vibrato(osc: OscillatorNode, freq: number, t: number, length: number): void {
    const ctx = this.ctx!;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5;
    const depth = ctx.createGain();
    depth.gain.value = freq * 0.004;
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + length + 1);
  }

  private tone(type: OscillatorType, freq: number, t: number, length: number, peak: number, attack: number, release: number, wet = 0.3): OscillatorNode {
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
    return osc;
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
