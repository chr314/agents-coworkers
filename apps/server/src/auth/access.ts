import { connectPath } from '@agents-coworkers/core/links';
import { type Link, SETUP_CODE_S, type Viewer } from '@agents-coworkers/protocol';
import { getConnInfo } from '@hono/bun';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Config } from '../config.ts';
import type { Ctx, Env, Who } from '../context.ts';
import { addressKey } from '../lib/address.ts';
import { fail, forbidden, notFound, signedOut } from '../lib/errors.ts';
import type { MembershipRow, OfficeRow } from '../offices/store.ts';
import type { AccountRow, Signed } from './store.ts';

export const SESSION_COOKIE = 'acw_session';
export const SCREEN_COOKIE = 'acw_screen';

/** What a request came with to say who it is from. */
export interface Credentials {
  token: string;
  session: string | undefined;
  screen: string | undefined;
}

export const credentialsOf = (c: Context): Credentials => ({
  token: bearer(c),
  session: getCookie(c, SESSION_COOKIE),
  screen: getCookie(c, SCREEN_COOKIE),
});

export function bearer(c: Context): string {
  const header = c.req.header('authorization') ?? '';
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
}

/** The host this server is reached at, as the browser saw it. */
function hostOf(c: Context, config: Config): string | undefined {
  const forwarded = config.trustProxy ? c.req.header('x-forwarded-host')?.split(',')[0]?.trim() : undefined;
  return forwarded || c.req.header('host');
}

export function ownOrigin(c: Context, config: Config): boolean {
  const origin = c.req.header('origin');
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === hostOf(c, config);
  } catch {
    return false;
  }
}

/**
 * Any site can make a browser send a request here, cookies and all. Reading is harmless, but a
 * change must come from this site's own pages. Tools send no Origin or Sec-Fetch-Site and pass.
 */
function fromOwnPages(c: Context, config: Config): boolean {
  if (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.method === 'OPTIONS') return true;
  const site = c.req.header('sec-fetch-site');
  if (site !== undefined) return site === 'same-origin' || site === 'none';
  return ownOrigin(c, config);
}

/** An agent token wins over a browser's sign-in. */
function signedInAs({ accounts, now }: Ctx, { token, session }: Credentials): Signed | null {
  if (token) return accounts.byToken(token, now());
  const row = session ? accounts.session(session, 'account', now()) : null;
  const account = row?.accountId ? accounts.get(row.accountId) : null;
  return row && account ? { account, tokenId: row.tokenId } : null;
}

const NOBODY: Who = { account: null, tokenId: null, via: null };

function whoAsks(ctx: Ctx, credentials: Credentials): Who {
  const signed = signedInAs(ctx, credentials);
  if (signed) return { ...signed, via: credentials.token ? 'token' : 'cookie' };
  return credentials.token ? fail(401, 'bad_token', 'That token is not known here') : NOBODY;
}

/** Asks the database again who this is: a sign-in or token can end while a request is held open. */
export function refreshWho(ctx: Ctx, c: Context<Env>): void {
  c.set('who', whoAsks(ctx, credentialsOf(c)));
}

export function identify(ctx: Ctx): MiddlewareHandler<Env> {
  return async (c, next) => {
    const credentials = credentialsOf(c);
    if (!credentials.token && !fromOwnPages(c, ctx.config)) return forbidden('Changes must come from this site');
    c.set('who', whoAsks(ctx, credentials));
    return next();
  };
}

export function needAccount(c: Context<Env>): AccountRow {
  return c.var.who.account ?? signedOut();
}

export function needAdmin(c: Context<Env>): AccountRow {
  const account = needAccount(c);
  if (!account.admin) forbidden('Only server admins may do that');
  return account;
}

/** Where this request came in, as its sender sees it. */
function siteOf(c: Context, config: Config): URL {
  if (config.publicUrl) return new URL(config.publicUrl);
  const url = new URL(c.req.url);
  if (config.trustProxy) {
    const proto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim();
    const host = c.req.header('x-forwarded-host')?.split(',')[0]?.trim();
    if (proto === 'http' || proto === 'https') url.protocol = `${proto}:`;
    if (host) url.host = host;
    return url;
  }
  // Behind a proxy nobody told us about, only the browser knows that the page came over https. A
  // link or cookie for plain http would then carry its secret in the clear.
  const origin = c.req.header('origin');
  if (origin?.startsWith('https://') && ownOrigin(c, config)) url.protocol = 'https:';
  return url;
}

