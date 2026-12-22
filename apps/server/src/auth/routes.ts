import { signInPath } from '@agents-coworkers/core/links';
import {
  type CodeInfo,
  type Link,
  McpAccess,
  type McpGrant,
  Setup,
  type SetupGrant,
  SIGNIN_CODE_S,
  type SignedIn,
  SignIn,
  SignOutEverywhere,
  UpdateMe,
  UpdateMembership,
} from '@agents-coworkers/protocol';
import { type Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Ctx, Env } from '../context.ts';
import { readBody } from '../lib/body.ts';
import { fail, notFound, slowDown } from '../lib/errors.ts';
import { RateLimiter } from '../lib/ratelimit.ts';
import { bodyRoute } from '../lib/route.ts';
import { cleanLine } from '../lib/text.ts';
import { leaveOffice } from '../offices/service.ts';
import { toRef } from '../offices/store.ts';
import {
  clearSignIn,
  clientIp,
  linkTo,
  needAccount,
  SCREEN_COOKIE,
  SESSION_COOKIE,
  setSignIn,
  setupLink,
  signIn,
} from './access.ts';
import { newFullName, newUsername } from './names.ts';
import { closeOpen, revokeComputer, signOutEverywhere } from './revoke.ts';
import { claim, deleteAccount, homeOf, meOf } from './service.ts';
import { type AccountRow, lookOf, toLivePerson, toPerson } from './store.ts';

/** Codes that did not work, per address per minute. Ones that do cost nothing: a team can share an address. */
const WRONG_CODES_PER_MINUTE = 20;
/** Per account: each changes something everybody sees, or stores a link. */
const EDITS_PER_MINUTE = 20;
const LINKS_PER_MINUTE = 10;

