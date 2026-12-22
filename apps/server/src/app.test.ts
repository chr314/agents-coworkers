import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS, parseRoom, type Scene } from '@agents-coworkers/protocol';
import { hash } from './lib/secrets.ts';
import { codeOf, png, testServer } from './testing.ts';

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
  const res = await admin.post('/api/signin', { code: s.claim, you: { name: 'Ada' } });
  expect(res.status).toBe(200);
  return { ...s, admin };
}

/** Bob joins the main office through an invite, then connects his tools. */
async function withBob(s: Awaited<ReturnType<typeof claimed>>) {
  const invite = await s.admin.post('/api/offices/main/invite');
  const bob = s.browser();
  const joined = await bob.post(`/api/offices/main/join/${codeOf(invite.json.url)}`, { you: { name: 'Bob' } });
  expect(joined.status).toBe(201);
  const grant = await s.tool().post('/api/setup', { code: codeOf(joined.json.setup.url), label: 'laptop' });
  expect(grant.status).toBe(200);
  return { bob, token: grant.json.token as string, grant: grant.json };
}

const emptyScene = (): Scene => ({
  v: 5,
  room: { ref: 'default/office', version: 1 },
  now: 1,
  wall: 1,
  frame: 0,
  blackoutLeft: 0,
  flyby: null,
  cat: null,
  actors: [],
});

describe('claiming the server', () => {
  test('the claim link makes its opener the admin and owner of the main office, once', async () => {
    const s = server();
    expect(s.claim).toBeString();
    const info = await s.tool().get('/api/server');
    expect(info.json).toMatchObject({ mode: 'single', unclaimed: true, main: { slug: 'main' } });

    const ada = s.browser();
    expect((await ada.get(`/api/codes/${s.claim}`)).json).toMatchObject({ kind: 'claim', signedInAs: null });
    const res = await ada.post('/api/signin', { code: s.claim, you: { name: 'Ada' } });
    expect(res.json).toEqual({ to: '/admin' });
    const me = await ada.get('/api/me');
    expect(me.json.account).toMatchObject({ name: 'Ada', admin: true });
    expect(me.json.memberships).toEqual([
      { office: expect.objectContaining({ slug: 'main' }), role: 'owner', showAgents: true },
    ]);

    expect((await s.browser().post('/api/signin', { code: s.claim, you: { name: 'Eve' } })).status).toBe(410);
    expect((await s.tool().get('/api/server')).json.unclaimed).toBe(false);
  });

  test('a body that is not right is refused with every problem named', async () => {
    const s = server();
    const res = await s.browser().post('/api/signin', { code: 'x', extra: 1 });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe('invalid');
    expect(res.json.error.problems).toEqual(
      expect.arrayContaining(['extra: is not allowed here', expect.stringMatching(/^code:/)]),
    );
  });
});

describe('joining and connecting', () => {
  test('an invite makes a member, whose setup link becomes a token, once', async () => {
    const s = await claimed();
    const { bob, token, grant } = await withBob(s);
    expect(grant).toMatchObject({ account: { name: 'Bob' }, home: { slug: 'main' } });
    expect(grant.offices[0].url).toBe('http://office.test/main');
    expect(token).toStartWith('acw_');

    const me = await s.tool(token).get('/api/me');
    expect(me.json.account.name).toBe('Bob');
    expect((await bob.get('/api/me')).json.memberships[0].role).toBe('member');
    expect((await s.tool().post('/api/setup', { code: codeOf(grant.offices[0].url) + 'x'.repeat(8) })).status).toBe(
      410,
    );
  });

  test('a new invite link stops the old one working', async () => {
    const s = await claimed();
    const first = await s.admin.post('/api/offices/main/invite');
    await s.admin.post('/api/offices/main/invite');
    expect((await s.browser().get(`/api/offices/main/join/${codeOf(first.json.url)}`)).status).toBe(404);
  });

  test('INVITE_CODE sets the main office invite', async () => {
    const s = server({ INVITE_CODE: 'letmein-please' });
    const res = await s.browser().get('/api/offices/main/join/letmein-please');
    expect(res.json).toMatchObject({ office: { slug: 'main' }, member: false });
  });

  test('a sign-in link from a token signs a browser in', async () => {
    const s = await claimed();
    const { token } = await withBob(s);
    const link = await s.tool(token).post('/api/me/signin-link');
    const browser = s.browser();
    expect((await browser.post('/api/signin', { code: codeOf(link.json.url) })).json).toEqual({ to: '/main' });
    expect((await browser.get('/api/me')).json.account.name).toBe('Bob');
    s.tick(121_000);
    const late = await s.tool(token).post('/api/me/signin-link');
    s.tick(121_000);
    expect((await s.browser().post('/api/signin', { code: codeOf(late.json.url) })).status).toBe(410);
  });
});

