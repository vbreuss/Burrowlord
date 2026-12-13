/** How far a finger may wander, in px, and still count as resting in place. */
export const TAP_SLOP = 10;
export const LONG_PRESS_MS = 450;

export type Gesture =
  | { type: 'tap' | 'longPress' | 'dragStart' | 'dragMove' | 'dragEnd'; x: number; y: number }
  | { type: 'cancel' }
  | { type: 'pan'; dx: number; dy: number }
  | { type: 'pinch'; scale: number };

type Point = { x: number; y: number };

/**
 * Turns touch pointers into gestures. Times are passed in, so it needs no clock.
 * Once a second finger lands, everything is pan and pinch until all fingers are lifted.
 */
export class GestureTracker {
  private readonly fingers = new Map<number, Point>();
  private mode: 'idle' | 'pending' | 'drag' | 'held' | 'multi' = 'idle';
  private start = { x: 0, y: 0, t: 0 };

  down(id: number, x: number, y: number, t: number): Gesture[] {
    this.fingers.set(id, { x, y });
    if (this.fingers.size === 1 && this.mode === 'idle') {
      this.mode = 'pending';
      this.start = { x, y, t };
      return [];
    }
    const out: Gesture[] = this.mode === 'drag' ? [{ type: 'cancel' }] : [];
    this.mode = 'multi';
    return out;
  }

  move(id: number, x: number, y: number): Gesture[] {
    if (!this.fingers.has(id)) return [];
    if (this.mode === 'multi') return this.moveMulti(id, x, y);
    this.fingers.set(id, { x, y });
    if (this.mode === 'pending' && Math.hypot(x - this.start.x, y - this.start.y) > TAP_SLOP) {
      this.mode = 'drag';
      return [
        { type: 'dragStart', x: this.start.x, y: this.start.y },
        { type: 'dragMove', x, y },
      ];
    }
    return this.mode === 'drag' ? [{ type: 'dragMove', x, y }] : [];
  }

  up(id: number, x: number, y: number, t: number): Gesture[] {
    if (!this.fingers.delete(id)) return [];
    const { x: sx, y: sy } = this.start;
    const out: Gesture[] =
      this.mode === 'pending' ? [{ type: t - this.start.t >= LONG_PRESS_MS ? 'longPress' : 'tap', x: sx, y: sy }] : this.mode === 'drag' ? [{ type: 'dragEnd', x, y }] : [];
    this.settle();
    return out;
  }

  /** The browser took the pointer away, so whatever it was doing is abandoned. */
  cancel(id: number): Gesture[] {
    if (!this.fingers.delete(id)) return [];
    const out: Gesture[] = this.mode === 'drag' ? [{ type: 'cancel' }] : [];
    this.settle();
    return out;
  }

  tick(t: number): Gesture[] {
    if (this.mode !== 'pending' || t - this.start.t < LONG_PRESS_MS) return [];
    this.mode = 'held';
    return [{ type: 'longPress', x: this.start.x, y: this.start.y }];
  }

  /** Where a long-press is building up and how far along it is, or null. */
  progress(t: number): { x: number; y: number; progress: number } | null {
    if (this.mode !== 'pending') return null;
    return { x: this.start.x, y: this.start.y, progress: Math.min(1, (t - this.start.t) / LONG_PRESS_MS) };
  }

  private settle(): void {
    if (this.fingers.size === 0) this.mode = 'idle';
  }

  private moveMulti(id: number, x: number, y: number): Gesture[] {
    const before = this.pair();
    this.fingers.set(id, { x, y });
    const after = this.pair();
    if (!before || !after) return [];
    const out: Gesture[] = [];
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    if (dx || dy) out.push({ type: 'pan', dx, dy });
    if (before.spread > 0 && after.spread !== before.spread) out.push({ type: 'pinch', scale: after.spread / before.spread });
    return out;
  }

  /** Midpoint and distance of the first two fingers down. */
  private pair(): { x: number; y: number; spread: number } | null {
    const [a, b] = this.fingers.values();
    if (!a || !b) return null;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(b.x - a.x, b.y - a.y) };
  }
}
