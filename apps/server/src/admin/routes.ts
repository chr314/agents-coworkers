import {
  type AdminAccount,
  type AdminOffice,
  type AdminOverview,
  CLI_VERSION,
  UpdateAccount,
} from '@agents-coworkers/protocol';
import { Hono } from 'hono';
import { needAdmin } from '../auth/access.ts';
import { deleteAccount } from '../auth/service.ts';
import type { Ctx, Env } from '../context.ts';
import { readBody } from '../lib/body.ts';
import { fail, notFound } from '../lib/errors.ts';
import { bodyRoute } from '../lib/route.ts';
import { removeOffice } from '../offices/service.ts';
import { toRef } from '../offices/store.ts';

export function adminRoutes(ctx: Ctx): Hono<Env> {
  const { config, accounts, offices, live } = ctx;
  const routes = new Hono<Env>();

  routes.use('*', async (c, next) => {
    needAdmin(c);
    await next();
  });

  routes.get('/', (c) =>
    c.json({
      mode: config.offices,
      offices: offices.count(),
      accounts: accounts.count(),
      sessions: live.agents,
      version: CLI_VERSION,
    } satisfies AdminOverview),
  );

  routes.get('/offices', (c) => {
    const sizes = offices.memberCounts();
    return c.json(
      offices.list().map((o) => ({
        ...toRef(o),
        members: sizes.get(o.id) ?? 0,
        createdAt: o.createdAt,
        lastActiveAt: o.lastActiveAt,
      })) satisfies AdminOffice[],
    );
  });

  routes.delete('/offices/:slug', (c) => {
    const office = offices.bySlug(c.req.param('slug')) ?? notFound();
    removeOffice(ctx, office);
    return c.body(null, 204);
  });

  routes.get('/accounts', (c) => {
    const sizes = accounts.officeCounts();
    return c.json(
      accounts.list().map((a) => ({
        id: a.id,
        name: a.name,
        color: a.color,
        admin: a.admin,
        offices: sizes.get(a.id) ?? 0,
        createdAt: a.createdAt,
      })) satisfies AdminAccount[],
    );
  });

  routes.patch(
    '/accounts/:id',
    bodyRoute(ctx, {
      may: needAdmin,
      limit: null,
      read: (c) => readBody(c, UpdateAccount),
      run: (c, me, { admin }) => {
        const id = Number(c.req.param('id'));
        if (id === me.id && !admin) fail(409, 'last_admin', 'You cannot stop being an admin yourself');
        accounts.update(id, { admin }) ?? notFound();
        if (!admin) {
          accounts.dropScreenCodes(null, id);
          ctx.streams.recheck();
        }
        return c.body(null, 204);
      },
    }),
  );

  routes.delete('/accounts/:id', (c) => {
    const me = needAdmin(c);
    const id = Number(c.req.param('id'));
    if (id === me.id) fail(409, 'self', 'Delete your own account from your settings');
    if (!accounts.get(id)) notFound();
    deleteAccount(ctx, id, (office) => `They are the only owner of ${office.name}: make somebody else an owner first`);
    return c.body(null, 204);
  });

  return routes;
}