describe('who may see and change an office', () => {
  test('a members-only office is closed to strangers and open to members and screens', async () => {
    const s = await claimed();
    expect((await s.browser().get('/api/offices/main')).status).toBe(401);
    expect((await s.admin.get('/api/offices/main')).json).toMatchObject({ viewer: 'owner', me: { name: 'Ada' } });

    const screen = await s.admin.post('/api/offices/main/screens', { label: 'Kitchen TV' });
    const tv = s.browser();
    expect((await tv.post('/api/signin', { code: codeOf(screen.json.url) })).json).toEqual({ to: '/main' });
    expect((await tv.get('/api/offices/main')).json.viewer).toBe('screen');
    expect((await tv.post('/api/offices/main/chat', { text: 'hi' })).status).toBe(403);

    const manage = await s.admin.get('/api/offices/main/manage');
    expect(manage.json.screens).toEqual([expect.objectContaining({ label: 'Kitchen TV' })]);
    await s.admin.del(`/api/offices/main/screens/${manage.json.screens[0].id}`);
    expect((await tv.get('/api/offices/main')).status).toBe(401);
  });

  test('a public office lets anyone watch, and nobody but owners change it', async () => {
    const s = await claimed();
    const { bob } = await withBob(s);
    const settings = { ...DEFAULT_SETTINGS, visibility: 'public' as const };
    expect((await bob.patch('/api/offices/main', { settings })).status).toBe(403);
    expect((await s.admin.patch('/api/offices/main', { settings })).status).toBe(200);
    expect(s.heard).toContainEqual(expect.objectContaining({ t: 'office' }));
    expect((await s.browser().get('/api/offices/main')).json.viewer).toBe('visitor');
    expect((await s.browser().get('/api/offices/main/moments')).status).toBe(403);
    expect((await s.admin.get('/api/offices/main/moments')).status).toBe(200);
  });

  test('the main office of a single-office server keeps its address and cannot be deleted', async () => {
    const s = await claimed();
    expect((await s.admin.patch('/api/offices/main', { slug: 'elsewhere' })).json.error.code).toBe('main_office');
    expect((await s.admin.patch('/api/offices/main', { name: 'Night Shift' })).status).toBe(200);
    expect((await s.admin.del('/api/offices/main')).json.error.code).toBe('main_office');
    expect((await s.admin.del('/api/admin/offices/main')).json.error.code).toBe('main_office');
    expect((await s.tool().get('/api/server')).json.main.name).toBe('Night Shift');
  });

  test('settings must name rooms and lines that exist', async () => {
    const s = await claimed();
    const res = await s.admin.patch('/api/offices/main', {
      settings: { ...DEFAULT_SETTINGS, room: 'default/castle', lines: ['nope/clean'] },
    });
    expect(res.status).toBe(400);
    expect(res.json.error.problems).toEqual([
      'settings.room: there is no room "default/castle"',
      'settings.lines: there are no lines "nope/clean"',
    ]);
  });

  test('a cookie cannot be used from another site, a token can', async () => {
    const s = await claimed();
    const res = await s.admin.patch('/api/offices/main', { name: 'Hacked' });
    expect(res.status).toBe(200);
    const cross = await s.admin.post('/api/offices/main/invite', {}, { 'sec-fetch-site': 'cross-site' });
    expect(cross.status).toBe(403);
  });

  test('an office keeps an owner', async () => {
    const s = await claimed();
    const me = (await s.admin.get('/api/me')).json;
    const res = await s.admin.patch(`/api/offices/main/members/${me.account.id}`, { role: 'member' });
    expect(res.json.error.code).toBe('last_owner');
  });
});

