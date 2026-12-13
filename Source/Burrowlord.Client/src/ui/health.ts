/** Fill colour of an HP groove: neutral when untouched, so only damage draws the eye. */
export function hpTone(ratio: number): 'bone' | 'soul' | 'amber' | 'ember' {
  if (ratio >= 1) return 'bone';
  if (ratio > 0.6) return 'soul';
  return ratio >= 0.25 ? 'amber' : 'ember';
}
