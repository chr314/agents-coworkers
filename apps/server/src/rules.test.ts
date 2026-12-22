import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerMessage } from '@agents-coworkers/protocol';
import { removeIdleOffices } from './jobs.ts';
import { Packs } from './rooms/packs.ts';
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

test('every pack in the repository loads, the default one first', () => {
  const said: string[] = [];
  const packs = new Packs([fileURLToPath(new URL('../../../packs', import.meta.url))], (line) => said.push(line));
  expect(said).toEqual([]);
  expect(packs.list().map((p) => p.id)).toEqual(['default', 'comrade', 'corporate', 'court', 'hustle', 'union']);
});

type Server = ReturnType<typeof server>;

/** Someone makes an office on an open server, then a teammate joins it and connects their tools. */
async function office(s: Server, name: string, owner: string, member: string) {
  const ownerBrowser = s.browser();
  const made = await ownerBrowser.post('/api/offices', { name, you: { name: owner } });
  expect(made.status).toBe(201);
  const slug = made.json.slug as string;
  const invite = await ownerBrowser.post(`/api/offices/${slug}/invite`);
  const memberBrowser = s.browser();
  const joined = await memberBrowser.post(`/api/offices/${slug}/join/${codeOf(invite.json.url)}`, {
    you: { name: member },
  });
  expect(joined.status).toBe(201);
  const grant = await s.tool().post('/api/setup', { code: codeOf(joined.json.setup.url) });
  return { slug, id: made.json.id as string, owner: ownerBrowser, member: memberBrowser, token: grant.json.token };
}

const event = (sid: string, ts = 1) => ({ v: 1, sid, ev: 'prompt', ts, tool: 'claude' });

describe('offices on one server', () => {
  test('do not see each other: sessions, streams, chat, moments, people', async () => {
    const s = server({ OFFICES: 'open' });
    const red = await office(s, 'Red', 'Ada', 'Bob');
    const blue = await office(s, 'Blue', 'Cy', 'Dee');
    const heard: Record<string, ServerMessage[]> = { red: [], blue: [] };
    s.ctx.live.subscribe(red.id, (m) => heard.red!.push(m));
    s.ctx.live.subscribe(blue.id, (m) => heard.blue!.push(m));

    await s.tool(red.token).post('/api/events', event('a'.repeat(16)));
    expect(heard.red!.some((m) => m.t === 'agent')).toBe(true);
    expect(heard.blue).toEqual([]);

    expect((await red.member.post(`/api/offices/${red.slug}/chat`, { text: 'γεια' })).status).toBe(201);
    expect((await blue.member.get(`/api/offices/${blue.slug}/chat`)).json.messages).toEqual([]);
    expect((await red.member.get(`/api/offices/${blue.slug}/chat`)).status).toBe(403);
    expect((await red.member.post(`/api/offices/${blue.slug}/chat`, { text: 'hi' })).status).toBe(403);
    expect((await red.owner.get(`/api/offices/${blue.slug}/manage`)).status).toBe(403);
    expect((await red.owner.get(`/api/offices/${blue.slug}/moments`)).status).toBe(403);
    // A member of Red cannot throw things at someone in Blue, even by name.
    const act = await red.member.post(`/api/offices/${red.slug}/chat`, { text: '!tomato Dee' });
    expect(act.status).toBe(409);
  });

  test('a name is one person’s on the whole server, in every office', async () => {
    const s = server({ OFFICES: 'open' });
    const red = await office(s, 'Red', 'Ada', 'Bob');
    const invite = await red.owner.post(`/api/offices/${red.slug}/invite`);
    const again = await s.browser().post(`/api/offices/${red.slug}/join/${codeOf(invite.json.url)}`, {
      you: { name: 'BOB' },
    });
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe('name_taken');
    const blue = await s.browser().post('/api/offices', { name: 'Blue', you: { name: 'bób' } });
    expect([blue.status, blue.json.error.code]).toEqual([409, 'name_taken']);
  });

  test('a look or colour that is not one is refused and makes nobody', async () => {
    const s = server({ OFFICES: 'open' });
    const red = await office(s, 'Red', 'Ada', 'Bob');
    const invite = await red.owner.post(`/api/offices/${red.slug}/invite`);
    const code = codeOf(invite.json.url);
    const join = (you: unknown) => s.browser().post(`/api/offices/${red.slug}/join/${code}`, { you });
    expect((await join({ name: 'Eve', color: 'red' })).status).toBe(400);
    expect((await join({ name: 'Eve', look: { rig: 'dragon' } })).status).toBe(400);
    expect((await join({ name: '   ' })).status).toBe(400);
    expect((await red.owner.get(`/api/offices/${red.slug}/manage`)).json.members).toHaveLength(2);
  });

  test('an office nobody used for its idle time is removed with what it held; a used one stays', async () => {
    const s = server({ OFFICES: 'open', OFFICE_IDLE_DAYS: '10' });
    const quiet = await office(s, 'Quiet', 'Ada', 'Bob');
    const busy = await office(s, 'Busy', 'Cy', 'Dee');
    s.tick(9 * 86_400_000);
    await s.tool(busy.token).post('/api/events', event('b'.repeat(16)));
    s.tick(2 * 86_400_000);
    expect(removeIdleOffices(s.ctx)).toBe(1);
    expect((await s.browser().get(`/api/offices/${quiet.slug}`)).status).toBe(404);
    expect((await busy.owner.get(`/api/offices/${busy.slug}`)).status).toBe(200);
    // The people are still there; only the office went.
    expect((await quiet.member.get('/api/me')).json.memberships).toEqual([]);
  });

  test('with DEMO every new office gets the pretend team, which does not keep an unused office', async () => {
    const random = Math.random;
    // No waiting before the first events.
    Math.random = () => 0;
    try {
      const s = server({ OFFICES: 'open', DEMO: '1', OFFICE_IDLE_DAYS: '10' });
      cleanup.push(() => s.ctx.demo?.stop());
      const people = (id: string) => {
        const snapshot = s.ctx.live.snapshot(id);
        return snapshot.t === 'snapshot' ? new Set(snapshot.agents.map((a) => a.personId)).size : 0;
      };
      const red = await office(s, 'Red', 'Ada', 'Bob');
      const blue = await office(s, 'Blue', 'Cy', 'Dee');
      await Bun.sleep(50);
      expect([people(red.id), people(blue.id)]).toEqual([4, 4]);

      s.tick(11 * 86_400_000);
      expect(removeIdleOffices(s.ctx)).toBe(2);
      await Bun.sleep(1200);
      expect([people(red.id), people(blue.id)]).toEqual([0, 0]);
      expect(s.ctx.live.active).toBe(0);
    } finally {
      Math.random = random;
    }
  });

  test('DEMO with an address makes one public office for the pretend team, kept for good', async () => {
    const s = server({ OFFICES: 'open', DEMO: 'demo', OFFICE_IDLE_DAYS: '10' });
    cleanup.push(() => s.ctx.demo?.stop());
    const demo = (await s.browser().get('/api/server')).json.demo;
    expect(demo).toMatchObject({ slug: 'demo' });
    expect((await s.browser().get('/api/offices/demo')).json.viewer).toBe('visitor');

    const red = await office(s, 'Red', 'Ada', 'Bob');
    await Bun.sleep(50);
    expect(s.ctx.live.snapshot(red.id)).toMatchObject({ agents: [] });
    const taken = await s.browser().post('/api/offices', { name: 'Mine', slug: 'demo', you: { name: 'Eve' } });
    expect(taken.status).toBe(409);

    s.tick(30 * 86_400_000);
    expect(removeIdleOffices(s.ctx)).toBe(1);
    expect((await s.browser().get('/api/offices/demo')).status).toBe(200);
  });

  test('0 days keeps every office for ever', async () => {
    const s = server({ OFFICES: 'open', OFFICE_IDLE_DAYS: '0' });
    await office(s, 'Quiet', 'Ada', 'Bob');
    s.tick(400 * 86_400_000);
    expect(removeIdleOffices(s.ctx)).toBe(0);
  });
});