describe('status events', () => {
  test('a token puts its sessions in every office it shows in', async () => {
    const s = await claimed();
    const { token, bob } = await withBob(s);
    const event = { v: 1, sid: 'a'.repeat(16), ev: 'prompt', ts: 1, tool: 'claude' };
    expect((await s.tool(token).post('/api/events', event)).status).toBe(204);
    expect(s.heard.at(-1)).toMatchObject({ t: 'agent', agent: { name: 'Bob', state: 'thinking', tool: 'claude' } });

    await bob.patch('/api/me/offices/main', { showAgents: false });
    expect(s.heard.at(-1)).toMatchObject({ t: 'gone' });
    await s.tool(token).post('/api/events', { ...event, ts: 2 });
    expect(s.heard.at(-1)).toMatchObject({ t: 'gone' });
  });

  test('a cookie is not enough to send events, and nonsense is refused', async () => {
    const s = await claimed();
    expect((await s.admin.post('/api/events', { v: 1 })).status).toBe(401);
    const { token } = await withBob(s);
    expect((await s.tool(token).post('/api/events', { v: 1, sid: 'x', ev: 'nope', ts: 1 })).status).toBe(400);
    expect((await s.tool('acw_nottherightone').post('/api/events', {})).status).toBe(401);
  });

  test('renaming yourself shows at once', async () => {
    const s = await claimed();
    const { token } = await withBob(s);
    await s.tool(token).post('/api/events', { v: 1, sid: 'b'.repeat(16), ev: 'prompt', ts: 1 });
    await s.tool(token).patch('/api/me', { name: 'Robert' });
    expect(s.heard.at(-1)).toMatchObject({ t: 'agent', agent: { name: 'Robert' } });
  });
});

describe('chat', () => {
  test('members chat with a cookie or a token; actions need the target in the office', async () => {
    const s = await claimed();
    const { token } = await withBob(s);
    const said = await s.admin.post('/api/offices/main/chat', { text: '  hello\nthere ' });
    expect(said.json).toMatchObject({ text: 'hello there', name: 'Ada' });
    expect(s.heard.at(-1)).toMatchObject({ t: 'chat', text: 'hello there' });

    const poll = await s.tool(token).get('/api/offices/main/chat');
    expect(poll.json.me.name).toBe('Bob');
    expect(poll.json.messages).toHaveLength(1);

    expect((await s.tool(token).post('/api/offices/main/chat', { text: '!tomato ada' })).json.error.message).toBe(
      'Ada is not in the office right now.',
    );
    await s.admin.post('/api/events', {});
    const me = (await s.admin.get('/api/me')).json.account;
    s.ctx.live
      .office(s.ctx.offices.bySlug('main')!.id)
      .hub.ingest({ ...me }, { v: 1, sid: 'c'.repeat(16), ev: 'prompt', ts: 1 });
    const thrown = await s.tool(token).post('/api/offices/main/chat', { text: '!tomato ada' });
    expect(thrown.json).toMatchObject({ action: 'tomato', targetId: me.id, text: 'threw a tomato at Ada' });
    expect(s.heard.at(-1)).toMatchObject({ t: 'act', action: 'tomato' });
  });

  test('an action lands on the character that was clicked, or on any of theirs', async () => {
    const s = await claimed();
    const { token } = await withBob(s);
    const me = (await s.admin.get('/api/me')).json.account;
    const { hub } = s.ctx.live.office(s.ctx.offices.bySlug('main')!.id);
    for (const c of 'cde') hub.ingest({ ...me }, { v: 1, sid: c.repeat(16), ev: 'prompt', ts: 1 });
    const theirs = hub.idsOf(me.id);
    expect(theirs).toHaveLength(3);
    const hit = async (body: object) => {
      // Past the limit of actions a minute.
      s.tick(60_000);
      const res = await s.tool(token).post('/api/offices/main/chat', body);
      expect(res.status).toBe(201);
      expect(res.json.agentId).toBeUndefined();
      return (s.heard.at(-1) as { agentId?: string }).agentId!;
    };
    for (const agentId of theirs) expect(await hit({ action: 'tomato', targetId: me.id, agentId })).toBe(agentId);
    expect(theirs).toContain(await hit({ action: 'tomato', targetId: me.id, agentId: 'somebody-else' }));
    const typed = new Set<string>();
    for (let i = 0; i < 60; i++) typed.add(await hit({ text: '!tomato ada' }));
    expect([...typed].sort()).toEqual([...theirs].sort());
  });

  test('people can do things to their own agents, by click or by name', async () => {
    const s = await claimed();
    const me = (await s.admin.get('/api/me')).json.account;
    const send = (body: object) => s.admin.post('/api/offices/main/chat', body);
    expect((await send({ text: '!tomato ada' })).json.error.message).toBe('You have no agent in the office right now.');
    const { hub } = s.ctx.live.office(s.ctx.offices.bySlug('main')!.id);
    for (const c of 'cd') hub.ingest({ ...me }, { v: 1, sid: c.repeat(16), ev: 'prompt', ts: 1 });
    const agentId = hub.idsOf(me.id)[1]!;
    const clicked = await send({ action: 'tomato', targetId: me.id, agentId });
    expect(clicked.json).toMatchObject({ targetId: me.id, text: 'threw a tomato at their own agent' });
    expect(s.heard.at(-1)).toMatchObject({ t: 'act', personId: me.id, targetId: me.id, agentId });
    expect((await send({ text: '!coffee ada' })).json.text).toBe('brought their own agent a coffee');
  });

  test('chat switched off is refused', async () => {
    const s = await claimed();
    await s.admin.patch('/api/offices/main', {
      settings: { ...DEFAULT_SETTINGS, features: { ...DEFAULT_SETTINGS.features, chat: false } },
    });
    expect((await s.admin.post('/api/offices/main/chat', { text: 'hi' })).status).toBe(404);
  });
});

