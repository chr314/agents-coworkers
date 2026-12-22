import { joinPath, signInPath } from '@agents-coworkers/core/links';
import {
  CreateOffice,
  CreateScreen,
  Join,
  type Joined,
  type JoinInfo,
  type Link,
  type OfficeManage,
  type OfficeView,
  type Person,
  SCREEN_CODE_S,
  UpdateMember,
  UpdateOffice,
} from '@agents-coworkers/protocol';
import { type Context, Hono } from 'hono';
import { clientIp, linkTo, needAccount, type OfficeAccess, officeAccess, setupLink, signIn } from '../auth/access.ts';
import { toPerson } from '../auth/store.ts';
import type { Ctx, Env } from '../context.ts';
import { readBody } from '../lib/body.ts';
import { fail, forbidden, notFound, slowDown } from '../lib/errors.ts';
import { RateLimiter } from '../lib/ratelimit.ts';
import { bodyRoute } from '../lib/route.ts';
import { hash, safeEqual } from '../lib/secrets.ts';
import { cleanLine } from '../lib/text.ts';
import { createOffice, joinOffice, newInvite, removeMember, removeOffice, setRole, updateOffice } from './service.ts';
import { type OfficeRow, settingsOf, toRef } from './store.ts';

/** Invites that did not work, per address per minute; ones that do cost nothing. */
const WRONG_INVITES_PER_MINUTE = 20;
/** New people from one address per hour: room for a whole office behind one, not for a flood. */
const JOINS_PER_HOUR = 60;
/** By people the server does not know, from all addresses together. */
const NEW_OFFICES_PER_HOUR = 30;
const HOUR_MS = 3_600_000;
const EDITS_PER_MINUTE = 60;
const LINKS_PER_MINUTE = 10;

export function officeView({ office, viewer, account }: OfficeAccess): OfficeView {
  return { ...toRef(office), settings: settingsOf(office), viewer, me: account ? toPerson(account) : null };
}