export function setSignIn(c: Context, { config }: Ctx, name: string, secret: string, maxAgeMs: number): void {
  setCookie(c, name, secret, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: siteOf(c, config).protocol === 'https:',
    maxAge: Math.floor(maxAgeMs / 1000),
  });
}

export function clearSignIn(c: Context, name: string): void {
  deleteCookie(c, name, { path: '/' });
}

/**
 * Signs this browser in as `account`, ending whatever sign-in it had before. `tokenId` is the
 * computer whose link it came through, if any: revoking that computer signs the browser out.
 */
export function signIn(c: Context<Env>, ctx: Ctx, account: AccountRow, tokenId: number | null = null): void {
  const previous = getCookie(c, SESSION_COOKIE);
  if (previous) {
    ctx.accounts.closeSession(previous);
    ctx.streams.recheck();
  }
  const secret = ctx.accounts.openSession(
    { kind: 'account', accountId: account.id, tokenId },
    ctx.config.sessionMs,
    ctx.now(),
  );
  setSignIn(c, ctx, SESSION_COOKIE, secret, ctx.config.sessionMs);
  c.set('who', { account, tokenId, via: 'cookie' });
}

export function setupLink(c: Context<Env>, ctx: Ctx, account: AccountRow): Link {
  const { tokenId } = c.var.who;
  const code = ctx.accounts.createCode('setup', { accountId: account.id, tokenId }, SETUP_CODE_S, ctx.now());
  return { url: linkTo(c, ctx, connectPath(code)), expiresIn: SETUP_CODE_S };
}

export function linkTo(c: Context, { config }: Ctx, path: string): string {
  return (config.publicUrl || siteOf(c, config).origin) + path;
}

/** The asker's address as limits count it; see `addressKey`. */
export function clientIp(c: Context, ctx: Ctx): string {
  return addressKey(rawAddress(c, ctx));
}

function rawAddress(c: Context, { config }: Ctx): string {
  if (config.trustProxy > 0) {
    // Each proxy adds the address it was called from at the end. Anything before what our own
    // proxies added came with the request, so a visitor can write whatever they like there.
    const hops = (c.req.header('x-forwarded-for') ?? '').split(',').map((hop) => hop.trim());
    const forwarded = hops[Math.max(0, hops.length - config.trustProxy)];
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export interface OfficeAccess {
  office: OfficeRow;
  viewer: Viewer;
  account: AccountRow | null;
  membership: MembershipRow | null;
}

const RANK: Record<Viewer, number> = { visitor: 0, screen: 0, member: 1, admin: 2, owner: 2 };

/** What somebody may be in an office; null when they may not even look. */
export function viewerIn(
  ctx: Ctx,
  office: OfficeRow,
  account: AccountRow | null,
  membership: MembershipRow | null,
  screen: string | undefined,
): Viewer | null {
  if (membership) return membership.role;
  if (account?.admin) return 'admin';
  if (screen && ctx.accounts.session(screen, 'screen', ctx.now())?.officeId === office.id) return 'screen';
  return (office.settings as { visibility?: string }).visibility === 'public' ? 'visitor' : null;
}

/** What these credentials let somebody be in the office now, asked again from the database. */
export function viewerNow(ctx: Ctx, officeId: string, credentials: Credentials): Viewer | null {
  const office = ctx.offices.byId(officeId);
  if (!office) return null;
  const account = signedInAs(ctx, credentials)?.account ?? null;
  const membership = account ? ctx.offices.membership(account.id, office.id) : null;
  return viewerIn(ctx, office, account, membership, credentials.screen);
}

/**
 * The office named in the address, and what the asker may do in it. `view` lets in screens and,
 * in a public office, anyone; `member` needs a membership; `owner` an owner or a server admin.
 */
export function officeAccess(c: Context<Env>, ctx: Ctx, need: 'view' | 'member' | 'owner'): OfficeAccess {
  const office = ctx.offices.bySlug(c.req.param('slug') ?? '') ?? notFound('There is no office here');
  const account = c.var.who.account;
  const membership = account ? ctx.offices.membership(account.id, office.id) : null;
  const viewer = viewerIn(ctx, office, account, membership, getCookie(c, SCREEN_COOKIE));
  if (viewer === null) return account ? forbidden('This office is for its members') : signedOut();
  if (need === 'member' && !membership) forbidden('Only members of this office may do that');
  if (need === 'owner' && RANK[viewer] < 2 && !account?.admin) forbidden('Only the owners of this office may do that');
  return { office, viewer, account, membership };
}