describe('status events', () => {
  test('anything beyond the status fields is refused', async () => {
    const s = server({ OFFICES: 'open' });
    const red = await office(s, 'Red', 'Ada', 'Bob');
    const post = (body: unknown) => s.tool(red.token).post('/api/events', body);
    expect((await post({ ...event('c'.repeat(16)), project: 'secret-repo' })).status).toBe(400);
    expect((await post({ ...event('c'.repeat(16)), cwd: '/home/ada/secret' })).status).toBe(400);
    expect((await post({ ...event('c'.repeat(16)), sid: 'not-hex-at-all!!' })).status).toBe(400);
  });

  test('the session cap and the rate limit answer 429', async () => {
    const s = server({ OFFICES: 'open', MAX_SESSIONS_PER_PERSON: '2', RATE_PER_MINUTE: '5' });
    const red = await office(s, 'Red', 'Ada', 'Bob');
    const post = (sid: string) => s.tool(red.token).post('/api/events', event(sid));
    expect((await post('1'.repeat(16))).status).toBe(204);
    expect((await post('2'.repeat(16))).status).toBe(204);
    expect((await post('3'.repeat(16))).status).toBe(429);
    await post('1'.repeat(16));
    await post('1'.repeat(16));
    expect((await post('1'.repeat(16))).status).toBe(429);
  });

  test('health answers without a token', async () => {
    const s = server();
    expect((await s.tool().get('/healthz')).status).toBe(200);
  });
});

describe('pack files', () => {
  test('a pack hands out its own files and nothing else', async () => {
    const s = server();
    const dir = join(s.ctx.config.packsDir, 'default');
    const get = async (path: string) => (await s.tool().get(path)).status;
    expect(await get('/packs/default/pack.json')).toBe(200);
    expect(await get('/packs/default/rooms/office.json')).toBe(200);
    // Climbing out is either normalised away by the URL or refused; never served.
    expect(await get('/packs/default/../../etc/passwd')).not.toBe(200);
    expect(await get('/packs/default/%2e%2e/%2e%2e/etc/passwd')).not.toBe(200);
    expect(await get('/packs/default/..%2f..%2fpack.json')).not.toBe(200);
    expect(await get('/packs/nope/pack.json')).toBe(404);
    expect(await get('/packs/default/rooms')).toBe(404);

    mkdirSync(join(dir, 'extra'));
    writeFileSync(join(s.ctx.config.packsDir, 'outside.json'), '"not yours"');
    symlinkSync(join(s.ctx.config.packsDir, 'outside.json'), join(dir, 'extra', 'link.json'));
    expect(await get('/packs/default/extra/link.json')).toBe(404);
    writeFileSync(join(dir, 'extra', 'NOTES.md'), 'drafts');
    expect(await get('/packs/default/extra/NOTES.md')).toBe(404);
    writeFileSync(join(dir, 'extra', 'huge.png'), new Uint8Array(5 * 1024 * 1024));
    expect(await get('/packs/default/extra/huge.png')).toBe(404);
  });
});
