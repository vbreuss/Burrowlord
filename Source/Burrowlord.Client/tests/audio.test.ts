import { describe, expect, it } from 'vitest';
import { PIANO_SAMPLES, pianoSample } from '../src/audio/piano';
import { STRING_SAMPLES } from '../src/audio/strings';
import { AUDIBLE_SCREEN, HALF_VOLUME_DISTANCE, MAX_PAN, placeSound, VoiceLimiter } from '../src/audio/mix';
import { AUDIO_KEY, DEFAULT_AUDIO, LEGACY_MUTED_KEY, loadAudioSettings, saveAudioSettings } from '../src/audio/settings';

function storage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe('VoiceLimiter', () => {
  it('drops a sound started too soon after the last one of its kind', () => {
    const v = new VoiceLimiter(4, 0.06);
    expect(v.allow('hit', 0, 0.1)).toBe(true);
    expect(v.allow('hit', 0.05, 0.1), 'inside the minimum gap').toBe(false);
    expect(v.allow('hit', 0.06, 0.1)).toBe(true);
  });

  it('keeps each kind to its voice cap until voices finish', () => {
    const v = new VoiceLimiter(2, 0.01);
    expect(v.allow('fire', 0, 1)).toBe(true);
    expect(v.allow('fire', 0.1, 1)).toBe(true);
    expect(v.allow('fire', 0.2, 1), 'both voices still playing').toBe(false);
    expect(v.allow('dig', 0.2, 1), 'other kinds have their own voices').toBe(true);
    expect(v.allow('fire', 1.05, 1), 'the first voice has ended').toBe(true);
  });

  it('does not let a dropped request delay the next one', () => {
    const v = new VoiceLimiter(1, 0.06);
    expect(v.allow('hit', 0, 0.5)).toBe(true);
    expect(v.allow('hit', 0.45, 0.5)).toBe(false);
    expect(v.allow('hit', 0.5, 0.5), 'only started sounds count towards the gap').toBe(true);
  });
});

describe('placeSound', () => {
  const at = (screenX: number, distance = 0, screenY = 0, zoom = 1) => placeSound({ screenX, screenY, distance, zoom });

  it('pans with the horizontal screen position, short of the hard edges', () => {
    expect(at(0)!.pan).toBe(0);
    expect(at(-1)!.pan).toBeCloseTo(-MAX_PAN);
    expect(at(0.5)!.pan).toBeCloseTo(0.5 * MAX_PAN);
    expect(at(1.3)!.pan, 'just offscreen stays at the edge').toBeCloseTo(MAX_PAN);
  });

  it('gets quieter with distance from the centre of view, less so when zoomed out', () => {
    expect(at(0, 0)!.gain).toBe(1);
    expect(at(0, HALF_VOLUME_DISTANCE)!.gain).toBeCloseTo(0.5);
    expect(at(0, 2 * HALF_VOLUME_DISTANCE)!.gain).toBeLessThan(0.5);
    expect(at(0, HALF_VOLUME_DISTANCE, 0, 2)!.gain).toBeGreaterThan(0.5);
  });

  it('drops sounds far outside the view', () => {
    expect(at(AUDIBLE_SCREEN + 0.1)).toBeNull();
    expect(at(-AUDIBLE_SCREEN - 0.1)).toBeNull();
    expect(at(0, 0, AUDIBLE_SCREEN + 0.1)).toBeNull();
    expect(at(AUDIBLE_SCREEN)).not.toBeNull();
  });
});

describe('audio settings', () => {
  it('start from the defaults on a fresh browser', () => {
    expect(loadAudioSettings(storage())).toEqual(DEFAULT_AUDIO);
  });

  it('mute both music and sounds when the old single mute was on', () => {
    expect(loadAudioSettings(storage({ [LEGACY_MUTED_KEY]: '1' }))).toEqual({ ...DEFAULT_AUDIO, musicMuted: true, sfxMuted: true });
    expect(loadAudioSettings(storage({ [LEGACY_MUTED_KEY]: '0' }))).toEqual(DEFAULT_AUDIO);
  });

  it('round-trip through storage and retire the old mute key', () => {
    const s = storage({ [LEGACY_MUTED_KEY]: '1' });
    const settings = { music: 0.25, sfx: 1, musicMuted: true, sfxMuted: false };
    saveAudioSettings(s, settings);
    expect(s.map.has(LEGACY_MUTED_KEY), 'the old key would otherwise mute everything again if the new one is cleared').toBe(false);
    expect(loadAudioSettings(s)).toEqual(settings);
  });

  it('fall back to defaults for broken or out-of-range values', () => {
    expect(loadAudioSettings(storage({ [AUDIO_KEY]: 'not json' }))).toEqual(DEFAULT_AUDIO);
    expect(loadAudioSettings(storage({ [AUDIO_KEY]: 'null' }))).toEqual(DEFAULT_AUDIO);
    expect(loadAudioSettings(storage({ [AUDIO_KEY]: JSON.stringify({ music: 3, sfx: 'loud' }) }))).toEqual({ ...DEFAULT_AUDIO, music: 1 });
  });
});

describe('pianoSample', () => {
  it('plays a recorded note as it is', () => {
    expect(pianoSample(60)).toEqual({ name: 'C4', rate: 1 });
  });

  it('pitches the nearest recording, never by more than a tritone below C2 or a semitone and a half above', () => {
    expect(pianoSample(61)).toEqual({ name: 'C4', rate: 2 ** (1 / 12) });
    expect(pianoSample(62).name).toBe('Ds4');
    for (let midi = 19; midi <= 85; midi += 0.5) {
      const shift = Math.abs(12 * Math.log2(pianoSample(midi).rate));
      expect(shift).toBeLessThanOrEqual((midi < 36 ? 3 : 1.5) + 1e-9);
    }
  });

  it('names exactly the samples that ship with the game', () => {
    const shipped = Object.keys(import.meta.glob('../public/audio/piano/*.mp3')).map((path) => path.split('/').at(-1)!.replace('.mp3', ''));
    expect(shipped.sort()).toEqual(Object.keys(PIANO_SAMPLES).sort());
  });
});

describe('STRING_SAMPLES', () => {
  it('names exactly the samples that ship with the game', () => {
    const shipped = Object.keys(import.meta.glob('../public/audio/strings/*/*.mp3')).map((path) => path.split('/').slice(-2).join('/').replace('.mp3', ''));
    const named = Object.entries(STRING_SAMPLES).flatMap(([instrument, notes]) => Object.keys(notes).map((name) => `${instrument}/${name}`));
    expect(shipped.sort()).toEqual(named.sort());
  });
});