describe('moments', () => {
  test('saved, listed, shown again and deleted', async () => {
    const s = await claimed();
    const saved = await s.admin.post('/api/offices/main/moments', { caption: 'Friday', scene: emptyScene() });
    expect(saved.json).toMatchObject({ caption: 'Friday', by: 'Ada' });
    expect((await s.admin.get('/api/offices/main/moments')).json).toHaveLength(1);
    expect((await s.admin.get(`/api/offices/main/moments/${saved.json.id}`)).json.scene).toEqual(emptyScene());
    expect((await s.admin.post('/api/offices/main/moments', { scene: { v: 3 } })).status).toBe(400);
    expect((await s.admin.del(`/api/offices/main/moments/${saved.json.id}`)).status).toBe(204);
  });
});

describe('rooms and pictures', () => {
  const office = () => {
    const parsed = parseRoom(
      JSON.parse(
        readFileSync(fileURLToPath(new URL('../../../packs/default/rooms/office.json', import.meta.url)), 'utf8'),
      ),
    );
    if (!parsed.ok) throw new Error(parsed.problems.join('; '));
    return parsed.room;
  };

  test('seats are for the desks of the room on show, and stay put until that changes', async () => {
    const s = await claimed();
    const id = s.ctx.offices.bySlug('main')!.id;
    const me = (await s.admin.get('/api/me')).json.account;
    const { hub } = s.ctx.live.office(id);
    for (const c of 'cde') hub.ingest({ ...me }, { v: 1, sid: c.repeat(16), ev: 'prompt', ts: 1 });
    hub.ingest({ ...me }, { v: 1, sid: 'c'.repeat(16), ev: 'session_end', ts: 2 });
    const seats = () => hub.idsOf(me.id).map((a) => s.ctx.live.viewOf(id, a)!.seat);
    const before = seats();
    await s.admin.patch('/api/offices/main', { name: 'Renamed' });
    expect(seats()).toEqual(before);

    const one = { ...office(), name: 'Tiny', desks: [{ x: 100, y: 100 }] };
    const made = await s.admin.post('/api/offices/main/rooms', { room: one });
    const settings = { ...DEFAULT_SETTINGS, room: made.json.ref };
    expect((await s.admin.patch('/api/offices/main', { settings })).status).toBe(200);
    expect(seats()).toEqual([0, 1]);
  });
  test('an owner saves a room, the office uses it, and versions guard against lost changes', async () => {
    const s = await claimed();
    const made = await s.admin.post('/api/offices/main/rooms', { room: { ...office(), name: 'Ours' } });
    expect(made.json).toMatchObject({ name: 'Ours', version: 1, ref: `@${made.json.id}` });

    const room = (await s.admin.get(`/api/offices/main/rooms/${made.json.id}`)).json;
    expect(room).toMatchObject({ id: made.json.id, version: 1 });
    expect((await s.admin.put(`/api/offices/main/rooms/${made.json.id}`, { room })).json.version).toBe(2);
    expect((await s.admin.put(`/api/offices/main/rooms/${made.json.id}`, { room })).status).toBe(409);

    await s.admin.patch('/api/offices/main', { settings: { ...DEFAULT_SETTINGS, room: made.json.ref } });
    expect((await s.admin.del(`/api/offices/main/rooms/${made.json.id}`)).json.error.code).toBe('in_use');
  });

  test('a room that does not fit together is refused', async () => {
    const s = await claimed();
    const res = await s.admin.post('/api/offices/main/rooms', { room: { ...office(), desks: [{ x: 1, y: 1 }] } });
    expect(res.status).toBe(400);
    expect(res.json.error.problems.length).toBeGreaterThan(0);
  });

  test('pictures are PNGs only, stored by content, and shown to whoever can see the office', async () => {
    const s = await claimed();
    const up = await s.admin.post('/api/offices/main/assets', png(), { 'content-type': 'image/png' });
    expect(up.status).toBe(201);
    expect(up.json).toMatchObject({ width: 32, height: 16, hash: hash(png()) });
    const got = await s.admin.get(up.json.url);
    expect(got.status).toBe(200);
    expect(got.res.headers.get('content-type')).toBe('image/png');
    expect((await s.browser().get(up.json.url)).status).toBe(401);
    expect(
      (await s.admin.post('/api/offices/main/assets', new Uint8Array([1, 2, 3]), { 'content-type': 'image/png' }))
        .status,
    ).toBe(415);
    rmSync(s.ctx.rooms.assetDir, { recursive: true, force: true });
  });
});

