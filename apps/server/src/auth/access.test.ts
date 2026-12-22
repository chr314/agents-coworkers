import { afterEach, describe, expect, test } from 'bun:test';
import { codeOf, testServer } from '../testing.ts';

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup) done();
  cleanup = [];
});

/** Ada, who owns the main office, and Bob, who joined it by invite. */
async function office() {
  const s = testServer();
  cleanup.push(s.done);
  const ada = s.browser();
  await ada.post('/api/signin', { code: s.claim, you: { name: 'Ada' } });
  const invite = codeOf((await ada.post('/api/offices/main/invite')).json.url);
  const bob = s.browser();
  await bob.post(`/api/offices/main/join/${invite}`, { you: { name: 'Bob' } });
  const bobId = (await bob.get('/api/me')).json.account.id as number;
  type Caller = { post: typeof ada.post };
  /** A new computer, connected with a setup link this browser or token made. */
  const computer = async (by: Caller, label: string) => {
    const link = await by.post('/api/me/setup-link');
    const { token } = (await s.tool().post('/api/setup', { code: codeOf(link.json.url), label })).json;
    return s.tool(token);
  };
  const browserOf = async (by: Caller) => {
    const link = await by.post('/api/me/signin-link');
    const browser = s.browser();
    expect((await browser.post('/api/signin', { code: codeOf(link.json.url) })).status).toBe(200);
    return browser;
  };
  return { s, ada, bob, bobId, invite, computer, browserOf };
}

const statusOf = async (who: { get: (path: string) => Promise<{ status: number }> }) =>
  (await who.get('/api/me')).status;

describe('taking a computer’s access away', () => {
  test('its browsers and unused links go with it; computers connected through it are named, and go when asked', async () => {
    const { ada, computer, browserOf, s } = await office();
    const laptop = await computer(ada, 'laptop');
    const browser = await browserOf(laptop);
    const second = await computer(browser, 'second');
    const third = await computer(second, 'third');
    const unused = codeOf((await laptop.post('/api/me/setup-link')).json.url);

    const list = (await ada.get('/api/me/tokens')).json as { id: number; label: string; via: number | null }[];
    const id = (label: string) => list.find((t) => t.label === label)!.id;
    const via = (label: string) => list.find((t) => t.label === label)!.via;
    expect([via('laptop'), via('second'), via('third')]).toEqual([null, id('laptop'), id('second')]);

    expect((await ada.del(`/api/me/tokens/${id('laptop')}`)).status).toBe(204);
    expect(await statusOf(laptop)).toBe(401);
    expect(await statusOf(browser)).toBe(401);
    expect((await s.tool().post('/api/setup', { code: unused })).status).toBe(410);
    expect([await statusOf(second), await statusOf(third), await statusOf(ada)]).toEqual([200, 200, 200]);

    expect((await ada.del(`/api/me/tokens/${id('second')}?through=1`)).status).toBe(204);
    expect([await statusOf(second), await statusOf(third)]).toEqual([401, 401]);
  });

  test('signing out everywhere also ends links nobody used, and the computers when asked', async () => {
    const { s, ada, bob, computer, browserOf } = await office();
    const laptop = await computer(ada, 'laptop');
    const unused = codeOf((await laptop.post('/api/me/signin-link')).json.url);
    expect((await ada.post('/api/me/signout-everywhere')).status).toBe(204);
    expect((await s.browser().post('/api/signin', { code: unused })).status).toBe(410);
    expect(await statusOf(laptop)).toBe(200);

    const again = await browserOf(laptop);
    expect((await again.post('/api/me/signout-everywhere', { computers: true })).status).toBe(204);
    expect([await statusOf(laptop), await statusOf(again), await statusOf(bob)]).toEqual([401, 401, 200]);
  });
});

