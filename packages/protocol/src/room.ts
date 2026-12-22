import { Color, problems, type Static, Strict, Type } from './schema.ts';

/** The simulation asks for places by role, never by coordinates. */
export const SPOT_ROLES = [
  'seat',
  'overflow',
  'door',
  'coffee',
  'board',
  'window',
  'lounge',
  'play',
  'picket',
] as const;
export type SpotRole = (typeof SPOT_ROLES)[number];
/** Roles a room file may give a free-standing spot; seats come from desks. */
const FREE_ROLES = ['overflow', 'door', 'coffee', 'board', 'window', 'lounge', 'play', 'picket'] as const;

/** A furniture kind from the default pack ("sofa"), or from another pack ("<pack>/<kind>"). */
export const FURNITURE_REF = '^(?:[a-z0-9][a-z0-9-]{0,31}/)?[a-z0-9][a-z0-9-]{0,31}$';
/** A picture: a PNG beside a pack's room file, or an office's uploaded picture by its hash. */
export const IMAGE_REF = '^(?:[a-f0-9]{64}|[a-z0-9][a-z0-9._-]{0,63}\\.png)$';

export const Rect = Type.Object(
  {
    x: Type.Number({ minimum: -960, maximum: 960 }),
    y: Type.Number({ minimum: -540, maximum: 540 }),
    w: Type.Number({ minimum: 1, maximum: 960 }),
    h: Type.Number({ minimum: 1, maximum: 540 }),
  },
  Strict,
);
export type Rect = Static<typeof Rect>;

export const PropDef = Type.Object(
  {
    kind: Type.String({ pattern: FURNITURE_REF }),
    x: Type.Number({ minimum: -64, maximum: 1024 }),
    y: Type.Number({ minimum: -64, maximum: 604 }),
    w: Type.Optional(Type.Number({ minimum: 4, maximum: 960 })),
    h: Type.Optional(Type.Number({ minimum: 4, maximum: 540 })),
    color: Type.Optional(Color),
    src: Type.Optional(Type.String({ pattern: IMAGE_REF })),
    z: Type.Optional(Type.Number({ minimum: -64, maximum: 1000 })),
    footprint: Type.Optional(Rect),
  },
  Strict,
);
export type PropDef = Static<typeof PropDef>;

export const DeskDef = Type.Object(
  { x: Type.Number(), y: Type.Number(), spare: Type.Optional(Type.Boolean()) },
  Strict,
);
export type DeskDef = Static<typeof DeskDef>;

export const SpotDef = Type.Object({ role: Type.Enum(FREE_ROLES), x: Type.Number(), y: Type.Number() }, Strict);
export type SpotDef = Static<typeof SpotDef>;

export const Surfaces = Type.Object(
  {
    wall: Type.Object(
      { style: Type.Enum(['plain', 'brick']), color: Color, alt: Color, trim: Color, skirting: Color },
      Strict,
    ),
    floor: Type.Object({ style: Type.Enum(['tiles', 'planks', 'plain']), color: Color, alt: Color }, Strict),
  },
  Strict,
);
export type Surfaces = Static<typeof Surfaces>;

export const DEFAULT_SURFACES: Surfaces = {
  wall: { style: 'plain', color: '#e9e1cf', alt: '#d8cfba', trim: '#d8cfba', skirting: '#8b6f4e' },
  floor: { style: 'tiles', color: '#6f7f95', alt: '#69788e' },
};

export const RoomDef = Type.Object(
  {
    id: Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,31}$' }),
    version: Type.Integer({ minimum: 1, maximum: 1_000_000 }),
    name: Type.String({ minLength: 1, maxLength: 40 }),
    size: Type.Object(
      { w: Type.Number({ minimum: 160, maximum: 960 }), h: Type.Number({ minimum: 120, maximum: 540 }) },
      Strict,
    ),
    wallH: Type.Number({ minimum: 40, maximum: 270 }),
    surfaces: Surfaces,
    props: Type.Array(PropDef, { maxItems: 120 }),
    desks: Type.Array(DeskDef, { minItems: 1, maxItems: 40 }),
    spots: Type.Array(SpotDef, { maxItems: 80 }),
    blocked: Type.Array(Rect, { maxItems: 40 }),
  },
  Strict,
);
export type RoomDef = Static<typeof RoomDef>;

/** A room file may leave these out. */
const RoomFile = Type.Object(
  {
    ...RoomDef.properties,
    version: Type.Optional(RoomDef.properties.version),
    name: Type.Optional(RoomDef.properties.name),
    wallH: Type.Optional(RoomDef.properties.wallH),
    surfaces: Type.Optional(
      Type.Object(
        {
          wall: Type.Optional(Type.Partial(Surfaces.properties.wall)),
          floor: Type.Optional(Type.Partial(Surfaces.properties.floor)),
        },
        Strict,
      ),
    ),
    props: Type.Optional(RoomDef.properties.props),
    spots: Type.Optional(RoomDef.properties.spots),
    blocked: Type.Optional(RoomDef.properties.blocked),
  },
  Strict,
);

export function parseRoom(value: unknown): { ok: true; room: RoomDef } | { ok: false; problems: string[] } {
  const found = problems(RoomFile, value, 20);
  if (found.length > 0) return { ok: false, problems: found };
  const file = value as Static<typeof RoomFile>;
  const room: RoomDef = {
    id: file.id,
    version: file.version ?? 1,
    name: file.name ?? file.id,
    size: file.size,
    wallH: file.wallH ?? 64,
    surfaces: {
      wall: { ...DEFAULT_SURFACES.wall, ...file.surfaces?.wall },
      floor: { ...DEFAULT_SURFACES.floor, ...file.surfaces?.floor },
    },
    props: file.props ?? [],
    desks: file.desks,
    spots: file.spots ?? [],
    blocked: file.blocked ?? [],
  };
  const placement = placementProblems(room);
  return placement.length > 0 ? { ok: false, problems: placement } : { ok: true, room };
}

function placementProblems(room: RoomDef): string[] {
  const out: string[] = [];
  const { w, h } = room.size;
  if (room.wallH > h / 2) out.push(`wallH must be at most ${h / 2}, half the room's height`);
  room.props.forEach((p, i) => {
    if (p.x < -64 || p.x > w + 64 || p.y < -64 || p.y > h + 64) out.push(`props.${i} (${p.kind}) is outside the room`);
  });
  room.desks.forEach((d, i) => {
    if (d.x < 24 || d.x > w - 24 || d.y < room.wallH + 20 || d.y > h - 18) {
      out.push(`desks.${i} needs room for the desk: x from 24 to ${w - 24}, y from ${room.wallH + 20} to ${h - 18}`);
    }
  });
  room.spots.forEach((s, i) => {
    if (s.x < 8 || s.x > w - 8 || s.y < room.wallH + 4 || s.y > h - 4) {
      out.push(
        `spots.${i} (${s.role}) must stand on the floor: x from 8 to ${w - 8}, y from ${room.wallH + 4} to ${h - 4}`,
      );
    }
  });
  return out;
}
