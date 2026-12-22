import type { Context } from 'hono';
import { refreshWho } from '../auth/access.ts';
import type { Ctx, Env } from '../context.ts';

/**
 * A route that reads a body. A body can take as long as its sender likes to arrive, and an invite,
 * a role or a sign-in can end meanwhile, so who is asking and what they may do is checked again
 * once it is here. `run` returns a Response and not a promise of one: nothing can come between
 * that second check and the change.
 */
export function bodyRoute<Access, Body>(
  ctx: Ctx,
  route: {
    /** Throws when the asker may not do this. Runs twice, so it must change nothing. */
    may: (c: Context<Env>) => Access;
    /** Counted once, before the body is read; null for a route whose own rules bound it. */
    limit: ((c: Context<Env>, access: Access) => void) | null;
    read: (c: Context<Env>) => Promise<Body>;
    run: (c: Context<Env>, access: Access, body: Body) => Response;
  },
): (c: Context<Env>) => Promise<Response> {
  return async (c) => {
    const before = route.may(c);
    route.limit?.(c, before);
    const body = await route.read(c);
    refreshWho(ctx, c);
    return route.run(c, route.may(c), body);
  };
}
