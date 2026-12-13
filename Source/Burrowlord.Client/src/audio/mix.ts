/** Where a map point sits for the listener: normalised screen position (−1…1 spans the view) and distance in tiles from the camera's target. */
export interface Hearing {
  screenX: number;
  screenY: number;
  distance: number;
  zoom: number;
}

export const MAX_PAN = 0.8;
/** How far outside the view, in half-screens past its centre, a sound is still worth playing. */
export const AUDIBLE_SCREEN = 1.5;
/** Distance in tiles, at zoom 1, at which a sound has dropped to half its volume. */
export const HALF_VOLUME_DISTANCE = 14;

export function placeSound(h: Hearing): { pan: number; gain: number } | null {
  if (Math.abs(h.screenX) > AUDIBLE_SCREEN || Math.abs(h.screenY) > AUDIBLE_SCREEN) return null;
  const pan = Math.min(1, Math.max(-1, h.screenX)) * MAX_PAN;
  const gain = 1 / (1 + (h.distance / (HALF_VOLUME_DISTANCE * h.zoom)) ** 2);
  return { pan, gain };
}

/** Caps how many copies of one sound play at once and how closely they may start, so a big fight doesn't turn into noise; extra requests are dropped. */
export class VoiceLimiter {
  private readonly endTimes = new Map<string, number[]>();
  private readonly lastStart = new Map<string, number>();

  constructor(
    private readonly maxVoices = 4,
    private readonly minGap = 0.06,
  ) {}

  /** Claims a voice for a sound of `kind` lasting `length` seconds from `now`, or says to drop it. */
  allow(kind: string, now: number, length: number): boolean {
    if (now - (this.lastStart.get(kind) ?? -Infinity) < this.minGap) return false;
    const playing = (this.endTimes.get(kind) ?? []).filter((end) => end > now);
    this.endTimes.set(kind, playing);
    if (playing.length >= this.maxVoices) return false;
    playing.push(now + length);
    this.lastStart.set(kind, now);
    return true;
  }
}
