import type { FurnitureKind } from '@agents-coworkers/protocol';
import type { PlacedProp } from '../room/room';
import type { DeskState } from '../sim/types';
import { hex } from './color';
import type { Box, Colors, Vars } from './layout';

export function boxOf(p: Pick<PlacedProp, 'y' | 'w' | 'h'>, wallH: number): Box {
  return { w: p.w, h: p.h, floor: wallH - p.y };
}

export function colorsOf(kind: FurnitureKind, color: string | undefined): Colors {
  const c = color ?? kind.color;
  return c ? { color: hex(c) } : {};
}

/** The desk has drawings for this many. */
export const MAX_CUPS = 5;

export function deskVars(d: DeskState): Vars {
  return { occupied: d.occupied, cups: Math.min(MAX_CUPS, Math.max(0, d.cups)), cobweb: d.cobweb, chained: d.chained };
}
