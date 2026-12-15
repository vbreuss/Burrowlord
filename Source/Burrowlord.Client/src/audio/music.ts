import { createRng } from '../sim/rng';
import type { Grid } from '../sim/grid';
import type { ChampionId, GameEffect } from '../sim/types';
import { arpeggio, BEATS_PER_BAR, Composer, drumBeats, layerGains, midiToFreq, type Bar, type DrumVoice, type Lead } from './composer';
import type { Hearing } from './mix';
import { loadAudioSettings, saveAudioSettings, type AudioSettings } from './settings';
import { nearestSample, PIANO_SAMPLES, pianoSample } from './piano';
import { STRING_SAMPLES, type StringInstrument } from './strings';
import { Sfx } from './sfx';

const VOLUME = 0.55;
/** Up to 12 ms early or late and up to 20 % softer per note, so melody and bass don't sound quantised. */
const JITTER = 0.012;
const SOFTEST = 0.8;
/** How far the intensity may move per bar, so layers swell in and ebb away over a few bars instead of switching. */
const INTENSITY_STEP = 0.2;
/** Stretches the piano's overtones slightly sharp, as a stiff steel string does; perfectly harmonic partials sound like an organ. */
const INHARMONICITY = 0.0004;
/** Gain of a recorded piano note at full velocity, matched by ear to the rest of the mix. */
const PIANO_LEVEL = 0.3;
/** How much slower and softer the music comes back after a quiet interlude, easing to normal over its first bars. */
const WAKING_SLOWER = 0.3;
const WAKING_SOFTER = 0.6;
/** Gain of each recorded string instrument at full velocity. */
const CHAMBER_LEVELS: Record<StringInstrument, number> = { cello: 0.12, pizzicato: 0.2, violin: 0.12, contrabass: 0.15, contrabassPizzicato: 0.25, tremolo: 0.1 };

