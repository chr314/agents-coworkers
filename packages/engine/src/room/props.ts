import type { DeskDef, Rect } from '@agents-coworkers/protocol';

export { type DeskDef, type PropDef, type Rect, SPOT_ROLES, type SpotRole } from '@agents-coworkers/protocol';

/** The floor a desk takes up; its seat is entered from behind. */
export function deskFootprint(d: DeskDef): Rect {
  return { x: d.x - 20, y: d.y + 2, w: 40, h: 12 };
}
