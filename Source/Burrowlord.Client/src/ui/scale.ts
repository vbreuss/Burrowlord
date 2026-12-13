export const UI_SCALES = [0.8, 1, 1.25, 1.5];
export const UI_SCALE_KEY = 'burrowlord.uiScale';

/** The stored choice if it is one of the offered sizes, else larger on touch screens, where fingers need bigger targets. */
export function initialScale(stored: string | null, coarse: boolean): number {
  const n = Number(stored);
  return stored !== null && UI_SCALES.includes(n) ? n : coarse ? 1.25 : 1;
}

export function nextScale(scale: number): number {
  return UI_SCALES[(UI_SCALES.indexOf(scale) + 1) % UI_SCALES.length];
}
