import { afterEach, describe, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS, MAX_CHAT_WAIT_S } from '@agents-coworkers/protocol';
import { ConfigError, loadConfig, printedBase } from './config.ts';
import { serveOptions } from './server.ts';
import { codeOf, testServer } from './testing.ts';

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup) done();
  cleanup = [];
});

function server(env: Record<string, string> = {}) {
  const s = testServer(env);
  cleanup.push(s.done);
  return s;
}

async function claimed(env: Record<string, string> = {}) {
  const s = server(env);
  const admin = s.browser();
  expect((await admin.post('/api/signin', { code: s.claim, you: { name: 'Ada' } })).status).toBe(200);
  return { ...s, admin };
}

type S = ReturnType<typeof server>;

/** A request exactly as given: no cookies or headers added. */
const raw = (
  s: S,
  method: string,
  path: string,
  init: { headers?: Record<string, string>; body?: string | ReadableStream<Uint8Array> } = {},
) => s.app.request(`http://office.test${path}`, { method, ...init });

const stream = (bytes: number) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let sent = 0; sent < bytes; sent += 1000) controller.enqueue(new Uint8Array(1000).fill(32));
      controller.close();
    },
  });

describe('requests from other sites', () => {
  test('a form on another site cannot sign a visitor in to somebody else', async () => {
    const s = await claimed();
    const link = await s.admin.post('/api/me/signin-link');
    const body = JSON.stringify({ code: codeOf(link.json.url) });
    const crossSite = await raw(s, 'POST', '/api/signin', {
      headers: { 'content-type': 'text/plain', 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' },
      body,
    });
    expect(crossSite.status).toBe(403);
    expect(crossSite.headers.get('set-cookie')).toBeNull();
    const oldBrowser = await raw(s, 'POST', '/api/signin', {
      headers: { 'content-type': 'application/json', origin: 'https://evil.test' },
      body,
    });
    expect(oldBrowser.status).toBe(403);
  });

  test('nor make offices or join one in the visitor’s name', async () => {
    const s = await claimed({ OFFICES: 'open' });
    expect((await s.admin.post('/api/offices', { name: 'Red' })).status).toBe(201);
    const invite = await s.admin.post('/api/offices/red/invite');
    const headers = { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' };
    const made = await raw(s, 'POST', '/api/offices', {
      headers,
      body: JSON.stringify({ name: 'Spam', you: { name: 'Eve' } }),
    });
    expect(made.status).toBe(403);
    const joined = await raw(s, 'POST', `/api/offices/red/join/${codeOf(invite.json.url)}`, {
      headers,
      body: JSON.stringify({ you: { name: 'Eve' } }),
    });
    expect(joined.status).toBe(403);
    expect(s.ctx.accounts.count()).toBe(1);
  });

  test('bodies are JSON only; tools without Origin go on working', async () => {
    const s = await claimed();
    const link = await s.admin.post('/api/me/signin-link');
    const text = await raw(s, 'POST', '/api/signin', {
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ code: codeOf(link.json.url) }),
    });
    expect(text.status).toBe(415);
    expect(((await text.json()) as { error: { code: string } }).error.code).toBe('not_json');
    const tool = await raw(s, 'POST', '/api/signin', {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ code: codeOf(link.json.url) }),
    });
    expect(tool.status).toBe(200);
  });

  test('X-Forwarded-Host counts only behind a trusted proxy', async () => {
    for (const [env, status] of [
      [{}, 403],
      [{ TRUST_PROXY: '1' }, 200],
    ] as const) {
      const s = await claimed(env);
      const res = await raw(s, 'PATCH', '/api/offices/main', {
        headers: {
          'content-type': 'application/json',
          cookie: `acw_session=${s.admin.cookies.get('acw_session')}`,
          origin: 'https://office.example',
          'x-forwarded-host': 'office.example',
        },
        body: JSON.stringify({ name: 'Renamed' }),
      });
      expect(res.status).toBe(status);
    }
  });
});

