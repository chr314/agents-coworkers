import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { LINK_ROUTES } from '@agents-coworkers/core/links';
import { type Context, Hono } from 'hono';
import { linkTo } from '../auth/access.ts';
import type { Ctx, Env } from '../context.ts';
import { mainOffice } from '../offices/main.ts';

const NOT_BUILT = `<!doctype html><meta charset="utf-8"><title>Agents coworkers</title>
<body style="font:16px system-ui;margin:3rem;max-width:40rem">
<h1>The web app is not built</h1><p>Run <code>bun run build</code>, then restart the server. The API works meanwhile.</p>`;

function fileIn(root: string, path: string): string | null {
  const full = resolve(root, `.${path}`);
  if (!full.startsWith(root + sep) || !existsSync(full) || !statSync(full).isFile()) return null;
  return full;
}

export function webRoutes(ctx: Ctx): Hono<Env> {
  const { config, db, packs, offices } = ctx;
  const root = resolve(config.webDist);
  const routes = new Hono<Env>();

  // One page for every address; the app's router picks what it shows.
  const page = (c: Context, status: 200 | 404 = 200, { listed = false } = {}) => {
    const file = fileIn(root, '/index.html');
    c.header('cache-control', 'no-cache');
    if (!file) return c.html(NOT_BUILT, 503);
    // Link previews want the picture's whole address, which only a request tells.
    const assets = linkTo(c, ctx, '/assets/').replaceAll('"', '%22');
    let html = readFileSync(file, 'utf8').replaceAll('content="/assets/', () => `content="${assets}`);
    if (listed) html = html.replace(/<meta name="robots"[^>]*>/, '');
    return c.html(html, status);
  };
  // Search engines may list the front page and the handbook of a server that is open to everyone, and nothing else.
  const publicPage = (c: Context) => page(c, 200, { listed: config.offices === 'open' });

  routes.get('/healthz', (c) => {
    try {
      db.$client.query('select 1').get();
      return c.json({ ok: true });
    } catch {
      return c.json({ ok: false }, 503);
    }
  });

  routes.get('/packs/:id/*', (c) => {
    const rest = c.req.path.slice(`/packs/${c.req.param('id')}/`.length);
    let path: string;
    try {
      path = decodeURIComponent(rest);
    } catch {
      return c.notFound();
    }
    const file = packs.file(c.req.param('id'), path);
    if (!file) return c.notFound();
    return new Response(Bun.file(file), { headers: { 'cache-control': 'public, max-age=3600' } });
  });

  routes.get('/assets/*', (c) => {
    const file = fileIn(root, c.req.path);
    if (!file) return c.notFound();
    return new Response(Bun.file(file), { headers: { 'cache-control': 'public, max-age=31536000, immutable' } });
  });

  routes.get('/', (c) => {
    const main = mainOffice(ctx);
    return main ? c.redirect(`/${main.slug}`) : publicPage(c);
  });
  for (const path of ['/settings', '/admin', '/new', LINK_ROUTES.connect, LINK_ROUTES.signIn])
    routes.get(path, (c) => page(c));
  for (const path of [LINK_ROUTES.join, '/:slug/settings', '/:slug/room']) routes.get(path, (c) => page(c));

  // The handbook: pages for people, and the same as Markdown for agents, which start at llms.txt.
  routes.get('/docs', publicPage);
  routes.get('/docs/:name', (c) => {
    const name = c.req.param('name');
    if (!name.endsWith('.md')) return fileIn(root, `/docs/${name}.md`) ? publicPage(c) : page(c, 404);
    const file = fileIn(root, `/docs/${name}`);
    if (!file) return c.notFound();
    return new Response(Bun.file(file), {
      headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-cache' },
    });
  });
  routes.get('/llms.txt', async (c) => {
    const file = fileIn(root, '/llms.txt');
    if (!file) return c.notFound();
    c.header('cache-control', 'no-cache');
    return c.text((await Bun.file(file).text()).replaceAll('](/', `](${linkTo(c, ctx, '/')}`));
  });

  routes.get('/:name', (c) => {
    const name = c.req.param('name');
    if (offices.bySlug(name)) return page(c);
    const file = fileIn(root, `/${name}`);
    if (file && !file.endsWith('.html'))
      return new Response(Bun.file(file), { headers: { 'cache-control': 'public, max-age=3600' } });
    return page(c, 404);
  });

  routes.get('*', (c) => page(c, 404));

  return routes;
}
