import { problems, type Static, type TSchema } from '@agents-coworkers/protocol';
import type { Context } from 'hono';
import { fail } from './errors.ts';

/** For the whole body: one that trickles in must not hold a request open for as long as it likes. */
const BODY_MS = 30_000;

const tooLarge = (): never => fail(413, 'too_large', 'That is too much at once');

/** The body's bytes, refused as soon as it passes `maxBytes`, whatever Content-Length claimed. */
export async function readBytes(c: Context, maxBytes: number, withinMs = BODY_MS): Promise<Uint8Array> {
  if (Number(c.req.header('content-length') ?? 0) > maxBytes) tooLarge();
  const body = c.req.raw.body;
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    void reader.cancel().catch(() => {});
  }, withinMs);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (late) fail(408, 'too_slow', 'That took too long to arrive');
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    clearTimeout(timer);
  }
  return Buffer.concat(chunks);
}

/**
 * The JSON body, or `{}` when there is none. Only `application/json` is read: a form on another
 * site can send text/plain without asking first, but never JSON.
 */
export async function readJson(c: Context, maxBytes: number): Promise<unknown> {
  const bytes = await readBytes(c, maxBytes);
  if (bytes.byteLength === 0) return {};
  const type = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') fail(415, 'not_json', 'Send JSON, with Content-Type: application/json');
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return fail(400, 'invalid_json', 'The body is not JSON');
  }
}

export async function readBody<T extends TSchema>(c: Context, schema: T, maxBytes = 16_000): Promise<Static<T>> {
  const value = await readJson(c, maxBytes);
  const found = problems(schema, value);
  if (found.length > 0) fail(400, 'invalid', 'Some of that is not right', found);
  return value as Static<T>;
}
