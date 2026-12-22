import { afterEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS, type Scene } from '@agents-coworkers/protocol';
import { codeOf, testServer } from '../testing.ts';
import { MAX_MOMENTS, MAX_MOMENTS_EACH } from './store.ts';

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup) done();
  cleanup = [];
});

const MOMENTS = '/api/offices/main/moments';

async function office() {
  const s = testServer();
  cleanup.push(s.done);
  const ada = s.browser();
  await ada.post('/api/signin', { code: s.claim, you: { name: 'Ada' } });
  const join = async (name: string) => {
    const invite = codeOf((await ada.post('/api/offices/main/invite')).json.url);
    const who = s.browser();
    const joined = await who.post(`/api/offices/main/join/${invite}`, { you: { name } });
    const { token } = (await s.tool().post('/api/setup', { code: codeOf(joined.json.setup.url) })).json;
    await s.tool(token).post('/api/events', {
      v: 1,
      sid: Buffer.from(name.repeat(6)).toString('hex').slice(0, 16),
      ev: 'prompt',
      ts: 1,
    });
    return who;
  };
  const views = () => {
    const msg = s.ctx.live.snapshot(s.ctx.offices.bySlug('main')!.id, 1);
    return msg.t === 'snapshot' ? msg.agents : [];
  };
  const actor = (view: Scene['actors'][number]['view'], say: Scene['actors'][number]['say'] = null) => ({
    view,
    home: { role: 'desk', x: 10, y: 10 },
    place: { kind: 'desk' as const },
    motion: 'still' as const,
    fallenLeft: 0,
    x: 10,
    y: 10,
    facing: 'down' as const,
    frame: 0,
    cups: 0,
    moment: null,
    escAge: null,
    say,
  });
  const scene = (actors: ReturnType<typeof actor>[] = [], ref = 'default/office'): Scene => ({
    v: 5,
    room: { ref, version: 1 },
    now: 1,
    wall: 1,
    frame: 0,
    blackoutLeft: 0,
    flyby: null,
    cat: null,
    actors,
  });
  return { s, ada, join, views, actor, scene };
}

/** A line the default pack really has. */
async function realLine(): Promise<string> {
  const file = new URL('../../../../packs/default/lines/clean.json', import.meta.url);
  const pack = (await Bun.file(file).json()) as { lines: Record<string, string[]> };
  return pack.lines.work![0]!;
}

test('a moment says of people only what the server knows: no made-up lines, names or characters', async () => {
  const { ada, join, views, actor, scene } = await office();
  const bob = await join('Bob');
  const view = views().find((v) => v.name === 'Bob')!;
  const said = { other: null, left: 1000, lift: 0 };
  const line = await realLine();
  const invented = actor(
    { ...view, name: 'Bob the thief', color: '#000000' },
    { ...said, line: 'I quit, Ada is a fool' },
  );
  const stranger = actor({ ...view, id: 'f'.repeat(view.id.length), name: 'Nobody' });
  const saved = await ada.post(MOMENTS, { scene: scene([invented, stranger]) });
  expect(saved.status).toBe(201);
  const shown = async (id: number) => (await ada.get(`${MOMENTS}/${id}`)).json;
  const first = await shown(saved.json.id);
  expect(first.by).toBe('Ada');
  expect(first.scene.actors).toHaveLength(1);
  expect(first.scene.actors[0]).toMatchObject({ view: { name: 'Bob', color: view.color }, say: null });

  const real = await ada.post(MOMENTS, { scene: scene([actor(view, { ...said, line })]) });
  expect((await shown(real.json.id)).scene.actors[0].say.line).toBe(line);

  await bob.patch('/api/me', { name: 'Robert' });
  expect((await shown(saved.json.id)).scene.actors[0].view.name).toBe('Robert');
  await bob.del('/api/me');
  const after = JSON.stringify(await shown(saved.json.id));
  expect(after).toContain('somebody');
  expect(after).not.toMatch(/Bob|Robert/);
});

test('a moment is in a room the office has', async () => {
  const { ada, scene } = await office();
  for (const ref of ['@abc', 'default/nowhere', 'default/../../x'])
    expect([ref, (await ada.post(MOMENTS, { scene: scene([], ref) })).status]).toEqual([ref, 400]);
});

test('only an owner or whoever saved it may delete one, and the list says so', async () => {
  const { s, ada, join, scene } = await office();
  const [bob, cy] = [await join('Bob'), await join('Cy')];
  const link = codeOf((await ada.post('/api/offices/main/screens', { label: 'TV' })).json.url);
  const tv = s.browser();
  await tv.post('/api/signin', { code: link });
  const { id } = (await bob.post(MOMENTS, { scene: scene() })).json;
  const may = async (who: typeof bob) => (await who.get(MOMENTS)).json[0].mayDelete;
  expect([await may(ada), await may(bob), await may(cy), await may(tv)]).toEqual([true, true, false, false]);
  expect((await cy.del(`${MOMENTS}/${id}`)).status).toBe(403);
  expect((await tv.del(`${MOMENTS}/${id}`)).status).toBe(403);
  expect((await bob.del(`${MOMENTS}/${id}`)).status).toBe(204);
});

test('visitors of a public office see no moments', async () => {
  const { s, ada, scene } = await office();
  const { id } = (await ada.post(MOMENTS, { scene: scene() })).json;
  await ada.patch('/api/offices/main', { settings: { ...DEFAULT_SETTINGS, visibility: 'public' } });
  expect((await s.browser().get('/api/offices/main')).status).toBe(200);
  expect((await s.browser().get(`${MOMENTS}/${id}`)).status).toBe(403);
});

test('a full office refuses a new one, and drops nobody’s', async () => {
  const { s, ada, join, scene } = await office();
  const bob = await join('Bob');
  const officeId = s.ctx.offices.bySlug('main')!.id;
  const bobId = (await bob.get('/api/me')).json.account.id;
  const fill = (n: number, createdBy: number | null) => {
    for (let i = 0; i < n; i++) s.ctx.moments.add(officeId, { caption: '', scene: scene(), createdBy }, 1);
  };
  fill(MAX_MOMENTS_EACH, bobId);
  expect((await bob.post(MOMENTS, { scene: scene() })).json.error.code).toBe('full');
  expect((await ada.post(MOMENTS, { scene: scene() })).status).toBe(201);
  fill(MAX_MOMENTS - MAX_MOMENTS_EACH - 1, null);
  expect((await ada.post(MOMENTS, { scene: scene() })).json.error.code).toBe('full');
  expect(s.ctx.moments.count(officeId)).toBe(MAX_MOMENTS);
});
