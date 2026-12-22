import type { ApiError } from '@agents-coworkers/protocol';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
    readonly problems?: string[],
  ) {
    super(message);
  }
}

export const fail = (status: ContentfulStatusCode, code: string, message: string, problems?: string[]): never => {
  throw new HttpError(status, code, message, problems);
};

export const notFound = (what = 'Not found'): never => fail(404, 'not_found', what);
export const forbidden = (what = 'You may not do that'): never => fail(403, 'forbidden', what);
export const signedOut = (): never => fail(401, 'signed_out', 'Sign in first');
export const slowDown = (): never => fail(429, 'slow_down', 'Slow down a little');

export function errorResponse(err: unknown, c: Context): Response {
  if (err instanceof HttpError) {
    const body: ApiError = {
      error: { code: err.code, message: err.message, ...(err.problems ? { problems: err.problems } : {}) },
    };
    return c.json(body, err.status);
  }
  console.error(err);
  return c.json({ error: { code: 'internal', message: 'Something went wrong on the server' } } satisfies ApiError, 500);
}
