import type { Count, Len, Piece, When, YLen } from '@agents-coworkers/protocol';
import { shade } from './color';

export type Vars = Readonly<Record<string, string | number | boolean>>;
export type Colors = Readonly<Record<string, number>>;

export interface Placed {
  f: string;
  x: number;
  y: number;
  /** null keeps the image's own size. */
  w: number | null;
  h: number | null;
  tint: number | null;
}

/** What a piece is measured against: the furniture's size, and the floor line below its top. */
export interface Box {
  w: number;
  h: number;
  floor: number;
}

export const NO_BOX: Box = { w: 0, h: 0, floor: 0 };

export const len = (l: Len, size: number) => (typeof l === 'number' ? l : l[0] + l[1] * size);

export const ylen = (l: YLen, box: Box) =>
  typeof l === 'object' && !Array.isArray(l) ? box.floor + l.floor : len(l, box.h);

export const count = (c: Count, size: number) =>
  Math.max(c.min ?? 0, Math.floor((size - (c.less ?? 0)) / c.per) - (c.minus ?? 0));

export function matches(when: When | undefined, vars: Vars): boolean {
  if (!when) return true;
  for (const key in when) {
    const v = vars[key];
    if (v === undefined || !when[key]!.includes(v)) return false;
  }
  return true;
}

const totals = new WeakMap<NonNullable<Piece['anim']>, number>();

function animFrame(anim: NonNullable<Piece['anim']>, tick: number) {
  let total = totals.get(anim);
  if (total === undefined) {
    total = anim.frames.reduce((n, f) => n + f.ticks, 0);
    totals.set(anim, total);
  }
  let t = (((tick + (anim.phase ?? 0)) % total) + total) % total;
  for (const f of anim.frames) {
    if (t < f.ticks) return f;
    t -= f.ticks;
  }
  return anim.frames[0]!;
}

/** The pieces that show, in drawing order. */
export function place(
  pieces: readonly Piece[],
  box: Box,
  vars: Vars,
  colors: Colors,
  tick: number,
  out: Placed[] = [],
): Placed[] {
  for (const p of pieces) {
    if (!matches(p.when, vars)) continue;
    let f = p.f;
    let x = len(p.x, box.w);
    let y = ylen(p.y, box);
    if (p.anim) {
      const frame = animFrame(p.anim, tick);
      if (frame.f === null) continue;
      f = frame.f;
      x += frame.x;
      y += frame.y;
    }
    if (f === undefined) continue;
    let tint: number | null = null;
    if (p.tint) {
      const base = colors[p.tint] ?? 0xffffff;
      tint = p.shade ? shade(base, p.shade) : base;
    }
    const w = p.w === undefined ? null : len(p.w, box.w);
    const h = p.h === undefined ? null : len(p.h, box.h);
    const n = p.repeat ? count(p.repeat.count, box.w) : 1;
    for (let i = 0; i < n; i++) out.push({ f, x: x + i * (p.repeat?.every ?? 0), y, w, h, tint });
  }
  return out;
}
