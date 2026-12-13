/** Fill colour of an HP groove: neutral when untouched, so only damage draws the eye. */
export function hpTone(ratio: number): 'bone' | 'soul' | 'amber' | 'ember' {
  if (ratio >= 1) return 'bone';
  if (ratio > 0.6) return 'soul';
  return ratio >= 0.25 ? 'amber' : 'ember';
}

/** How full a groove is: `part` of `whole`, kept within the groove and empty when there is nothing to measure against. */
export function fill(part: number, whole: number): number {
  return whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0;
}

/** Whole HP and max HP for display: multipliers leave both fractional, and rounding them apart could show more HP than max. */
export function wholeHp(hp: number, maxHp: number): [number, number] {
  const max = Math.round(maxHp);
  return [Math.min(max, Math.max(0, Math.ceil(hp))), max];
}
