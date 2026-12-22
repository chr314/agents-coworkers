import { parseIngestEvent } from '@agents-coworkers/protocol';
import { Hono } from 'hono';
import { toLivePerson } from '../auth/store.ts';
import type { Ctx, Env } from '../context.ts';
import { readJson } from '../lib/body.ts';
import { fail, slowDown } from '../lib/errors.ts';
import { RateLimiter } from '../lib/ratelimit.ts';
import { bodyRoute } from '../lib/route.ts';

const MAX_EVENT_BYTES = 2000;

/** One status event per request, from a reporter; it shows in every office whose member chose to show their agents. */
export function eventRoutes(ctx: Ctx): Hono<Env> {
  const { config, offices, live, now } = ctx;
  const limiter = new RateLimiter(config.ratePerMinute);
  const routes = new Hono<Env>();

  routes.post(
    '/events',
    bodyRoute(ctx, {
      may: (c) => (c.var.who.via === 'token' && c.var.who.account) || fail(401, 'bad_token', 'Send your agent token'),
      limit: (_, account) => {
        if (!limiter.allow(account.id, now())) slowDown();
      },
      read: async (c) =>
        parseIngestEvent(await readJson(c, MAX_EVENT_BYTES)) ?? fail(400, 'invalid', 'That is not a status event'),
      run: (c, account, event) => {
        const person = toLivePerson(account);
        let full = false;
        for (const { office, membership } of offices.of(account.id)) {
          if (!membership.showAgents) continue;
          if (!live.office(office.id).hub.ingest(person, event, now())) full = true;
          offices.touch(office.id, now());
        }
        if (full) fail(429, 'too_many_sessions', 'You have too many sessions open');
        return c.body(null, 204);
      },
    }),
  );

  return routes;
}
