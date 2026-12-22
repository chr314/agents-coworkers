import { type Static, Strict, Type } from './schema.ts';

// A pack is a folder of content: rooms, lines, furniture and characters. The default pack ships
// with the server; a server admin can add more under <DATA_DIR>/packs/<id>/. See docs/packs.md.

export const TRIGGERS = [
  'arrive',
  'leave',
  'think',
  'work',
  'grind',
  'meltdown',
  'blocked',
  'blockedLong',
  'asking',
  'facepalm',
  'relief',
  'celebrate',
  'startled',
  'zap',
  'compact',
  'sleep',
  'coffee',
  'window',
  'board',
  'plan',
  'runBack',
  'trip',
  'yolo',
  'delegate',
  'roast',
  'roastReply',
  'cat',
  'blackout',
  'fart',
  'fartNeighbour',
  'flyby',
  'sofa',
  'pingpong',
  'logo',
  'gripe',
  'strike',
  'strikeEnd',
  'scab',
  'dragged',
  'dunce',
  'chained',
  'tomato',
  'paper',
  'coffeeGift',
  'thrower',
  'helpOnWay',
  'helpComing',
  'helped',
] as const;
export type Trigger = (typeof TRIGGERS)[number];

const Id = Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,31}$' });
const File = Type.String({ pattern: '^(?:[a-z0-9][a-z0-9_-]{0,63}/)?[a-z0-9][a-z0-9._-]{0,63}\\.json$' });

export const PackManifest = Type.Object(
  {
    id: Id,
    name: Type.String({ minLength: 1, maxLength: 60 }),
    about: Type.Optional(Type.String({ maxLength: 300 })),
    rooms: Type.Optional(Type.Record(Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,31}$' }), File)),
    lines: Type.Optional(Type.Record(Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,31}$' }), File)),
    furniture: Type.Optional(File),
    logos: Type.Optional(File),
    characters: Type.Optional(Type.Record(Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,31}$' }), File)),
  },
  Strict,
);
export type PackManifest = Static<typeof PackManifest>;

export interface PackSummary {
  id: string;
  name: string;
  about: string | null;
  rooms: { id: string; name: string }[];
  lines: { id: string; name: string }[];
  characters: string[];
}

export const LinesFile = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 40 }),
    about: Type.Optional(Type.String({ maxLength: 300 })),
    lines: Type.Record(Type.String(), Type.Array(Type.Unknown(), { maxItems: 200 })),
  },
  Strict,
);
export type LinesFile = Static<typeof LinesFile>;
