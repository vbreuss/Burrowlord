/** Seconds of simulation per fixed step; faster game speeds run more steps, never longer ones. */
export const STEP = 1 / 30;

export const SPEEDS = [1, 2, 3];

/** Floating-point slack, so a frame exactly one step long always runs that step. */
const EPSILON = 1e-9;

export function nextSpeed(speed: number): number {
  return SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
}

/** How many fixed steps a frame of `dt` seconds runs at the given speed, and the time carried over to the next frame. */
export function fixedSteps(acc: number, dt: number, speed: number): { steps: number; acc: number } {
  let left = acc + dt * speed;
  let steps = 0;
  while (left >= STEP - EPSILON) {
    left -= STEP;
    steps++;
  }
  return { steps, acc: left };
}
