import { AgentView, MOMENTS } from './display.ts';
import { ROOM_REF } from './office.ts';
import { check, Nullable, type Static, Strict, Type } from './schema.ts';

// A saved moment is not a picture: it is the state of the room at one instant, a few kilobytes of
// JSON the display draws again. Like everything else it holds only names and coarse status, and
// never what a person typed in the chat.

const Coord = Type.Number({ minimum: -1000, maximum: 4000 });
const Left = Type.Integer({ minimum: 0, maximum: 600_000 });
const Count = Type.Integer({ minimum: 0, maximum: 1_000_000 });

export const FACINGS = ['down', 'up', 'left', 'right'] as const;
export type Facing = (typeof FACINGS)[number];

export const SceneSpot = Type.Object(
  { role: Type.String({ minLength: 1, maxLength: 16 }), x: Coord, y: Coord },
  Strict,
);
export type SceneSpot = Static<typeof SceneSpot>;

export const ScenePlace = Type.Union([
  Type.Object({ kind: Type.Literal('desk') }, Strict),
  Type.Object({ kind: Type.Literal('door') }, Strict),
  Type.Object({ kind: Type.Literal('board'), spot: SceneSpot }, Strict),
  Type.Object({ kind: Type.Literal('break'), spot: SceneSpot, left: Left }, Strict),
  Type.Object({ kind: Type.Literal('strike'), spot: SceneSpot, left: Left }, Strict),
]);
export type ScenePlace = Static<typeof ScenePlace>;

export const SceneActor = Type.Object(
  {
    view: AgentView,
    home: SceneSpot,
    place: ScenePlace,
    motion: Type.Enum(['still', 'walking', 'fallen', 'carried']),
    fallenLeft: Left,
    x: Coord,
    y: Coord,
    facing: Type.Enum(FACINGS),
    frame: Count,
    cups: Type.Integer({ minimum: 0, maximum: 5 }),
    moment: Nullable(Type.Object({ kind: Type.Enum(MOMENTS), left: Left }, Strict)),
    escAge: Nullable(Left),
    say: Nullable(
      Type.Object(
        {
          /** As the line pack has it, names not filled in: the server keeps only lines the office has. */
          line: Type.String({ minLength: 1, maxLength: 240 }),
          /** Whom the line is about, by person id. */
          other: Nullable(Type.Integer({ minimum: -1e9, maximum: 1e12 })),
          left: Left,
          lift: Type.Integer({ minimum: 0, maximum: 200 }),
        },
        Strict,
      ),
    ),
  },
  Strict,
);
export type SceneActor = Static<typeof SceneActor>;

export const Scene = Type.Object(
  {
    v: Type.Literal(5),
    /** A room ref: "default/office", or "@<id>" for one of the office's own rooms. */
    room: Type.Object(
      { ref: Type.String({ pattern: ROOM_REF }), version: Type.Integer({ minimum: 1, maximum: 1_000_000 }) },
      Strict,
    ),
    now: Type.Integer({ minimum: 0, maximum: 1e14 }),
    /** The capturing display's own clock, which sets the sky outside. */
    wall: Type.Integer({ minimum: 0, maximum: 1e14 }),
    frame: Count,
    blackoutLeft: Left,
    flyby: Nullable(Type.Object({ kind: Type.Enum(['plane', 'ufo', 'pig']), x: Coord }, Strict)),
    cat: Nullable(
      Type.Object(
        {
          x: Coord,
          y: Coord,
          sitting: Type.Boolean(),
          desk: SceneSpot,
          color: Type.Integer({ minimum: 0, maximum: 0xffffff }),
          frame: Count,
          dir: Type.Union([Type.Literal(1), Type.Literal(-1)]),
        },
        Strict,
      ),
    ),
    actors: Type.Array(SceneActor, { maxItems: 60 }),
  },
  Strict,
);
export type Scene = Static<typeof Scene>;

export const MAX_CAPTION = 80;

export const MomentInput = Type.Object(
  { caption: Type.Optional(Type.String({ maxLength: MAX_CAPTION })), scene: Type.Unknown() },
  Strict,
);

export interface SavedMomentMeta {
  id: number;
  createdAt: number;
  caption: string;
  by: string | null;
  /** Whether whoever asked may delete it. */
  mayDelete: boolean;
}

export type SavedMoment = Omit<SavedMomentMeta, 'mayDelete'> & { scene: Scene };

export function parseScene(value: unknown): Scene | null {
  return check(Scene, value) ? value : null;
}