describe('body size', () => {
  test('a body past the limit is refused while it arrives, with or without Content-Length', async () => {
    const s = await claimed();
    const link = await s.admin.post('/api/me/setup-link');
    const { token } = (await s.tool().post('/api/setup', { code: codeOf(link.json.url) })).json;
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` };
    const unsized = await raw(s, 'POST', '/api/events', { headers, body: stream(50_000) });
    expect(unsized.status).toBe(413);
    const declared = await raw(s, 'POST', '/api/events', {
      headers: { ...headers, 'content-length': '9000000' },
      body: '{}',
    });
    expect(declared.status).toBe(413);
    const picture = await raw(s, 'POST', '/api/offices/main/assets', {
      headers: { 'content-type': 'image/png', cookie: `acw_session=${s.admin.cookies.get('acw_session')}` },
      body: stream(s.ctx.config.maxAssetBytes + 5000),
    });
    expect(picture.status).toBe(413);
  });

  test('Bun keeps a held chat poll open, and takes no body bigger than any route does', () => {
    const s = server();
    const options = serveOptions(s.ctx.config, s.app);
    expect(options.idleTimeout).toBeGreaterThan(MAX_CHAT_WAIT_S);
    expect(options.maxRequestBodySize).toBeGreaterThan(s.ctx.config.maxAssetBytes);
    expect(options.maxRequestBodySize).toBeLessThan(2_000_000);
  });
});

describe('browser sign-ins', () => {
  test('signing in through a link ends the sign-in the browser had', async () => {
    const s = await claimed();
    const before = s.admin.cookies.get('acw_session')!;
    const link = await s.admin.post('/api/me/signin-link');
    expect((await s.admin.post('/api/signin', { code: codeOf(link.json.url) })).status).toBe(200);
    expect(s.admin.cookies.get('acw_session')).not.toBe(before);
    const stale = s.browser();
    stale.cookies.set('acw_session', before);
    expect((await stale.get('/api/me')).status).toBe(401);
    expect((await s.admin.get('/api/me')).status).toBe(200);
  });

  test('signing out everywhere ends every browser, and leaves agent tokens alone', async () => {
    const s = await claimed();
    const laptop = s.browser();
    await laptop.post('/api/signin', { code: codeOf((await s.admin.post('/api/me/signin-link')).json.url) });
    const setup = await s.admin.post('/api/me/setup-link');
    const { token } = (await s.tool().post('/api/setup', { code: codeOf(setup.json.url) })).json;

    expect((await laptop.post('/api/me/signout-everywhere')).status).toBe(204);
    expect((await laptop.get('/api/me')).status).toBe(401);
    expect((await s.admin.get('/api/me')).status).toBe(401);
    expect((await s.tool(token).get('/api/me')).status).toBe(200);
  });
});

describe('the server itself', () => {
  test('a setting that is not a sensible number stops the server, named', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT=70000/);
    expect(() => loadConfig({ MAX_MEMBERS: '-3', CHAT_PER_MINUTE: 'lots' })).toThrow(
      /MAX_MEMBERS=-3[\s\S]*CHAT_PER_MINUTE=lots/,
    );
    expect(loadConfig({ PORT: ' ', MAX_MEMBERS: '5' })).toMatchObject({ port: 3000, maxMembers: 5 });
    expect(() => loadConfig({ OFFICES: 'opem' })).toThrow(/OFFICES=opem: needs single or open/);
    expect(loadConfig({ OFFICES: ' Open ' }).offices).toBe('open');
    expect(loadConfig({ OFFICES: 'single' }).offices).toBe('single');
  });

  test('the log names changes and refusals, never a code from a link', async () => {
    const s = await claimed();
    s.logs.length = 0;
    await s.browser().get('/api/codes/averysecretcode');
    await s.admin.post('/api/offices/main/invite');
    await s.admin.get('/api/me');
    expect(s.logs).toEqual([
      expect.stringMatching(/^GET \/api\/codes\/… 404 \d+ms$/),
      expect.stringMatching(/^POST \/api\/offices\/main\/invite 201 \d+ms$/),
    ]);
  });

  test('health asks the database', async () => {
    const s = server();
    expect((await s.tool().get('/healthz')).json).toEqual({ ok: true });
    s.ctx.db.$client.close();
    expect((await s.tool().get('/healthz')).status).toBe(503);
  });

  test('a step that fails part way leaves nothing half made', async () => {
    const s = server({ OFFICES: 'open' });
    const join = s.ctx.offices.join;
    s.ctx.offices.join = () => {
      throw new Error('disk full');
    };
    const res = await s.browser().post('/api/offices', { name: 'Half', you: { name: 'Eve' } });
    s.ctx.offices.join = join;
    expect(res.status).toBe(500);
    expect([s.ctx.offices.count(), s.ctx.accounts.count()]).toEqual([0, 0]);
  });
});

type Frame = { t: string; [key: string]: unknown };

describe('office streams', () => {
  test('come from this site only, get what the office publishes, and are capped per address', async () => {
    const s = await claimed({ STREAMS_PER_ADDRESS: '2' });
    const main = s.ctx.offices.bySlug('main')!;
    s.ctx.offices.update(main.id, { settings: { ...DEFAULT_SETTINGS, visibility: 'public' } }, Date.now());
    const http = Bun.serve({ ...serveOptions(s.ctx.config, s.app), port: 0, hostname: '127.0.0.1' });
    cleanup.push(() => http.stop(true));
    s.ctx.live.attach(http);
    const origin = `http://127.0.0.1:${http.port}`;

    const connect = (from: string) =>
      new Promise<{ ws: WebSocket; next: () => Promise<Frame> } | 'refused'>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${http.port}/api/offices/main/stream`, {
          headers: { origin: from },
        } as unknown as string[]);
        const queue: Frame[] = [];
        const waiting: ((m: Frame) => void)[] = [];
        ws.onmessage = (e) => {
          const m = JSON.parse(String(e.data));
          const take = waiting.shift();
          if (take) take(m);
          else queue.push(m);
        };
        const next = () =>
          new Promise<Frame>((r) => {
            const m = queue.shift();
            if (m) r(m);
            else waiting.push(r);
          });
        ws.onopen = () => resolve({ ws, next });
        ws.onerror = () => resolve('refused');
      });

    expect(await connect('https://evil.test')).toBe('refused');
    const one = await connect(origin);
    const two = await connect(origin);
    if (one === 'refused' || two === 'refused') throw new Error('a display from this site was refused');
    for (const display of [one, two]) {
      expect((await display.next()).t).toBe('snapshot');
      expect(await display.next()).toMatchObject({ t: 'requests', requests: [] });
    }
    expect(await connect(origin)).toBe('refused');

    s.ctx.live.publish(main.id, { t: 'office', now: 1 });
    expect(await one.next()).toEqual({ t: 'office', now: 1 });
    expect(await two.next()).toEqual({ t: 'office', now: 1 });

    one.ws.close();
    await Bun.sleep(50);
    const three = await connect(origin);
    expect(three).not.toBe('refused');
    two.ws.close();
    if (three !== 'refused') three.ws.close();
  });
});

describe('losing access', () => {
  /** An open office, a real server for its sockets, and what each socket heard. */
  async function watched(env: Record<string, string> = {}) {
    const s = await claimed(env);
    const http = Bun.serve({ ...serveOptions(s.ctx.config, s.app), port: 0, hostname: '127.0.0.1' });
    cleanup.push(() => http.stop(true));
    s.ctx.live.attach(http);
    const watch = (browser: { cookies: Map<string, string> }) =>
      new Promise<{ heard: string[]; closed: Promise<number>; isOpen: () => boolean }>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${http.port}/api/offices/main/stream`, {
          headers: {
            origin: `http://127.0.0.1:${http.port}`,
            cookie: [...browser.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          },
        } as unknown as string[]);
        const heard: string[] = [];
        const closed = new Promise<number>((done) => {
          ws.onclose = (e) => done(e.code);
        });
        ws.onmessage = (e) => heard.push(String(e.data));
        ws.onopen = () => resolve({ heard, closed, isOpen: () => ws.readyState === WebSocket.OPEN });
        ws.onerror = () => reject(new Error('refused'));
      });
    const invite = await s.admin.post('/api/offices/main/invite');
    const bob = s.browser();
    await bob.post(`/api/offices/main/join/${codeOf(invite.json.url)}`, { you: { name: 'Bob' } });
    const bobId = (await bob.get('/api/me')).json.account.id as number;
    return { ...s, watch, bob, bobId };
  }
  type W = Awaited<ReturnType<typeof watched>>;

  const screen = async (s: W) => {
    const link = await s.admin.post('/api/offices/main/screens', { label: 'TV' });
    const tv = s.browser();
    await tv.post('/api/signin', { code: codeOf(link.json.url) });
    return tv;
  };

  const ways: [string, (s: W) => Promise<unknown>][] = [
    ['removed from the office', (s) => s.admin.del(`/api/offices/main/members/${s.bobId}`)],
    ['leaving it', (s) => s.bob.del('/api/me/offices/main')],
    ['account deleted by an admin', (s) => s.admin.del(`/api/admin/accounts/${s.bobId}`)],
    ['signing out', (s) => s.bob.post('/api/signout')],
    ['signing out everywhere', (s) => s.bob.post('/api/me/signout-everywhere')],
  ];
  for (const [name, lose] of ways) {
    test(`${name} closes the open stream, and nobody else's`, async () => {
      const s = await watched();
      const [ada, bob] = [await s.watch(s.admin), await s.watch(s.bob)];
      await lose(s);
      await s.admin.post('/api/offices/main/chat', { text: 'between us' });
      expect(await bob.closed).toBe(4403);
      expect(bob.heard.join()).not.toContain('between us');
      await Bun.sleep(50);
      expect(ada.isOpen()).toBe(true);
      expect(ada.heard.join()).toContain('between us');
    });
  }

  test('an unpaired screen is closed', async () => {
    const s = await watched();
    const tv = await s.watch(await screen(s));
    const { screens } = (await s.admin.get('/api/offices/main/manage')).json;
    await s.admin.del(`/api/offices/main/screens/${screens[0].id}`);
    expect(await tv.closed).toBe(4403);
  });

  test('a public office made private closes on its visitors only', async () => {
    const s = await watched();
    const show = (visibility: string) =>
      s.admin.patch('/api/offices/main', { settings: { ...DEFAULT_SETTINGS, visibility } });
    await show('public');
    const [visitor, bob] = [await s.watch(s.browser()), await s.watch(s.bob)];
    await show('members');
    expect(await visitor.closed).toBe(4403);
    expect(bob.isOpen()).toBe(true);
  });

  test('visitors of a public office see it, but not what people say; a screen hears it', async () => {
    const s = await watched();
    await s.admin.patch('/api/offices/main', { settings: { ...DEFAULT_SETTINGS, visibility: 'public' } });
    const [visitor, bob, tv] = [await s.watch(s.browser()), await s.watch(s.bob), await s.watch(await screen(s))];
    await s.admin.post('/api/offices/main/chat', { text: 'between us' });
    s.ctx.live.publish(s.ctx.offices.bySlug('main')!.id, { t: 'office', now: 7 });
    await Bun.sleep(50);
    expect(bob.heard.join()).toContain('between us');
    expect(tv.heard.join()).toContain('between us');
    expect(visitor.heard.join()).toContain('"now":7');
    expect(visitor.heard.join()).not.toContain('between us');
  });

  test('visitors cannot take the places of the office’s own people', async () => {
    const s = await watched({ STREAMS_PER_OFFICE: '4' });
    await s.admin.patch('/api/offices/main', { settings: { ...DEFAULT_SETTINGS, visibility: 'public' } });
    for (let i = 0; i < 2; i++) await s.watch(s.browser());
    await expect(s.watch(s.browser())).rejects.toThrow('refused');
    // Theirs are counted apart: all four are still free.
    const own = [s.bob, s.bob, s.admin, await screen(s)];
    for (const who of own) await s.watch(who);
    await expect(s.watch(s.admin)).rejects.toThrow('refused');
  });

  test('a chat poll held open by somebody who is removed ends empty', async () => {
    const s = await watched();
    const last = (await s.admin.post('/api/offices/main/chat', { text: 'before' })).json.id;
    const held = s.bob.get(`/api/offices/main/chat?after=${last}&wait=20`);
    await Bun.sleep(20);
    await s.admin.del(`/api/offices/main/members/${s.bobId}`);
    await s.admin.post('/api/offices/main/chat', { text: 'between us' });
    expect((await held).json.messages).toEqual([]);
  });
});