describe('leaving no way back in', () => {
  test('whoever is removed cannot use the invite they came with', async () => {
    const { ada, bob, bobId, invite, s } = await office();
    expect((await ada.del(`/api/offices/main/members/${bobId}`)).status).toBe(200);
    expect((await bob.post(`/api/offices/main/join/${invite}`)).status).toBe(404);
    expect((await s.browser().post(`/api/offices/main/join/${invite}`, { you: { name: 'Bob2' } })).status).toBe(404);
    expect((await ada.get('/api/offices/main/manage')).json.invite).toBe(false);
  });

  test('a screen link waiting to be opened is listed with its maker, can be cancelled, and goes with their role', async () => {
    const { s, ada, bob, bobId } = await office();
    await ada.patch(`/api/offices/main/members/${bobId}`, { role: 'owner' });
    const make = async (who: typeof ada, label: string) =>
      codeOf((await who.post('/api/offices/main/screens', { label })).json.url);
    const pending = async () => (await ada.get('/api/offices/main/manage')).json.screenLinks;

    const kitchen = await make(ada, 'Kitchen');
    expect(await pending()).toEqual([expect.objectContaining({ label: 'Kitchen', by: 'Ada' })]);
    expect(JSON.stringify(await pending())).not.toContain(kitchen);
    expect((await ada.del(`/api/offices/main/screen-links/${(await pending())[0].id}`)).status).toBe(204);
    expect((await s.browser().post('/api/signin', { code: kitchen })).status).toBe(410);

    const hall = await make(bob, 'Hall');
    await ada.patch(`/api/offices/main/members/${bobId}`, { role: 'member' });
    expect(await pending()).toEqual([]);
    expect((await s.browser().post('/api/signin', { code: hall })).status).toBe(410);
  });

  test('only the newest few links of a kind work: making more ends the oldest, one person’s or one office’s', async () => {
    const { s, ada, bob } = await office();
    const works = async (code: string) => (await ada.get(`/api/codes/${code}`)).status === 200;
    const made = async (by: typeof ada, path: string, times: number) => {
      const codes: string[] = [];
      for (let i = 0; i < times; i++) {
        const link = await by.post(path, path.endsWith('/screens') ? { label: `TV ${i}` } : {});
        expect(link.status).toBe(201);
        codes.push(codeOf(link.json.url));
        s.tick(10_000);
      }
      return codes;
    };
    const adas = (await made(ada, '/api/me/setup-link', 1))[0]!;
    const setup = await made(bob, '/api/me/setup-link', 7);
    expect(await Promise.all(setup.map(works))).toEqual([false, false, true, true, true, true, true]);
    expect(await works(adas)).toBe(true);
    // Links of another kind are counted by themselves.
    await made(bob, '/api/me/signin-link', 6);
    expect(await works(setup.at(-1)!)).toBe(true);
    const screens = await made(ada, '/api/offices/main/screens', 22);
    expect((await Promise.all(screens.map(works))).filter(Boolean)).toHaveLength(20);
    expect(await works(screens[0]!)).toBe(false);
  });

  test('a sign-in link says whose account it opens', async () => {
    const { bob, ada } = await office();
    const code = codeOf((await bob.post('/api/me/signin-link')).json.url);
    expect((await ada.get(`/api/codes/${code}`)).json).toMatchObject({
      kind: 'signin',
      account: { name: 'Bob' },
      signedInAs: { name: 'Ada' },
    });
  });
});

describe('names', () => {
  test('the optional name shows in the office, the username everywhere else; clearing it brings the username back', async () => {
    const { s, ada, bob, computer } = await office();
    const laptop = await computer(bob, 'laptop');
    await laptop.post('/api/events', { v: 1, sid: 'b'.repeat(16), ev: 'prompt', ts: 1 });
    const shown = () => {
      const msg = s.ctx.live.snapshot(s.ctx.offices.bySlug('main')!.id, 1);
      return msg.t === 'snapshot' ? msg.agents.map((a) => a.name) : [];
    };
    expect(shown()).toEqual(['Bob']);
    const me = await bob.patch('/api/me', { fullName: ' Bob  Papas ' });
    expect(me.json.account).toMatchObject({ name: 'Bob', fullName: 'Bob Papas' });
    expect(shown()).toEqual(['Bob Papas']);
    expect((await bob.post('/api/offices/main/chat', { text: 'hi' })).json.name).toBe('Bob');
    expect((await ada.get('/api/offices/main/people')).json.map((p: { name: string }) => p.name)).toEqual([
      'Ada',
      'Bob',
    ]);
    expect((await bob.patch('/api/me', { fullName: 'ada' })).json.error.code).toBe('name_taken');
    expect((await bob.patch('/api/me', { fullName: '' })).json.account.fullName).toBeNull();
    expect(shown()).toEqual(['Bob']);
  });

  test('a name is one word that is nobody else’s and no word of the chat’s own', async () => {
    const { bob } = await office();
    for (const name of ['Maria Papas', 'A\u200bda', '@Bob', 'Bob.', '-', '👻', 'Office', 'EVERYONE', 'help']) {
      const res = await bob.patch('/api/me', { name });
      expect([name, res.status]).toEqual([name, 400]);
    }
    for (const name of ['Maria-Papas', 'Γιώργος', 'j.doe_2'])
      expect((await bob.patch('/api/me', { name })).json.account.name).toBe(name);
    for (const name of ['Ada', ' ADA ', 'Adá']) {
      const res = await bob.patch('/api/me', { name });
      expect([name, res.status, res.json.error?.code]).toEqual([name, 409, 'name_taken']);
    }
    expect((await bob.patch('/api/me', { name: 'Bobby' })).json.account.name).toBe('Bobby');
  });
});

describe('addresses', () => {
  test('an address an office gave up is not free for somebody else, only for that office again', async () => {
    const s = testServer({ OFFICES: 'open' });
    cleanup.push(s.done);
    const eve = s.browser();
    const mine = s.browser();
    await mine.post('/api/offices', { name: 'Red', slug: 'red', you: { name: 'Cy' } });
    expect((await mine.patch('/api/offices/red', { slug: 'crimson' })).status).toBe(200);
    const taken = await eve.post('/api/offices', { name: 'Red', slug: 'red', you: { name: 'Eve' } });
    expect([taken.status, taken.json.error?.code]).toEqual([409, 'slug_taken']);
    expect((await mine.patch('/api/offices/crimson', { slug: 'red' })).status).toBe(200);
  });
});