export function authRoutes(ctx: Ctx): Hono<Env> {
  const { accounts, offices, live, now } = ctx;
  const wrongCodes = new RateLimiter(WRONG_CODES_PER_MINUTE);
  const edits = new RateLimiter(EDITS_PER_MINUTE);
  const links = new RateLimiter(LINKS_PER_MINUTE);
  const routes = new Hono<Env>();
  const mayGuess = (c: Context<Env>) => {
    if (wrongCodes.spent(clientIp(c, ctx), now())) slowDown();
  };
  const wrongCode = (c: Context<Env>, status: 404 | 410, message: string): never => {
    wrongCodes.hit(clientIp(c, ctx), now());
    return status === 404 ? notFound(message) : fail(410, 'gone', message);
  };
  const editing = (_: Context<Env>, account: AccountRow) => {
    if (!edits.allow(account.id, now())) slowDown();
  };
  const linking = (account: AccountRow) => {
    if (!links.allow(account.id, now())) slowDown();
  };

  routes.get('/me', (c) => c.json(meOf(ctx, needAccount(c))));

  routes.patch(
    '/me',
    bodyRoute(ctx, {
      may: needAccount,
      limit: editing,
      read: (c) => readBody(c, UpdateMe),
      run: (c, account, body) => {
        const patch: Partial<AccountRow> = {};
        const mine = offices.of(account.id);
        if (body.name !== undefined && body.name !== account.name)
          patch.name = newUsername(ctx, body.name, 'name', account.id);
        if (body.fullName !== undefined && (body.fullName ?? '') !== (account.fullName ?? ''))
          patch.fullName = newFullName(ctx, body.fullName, 'fullName', account.id);
        if (body.color !== undefined && body.color.toLowerCase() !== account.color)
          patch.color = body.color.toLowerCase();
        if (body.look !== undefined && JSON.stringify(body.look) !== JSON.stringify(lookOf(account)))
          patch.look = body.look;
        const looksNew = Object.keys(patch).length > 0;
        if (body.home !== undefined) {
          const home =
            mine.find((o) => o.office.slug === body.home) ??
            fail(400, 'invalid', 'You are not a member of that office', ['home: not one of your offices']);
          patch.homeOfficeId = home.office.id;
        }
        const updated = accounts.update(account.id, patch)!;
        if (looksNew) live.updatePerson(toLivePerson(updated), now());
        return c.json(meOf(ctx, updated));
      },
    }),
  );

  routes.delete('/me', (c) => {
    const account = needAccount(c);
    deleteAccount(ctx, account.id, (office) => `Make somebody else an owner of ${office.name} first`);
    clearSignIn(c, SESSION_COOKIE);
    return c.body(null, 204);
  });

  routes.patch(
    '/me/offices/:slug',
    bodyRoute(ctx, {
      may: (c) => {
        const account = needAccount(c);
        const office = offices.bySlug(c.req.param('slug') ?? '') ?? notFound();
        if (!offices.membership(account.id, office.id)) notFound();
        return { account, office };
      },
      limit: (c, { account }) => editing(c, account),
      read: (c) => readBody(c, UpdateMembership),
      run: (c, { account, office }, { showAgents }) => {
        offices.setMembership(account.id, office.id, { showAgents });
        if (!showAgents) live.dropPerson(office.id, account.id, now());
        return c.json(meOf(ctx, account));
      },
    }),
  );

  routes.delete('/me/offices/:slug', (c) => {
    const account = needAccount(c);
    const office = offices.bySlug(c.req.param('slug')) ?? notFound();
    leaveOffice(ctx, office, account.id);
    return c.json(meOf(ctx, accounts.get(account.id)!));
  });

  routes.get('/me/tokens', (c) => c.json(accounts.tokens(needAccount(c).id)));

  // `?through=1`: also the computers connected with a link this one, or a browser it signed in, made.
  routes.delete('/me/tokens/:id', (c) => {
    const account = needAccount(c);
    if (!revokeComputer(ctx, account.id, Number(c.req.param('id')), c.req.query('through') === '1')) notFound();
    return c.body(null, 204);
  });

  routes.post('/me/setup-link', (c) => {
    const account = needAccount(c);
    linking(account);
    return c.json(setupLink(c, ctx, account), 201);
  });

  // For the computer that asks, with its token: what its agents use at /mcp instead of that token.
  const thisComputer = (c: Context<Env>): number => {
    const { via, tokenId } = c.var.who;
    needAccount(c);
    return via === 'token' && tokenId !== null
      ? tokenId
      : fail(403, 'not_a_computer', 'Only a connected computer can ask for that');
  };
  routes.post('/me/mcp-token', async (c) => {
    thisComputer(c);
    const { reads = false } = await readBody(c, McpAccess);
    const tokenId = thisComputer(c);
    linking(needAccount(c));
    return c.json({ token: accounts.createMcpToken(tokenId, reads) } satisfies McpGrant, 201);
  });
  routes.patch('/me/mcp-token', async (c) => {
    thisComputer(c);
    const { reads = false } = await readBody(c, McpAccess);
    if (!accounts.setMcpReads(thisComputer(c), reads)) notFound('This computer has no token for its agents');
    return c.body(null, 204);
  });
  routes.delete('/me/mcp-token', (c) => {
    accounts.removeMcpToken(thisComputer(c));
    return c.body(null, 204);
  });

  routes.post('/me/signin-link', (c) => {
    const account = needAccount(c);
    linking(account);
    const { tokenId } = c.var.who;
    const code = accounts.createCode('signin', { accountId: account.id, tokenId }, SIGNIN_CODE_S, now());
    return c.json({ url: linkTo(c, ctx, signInPath(code)), expiresIn: SIGNIN_CODE_S } satisfies Link, 201);
  });

  routes.get('/codes/:code', (c) => {
    mayGuess(c);
    const row = accounts.peekCode(c.req.param('code'), now()) ?? wrongCode(c, 404, 'This link has run out or was used');
    const office = row.officeId ? offices.byId(row.officeId) : null;
    const signedInAs = c.var.who.account;
    const account = row.kind === 'signin' && row.accountId ? accounts.get(row.accountId) : null;
    return c.json({
      kind: row.kind,
      office: office ? toRef(office) : null,
      signedInAs: signedInAs ? toPerson(signedInAs) : null,
      account: account ? toPerson(account) : null,
    } satisfies CodeInfo);
  });

  routes.post(
    '/signin',
    bodyRoute(ctx, {
      may: () => null,
      limit: mayGuess,
      read: (c) => readBody(c, SignIn),
      run: (c, _, { code, you }) => {
        const row = accounts.takeCode(code, now()) ?? wrongCode(c, 410, 'This link has run out or was used');
        const current = c.var.who.via === 'cookie' ? c.var.who.account : null;

        switch (row.kind) {
          case 'signin': {
            const account =
              (row.accountId && accounts.get(row.accountId)) || fail(410, 'gone', 'This link has run out');
            signIn(c, ctx, account, row.tokenId);
            const home = homeOf(ctx, account);
            return c.json({ to: home ? `/${home.slug}` : '/settings' } satisfies SignedIn);
          }
          case 'screen': {
            const office = (row.officeId && offices.byId(row.officeId)) || fail(410, 'gone', 'This office is gone');
            const ttl = ctx.config.screenMs;
            const secret = accounts.openSession(
              { kind: 'screen', officeId: office.id, label: row.label ?? 'Screen', madeBy: row.madeBy },
              ttl,
              now(),
            );
            setSignIn(c, ctx, SCREEN_COOKIE, secret, ttl);
            return c.json({ to: `/${office.slug}` } satisfies SignedIn);
          }
          case 'claim': {
            const account = claim(ctx, current, you);
            if (!current) signIn(c, ctx, account);
            return c.json({ to: '/admin' } satisfies SignedIn);
          }
          default:
            return fail(400, 'wrong_link', 'This link is for connecting a computer, not for a browser');
        }
      },
    }),
  );

  routes.post('/signout', (c) => {
    const secret = getCookie(c, SESSION_COOKIE);
    if (secret) accounts.closeSession(secret);
    if (c.var.who.account) closeOpen(ctx, c.var.who.account.id);
    clearSignIn(c, SESSION_COOKIE);
    return c.body(null, 204);
  });

  routes.post(
    '/me/signout-everywhere',
    bodyRoute(ctx, {
      may: needAccount,
      limit: null,
      read: (c) => readBody(c, SignOutEverywhere),
      run: (c, account, { computers = false }) => {
        signOutEverywhere(ctx, account.id, computers);
        clearSignIn(c, SESSION_COOKIE);
        return c.body(null, 204);
      },
    }),
  );

  // `npx agents-coworkers connect <link>` trades a setup link here, once, for an agent token.
  routes.post(
    '/setup',
    bodyRoute(ctx, {
      may: () => null,
      limit: mayGuess,
      read: (c) => readBody(c, Setup),
      run: (c, _, { code, label }) => {
        c.header('cache-control', 'no-store');
        const row = accounts.takeCode(code, now());
        const account = row?.kind === 'setup' && row.accountId ? accounts.get(row.accountId) : null;
        if (!row || !account) return wrongCode(c, 410, 'This setup link has run out or was used');
        const name = cleanLine(label ?? '', 40) ?? 'Coding agents';
        const token = accounts.createToken(account.id, name, row.tokenId, now());
        const home = homeOf(ctx, account);
        return c.json({
          token,
          account: toPerson(account),
          home: home ? toRef(home) : null,
          offices: offices
            .of(account.id)
            .map(({ office }) => ({ ...toRef(office), url: linkTo(c, ctx, `/${office.slug}`) })),
        } satisfies SetupGrant);
      },
    }),
  );

  return routes;
}
