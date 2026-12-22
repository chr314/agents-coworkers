import { type PropDef, parseRoom, type RoomDef, type SpotDef } from '@agents-coworkers/protocol';

export type ItemType = 'prop' | 'desk' | 'spot';
export interface Item {
  type: ItemType;
  index: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SizeOf = (prop: PropDef) => { w: number; h: number };

const DESK_BOX = { dx: -21, dy: -18, w: 42, h: 34 };
const SPOT_R = 5;

export function boxOf(def: RoomDef, item: Item, sizeOf: SizeOf): Box | null {
  if (item.type === 'prop') {
    const p = def.props[item.index];
    return p ? { x: p.x, y: p.y, ...sizeOf(p) } : null;
  }
  if (item.type === 'desk') {
    const d = def.desks[item.index];
    return d ? { x: d.x + DESK_BOX.dx, y: d.y + DESK_BOX.dy, w: DESK_BOX.w, h: DESK_BOX.h } : null;
  }
  const s = def.spots[item.index];
  return s ? { x: s.x - SPOT_R, y: s.y - SPOT_R, w: SPOT_R * 2, h: SPOT_R * 2 } : null;
}

const inside = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/** Spots before desks before props, and among props the one in front. */
export function itemAt(def: RoomDef, x: number, y: number, sizeOf: SizeOf): Item | null {
  for (let i = def.spots.length - 1; i >= 0; i--) {
    if (inside(boxOf(def, { type: 'spot', index: i }, sizeOf)!, x, y)) return { type: 'spot', index: i };
  }
  for (let i = def.desks.length - 1; i >= 0; i--) {
    if (inside(boxOf(def, { type: 'desk', index: i }, sizeOf)!, x, y)) return { type: 'desk', index: i };
  }
  let found: Item | null = null;
  let front = Number.NEGATIVE_INFINITY;
  def.props.forEach((p, i) => {
    const b = boxOf(def, { type: 'prop', index: i }, sizeOf)!;
    const depth = p.z ?? b.y + b.h;
    if (inside(b, x, y) && depth >= front) {
      front = depth;
      found = { type: 'prop', index: i };
    }
  });
  return found;
}

const snap = (v: number, grid: number) => (grid > 1 ? Math.round(v / grid) * grid : Math.round(v));

export function moveTo(def: RoomDef, item: Item, x: number, y: number, grid = 1): RoomDef {
  const at = { x: snap(x, grid), y: snap(y, grid) };
  if (item.type === 'prop') return { ...def, props: def.props.map((p, i) => (i === item.index ? { ...p, ...at } : p)) };
  if (item.type === 'desk') return { ...def, desks: def.desks.map((d, i) => (i === item.index ? { ...d, ...at } : d)) };
  return { ...def, spots: def.spots.map((s, i) => (i === item.index ? { ...s, ...at } : s)) };
}

export function anchorOf(def: RoomDef, item: Item): { x: number; y: number } | null {
  const list = item.type === 'prop' ? def.props : item.type === 'desk' ? def.desks : def.spots;
  const found = list[item.index];
  return found ? { x: found.x, y: found.y } : null;
}

export function remove(def: RoomDef, item: Item): RoomDef {
  const drop = <T>(list: T[]) => list.filter((_, i) => i !== item.index);
  if (item.type === 'prop') return { ...def, props: drop(def.props) };
  if (item.type === 'desk') return def.desks.length > 1 ? { ...def, desks: drop(def.desks) } : def;
  return { ...def, spots: drop(def.spots) };
}

export function updateProp(def: RoomDef, index: number, change: Partial<PropDef>): RoomDef {
  return {
    ...def,
    props: def.props.map((p, i) => {
      if (i !== index) return p;
      const next = { ...p, ...change };
      for (const key of Object.keys(change) as (keyof PropDef)[]) if (change[key] === undefined) delete next[key];
      return next;
    }),
  };
}

export function add(
  def: RoomDef,
  what:
    | { type: 'prop'; kind: string; src?: string; w?: number; h?: number }
    | { type: 'desk' }
    | { type: 'spot'; role: SpotDef['role'] },
): { def: RoomDef; item: Item } {
  const x = Math.round(def.size.w / 2);
  const y = Math.round((def.wallH + def.size.h) / 2);
  if (what.type === 'prop') {
    const { type: _, ...rest } = what;
    const prop: PropDef = { ...rest, x: x - Math.round((what.w ?? 32) / 2), y: what.src ? 8 : y - 16 };
    return { def: { ...def, props: [...def.props, prop] }, item: { type: 'prop', index: def.props.length } };
  }
  if (what.type === 'desk') {
    return { def: { ...def, desks: [...def.desks, { x, y }] }, item: { type: 'desk', index: def.desks.length } };
  }
  return {
    def: { ...def, spots: [...def.spots, { role: what.role, x, y }] },
    item: { type: 'spot', index: def.spots.length },
  };
}

/** The same checks the server makes. */
export function problemsOf(def: RoomDef): string[] {
  const parsed = parseRoom(def);
  return parsed.ok ? [] : parsed.problems;
}

export function freeId(base: string, taken: readonly string[]): string {
  const stem = base.replace(/[^a-z0-9-]/g, '').slice(0, 28) || 'room';
  if (!taken.includes(stem)) return stem;
  for (let n = 2; ; n++) if (!taken.includes(`${stem}-${n}`)) return `${stem}-${n}`;
}

export class History {
  private past: RoomDef[] = [];
  private future: RoomDef[] = [];
  push(before: RoomDef): void {
    this.past.push(before);
    if (this.past.length > 100) this.past.shift();
    this.future = [];
  }
  undo(now: RoomDef): RoomDef | null {
    const before = this.past.pop();
    if (before) this.future.push(now);
    return before ?? null;
  }
  redo(now: RoomDef): RoomDef | null {
    const after = this.future.pop();
    if (after) this.past.push(now);
    return after ?? null;
  }
}
