import { CLI_PACKAGE, CLI_VERSION, type ServerInfo } from '@agents-coworkers/protocol';
import { Hono, type MiddlewareHandler } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { adminRoutes } from './admin/routes.ts';
import { identify } from './auth/access.ts';
import { authRoutes } from './auth/routes.ts';
import { chatRoutes } from './chat/routes.ts';
import type { Ctx, Env } from './context.ts';
import { errorResponse, notFound } from './lib/errors.ts';
import { mcpRoutes } from './mcp/routes.ts';
import { momentRoutes } from './moments/routes.ts';
import { demoOffice, mainOffice } from './offices/main.ts';
import { officeRoutes } from './offices/routes.ts';
import { toRef } from './offices/store.ts';
import { streamRoutes } from './realtime/stream.ts';
import { requestRoutes } from './requests/routes.ts';
import { roomRoutes } from './rooms/routes.ts';
import { eventRoutes } from './sessions/routes.ts';
import { webRoutes } from './web/routes.ts';

/** Codes in links are secrets: the log shows where they went, never what they were. */
const redact = (path: string) => path.replace(/\/(codes|join|signin|connect)\/[^/]+/g, '/$1/…');

/** One line per change made and per request refused; reads that worked, and status events, would drown it. */
function requestLog({ log }: Ctx): MiddlewareHandler<Env> {
  return async (c, next) => {
    const start = performance.now();
    await next();
    const { method } = c.req;
    const status = c.res.status;
    const changed = method !== 'GET' && method !== 'HEAD';
    if (status < 400 && (!changed || (c.req.path === '/api/events' && status === 204))) return;
    log(`${method} ${redact(c.req.path)} ${status} ${Math.round(performance.now() - start)}ms`);
  };
}

/** Says it once, when a request shows that there is a proxy the server was not told about. */
function noticeProxy({ config, log }: Ctx): MiddlewareHandler<Env> {
  let said = config.trustProxy > 0;
  return async (c, next) => {
    if (!said && c.req.header('x-forwarded-for') !== undefined) {
      said = true;
      log('requests come through a reverse proxy: set TRUST_PROXY=1, or everybody behind it counts as one address');
    }
    await next();
  };
}

export function createApp(ctx: Ctx): Hono<Env> {
  const { config, accounts, packs } = ctx;
  const app = new Hono<Env>();

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // Preact and Pixi set style attributes; no inline scripts are allowed.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        // Pixi decodes pictures in a worker it makes from a blob.
        workerSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.onError(errorResponse);
  app.use('*', requestLog(ctx));
  app.use('*', noticeProxy(ctx));

  const api = new Hono<Env>();
  api.use('*', identify(ctx));
  api.use('*', async (c, next) => {
    await next();
    if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
  });

  api.get('/server', (c) => {
    const main = mainOffice(ctx);
    const demo = demoOffice(ctx);
    return c.json({
      mode: config.offices,
      version: CLI_VERSION,
      main: main ? toRef(main) : null,
      demo: demo ? toRef(demo) : null,
      unclaimed: !accounts.hasAdmin(),
      connectCommand: config.connectCommand || `npx ${CLI_PACKAGE}@${CLI_VERSION}`,
      pluginSource: config.pluginSource,
    } satisfies ServerInfo);
  });
  api.get('/packs', (c) => c.json(packs.list()));

  api.route('/', authRoutes(ctx));
  api.route('/', eventRoutes(ctx));
  api.route('/admin', adminRoutes(ctx));
  for (const routes of [streamRoutes, chatRoutes, requestRoutes, momentRoutes, roomRoutes, officeRoutes])
    api.route('/offices', routes(ctx));
  api.all('*', () => notFound('There is nothing at this address'));

  app.route('/api', api);
  app.route('/', mcpRoutes(ctx));
  app.route('/', webRoutes(ctx));
  return app;
}
