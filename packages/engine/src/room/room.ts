import {
  deskColumns,
  type FurnitureKind,
  type FurnitureSpot,
  type PropDef,
  type RoomDef,
  type SceneSpot,
} from '@agents-coworkers/protocol';
import { type Catalogue, refOf } from '../art/catalogue';
import { count, len } from '../art/layout';
import { type Facing, POSES, type Pose } from '../sim/pose';
import { Grid, type Point } from './path';
import { deskFootprint, type Rect, type SpotRole } from './props';

export type { Point } from './path';
export type { SpotRole } from './props';

export interface Spot extends Point {
  role: SpotRole;
  face?: Facing;
  pose?: Pose;
  prop?: PlacedProp;
  /** Standing places are close together: every other one shows its name a line lower. */
  lowLabel: boolean;
}

export interface PlacedProp {
  /** The kind as one spelling: "sofa" for the default pack's, "<pack>/<kind>" for another's. */
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  def: PropDef;
  layer: FurnitureKind['layer'];
  /** Null for a picture (`image`), whose size is the picture's own. */
  art: FurnitureKind | null;
}

export interface RoomDesk {
  spot: Spot;
  /** Always there; the others appear only while someone needs them. */
  permanent: boolean;
}

const POSE_SET: ReadonlySet<string> = new Set(POSES);
const clamp = (v: number, range: { min: number; max: number } | undefined, fallback: number) =>
  range ? Math.min(range.max, Math.max(range.min, v)) : fallback;

function spotsOf(
  kind: FurnitureKind,
  p: PlacedProp,
  floorY: number,
): (Omit<Spot, 'lowLabel'> & Pick<FurnitureSpot, 'approach'>)[] {
  const out: (Omit<Spot, 'lowLabel'> & Pick<FurnitureSpot, 'approach'>)[] = [];
  for (const s of kind.spots ?? []) {
    const n = s.repeat ? count(s.repeat.count, p.w) : 1;
    for (let i = 0; i < n; i++) {
      out.push({
        role: s.role,
        x: p.x + len(s.x, p.w) + i * (s.repeat?.every ?? 0),
        y: (s.from === 'floor' ? floorY : p.y) + s.y,
        ...(s.face && { face: s.face }),
        ...(s.pose && POSE_SET.has(s.pose) && { pose: s.pose as Pose }),
        ...(s.approach && { approach: s.approach }),
        prop: p,
      });
    }
  }
  return out;
}

/**
 * Built once from a room file and the furniture the packs offer; nothing in it changes afterwards.
 */
export class Room {
  readonly id: string;
  readonly version: number;
  readonly w: number;
  readonly h: number;
  readonly wallH: number;
  /** How far the bare wall and floor are drawn past the room, to cover a window of another shape. */
  readonly bleed: Point;
  readonly props: PlacedProp[] = [];
  readonly spots: Spot[] = [];
  readonly desks: RoomDesk[] = [];
  readonly columns: number;
  readonly door: Spot;
  /** Things the room's author should know: unknown furniture, places nobody can reach, a missing door. */
  readonly problems: string[] = [];
  private grid: Grid;
  private roles = new Map<SpotRole, Spot[]>();

