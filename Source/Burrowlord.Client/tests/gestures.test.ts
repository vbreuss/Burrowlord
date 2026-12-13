import { describe, expect, it } from 'vitest';
import { GestureTracker, LONG_PRESS_MS, TAP_SLOP } from '../src/ui/gestures';

describe('one finger', () => {
  it('taps when lifted without moving past the slop', () => {
    const g = new GestureTracker();
    g.down(1, 100, 100, 0);
    expect(g.move(1, 100 + TAP_SLOP - 1, 100), 'a wobble inside the slop is no drag').toEqual([]);
    expect(g.up(1, 100 + TAP_SLOP - 1, 100, 120)).toEqual([{ type: 'tap', x: 100, y: 100 }]);
  });

  it('drags from where the finger landed once it moves past the slop', () => {
    const g = new GestureTracker();
    g.down(1, 100, 100, 0);
    expect(g.move(1, 100 + TAP_SLOP + 1, 100)).toEqual([
      { type: 'dragStart', x: 100, y: 100 },
      { type: 'dragMove', x: 100 + TAP_SLOP + 1, y: 100 },
    ]);
    expect(g.move(1, 140, 120)).toEqual([{ type: 'dragMove', x: 140, y: 120 }]);
    expect(g.up(1, 150, 130, 80), 'a drag never also taps').toEqual([{ type: 'dragEnd', x: 150, y: 130 }]);
  });
});

describe('long-press', () => {
  it('fires once the finger has rested for the long-press time', () => {
    const g = new GestureTracker();
    g.down(1, 50, 60, 1000);
    expect(g.tick(1000 + LONG_PRESS_MS - 1), 'not before its time').toEqual([]);
    expect(g.tick(1000 + LONG_PRESS_MS)).toEqual([{ type: 'longPress', x: 50, y: 60 }]);
    expect(g.tick(1000 + LONG_PRESS_MS + 100), 'only once per press').toEqual([]);
    expect(g.up(1, 50, 60, 2000), 'lifting after a long-press does not tap too').toEqual([]);
  });

  it('reports its progress for the feedback ring', () => {
    const g = new GestureTracker();
    expect(g.progress(0)).toBeNull();
    g.down(1, 50, 60, 0);
    expect(g.progress(LONG_PRESS_MS / 2)).toEqual({ x: 50, y: 60, progress: 0.5 });
    g.tick(LONG_PRESS_MS);
    expect(g.progress(LONG_PRESS_MS), 'the ring goes away once the press has fired').toBeNull();
  });

  it('is cancelled by moving past the slop', () => {
    const g = new GestureTracker();
    g.down(1, 50, 60, 0);
    g.move(1, 50 + TAP_SLOP + 1, 60);
    expect(g.tick(LONG_PRESS_MS * 2), 'a moving finger is dragging, not pressing').toEqual([]);
    expect(g.progress(LONG_PRESS_MS * 2)).toBeNull();
  });

  it('still counts when the finger lifts late before a tick could fire it', () => {
    const g = new GestureTracker();
    g.down(1, 50, 60, 0);
    expect(g.up(1, 50, 60, LONG_PRESS_MS + 5)).toEqual([{ type: 'longPress', x: 50, y: 60 }]);
  });
});

describe('two fingers', () => {
  it('pan by how far their midpoint moves', () => {
    const g = new GestureTracker();
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 10);
    expect(g.move(1, 110, 120)).toContainEqual({ type: 'pan', dx: 5, dy: 10 });
    expect(g.move(2, 210, 120)).toContainEqual({ type: 'pan', dx: 5, dy: 10 });
  });

  it('pinch by the ratio of the finger spread', () => {
    const g = new GestureTracker();
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 0);
    expect(g.move(2, 300, 100)).toEqual([
      { type: 'pan', dx: 50, dy: 0 },
      { type: 'pinch', scale: 2 },
    ]);
    g.move(1, 0, 100);
    const closing = g.move(1, 200, 100).find((e) => e.type === 'pinch');
    expect(closing, 'spreading from 300 to 100 px zooms out by a third').toEqual({ type: 'pinch', scale: 1 / 3 });
  });

  it('cancel a one-finger drag that is already under way', () => {
    const g = new GestureTracker();
    g.down(1, 100, 100, 0);
    g.move(1, 140, 100);
    expect(g.down(2, 300, 100, 20)).toEqual([{ type: 'cancel' }]);
    expect(g.up(1, 140, 100, 30), 'the drag ended with the cancel').toEqual([]);
  });

  it('drop a pending tap or long-press when the second finger lands', () => {
    const g = new GestureTracker();
    g.down(1, 100, 100, 0);
    expect(g.down(2, 200, 100, 50), 'nothing had started, so there is nothing to cancel').toEqual([]);
    expect(g.tick(LONG_PRESS_MS * 2)).toEqual([]);
    expect(g.up(2, 200, 100, LONG_PRESS_MS * 2)).toEqual([]);
    expect(g.move(1, 300, 300), 'the finger left behind neither drags nor pans').toEqual([]);
    expect(g.up(1, 300, 300, LONG_PRESS_MS * 2)).toEqual([]);
  });

  it('start fresh once every finger has lifted', () => {
    const g = new GestureTracker();
    g.down(1, 100, 100, 0);
    g.down(2, 200, 100, 0);
    g.up(1, 100, 100, 10);
    g.up(2, 200, 100, 10);
    g.down(3, 50, 50, 20);
    expect(g.up(3, 50, 50, 30)).toEqual([{ type: 'tap', x: 50, y: 50 }]);
  });
});

describe('a cancelled pointer', () => {
  it('ends a drag without a release', () => {
    const g = new GestureTracker();
    g.down(1, 100, 100, 0);
    g.move(1, 140, 100);
    expect(g.cancel(1)).toEqual([{ type: 'cancel' }]);
    g.down(2, 10, 10, 20);
    expect(g.up(2, 10, 10, 30)).toEqual([{ type: 'tap', x: 10, y: 10 }]);
  });
});
