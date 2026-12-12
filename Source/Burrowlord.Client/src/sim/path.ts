import type { Grid } from './grid';

export type CostFn = (i: number) => number;

/**
 * Dijkstra over the 4-connected grid. Returns the tiles from start to the first goal (both inclusive), or null.
 * Dijkstra rather than A* because callers search for "nearest tile matching a predicate", not a single target.
 */
export function findPath(grid: Grid, start: number, isGoal: (i: number) => boolean, cost: CostFn): number[] | null {
  const dist = new Float64Array(grid.size).fill(Infinity);
  const prev = new Int32Array(grid.size).fill(-1);
  const heap = new MinHeap();
  dist[start] = 0;
  heap.push(start, 0);
  while (heap.size > 0) {
    const [i, d] = heap.pop();
    if (d > dist[i]) continue;
    if (isGoal(i)) {
      const path: number[] = [];
      for (let p = i; p !== -1; p = prev[p]) path.push(p);
      return path.reverse();
    }
    for (const n of grid.neighbors4(i)) {
      const c = cost(n);
      if (!Number.isFinite(c)) continue;
      const nd = d + c;
      if (nd < dist[n]) {
        dist[n] = nd;
        prev[n] = i;
        heap.push(n, nd);
      }
    }
  }
  return null;
}

class MinHeap {
  private readonly items: number[] = [];
  private readonly prios: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, prio: number): void {
    this.items.push(item);
    this.prios.push(prio);
    let k = this.items.length - 1;
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (this.prios[parent] <= this.prios[k]) break;
      this.swap(k, parent);
      k = parent;
    }
  }

  pop(): [number, number] {
    const top: [number, number] = [this.items[0], this.prios[0]];
    const lastItem = this.items.pop()!;
    const lastPrio = this.prios.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.prios[0] = lastPrio;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < this.items.length && this.prios[l] < this.prios[m]) m = l;
        if (r < this.items.length && this.prios[r] < this.prios[m]) m = r;
        if (m === k) break;
        this.swap(k, m);
        k = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.prios[a], this.prios[b]] = [this.prios[b], this.prios[a]];
  }
}
