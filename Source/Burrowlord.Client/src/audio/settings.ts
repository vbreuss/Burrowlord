export interface AudioSettings {
  /** Bus volumes, 0 to 1. */
  music: number;
  sfx: number;
  musicMuted: boolean;
  sfxMuted: boolean;
}

export const DEFAULT_AUDIO: AudioSettings = { music: 0.6, sfx: 0.8, musicMuted: false, sfxMuted: false };

export const AUDIO_KEY = 'burrowlord.audio';
/** The single mute that silenced music and sounds alike before they got separate volumes. */
export const LEGACY_MUTED_KEY = 'burrowlord.musicMuted';

const volume = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

export function loadAudioSettings(storage: Pick<Storage, 'getItem'>): AudioSettings {
  const raw = storage.getItem(AUDIO_KEY);
  if (raw === null) {
    const muted = storage.getItem(LEGACY_MUTED_KEY) === '1';
    return { ...DEFAULT_AUDIO, musicMuted: muted, sfxMuted: muted };
  }
  let saved: Partial<Record<keyof AudioSettings, unknown>> = {};
  try {
    saved = JSON.parse(raw) ?? {};
  } catch {
    // A hand-edited value falls back to the defaults.
  }
  return {
    music: volume(saved.music, DEFAULT_AUDIO.music),
    sfx: volume(saved.sfx, DEFAULT_AUDIO.sfx),
    musicMuted: saved.musicMuted === true,
    sfxMuted: saved.sfxMuted === true,
  };
}

export function saveAudioSettings(storage: Pick<Storage, 'setItem' | 'removeItem'>, settings: AudioSettings): void {
  storage.setItem(AUDIO_KEY, JSON.stringify(settings));
  storage.removeItem(LEGACY_MUTED_KEY);
}