describe('open mode', () => {
  test('anyone makes an office and becomes its owner; it lives at its own address', async () => {
    const s = server({ OFFICES: 'open' });
    const visitor = s.browser();
    const made = await visitor.post('/api/offices', { name: 'Καφενείο', you: { name: 'Νίκος' } });
    expect(made.status).toBe(201);
    expect(made.json.slug).toBe('kafeneio');
    expect((await visitor.get('/api/offices/kafeneio')).json.viewer).toBe('owner');
    expect((await s.browser().post('/api/offices', { name: 'Admin', slug: 'admin', you: { name: 'X' } })).status).toBe(
      409,
    );
  });

  test('a single-office server lets only admins make offices', async () => {
    const s = await claimed();
    expect((await s.browser().post('/api/offices', { name: 'Mine', you: { name: 'Eve' } })).status).toBe(403);
    expect((await s.admin.post('/api/offices', { name: 'Second' })).status).toBe(201);
  });
});

describe('admin', () => {
  test('lists offices and accounts, and is closed to everyone else', async () => {
    const s = await claimed();
    const { bob } = await withBob(s);
    expect((await s.admin.get('/api/admin')).json).toMatchObject({ mode: 'single', offices: 1, accounts: 2 });
    expect((await s.admin.get('/api/admin/accounts')).json.map((a: { name: string }) => a.name)).toEqual([
      'Ada',
      'Bob',
    ]);
    expect((await bob.get('/api/admin')).status).toBe(403);
  });

  test('deleting an account never leaves an office with members and no owner', async () => {
    const s = await claimed();
    const { bob } = await withBob(s);
    const bobId = (await bob.get('/api/me')).json.account.id;
    const adaId = (await s.admin.get('/api/me')).json.account.id;
    expect((await s.admin.patch(`/api/offices/main/members/${bobId}`, { role: 'owner' })).status).toBe(200);
    expect((await s.admin.patch(`/api/offices/main/members/${adaId}`, { role: 'member' })).status).toBe(200);
    expect((await s.admin.del(`/api/admin/accounts/${bobId}`)).json.error.code).toBe('last_owner');
    expect((await s.admin.patch(`/api/offices/main/members/${adaId}`, { role: 'owner' })).status).toBe(200);
    expect((await s.admin.del(`/api/admin/accounts/${bobId}`)).status).toBe(204);
  });
});

