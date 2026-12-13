/** Guards a destructive action: the first press arms it, a second press on the same target within `window` seconds confirms it. */
export class TwoStep<K> {
  target: K | null = null;
  private at = 0;

  constructor(private readonly window: number) {}

  /** True if this press confirms; otherwise it (re)arms the target. */
  press(target: K, now: number): boolean {
    const confirmed = this.armed(target, now);
    this.target = confirmed ? null : target;
    this.at = now;
    return confirmed;
  }

  armed(target: K, now: number): boolean {
    return this.target === target && now - this.at < this.window;
  }

  cancel(): void {
    this.target = null;
  }
}
