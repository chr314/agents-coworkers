import { Color, type Static, Strict, Type } from './schema.ts';

// Furniture and characters are pictures made of pieces: small images from a pack's sprite sheet,
// laid down in order. A piece can be tinted with a colour slot (a person's shirt, a sofa's colour),
// shown only when some variables match, animated, stretched or repeated with the size of the thing.

/** A length along an axis: `a`, or `[a, b]` meaning a + b × the furniture's width (for x) or height (for y). */
export const Len = Type.Union([Type.Number(), Type.Tuple([Type.Number(), Type.Number()])]);
export type Len = Static<typeof Len>;

/** A y offset; `{ floor: n }` is measured from where the back wall meets the floor, not from the furniture. */
export const YLen = Type.Union([Len, Type.Object({ floor: Type.Number() }, Strict)]);
export type YLen = Static<typeof YLen>;

/** How many times something repeats: max(min, floor((size − less) / per) − minus). */
export const Count = Type.Object(
  {
    per: Type.Number({ exclusiveMinimum: 0 }),
    less: Type.Optional(Type.Number()),
    minus: Type.Optional(Type.Number()),
    min: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  Strict,
);
export type Count = Static<typeof Count>;

/** Shown only when every listed variable has one of the listed values. */
export const When = Type.Record(
  Type.String({ pattern: '^[a-zA-Z][a-zA-Z0-9]{0,31}$' }),
  Type.Array(Type.Union([Type.String(), Type.Number(), Type.Boolean()]), { minItems: 1, maxItems: 64 }),
);
export type When = Static<typeof When>;

const FrameName = Type.String({ minLength: 1, maxLength: 64 });

export const AnimFrame = Type.Object(
  {
    f: Type.Union([FrameName, Type.Null()]),
    x: Type.Number(),
    y: Type.Number(),
    ticks: Type.Integer({ minimum: 1, maximum: 100_000 }),
  },
  Strict,
);
export type AnimFrame = Static<typeof AnimFrame>;

export const Piece = Type.Object(
  {
    /** The image, by its frame name in the sprite sheet. Left out for an animated piece. */
    f: Type.Optional(FrameName),
    x: Len,
    y: YLen,
    /** Stretches the image to this size; meant for one-pixel images. */
    w: Type.Optional(Len),
    h: Type.Optional(Len),
    /** A colour slot the white of the image is multiplied by. */
    tint: Type.Optional(Type.String({ pattern: '^[a-zA-Z][a-zA-Z0-9]{0,31}$' })),
    /** Lighter (> 0) or darker (< 0) than the slot's colour, by up to 1. */
    shade: Type.Optional(Type.Number({ minimum: -1, maximum: 1 })),
    when: Type.Optional(When),
    repeat: Type.Optional(Type.Object({ every: Type.Number(), count: Count }, Strict)),
    /** Frames in turn, by the office's animation ticks; `phase` shifts where the cycle starts. */
    anim: Type.Optional(
      Type.Object(
        { frames: Type.Array(AnimFrame, { minItems: 1, maxItems: 512 }), phase: Type.Optional(Type.Integer()) },
        Strict,
      ),
    ),
  },
  Strict,
);
export type Piece = Static<typeof Piece>;

const POSE = '^[a-z][a-z0-9-]{0,31}$';
const AtlasRef = Type.String({ pattern: '^[a-z0-9][a-z0-9._-]{0,63}\\.json$' });

export const Layer = Type.Object({ z: Len, pieces: Type.Array(Piece, { maxItems: 4000 }) }, Strict);
export type Layer = Static<typeof Layer>;

export const FurnitureSpot = Type.Object(
  {
    role: Type.Enum(['overflow', 'door', 'coffee', 'board', 'window', 'lounge', 'play', 'picket']),
    x: Len,
    /** Measured from the furniture's y, or from the floor line with `from: "floor"`. */
    y: Type.Number(),
    from: Type.Optional(Type.Literal('floor')),
    face: Type.Optional(Type.Enum(['down', 'up', 'left', 'right'])),
    pose: Type.Optional(Type.String({ pattern: POSE })),
    /** The side the place is entered from when furniture is in the way. */
    approach: Type.Optional(Type.Enum(['up', 'down'])),
    repeat: Type.Optional(Type.Object({ every: Type.Number(), count: Count }, Strict)),
  },
  Strict,
);
export type FurnitureSpot = Static<typeof FurnitureSpot>;

const Size = Type.Object({ w: Type.Number({ minimum: 0 }), h: Type.Number({ minimum: 0 }) }, Strict);
const Range = Type.Object({ min: Type.Number({ minimum: 1 }), max: Type.Number({ minimum: 1 }) }, Strict);

export const FurnitureKind = Type.Object(
  {
    name: Type.Optional(Type.String({ maxLength: 40 })),
    /** wall: hangs on the back wall; flat: lies on the floor; floor: stands in the room, sorted by depth with people. */
    layer: Type.Enum(['wall', 'flat', 'floor']),
    size: Size,
    resizable: Type.Optional(Type.Object({ w: Type.Optional(Range), h: Type.Optional(Range) }, Strict)),
    /** Drawn by the renderer in code rather than from pieces. */
    drawn: Type.Optional(Type.Literal('clock')),
    /** The default for the `color` slot when a room gives none. */
    color: Type.Optional(Color),
    footprint: Type.Optional(Type.Object({ x: Len, y: Len, w: Len, h: Len }, Strict)),
    spots: Type.Optional(Type.Array(FurnitureSpot, { maxItems: 32 })),
    /** Wall and flat furniture: drawn once, behind everything. */
    art: Type.Optional(Type.Array(Piece, { maxItems: 4000 })),
    /** Floor furniture: each layer is sorted at its own depth line, z below the furniture's y. */
    layers: Type.Optional(Type.Array(Layer, { maxItems: 8 })),
  },
  Strict,
);
export type FurnitureKind = Static<typeof FurnitureKind>;

/** A pack's furniture file. Desks and chairs are drawn at the seat; a desk's variables are occupied, cups, chained and cobweb. */
export const FurnitureFile = Type.Object(
  {
    atlas: AtlasRef,
    kinds: Type.Record(Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,31}$' }), FurnitureKind),
    desk: Type.Optional(
      Type.Object(
        {
          layers: Type.Array(Layer, { minItems: 1, maxItems: 4 }),
          /** The middle of the laptop's lid, where the agent's logo goes. */
          sticker: Type.Optional(Type.Object({ x: Type.Number(), y: Type.Number() }, Strict)),
        },
        Strict,
      ),
    ),
    chair: Type.Optional(Type.Object({ layers: Type.Array(Layer, { minItems: 1, maxItems: 4 }) }, Strict)),
  },
  Strict,
);
export type FurnitureFile = Static<typeof FurnitureFile>;

/** Where a slot's colour comes from: a look's index into a palette, a hash of the session, or the person's colour. */
export const Slot = Type.Object(
  {
    from: Type.Enum(['skin', 'hair', 'shirt', 'seed']),
    palette: Type.Optional(Type.Array(Color, { minItems: 1, maxItems: 64 })),
    /** For `seed`: how far the session's hash is shifted before picking from the palette. */
    shift: Type.Optional(Type.Integer({ minimum: 0, maximum: 31 })),
  },
  Strict,
);
export type Slot = Static<typeof Slot>;

/**
 * A character's body. Variables a piece can depend on: hairStyle, accessory, shades, flushed,
 * party, dunce, blink. A timeline is keyed "<pose>/<facing>/<standing|seated>", with "/fast" for
 * the hurried version where it differs, and lists [frame index, ticks].
 */
export const RigFile = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 40 }),
    atlas: AtlasRef,
    slots: Type.Record(Type.String({ pattern: '^[a-zA-Z][a-zA-Z0-9]{0,31}$' }), Slot),
    /** The eyes close for one tick in every `every`. */
    blink: Type.Object({ every: Type.Integer({ minimum: 2 }) }, Strict),
    poses: Type.Array(Type.String({ pattern: POSE }), { minItems: 1, maxItems: 64 }),
    /** What to draw for a pose this rig has no drawing of; chains end at "stand". */
    fallback: Type.Record(Type.String({ pattern: POSE }), Type.String({ pattern: POSE })),
    pieces: Type.Array(Piece, { maxItems: 100_000 }),
    frames: Type.Array(Type.Array(Type.Integer({ minimum: 0 }), { maxItems: 256 }), { maxItems: 100_000 }),
    timelines: Type.Record(
      Type.String({ pattern: '^[a-z][a-z0-9-]{0,31}/(down|up|left|right)/(standing|seated)(/fast)?$' }),
      Type.Array(Type.Tuple([Type.Integer({ minimum: 0 }), Type.Integer({ minimum: 1 })]), {
        minItems: 1,
        maxItems: 1024,
      }),
    ),
  },
  Strict,
);
export type RigFile = Static<typeof RigFile>;

const AtlasRect = Type.Object({
  x: Type.Integer({ minimum: 0 }),
  y: Type.Integer({ minimum: 0 }),
  w: Type.Integer({ minimum: 1 }),
  h: Type.Integer({ minimum: 1 }),
});

/** A sprite sheet's frame list, in the format Pixi reads; other fields it may carry are left alone. */
export const AtlasFile = Type.Object({
  frames: Type.Record(Type.String({ minLength: 1, maxLength: 64 }), Type.Object({ frame: AtlasRect })),
  meta: Type.Object({ image: Type.String({ pattern: '^[a-z0-9][a-z0-9._-]{0,63}\\.png$' }) }),
});
export type AtlasFile = Static<typeof AtlasFile>;