describe('pages', () => {
  test('without a built web app every page says so, and the API still answers', async () => {
    const s = server();
    expect((await s.tool().get('/')).status).toBe(302);
    expect((await s.tool().get('/main')).status).toBe(503);
    expect((await s.tool().get('/api/nothing')).json.error.code).toBe('not_found');
    const headers = (await s.tool().get('/main')).res.headers;
    expect(headers.get('content-security-policy')).toContain("script-src 'self'");
  });

  test('only the front page and handbook of an open server may be listed; previews get a whole address', async () => {
    const webDist = mkdtempSync(join(tmpdir(), 'acw-web-'));
    try {
      mkdirSync(join(webDist, 'docs'));
      writeFileSync(join(webDist, 'docs/tools.md'), '# Tools');
      writeFileSync(
        join(webDist, 'index.html'),
        '<meta name="robots" content="noindex" /><meta property="og:image" content="/assets/banner.png" />',
      );
      for (const mode of ['open', 'single']) {
        const s = testServer({ OFFICES: mode, DEMO: 'demo', PUBLIC_URL: 'https://office.example.com' }, { webDist });
        const listed: string[] = [];
        for (const path of [
          '/',
          '/docs',
          '/docs/tools',
          '/docs/nothing',
          '/demo',
          '/new',
          '/admin',
          '/signin/abc',
          '/x',
        ]) {
          const res = await s.app.request(`http://office.test${path}`);
          if (res.status === 302) continue;
          const html = await res.text();
          expect([path, html]).toEqual([
            path,
            expect.stringContaining('"https://office.example.com/assets/banner.png"'),
          ]);
          if (!html.includes('noindex')) listed.push(path);
        }
        expect([mode, listed]).toEqual([mode, mode === 'open' ? ['/', '/docs', '/docs/tools'] : []]);
        s.done();
      }
    } finally {
      rmSync(webDist, { recursive: true, force: true });
    }
  });

  test('the handbook is pages for people and Markdown for agents, with whole addresses in llms.txt', async () => {
    const webDist = mkdtempSync(join(tmpdir(), 'acw-web-'));
    try {
      mkdirSync(join(webDist, 'docs'));
      writeFileSync(join(webDist, 'index.html'), '<div id="app"></div>');
      writeFileSync(join(webDist, 'docs/tools.md'), '# Tools');
      writeFileSync(join(webDist, 'llms.txt'), '# Book\n\n- [Tools](/docs/tools.md): All of them.\n');
      const s = testServer({ PUBLIC_URL: 'https://office.example.com' }, { webDist });
      const get = async (path: string) => {
        const res = await s.app.request(`http://office.test${path}`);
        return { status: res.status, type: res.headers.get('content-type'), text: await res.text() };
      };
      expect(await get('/docs')).toMatchObject({ status: 200, text: '<div id="app"></div>' });
      expect(await get('/docs/tools')).toMatchObject({ status: 200, text: '<div id="app"></div>' });
      expect((await get('/docs/nothing')).status).toBe(404);
      expect(await get('/docs/tools.md')).toMatchObject({ status: 200, type: 'text/markdown; charset=utf-8' });
      expect((await get('/docs/nothing.md')).status).toBe(404);
      expect((await get('/docs/..%2Findex.html.md')).status).toBe(404);
      expect((await get('/llms.txt')).text).toContain('(https://office.example.com/docs/tools.md)');
      s.done();
    } finally {
      rmSync(webDist, { recursive: true, force: true });
    }
  });
});
