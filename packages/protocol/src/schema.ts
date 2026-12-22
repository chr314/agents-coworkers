import Type, { type Static, type TSchema } from 'typebox';
import Value from 'typebox/value';

export type { Static, TSchema };
export { Type };

// Value.Check rather than compiled checks: compiling uses `new Function`, which the pages' CSP forbids.
export function check<T extends TSchema>(schema: T, value: unknown): value is Static<T> {
  return Value.Check(schema, value);
}

export function parse<T extends TSchema>(schema: T, value: unknown): Static<T> | null {
  return Value.Check(schema, value) ? (value as Static<T>) : null;
}

/**
 * Readable problems, one per place in the value; empty only for a value that `check` accepts. The
 * errors serve for the wording alone: the library stops after a few, and not all of them are shown.
 */
export function problems(schema: TSchema, value: unknown, max = 8): string[] {
  if (Value.Check(schema, value)) return [];
  const byPath = new Map<string, string>();
  for (const error of Value.Errors(schema, value)) {
    // Inside an anyOf every branch reports; the anyOf's own error says it once.
    if (error.keyword === 'boolean' || /\/anyOf\/\d+/.test(error.schemaPath)) continue;
    const path = error.instancePath.split('/').filter(Boolean).join('.');
    if (error.keyword === 'additionalProperties') {
      const extra = (error.params as { additionalProperties?: string[] }).additionalProperties ?? [];
      for (const key of extra) byPath.set(path ? `${path}.${key}` : key, 'is not allowed here');
      continue;
    }
    if (!byPath.has(path)) byPath.set(path, error.message);
  }
  if (byPath.size === 0) return ['it does not have the right form'];
  return [...byPath].slice(0, max).map(([path, message]) => (path ? `${path}: ${message}` : message));
}

export const Color = Type.String({ pattern: '^#[0-9a-fA-F]{6}$' });
export const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
export const Strict = { additionalProperties: false } as const;
