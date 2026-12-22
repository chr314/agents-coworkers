import { MomentInput, parseScene, type SavedMoment, type SavedMomentMeta } from '@agents-coworkers/protocol';
import { type Context, Hono } from 'hono';
import { type OfficeAccess, officeAccess } from '../auth/access.ts';
import type { Ctx, Env } from '../context.ts';
import { readBody } from '../lib/body.ts';
import { fail, forbidden, notFound, slowDown } from '../lib/errors.ts';
import { RateLimiter } from '../lib/ratelimit.ts';
import { bodyRoute } from '../lib/route.ts';
import { cleanLine } from '../lib/text.ts';
import { settingsOf } from '../offices/store.ts';
import { sceneToKeep, sceneToShow } from './scene.ts';
import { MAX_MOMENTS, MAX_MOMENTS_EACH } from './store.ts';

/** A saved scene is a few kilobytes; anything much bigger is not one. */
export const MAX_MOMENT_BYTES = 100_000;
const SAVES_PER_MINUTE = 10;

export function momentRoutes(ctx: Ctx): Hono<Env> {
  const { moments, now } = ctx;
  const saves = new RateLimiter(SAVES_PER_MINUTE);
  const routes = new Hono<Env>();

  const open = (c: Context<Env>) => {
    const access = officeAccess(c, ctx, 'view');
    if (access.viewer === 'visitor') forbidden('Moments are for the people of this office');
    if (!settingsOf(access.office).features.moments) notFound('Moments are switched off in this office');
    return access;
  };
  const mayDelete = ({ viewer, account }: OfficeAccess, createdBy: number | null) =>
    viewer === 'owner' || viewer === 'admin' || (account !== null && createdBy === account.id);

  routes.get('/:slug/moments', (c) => {
    const access = open(c);
    return c.json(
      moments.list(access.office.id).map(({ createdBy, ...m }) => ({
        ...m,
        mayDelete: mayDelete(access, createdBy),
      })) satisfies SavedMomentMeta[],
    );
  });

  routes.get('/:slug/moments/:id', (c) => {
    const { office } = open(c);
    const row = moments.get(office.id, Number(c.req.param('id'))) ?? notFound();
    const scene = parseScene(row.scene) ?? fail(410, 'gone', 'This moment can no longer be shown');
    const by = row.createdBy === null ? null : (ctx.accounts.get(row.createdBy)?.name ?? null);
    return c.json({
      id: row.id,
      createdAt: row.createdAt,
      caption: row.caption,
      by,
      scene: sceneToShow(ctx, scene),
    } satisfies SavedMoment);
  });

  routes.post(
    '/:slug/moments',
    bodyRoute(ctx, {
      may: open,
      limit: (_, { office, account }) => {
        if (!saves.allow(account?.id ?? office.id, now())) slowDown();
      },
      read: (c) => readBody(c, MomentInput, MAX_MOMENT_BYTES),
      run: (c, { office, account }, body) => {
        const scene = parseScene(body.scene) ?? fail(400, 'invalid', 'That is not a scene');
        const createdBy = account?.id ?? null;
        // Refused, not made room for: the moment that would go may be somebody else's.
        if (moments.count(office.id) >= MAX_MOMENTS)
          fail(409, 'full', `This office has all the moments it can take (${MAX_MOMENTS}). Delete some first.`);
        if (moments.count(office.id, createdBy) >= MAX_MOMENTS_EACH)
          fail(
            409,
            'full',
            createdBy === null
              ? `The screens of this office have saved ${MAX_MOMENTS_EACH} moments. An owner can delete some.`
              : `You have saved ${MAX_MOMENTS_EACH} moments here. Delete some of yours first.`,
          );
        const caption = cleanLine(body.caption ?? '', 80) ?? '';
        const row = moments.add(office.id, { caption, scene: sceneToKeep(ctx, office, scene), createdBy }, now());
        return c.json(
          {
            id: row.id,
            createdAt: row.createdAt,
            caption,
            by: account?.name ?? null,
            mayDelete: createdBy !== null,
          } satisfies SavedMomentMeta,
          201,
        );
      },
    }),
  );

  routes.delete('/:slug/moments/:id', (c) => {
    const access = open(c);
    const row = moments.get(access.office.id, Number(c.req.param('id'))) ?? notFound();
    if (!mayDelete(access, row.createdBy)) forbidden('Only owners and whoever saved it may delete a moment');
    moments.remove(access.office.id, row.id);
    return c.body(null, 204);
  });

  return routes;
}
