import { check, type Static, Strict, Type } from './schema.ts';

export { SHIRT_COLORS } from './colors.ts';

// A look is a handful of small numbers a person picked. The rig it names decides what each number
// means (skin tone or robot metal, hair colour or robot lights), from the rig's own palettes.

/** A body from the default pack ("human"), or from another pack ("<pack>/<rig>"). */
export const RIG_REF = '^(?:[a-z0-9][a-z0-9-]{0,31}/)?[a-z0-9][a-z0-9-]{0,31}$';
export const DEFAULT_RIGS = ['human', 'robot'] as const;

export const ACCESSORIES = ['none', 'glasses', 'cap', 'headphones'] as const;
export type Accessory = (typeof ACCESSORIES)[number];

export const LOOK_RANGE = { skin: 6, hair: 8, hairStyle: 6 } as const;

export const LookChoice = Type.Object(
  {
    rig: Type.String({ pattern: RIG_REF }),
    skin: Type.Integer({ minimum: 0, maximum: LOOK_RANGE.skin - 1 }),
    hair: Type.Integer({ minimum: 0, maximum: LOOK_RANGE.hair - 1 }),
    hairStyle: Type.Integer({ minimum: 0, maximum: LOOK_RANGE.hairStyle - 1 }),
    accessory: Type.Enum(ACCESSORIES),
  },
  Strict,
);
export type LookChoice = Static<typeof LookChoice>;

export function parseLook(value: unknown): LookChoice | null {
  return check(LookChoice, value) ? value : null;
}
