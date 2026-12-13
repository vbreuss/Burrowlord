import { describe, expect, it } from 'vitest';
import { fill, hpTone } from '../src/ui/health';

describe('HP colour', () => {
  it('stays neutral bone at full health', () => {
    expect(hpTone(1)).toBe('bone');
  });

  it('glows soul while only lightly damaged', () => {
    expect(hpTone(0.99)).toBe('soul');
    expect(hpTone(0.61)).toBe('soul');
  });

  it('turns amber from 60% down to 25%', () => {
    expect(hpTone(0.6), 'the upper bound already warns').toBe('amber');
    expect(hpTone(0.25), 'the lower bound is still amber').toBe('amber');
  });

  it('turns ember below 25%', () => {
    expect(hpTone(0.24)).toBe('ember');
    expect(hpTone(0)).toBe('ember');
  });
});

describe('groove fill', () => {
  it('is the share of the whole', () => {
    expect(fill(1, 4)).toBe(0.25);
  });

  it('stays empty when there is nothing to measure against', () => {
    expect(fill(0, 0), 'a run without stolen shards must not draw NaN').toBe(0);
  });

  it('never overflows the groove', () => {
    expect(fill(7, 5), 'heroes not sent by a wave can make the part exceed the whole').toBe(1);
  });
});
