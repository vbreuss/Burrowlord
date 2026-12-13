import { describe, expect, it } from 'vitest';
import { fixedSteps, nextSpeed, SPEEDS, STEP } from '../src/loop';

/** Runs the loop for a number of equal frames and counts the fixed steps it asked for. */
function stepsOver(frames: number, dt: number, speed: number): number {
  let acc = 0;
  let total = 0;
  for (let k = 0; k < frames; k++) {
    const r = fixedSteps(acc, dt, speed);
    acc = r.acc;
    total += r.steps;
  }
  return total;
}

describe('game speed', () => {
  it('offers 1×, 2× and 3×, cycling back to 1×', () => {
    expect(SPEEDS).toEqual([1, 2, 3]);
    expect(SPEEDS.map(nextSpeed)).toEqual([2, 3, 1]);
  });

  it.each(SPEEDS)('runs %i fixed steps per step-long frame at that speed', (speed) => {
    expect(fixedSteps(0, STEP, speed).steps).toBe(speed);
    expect(stepsOver(300, STEP, speed)).toBe(300 * speed);
  });

  it.each(SPEEDS)('keeps the step size and carries leftover time at %i×', (speed) => {
    expect(stepsOver(120, 1 / 60, speed) * STEP, 'two seconds of 60 fps frames').toBeCloseTo(2 * speed, 1);
    const half = fixedSteps(0, STEP / 2, 1);
    expect(half.steps).toBe(0);
    expect(fixedSteps(half.acc, STEP / 2, 1).steps).toBe(1);
  });
});