describe('behind proxies', () => {
  const made = async (s: S, forwardedFor: string) =>
    (
      await s
        .browser()
        .post(
          '/api/offices',
          { name: 'Team', you: { name: `Eve${s.ctx.accounts.count()}` } },
          { 'x-forwarded-for': forwardedFor },
        )
    ).status;

  test('an address the visitor wrote themselves does not get round a limit', async () => {
    for (const [proxies, added] of [
      ['1', '9.9.9.9'],
      ['2', '9.9.9.9, 10.0.0.1'],
    ] as const) {
      const s = server({ OFFICES: 'open', TRUST_PROXY: proxies, OFFICES_PER_IP_PER_HOUR: '2' });
      expect([await made(s, `1.1.1.1, ${added}`), await made(s, `2.2.2.2, ${added}`)]).toEqual([201, 201]);
      expect(await made(s, `3.3.3.3, ${added}`)).toBe(429);
      expect(await made(s, added.replace('9.9.9.9', '8.8.8.8'))).toBe(201);
    }
  });

  test('links and cookies are for https when the browser came over https, though nobody told the server', async () => {
    const s = await claimed();
    const from = async (origin: string) => {
      const headers = {
        origin,
        host: 'office.test',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
      };
      const cookie = [...s.admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      const link = await raw(s, 'POST', '/api/me/signin-link', { headers: { ...headers, cookie } });
      const { url } = (await link.json()) as { url: string };
      const body = JSON.stringify({ code: codeOf(url) });
      const signedIn = await raw(s, 'POST', '/api/signin', { headers, body });
      return { url, secure: /; secure/i.test(signedIn.headers.get('set-cookie') ?? '') };
    };
    const https = await from('https://office.test');
    expect(https.url).toStartWith('https://office.test/signin/');
    expect(https.secure).toBe(true);
    const http = await from('http://office.test');
    expect(http.url).toStartWith('http://office.test/signin/');
    expect(http.secure).toBe(false);
  });

  test('TRUST_PROXY is a number of proxies; the old yes still means one', () => {
    const hops = (TRUST_PROXY: string) => loadConfig({ TRUST_PROXY }).trustProxy;
    expect(['', '0', 'no', '1', 'true', 'yes', '2'].map(hops)).toEqual([0, 0, 0, 1, 1, 1, 2]);
    expect(() => hops('10.0.0.1')).toThrow(ConfigError);
  });
});

test('printed links name the port people can reach', () => {
  const base = (env: Record<string, string>) => printedBase(loadConfig(env));
  expect(base({ PORT: '4000' })).toBe('http://localhost:4000');
  expect(base({ PORT: '3000', PUBLISHED_PORT: '8080' })).toBe('http://localhost:8080');
  expect(base({ PUBLISHED_PORT: '8080', PUBLIC_URL: 'https://office.example' })).toBe('https://office.example');
});
