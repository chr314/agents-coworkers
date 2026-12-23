import { RIG_REF } from './look.ts';
import { check, type Static, Strict, Type } from './schema.ts';

export const GAGS = ['chatter', 'cat', 'flyby', 'blackout', 'strike', 'slapstick'] as const;
export type Gag = (typeof GAGS)[number];

/** Enforced by the server as well as hidden on the display. */
export const FEATURES = ['chat', 'actions', 'moments', 'requests', 'agents', 'reading', 'leaderboard'] as const;
export type Feature = (typeof FEATURES)[number];

export const VISIBILITY = ['members', 'public'] as const;

const ID = '[a-z0-9][a-z0-9-]{0,31}';
/** A room from a pack ("default/office") or one of the office's own rooms ("@<id>"). */
export const ROOM_REF = `^(?:${ID}/${ID}|@[a-z0-9]{6,32})$`;
export const LINES_REF = `^${ID}/${ID}$`;

export const OfficeSettings = Type.Object(
  {
    room: Type.String({ pattern: ROOM_REF }),
    lines: Type.Array(Type.String({ pattern: LINES_REF }), { minItems: 1, maxItems: 16, uniqueItems: true }),
    rig: Type.String({ pattern: RIG_REF }),
    pace: Type.Number({ minimum: 0.25, maximum: 4 }),
    visibility: Type.Enum(VISIBILITY),
    features: Type.Object(
      {
        chat: Type.Boolean(),
        actions: Type.Boolean(),
        moments: Type.Boolean(),
        requests: Type.Boolean(),
        agents: Type.Boolean(),
        reading: Type.Boolean(),
        leaderboard: Type.Boolean(),
      },
      Strict,
    ),
    gags: Type.Object(
      {
        chatter: Type.Boolean(),
        cat: Type.Boolean(),
        flyby: Type.Boolean(),
        blackout: Type.Boolean(),
        strike: Type.Boolean(),
        slapstick: Type.Boolean(),
      },
      Strict,
    ),
  },
  Strict,
);
export type OfficeSettings = Static<typeof OfficeSettings>;

export const DEFAULT_SETTINGS: OfficeSettings = {
  room: 'default/office',
  lines: ['default/clean', 'default/cheeky'],
  rig: 'human',
  pace: 1,
  visibility: 'members',
  features: {
    chat: true,
    actions: true,
    moments: true,
    requests: true,
    agents: true,
    reading: false,
    leaderboard: false,
  },
  gags: { chatter: true, cat: true, flyby: true, blackout: true, strike: true, slapstick: true },
};

export const OfficeName = Type.String({ minLength: 1, maxLength: 60 });
export const Slug = Type.String({ pattern: '^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$' });

/** Addresses the server uses itself, so no office may be called them. */
export const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'assets',
  'connect',
  'docs',
  'files',
  'healthz',
  'join',
  'login',
  'logout',
  'mcp',
  'new',
  'offices',
  'packs',
  'screen',
  'settings',
  'signin',
  'signout',
  'static',
  'stream',
]);

export function isSlug(value: unknown): value is string {
  return check(Slug, value) && !RESERVED_SLUGS.has(value);
}

const GREEK: Record<string, string> = {
  α: 'a',
  β: 'v',
  γ: 'g',
  δ: 'd',
  ε: 'e',
  ζ: 'z',
  η: 'i',
  θ: 'th',
  ι: 'i',
  κ: 'k',
  λ: 'l',
  μ: 'm',
  ν: 'n',
  ξ: 'x',
  ο: 'o',
  π: 'p',
  ρ: 'r',
  σ: 's',
  ς: 's',
  τ: 't',
  υ: 'y',
  φ: 'f',
  χ: 'ch',
  ψ: 'ps',
  ω: 'o',
};

/** A slug suggested from an office's name; may still be taken or reserved. */
export function slugify(name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[α-ω]/g, (ch) => GREEK[ch] ?? '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/, '');
  return plain.length >= 2 ? plain : '';
}
