import { createMcpHandler } from '@modelcontextprotocol/server';
import { type Context, Hono } from 'hono';
import { bearer, ownOrigin } from '../auth/access.ts';
import type { Ctx, Env } from '../context.ts';
import { readJson } from '../lib/body.ts';
import { fail, forbidden, slowDown } from '../lib/errors.ts';
import { RateLimiter } from '../lib/ratelimit.ts';
import { toolServer } from './tools.ts';

/** What a token may do besides writing. */
const READS = 'reads';
const CALLS_PER_MINUTE = 120;
const MAX_BODY = 32_000;
/** Notifications somebody may listen for. There are none, but some clients hold a stream open for them. */
const MAX_LISTENING = 200;

/**
 * The office as an MCP server: https://modelcontextprotocol.io, Streamable HTTP without sessions.
 * It takes only the token made for it (`POST /api/me/mcp-token`), which opens nothing else.
 */
export function mcpRoutes(ctx: Ctx): Hono<Env> {
  const { accounts, config, now, log } = ctx;
  const calls = new RateLimiter(CALLS_PER_MINUTE);
  const serve = toolServer(ctx);
  const handler = createMcpHandler(
    ({ authInfo }) => serve(Number(authInfo?.clientId), !!authInfo?.scopes.includes(READS)),
    {
      maxSubscriptions: MAX_LISTENING,
      onerror: (error) => log(`mcp: ${error.message}`),
    },
  );

  const callerOf = (c: Context): { id: number; reads: boolean } => {
    const signed = accounts.byMcpToken(bearer(c), now());
    if (signed) return { id: signed.account.id, reads: signed.reads };
    c.header('www-authenticate', 'Bearer');
    return fail(401, 'bad_token', 'This address needs the token that connect --mcp makes');
  };

  const routes = new Hono<Env>();
  routes.all('/mcp', async (c) => {
    // A browser says where a page is from: another site's must not reach a server on this network.
    if (!ownOrigin(c, config)) forbidden('Not from another site');
    if (!calls.allow(callerOf(c).id, now())) slowDown();
    const parsedBody = c.req.method === 'POST' ? await readJson(c, MAX_BODY) : undefined;
    // Asked again: the token may have ended while the body arrived.
    const { id, reads } = callerOf(c);
    return handler.fetch(c.req.raw, {
      parsedBody,
      authInfo: { token: '', clientId: String(id), scopes: reads ? [READS] : [] },
    });
  });
  return routes;
}
