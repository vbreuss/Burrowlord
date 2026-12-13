import { describe, expect, it } from 'vitest';
import { initialScale, nextScale } from '../src/ui/scale';

describe('UI scale', () => {
  it('defaults larger on a coarse pointer', () => {
    expect(initialScale(null, false)).toBe(1);
    expect(initialScale(null, true), 'touch screens start at 125%').toBe(1.25);
  });

  it('keeps a stored choice and ignores junk', () => {
    expect(initialScale('0.8', true), 'a player who chose 80% keeps it on touch').toBe(0.8);
    expect(initialScale('3', false), 'only the offered sizes are accepted').toBe(1);
  });

  it('cycles through the sizes and wraps around', () => {
    expect(nextScale(1.25)).toBe(1.5);
    expect(nextScale(1.5)).toBe(0.8);
  });
});