export function officeRoutes(ctx: Ctx): Hono<Env> {
  const { config, offices, accounts, now } = ctx;
  const createLimiter = new RateLimiter(config.officesPerIpPerHour, HOUR_MS);
  const createLimiterForAll = new RateLimiter(NEW_OFFICES_PER_HOUR, HOUR_MS);
  const wrongInvites = new RateLimiter(WRONG_INVITES_PER_MINUTE);
  const joinLimiter = new RateLimiter(JOINS_PER_HOUR, HOUR_MS);
  const edits = new RateLimiter(EDITS_PER_MINUTE);
  const links = new RateLimiter(LINKS_PER_MINUTE);
  const routes = new Hono<Env>();

  const owning = (c: Context<Env>) => officeAccess(c, ctx, 'owner');
  const editing = (_: Context<Env>, { account }: OfficeAccess) => {
    if (!edits.allow(account?.id ?? 0, now())) slowDown();
  };
  const linking = (_: Context<Env>, { account }: OfficeAccess) => {
    if (!links.allow(account?.id ?? 0, now())) slowDown();
  };

  routes.post(
    '/',
    bodyRoute(ctx, {
      may: (c) => {
        const owner = c.var.who.account;
        if (config.offices === 'single' && !owner?.admin) forbidden('Only server admins make offices here');
        if (!owner?.admin && offices.count() >= config.maxOffices)
          fail(409, 'full', 'This server has all the offices it can take');
        return owner;
      },
      limit: null,
      read: (c) => readBody(c, CreateOffice),
      run: (c, owner, body) => {
        if (!owner?.admin) {
          if (!createLimiter.allow(clientIp(c, ctx), now())) slowDown();
          if (!owner && !createLimiterForAll.allow('all', now())) slowDown();
        }
        const made = createOffice(ctx, { name: body.name, slug: body.slug, owner, you: body.you });
        if (made.created) signIn(c, ctx, made.account);
        return c.json(toRef(made.office), 201);
      },
    }),
  );

  routes.get('/:slug', (c) => c.json(officeView(officeAccess(c, ctx, 'view'))));

  routes.get('/:slug/people', (c) => {
    const { office } = officeAccess(c, ctx, 'member');
    return c.json(offices.members(office.id).map(({ account }) => toPerson(account)) satisfies Person[]);
  });

  routes.get('/:slug/manage', (c) => {
    const access = officeAccess(c, ctx, 'owner');
    const { office } = access;
    return c.json({
      ...officeView(access),
      members: offices.memberList(office.id),
      invite: office.inviteHash !== null,
      screens: accounts.screens(office.id, now()).map((s) => ({
        id: s.id,
        label: s.label ?? 'Screen',
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        by: s.by,
      })),
      screenLinks: accounts.screenCodes(office.id, now()).map((s) => ({ ...s, label: s.label ?? 'Screen' })),
      maxMembers: config.maxMembers,
    } satisfies OfficeManage);
  });

  routes.patch(
    '/:slug',
    bodyRoute(ctx, {
      may: owning,
      limit: editing,
      read: (c) => readBody(c, UpdateOffice),
      run: (c, { office, account }, body) => c.json(toRef(updateOffice(ctx, office, account, body))),
    }),
  );

  routes.delete('/:slug', (c) => {
    const { office } = officeAccess(c, ctx, 'owner');
    removeOffice(ctx, office);
    return c.body(null, 204);
  });

  routes.post('/:slug/invite', (c) => {
    const access = owning(c);
    linking(c, access);
    const { office } = access;
    const code = newInvite(ctx, office);
    return c.json({ url: linkTo(c, ctx, joinPath(office.slug, code)), expiresIn: 0 } satisfies Link, 201);
  });

  routes.delete('/:slug/invite', (c) => {
    const { office } = officeAccess(c, ctx, 'owner');
    offices.update(office.id, { inviteHash: null }, now());
    return c.body(null, 204);
  });

  routes.patch(
    '/:slug/members/:id',
    bodyRoute(ctx, {
      may: owning,
      limit: editing,
      read: (c) => readBody(c, UpdateMember),
      run: (c, { office }, { role }) => {
        setRole(ctx, office, Number(c.req.param('id')), role);
        return c.json(offices.memberList(office.id));
      },
    }),
  );

  routes.delete('/:slug/members/:id', (c) => {
    const { office } = officeAccess(c, ctx, 'owner');
    removeMember(ctx, office, Number(c.req.param('id')));
    return c.json(offices.memberList(office.id));
  });

  routes.post(
    '/:slug/screens',
    bodyRoute(ctx, {
      may: owning,
      limit: linking,
      read: (c) => readBody(c, CreateScreen),
      run: (c, { office, account }, body) => {
        const label = cleanLine(body.label, 40) ?? 'Screen';
        const { tokenId } = c.var.who;
        const made = { officeId: office.id, label, madeBy: account?.id, tokenId };
        const code = accounts.createCode('screen', made, SCREEN_CODE_S, now());
        return c.json({ url: linkTo(c, ctx, signInPath(code)), expiresIn: SCREEN_CODE_S } satisfies Link, 201);
      },
    }),
  );

  routes.delete('/:slug/screen-links/:id', (c) => {
    if (!accounts.removeScreenCode(owning(c).office.id, c.req.param('id'))) notFound();
    return c.body(null, 204);
  });

  routes.delete('/:slug/screens/:id', (c) => {
    const { office } = officeAccess(c, ctx, 'owner');
    if (!accounts.removeScreen(office.id, c.req.param('id'))) notFound();
    ctx.streams.recheck(office.id);
    return c.body(null, 204);
  });

  const invited = (c: Context<Env>): OfficeRow => {
    const address = clientIp(c, ctx);
    if (wrongInvites.spent(address, now())) slowDown();
    const office = offices.bySlug(c.req.param('slug') ?? '');
    if (office?.inviteHash && safeEqual(hash(c.req.param('code') ?? ''), office.inviteHash)) return office;
    wrongInvites.hit(address, now());
    return notFound('This invite link does not work any more');
  };

  routes.get('/:slug/join/:code', (c) => {
    const office = invited(c);
    const account = c.var.who.account;
    return c.json({
      office: toRef(office),
      signedInAs: account ? toPerson(account) : null,
      member: account ? offices.membership(account.id, office.id) !== null : false,
    } satisfies JoinInfo);
  });

  routes.post(
    '/:slug/join/:code',
    bodyRoute(ctx, {
      may: invited,
      limit: null,
      read: (c) => readBody(c, Join),
      run: (c, office, { you }) => {
        const current = c.var.who.account;
        if (!current && !joinLimiter.allow(clientIp(c, ctx), now())) slowDown();
        const { account, created } = joinOffice(ctx, office, current, you);
        if (created) signIn(c, ctx, account);
        return c.json({ office: toRef(office), setup: setupLink(c, ctx, account) } satisfies Joined, 201);
      },
    }),
  );

  routes.get('/', (c) => {
    const account = needAccount(c);
    return c.json(offices.of(account.id).map(({ office }) => toRef(office)));
  });

  return routes;
}