  constructor(
    readonly def: RoomDef,
    catalogue: Catalogue,
  ) {
    this.id = def.id;
    this.version = def.version;
    this.w = def.size.w;
    this.h = def.size.h;
    this.wallH = def.wallH;
    this.bleed = { x: this.w * 2, y: this.h * 2 };
    this.grid = new Grid(this.w, this.h, this.wallH);
    const approaches = new Map<Spot, 'up' | 'down' | undefined>();

    def.props.forEach((p, i) => {
      const ref = refOf(p.kind);
      if (ref === 'image') {
        if (!p.src) this.problems.push(`props.${i}: an image needs "src"`);
        const placed: PlacedProp = {
          kind: ref,
          x: p.x,
          y: p.y,
          w: p.w ?? 0,
          h: p.h ?? 0,
          def: p,
          layer: 'floor',
          art: null,
        };
        this.props.push(placed);
        if (p.footprint) this.grid.block(shift(p.footprint, p.x, p.y));
        return;
      }
      const kind = catalogue.get(ref);
      if (!kind) {
        this.problems.push(`props.${i}: unknown kind "${p.kind}"`);
        return;
      }
      const placed: PlacedProp = {
        kind: ref,
        x: p.x,
        y: p.y,
        w: clamp(p.w ?? kind.size.w, kind.resizable?.w, kind.size.w),
        h: clamp(p.h ?? kind.size.h, kind.resizable?.h, kind.size.h),
        def: p,
        layer: kind.layer,
        art: kind,
      };
      this.props.push(placed);
      const f = kind.footprint;
      if (f) {
        this.grid.block({
          x: p.x + len(f.x, placed.w),
          y: p.y + len(f.y, placed.h),
          w: len(f.w, placed.w),
          h: len(f.h, placed.h),
        });
      }
      for (const { approach, ...s } of spotsOf(kind, placed, this.wallH)) {
        const spot: Spot = { ...s, lowLabel: false };
        approaches.set(spot, approach);
        this.spots.push(spot);
      }
    });
    for (const r of def.blocked) this.grid.block(r);

    this.columns = deskColumns(def.desks).columns;
    for (const d of def.desks) {
      this.grid.block(deskFootprint(d));
      const spot: Spot = { role: 'seat', x: d.x, y: d.y, lowLabel: false };
      approaches.set(spot, 'up');
      this.spots.push(spot);
      this.desks.push({ spot, permanent: d.spare !== true });
    }
    for (const s of def.spots) this.spots.push({ role: s.role, x: s.x, y: s.y, lowLabel: false });

    for (const spot of this.spots) {
      this.grid.open(spot, approaches.get(spot));
      const pool = this.roles.get(spot.role);
      if (pool) pool.push(spot);
      else this.roles.set(spot.role, [spot]);
    }

    for (const role of ['board', 'coffee', 'window'] as const) {
      [...this.byRole(role)]
        .sort((a, b) => a.x - b.x)
        .forEach((spot, i) => {
          spot.lowLabel = i % 2 === 1;
        });
    }
    [...this.byRole('lounge')]
      .sort((a, b) => a.x - b.x)
      .forEach((spot, i) => {
        spot.lowLabel = i % 2 === 0;
      });

    const doors = this.byRole('door');
    if (doors.length !== 1) this.problems.push(`a room needs exactly one door, this one has ${doors.length}`);
    this.door = doors[0] ?? { role: 'door', x: 16, y: this.wallH + 4, lowLabel: false };
    if (doors.length === 0) this.grid.open(this.door);
    for (const spot of this.spots) {
      if (spot !== this.door && !this.grid.find(this.door, spot)) {
        this.problems.push(`the ${spot.role} place at ${spot.x},${spot.y} cannot be reached from the door`);
      }
    }
  }

  /** In the order people should fill them. */
  byRole(role: SpotRole): readonly Spot[] {
    return this.roles.get(role) ?? [];
  }

  propsOf(kind: string): PlacedProp[] {
    const ref = refOf(kind);
    return this.props.filter((p) => p.kind === ref);
  }

  route(from: Point, to: Point): Point[] {
    return this.grid.find(from, to) ?? [{ x: to.x, y: to.y }];
  }

  walkable(p: Point): boolean {
    return this.grid.isFree(p);
  }

  /** An unknown spot becomes a place to stand. */
  resolveSpot(s: SceneSpot): Spot {
    return (
      this.spots.find((k) => k.role === s.role && k.x === s.x && k.y === s.y) ?? {
        role: 'overflow',
        x: s.x,
        y: s.y,
        lowLabel: false,
      }
    );
  }
}

function shift(r: Rect, dx: number, dy: number): Rect {
  return { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
}