/** Procedural ambient soundtrack and sound effects on separate volume buses; everything is synthesized, so there are no audio assets to ship. */
export class Music {
  readonly settings: AudioSettings = loadAudioSettings(localStorage);
  private threat = 0;
  private intensity = 0;
  private ctx: AudioContext | null = null;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private sfx: Sfx | null = null;
  /** Everything but the drums, so the music can come back softly after an interlude while the drum keeps its level. */
  private level!: GainNode;
  private dry!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private droneGain!: GainNode;
  /** Recorded piano notes by name, filled in as they finish loading; until then the piano is synthesized. */
  private readonly pianoNotes = new Map<string, AudioBuffer>();
  /** Recorded string notes by instrument and name; strings that have not loaded yet stay silent. */
  private readonly stringNotes = new Map<string, AudioBuffer>();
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
    this.level = ctx.createGain();
    this.level.connect(this.musicBus);
    this.dry = ctx.createGain();
    this.dry.connect(this.level);
    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(3.5);
    this.wet = ctx.createGain();
    // Low notes stay dry, so bass, drone and drum keep their shape instead of washing into mud.
    const lowCut = ctx.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.frequency.value = 250;
    this.wet.connect(lowCut).connect(reverb).connect(this.level);
    this.noise = this.whiteNoise(0.05);
    this.loadPiano();
    this.loadStrings();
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
      const bar = this.composer.next(this.intensity);
      const beat = bar.style.beat * (1 - bar.style.rush * this.intensity) * (1 + WAKING_SLOWER * bar.waking);
      this.level.gain.linearRampToValueAtTime(1 - WAKING_SOFTER * bar.waking, this.nextBarTime);
      this.droneGain.gain.setTargetAtTime(bar.drone ? bar.style.drone : 0, this.nextBarTime, 2);
      this.playBar(bar, this.nextBarTime, this.intensity, beat);
      this.nextBarTime += beat * BEATS_PER_BAR * (1 + bar.stretch);
    }
  }

  private playBar(bar: Bar, t: number, intensity: number, beatLength: number): void {
    // Rubato: the bar slows evenly towards its end, by `stretch` of its length.
    const at = (beat: number) => t + beatLength * (beat + (bar.stretch * beat * beat) / BEATS_PER_BAR);
    const barLength = at(BEATS_PER_BAR) - t;
    if (!bar.quiet) {
      for (const midi of bar.pad) {
        if (bar.style.pad === 'strings') this.strings(midiToFreq(midi), t, barLength);
        else if (bar.style.pad === 'synth') this.pad(midiToFreq(midi), t, barLength);
      }
      const chamber = bar.style.pad === 'chamber';
      if (chamber && bar.ensemble !== 'piano') {
        // The pad's lowest voice moves by small steps, so it makes a singing cello line; its highest an octave up is the violin's descant.
        this.stringNote('cello', bar.pad[0], t, barLength, 0.9, 0.6, 0.8);
        if (bar.descant) this.stringNote('violin', bar.pad.at(-1)! + 12, t + beatLength, barLength - beatLength, 0.7, 1.2, 0.8);
        for (const n of bar.bass) {
          const start = this.humanize(at(n.beat));
          if (bar.bassVoice === 'contrabass') this.stringNote('contrabass', n.midi, start, n.length * beatLength * 0.95, this.velocity(), 0.15, 0.4);
          else if (bar.bassVoice === 'contrabassPizzicato') this.stringNote('contrabassPizzicato', n.midi, start, 2, this.velocity(), 0, 0.3);
          else this.stringNote('pizzicato', n.midi < 36 ? n.midi + 12 : n.midi, start, 2, this.velocity(), 0, 0.3);
        }
      }
      for (const n of chamber ? [] : bar.bass) {
        const length = n.length * beatLength * 0.9;
        this.tone('sine', midiToFreq(n.midi), this.humanize(at(n.beat)), length, 0.09 * this.velocity(), Math.min(0.4, length / 4), Math.min(1.5, length * 0.6));
      }
      for (const n of bar.accompaniment) {
        const velocity = this.velocity() * (n.velocity ?? 1);
        // Without the piano, the cellos pluck its broken chords.
        if (chamber && bar.ensemble === 'strings') this.stringNote('pizzicato', n.midi, this.humanize(at(n.beat)), Math.min(2, n.length * beatLength), 0.8 * velocity, 0, 0.3);
        else this.piano(midiToFreq(n.midi), this.humanize(at(n.beat)), n.length * beatLength, 0.35 * velocity);
      }
      for (const n of bar.melody) this.lead(bar.lead, midiToFreq(n.midi), this.humanize(at(n.beat)), n.length * beatLength, this.velocity() * (n.velocity ?? 1));
    }
    const layers = layerGains(intensity);
    const drums = bar.style.drums;
    if (layers.heartbeat > 0 && drums > 0) {
      // Lub-dub on the first beat of each half bar, low enough to be felt more than heard.
      for (const beat of [0, 4]) {
        this.thump(at(beat), 0.12 * layers.heartbeat * drums);
        this.thump(at(beat + 0.35), 0.07 * layers.heartbeat * drums);
      }
    }
    for (const { beat, strength, voice } of drumBeats(intensity, bar.drums)) if (drums > 0) this.drum(this.humanize(at(beat)), strength * drums, voice);
    if (bar.style.urgency === 'piano') {
      // The piano carries the danger too: low octaves strike each half bar, then a second hand starts running the chord.
      if (layers.drums > 0) {
        for (const beat of [0, 4]) for (const midi of [bar.chord[0] - 12, bar.chord[0] - 24]) this.piano(midiToFreq(midi), this.humanize(at(beat)), 4 * beatLength, 0.9 * layers.drums);
      }
      if (layers.arpeggio > 0) {
        for (const n of arpeggio(bar.chord)) this.piano(midiToFreq(n.midi - 12), this.humanize(at(n.beat)), n.length * beatLength, 0.3 * layers.arpeggio * this.velocity());
      }
    } else if (layers.arpeggio > 0) {
      for (const n of arpeggio(bar.chord)) this.tone('triangle', midiToFreq(n.midi), this.humanize(at(n.beat)), n.length * beatLength, 0.018 * layers.arpeggio * this.velocity(), 0.005, n.length * beatLength, 0.5);
    }
    if (layers.tremolo > 0 && bar.style.pad === 'chamber') for (const midi of bar.pad) this.stringNote('tremolo', midi + 12, t, barLength, layers.tremolo, 0.4, 0.5);
    else if (layers.tremolo > 0) this.tremolo(midiToFreq(bar.chord[2] + 24), t, barLength, 0.02 * layers.tremolo);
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
    osc.connect(env).connect(this.musicBus);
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

  /** A string section: detuned saws through a soft lowpass, bowed in slowly and left to swell into the reverb. */
  private strings(freq: number, t: number, length: number): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq * 3;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.018, t + 1.5);
    env.gain.setTargetAtTime(0, t + length - 0.5, 0.6);
    filter.connect(env).connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = 0.8;
    env.connect(send).connect(this.wet);
    for (const detune of [-8, 0, 8]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + length + 3);
    }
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
      case 'piano':
        // Held a little past its written length, so the melody sings legato.
        this.piano(freq, t, length + 0.4, 0.75 * velocity);
        break;
      case 'bell':
        // An inharmonic partial (×2.76) is what makes a sine sound struck rather than played.
        this.tone('sine', freq, t, length, 0.06 * velocity, 0.005, length * 1.5, 0.9);
        this.tone('sine', freq * 2.76, t, length * 0.5, 0.012 * velocity, 0.005, length * 0.5, 0.9);
        break;
      case 'violin':
        this.stringNote('violin', 69 + 12 * Math.log2(freq / 440), t, length + 0.2, velocity, 0.04, 0.25);
        break;
      case 'flute': {
        const osc = this.tone('sine', freq, t, length, 0.055 * velocity, 0.12, 0.3, 0.7);
        this.tone('triangle', freq * 2, t, length, 0.006 * velocity, 0.15, 0.3, 0.7);
        this.vibrato(osc, freq, t, length);
        break;
      }
    }
  }

  private loadPiano(): void {
    for (const name of Object.keys(PIANO_SAMPLES)) {
      fetch(`${import.meta.env.BASE_URL}audio/piano/${name}.mp3`)
        .then((r) => r.arrayBuffer())
        .then((data) => this.ctx!.decodeAudioData(data))
        .then((buffer) => this.pianoNotes.set(name, buffer))
        // A note that fails to load keeps the synthesized piano, so the music never goes silent.
        .catch(() => {});
    }
  }

  private loadStrings(): void {
    for (const [instrument, notes] of Object.entries(STRING_SAMPLES)) {
      for (const name of Object.keys(notes)) {
        const key = `${instrument}/${name}`;
        fetch(`${import.meta.env.BASE_URL}audio/strings/${key}.mp3`)
          .then((r) => r.arrayBuffer())
          .then((data) => this.ctx!.decodeAudioData(data))
          .then((buffer) => this.stringNotes.set(key, buffer))
          .catch(() => {});
      }
    }
  }

  /** A recorded string note held for `length` seconds, bowed in over `attack` and let go over `release`. */
  private stringNote(instrument: StringInstrument, midi: number, t: number, length: number, velocity: number, attack: number, release: number): void {
    const { name, rate } = nearestSample(STRING_SAMPLES[instrument], midi);
    const buffer = this.stringNotes.get(`${instrument}/${name}`);
    if (!buffer) return;
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const env = ctx.createGain();
    const peak = CHAMBER_LEVELS[instrument] * velocity;
    env.gain.setValueAtTime(attack > 0 ? 0 : peak, t);
    if (attack > 0) env.gain.linearRampToValueAtTime(peak, t + attack);
    env.gain.setTargetAtTime(0, t + Math.max(attack, length), release / 3);
    source.connect(env).connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = 0.6;
    env.connect(send).connect(this.wet);
    source.start(t);
    source.stop(t + length + release + 0.5);
  }

  /** A recorded grand piano note, pitched from the nearest sample; softer notes are also darker, as on a real piano. Falls back to synthesis until the samples have loaded. */
  private piano(freq: number, t: number, length: number, velocity: number): void {
    const { name, rate } = pianoSample(69 + 12 * Math.log2(freq / 440));
    const buffer = this.pianoNotes.get(name);
    if (!buffer) return this.synthPiano(freq, t, length, velocity);
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200 + 9000 * velocity ** 2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(PIANO_LEVEL * velocity, t);
    env.gain.setTargetAtTime(0, t + length, 0.15);
    source.connect(filter).connect(env).connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = 0.5;
    env.connect(send).connect(this.wet);
    source.start(t);
    source.stop(t + length + 1);
  }

  /** Struck-string piano: stretched partials that fade faster the higher they are, so a note starts bright and mellows as it rings, over a short hammer knock. Low notes ring longer, and the damper falls after `length`. */
  private synthPiano(freq: number, t: number, length: number, velocity: number): void {
    const ctx = this.ctx!;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.09 * velocity, t);
    env.gain.setTargetAtTime(0, t + length, 0.12);
    env.connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = 0.5;
    env.connect(send).connect(this.wet);
    const stop = t + length + 1;
    const ring = Math.min(4, Math.max(0.8, 2.2 * Math.sqrt(220 / freq)));
    for (let n = 1; n <= 6; n++) {
      const partial = n * freq * Math.sqrt(1 + INHARMONICITY * n * n);
      if (partial > 8000) break;
      const gain = ctx.createGain();
      // Harder strikes bring out more of the upper partials.
      const peak = velocity ** ((n - 1) * 0.4) / n ** 1.5;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.004);
      gain.gain.setTargetAtTime(0, t + 0.004, ring / n ** 0.8);
      gain.connect(env);
      // Two slightly detuned strings on the fundamental beat gently against each other, as a piano's unison strings do.
      for (const detune of n === 1 ? [-1.5, 1.5] : [0]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = partial;
        osc.detune.value = detune;
        osc.connect(gain);
        osc.start(t);
        osc.stop(stop);
      }
    }
    const hammer = ctx.createBufferSource();
    hammer.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = Math.min(6000, freq * 4);
    const knock = ctx.createGain();
    knock.gain.setValueAtTime(0.25 * velocity, t);
    knock.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    hammer.connect(filter).connect(knock).connect(env);
    hammer.start(t);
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

  /** A low drum or a higher tom: a sine whose pitch drops as the skin settles. The tek is the dry click of a hand on a frame drum's rim. */
  private drum(t: number, strength: number, voice: DrumVoice = 'low'): void {
    const ctx = this.ctx!;
    if (voice === 'tek') {
      const click = ctx.createBufferSource();
      click.buffer = this.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 2500;
      filter.Q.value = 1.5;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.5 * strength, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      click.connect(filter).connect(env).connect(this.musicBus);
      click.start(t);
      return;
    }
    const [from, to, decay] = voice === 'mid' ? [200, 110, 0.3] : [110, 38, 0.5];
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + decay / 2);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.35 * strength, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + decay);
    osc.connect(env).connect(this.musicBus);
    osc.start(t);
    osc.stop(t + decay + 0.1);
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
    gain.gain.value = 0;
    this.droneGain = gain;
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

  private whiteNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /**
   * A hall's response: a short pre-delay so notes keep their attack, a few early reflections that differ between the ears,
   * then a tail that fades and grows darker as it goes, as a real room absorbs the highs first.
   */
  private impulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const preDelay = Math.floor(rate * 0.02);
    const buffer = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let k = 0; k < 6; k++) data[preDelay + Math.floor(rate * (0.008 + Math.random() * 0.06))] += (Math.random() < 0.5 ? -1 : 1) * 0.6 * (1 - k / 6);
      let damped = 0;
      for (let i = preDelay; i < length; i++) {
        const progress = (i - preDelay) / (length - preDelay);
        damped += (0.9 - 0.75 * progress) * (Math.random() * 2 - 1 - damped);
        data[i] += 1.3 * damped * (1 - progress) ** 3;
      }
    }
    return buffer;
  }
}
