import { RequestCreate, RequestOp, type RequestView } from '@agents-coworkers/protocol';
import { type Context, Hono } from 'hono';
import { officeAccess } from '../auth/access.ts';
import { toPerson } from '../auth/store.ts';
import type { Ctx, Env } from '../context.ts';
import { readBody } from '../lib/body.ts';
import { fail, notFound, slowDown } from '../lib/errors.ts';
import { RateLimiter } from '../lib/ratelimit.ts';
import { bodyRoute } from '../lib/route.ts';
import { settingsOf } from '../offices/store.ts';
import { RequestDesk, requestsOn } from './service.ts';

const CREATES_PER_MINUTE = 6;
const OPS_PER_MINUTE = 60;
const READS_PER_MINUTE = 120;

export function requestRoutes(ctx: Ctx): Hono<Env> {
  const { now } = ctx;
  const createLimiter = new RateLimiter(CREATES_PER_MINUTE);
  const opLimiter = new RateLimiter(OPS_PER_MINUTE);
  const readLimiter = new RateLimiter(READS_PER_MINUTE);
  const routes = new Hono<Env>();

  const open = (c: Context<Env>) => {
    const access = officeAccess(c, ctx, 'member');
    if (!requestsOn(settingsOf(access.office))) fail(404, 'requests_off', 'Requests are switched off in this office');
    return { office: access.office, me: toPerson(access.account!), desk: new RequestDesk(ctx, access.office.id) };
  };

  routes.get('/:slug/requests', (c) => {
    const { me, desk } = open(c);
    if (!readLimiter.allow(me.id, now())) slowDown();
    return c.json(desk.listFor(me.id) satisfies RequestView[]);
  });

  routes.post(
    '/:slug/requests',
    bodyRoute(ctx, {
      may: open,
      limit: (_, { me }) => {
        if (!createLimiter.allow(me.id, now())) slowDown();
      },
      read: (c) => readBody(c, RequestCreate, 8000),
      run: (c, { me, desk }, body) => c.json(desk.viewOf(desk.create(me, body).row) satisfies RequestView, 201),
    }),
  );

  routes.post(
    '/:slug/requests/:id',
    bodyRoute(ctx, {
      may: open,
      limit: (_, { me }) => {
        if (!opLimiter.allow(me.id, now())) slowDown();
      },
      read: (c) => readBody(c, RequestOp, 4000),
      run: (c, { office, me, desk }, body) => {
        const id = Number(c.req.param('id'));
        const row = (Number.isSafeInteger(id) ? ctx.requests.get(office.id, id) : null) ?? notFound('No such request');
        return c.json(desk.viewOf(desk.act(me, row, body).row) satisfies RequestView);
      },
    }),
  );

  return routes;
}
