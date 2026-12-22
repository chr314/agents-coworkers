import type { Rect } from './props';

export interface Point {
  x: number;
  y: number;
}

/** Nodes are this many pixels apart. */
export const CELL = 4;
/** A turn costs as much as this many steps, so people walk in straight lines where they can. */
const TURN = 3;
/** Furniture is given this much clearance at its sides, and a little above and below. */
const MARGIN_X = 5;
const MARGIN_Y = 2;

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/**
 * The floor as a grid of nodes, with the furniture blocked out. Routes run
 * along the grid in straight legs, so a room needs no hand-drawn aisles: put
 * the furniture down and people find their own way round it.
 */
export class Grid {
  readonly cols: number;
  readonly rows: number;
  private blocked: Uint8Array;
  /** Extra cost of stepping on a node, to keep walkers off the strip where people stand along the wall. */
  private extra: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    /** Nothing above this line is floor. */
    readonly top: number,
  ) {
    this.cols = Math.floor(width / CELL) + 1;
    this.rows = Math.floor(height / CELL) + 1;
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.extra = new Uint8Array(this.cols * this.rows);
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const x = i * CELL;
        const y = j * CELL;
        const k = j * this.cols + i;
        if (x < 8 || x > width - 8 || y < top + 4 || y > height - 4) this.blocked[k] = 1;
        else if (y < top + 12) this.extra[k] = 1;
      }
    }
  }

  private index(i: number, j: number): number {
    return j * this.cols + i;
  }

  private inside(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.cols && j < this.rows;
  }

  block(r: Rect): void {
    const i0 = Math.ceil((r.x - MARGIN_X) / CELL);
    const i1 = Math.floor((r.x + r.w + MARGIN_X) / CELL);
    const j0 = Math.ceil((r.y - MARGIN_Y) / CELL);
    const j1 = Math.floor((r.y + r.h + MARGIN_Y) / CELL);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) if (this.inside(i, j)) this.blocked[this.index(i, j)] = 1;
    }
  }

  isFree(p: Point): boolean {
    const i = Math.round(p.x / CELL);
    const j = Math.round(p.y / CELL);
    return this.inside(i, j) && this.blocked[this.index(i, j)] === 0;
  }

  /**
   * Opens the node under a place people go to, and a way in from one side
   * until open floor is reached. Without a side only the node itself is opened.
   */
  open(p: Point, approach?: 'up' | 'down'): void {
    const i = Math.round(p.x / CELL);
    let j = Math.round(p.y / CELL);
    const step = approach === 'up' ? -1 : 1;
    for (let n = 0; n < 12 && this.inside(i, j); n++) {
      const k = this.index(i, j);
      if (this.blocked[k] === 0) return;
      this.blocked[k] = 0;
      if (!approach) return;
      j += step;
    }
  }

  /** The open node nearest a point, or -1. */
  private nearest(p: Point): number {
    const ci = Math.round(p.x / CELL);
    const cj = Math.round(p.y / CELL);
    let best = -1;
    let bestD = Infinity;
    for (let r = 0; r <= 8 && best === -1; r++) {
      for (let j = cj - r; j <= cj + r; j++) {
        for (let i = ci - r; i <= ci + r; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || !this.inside(i, j)) continue;
          const k = this.index(i, j);
          if (this.blocked[k]) continue;
          const d = Math.hypot(i * CELL - p.x, j * CELL - p.y);
          if (d < bestD) {
            bestD = d;
            best = k;
          }
        }
      }
    }
    return best;
  }

  /**
   * Waypoints from one point to another, each leg straight across or straight
   * up and down. Null when there is no way through.
   */
  find(from: Point, to: Point): Point[] | null {
    const start = this.nearest(from);
    const goal = this.nearest(to);
    if (start === -1 || goal === -1) return null;

    // Shortest path over (node, heading), so that turning can cost something.
    const states = this.cols * this.rows * 4;
    const dist = new Float64Array(states).fill(Infinity);
    const prev = new Int32Array(states).fill(-1);
    const heap = new Heap();
    for (let d = 0; d < 4; d++) {
      dist[start * 4 + d] = 0;
      heap.push(start * 4 + d, 0);
    }
    let end = -1;
    while (heap.size > 0) {
      const s = heap.pop();
      const cost = heap.lastCost;
      if (cost > dist[s]!) continue;
      const node = s >> 2;
      if (node === goal) {
        end = s;
        break;
      }
      const dir = s & 3;
      const i = node % this.cols;
      const j = (node - i) / this.cols;
      for (let d = 0; d < 4; d++) {
        // No doubling back on the spot.
        if (d === ((dir + 2) & 3) && cost > 0) continue;
        const ni = i + DX[d]!;
        const nj = j + DY[d]!;
        if (!this.inside(ni, nj)) continue;
        const nk = this.index(ni, nj);
        if (this.blocked[nk]) continue;
        const next = cost + 1 + this.extra[nk]! + (d === dir || cost === 0 ? 0 : TURN);
        const ns = nk * 4 + d;
        if (next < dist[ns]!) {
          dist[ns] = next;
          prev[ns] = s;
          heap.push(ns, next);
        }
      }
    }
    if (end === -1) return null;

    const nodes: Point[] = [];
    for (let s = end; s !== -1; s = prev[s]!) {
      const node = s >> 2;
      const i = node % this.cols;
      nodes.push({ x: i * CELL, y: ((node - i) / this.cols) * CELL });
    }
    nodes.reverse();

    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    return tidy(from, [{ x: first.x, y: from.y }, ...nodes, { x: to.x, y: last.y }, { x: to.x, y: to.y }]);
  }
}

/** Drops repeated points and the middles of straight legs. */
function tidy(from: Point, points: Point[]): Point[] {
  const out: Point[] = [];
  let a = from;
  for (const p of points) {
    if (p.x === a.x && p.y === a.y) continue;
    const b = out[out.length - 1];
    const before = out.length >= 2 ? out[out.length - 2]! : from;
    if (b && ((before.x === b.x && b.x === p.x) || (before.y === b.y && b.y === p.y))) out[out.length - 1] = p;
    else out.push(p);
    a = p;
  }
  return out;
}

class Heap {
  private items: number[] = [];
  private costs: number[] = [];
  lastCost = 0;

  get size(): number {
    return this.items.length;
  }

  push(item: number, cost: number): void {
    const { items, costs } = this;
    let i = items.length;
    items.push(item);
    costs.push(cost);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (costs[parent]! <= cost) break;
      items[i] = items[parent]!;
      costs[i] = costs[parent]!;
      i = parent;
    }
    items[i] = item;
    costs[i] = cost;
  }

  pop(): number {
    const { items, costs } = this;
    const top = items[0]!;
    this.lastCost = costs[0]!;
    const item = items.pop()!;
    const cost = costs.pop()!;
    const n = items.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= n) break;
        if (child + 1 < n && costs[child + 1]! < costs[child]!) child++;
        if (costs[child]! >= cost) break;
        items[i] = items[child]!;
        costs[i] = costs[child]!;
        i = child;
      }
      items[i] = item;
      costs[i] = cost;
    }
    return top;
  }
}
