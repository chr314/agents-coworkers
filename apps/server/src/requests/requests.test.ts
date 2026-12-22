import { afterEach, expect, test } from 'bun:test';
import {
  DEFAULT_SETTINGS,
  MAX_CLOSED_KEPT,
  MAX_CLOSED_SHOWN,
  MAX_REPLIES,
  MAX_REPLIES_SHOWN,
  MAX_REQUESTS_FOR_ONE,
  REQUEST_GRACE_MS,
  REQUEST_NUDGE_MS,
  type ServerMessage,
} from '@agents-coworkers/protocol';
import { codeOf, testServer } from '../testing.ts';
import { tickRequests } from './service.ts';

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup) done();
  cleanup = [];
});

const MIN = 60_000;

/** Ada (who claimed the server), and colleagues who joined the main office by invite. */
async function office(...names: string[]) {
  const s = testServer();
  cleanup.push(s.done);
  const ada = s.browser();
  expect((await ada.post('/api/signin', { code: s.claim, you: { name: 'Ada' } })).status).toBe(200);
  const people: Record<string, ReturnType<typeof s.browser>> = { ada };
  for (const name of names) {
    const invite = await ada.post('/api/offices/main/invite');
    const who = s.browser();
    const joined = await who.post(`/api/offices/main/join/${codeOf(invite.json.url)}`, { you: { name } });
    expect(joined.status).toBe(201);
    people[name.toLowerCase()] = who;
  }
  const say = async (who: string, text: string) => people[who]!.post('/api/offices/main/chat', { text });
  const poll = async (who: string) => (await people[who]!.get('/api/offices/main/chat')).json;
  const heard = (who: string) => poll(who).then((p) => p.messages.map((m: { text: string }) => m.text) as string[]);
  const shown = () => s.heard.filter((m): m is Extract<ServerMessage, { t: 'requests' }> => m.t === 'requests').at(-1);
  const idOf = async (who: string) => (await people[who]!.get('/api/me')).json.account.id as number;
  /** Time passes, and the background job runs as it would on its next sweep. */
  const tick = (ms: number) => {
    s.tick(ms);
    tickRequests(s.ctx);
  };
  return { s, people, say, poll, heard, shown, idOf, tick };
}

test('a junior asks a senior for help, privately: only the two of them hear about it', async () => {
  const o = await office('Bob', 'Carol');
  const asked = await o.say('bob', '!help @ada the migration fails on the second run');
  expect(asked.status).toBe(201);
  expect(asked.json).toMatchObject({ name: 'Office', request: { kind: 'help' } });
  expect(asked.json.text).toContain('Bob asks Ada for a hand: the migration fails on the second run');

  expect(await o.heard('ada')).toEqual([asked.json.text]);
  expect(await o.heard('carol')).toEqual([]);
  expect((await o.poll('carol')).requests).toEqual([]);

  const adaSees = (await o.poll('ada')).requests;
  expect(adaSees).toHaveLength(1);
  expect(adaSees[0]).toMatchObject({
    state: 'open',
    visibility: 'private',
    from: { name: 'Bob' },
    to: { name: 'Ada' },
  });
  expect(adaSees[0].deliveredAt).toBeNumber();

  // Nothing of it reaches the display: a private request shows only once someone walks over.
  expect(o.s.heard.some((m) => m.t === 'chat')).toBe(false);
  expect(o.shown()?.requests).toEqual([]);

  const took = await o.say('ada', '!take bob');
  expect(took.json.text).toBe('Ada is coming over to help Bob');
  const bobId = await o.idOf('bob');
  const adaId = await o.idOf('ada');
  expect(o.shown()?.requests).toEqual([
    { id: adaSees[0].id, kind: 'help', personId: bobId, takenBy: adaId, startsAt: expect.any(Number) },
  ]);
  expect(JSON.stringify(o.s.heard)).not.toContain('migration');

  await o.say('ada', '!re bob try dropping the temp table first');
  expect((await o.heard('bob')).at(-1)).toBe("[Bob's help] try dropping the temp table first");
  expect(await o.heard('carol')).toEqual([]);

  expect((await o.say('ada', '!done bob')).json.text).toContain("Ada solved Bob's help");
  expect(o.shown()).toMatchObject({ requests: [], solved: [adaSees[0].id] });

  // Bob is not so sure: it goes back to Ada, then he closes it himself.
  expect((await o.say('bob', '!stuck')).json.text).toBe('Bob is still stuck: back to Ada');
  expect((await o.say('bob', '!done')).json.text).toBe('Bob got a hand with Ada: solved');
  expect((await o.say('bob', '!thanks')).json.text).toBe('Bob thanks Ada for a hand');
  expect((await o.say('bob', '!thanks')).status).toBe(409);

  const after = (await o.poll('bob')).requests[0];
  expect(after).toMatchObject({ state: 'solved', thanked: true, takenBy: { name: 'Ada' } });
  expect(after.replies.map((r: { text: string }) => r.text)).toEqual(['try dropping the temp table first']);
});

test('a colleague who cannot help passes it back, and the asker chooses who next', async () => {
  const o = await office('Bob', 'Carol');
  await o.say('bob', '!review @ada the login change');
  const carolId = await o.idOf('carol');
  const [mine] = (await o.poll('bob')).requests;
  const passed = await o.people.ada!.post(`/api/offices/main/requests/${mine.id}`, {
    op: 'pass',
    note: 'in meetings all day',
    suggest: carolId,
  });
  expect(passed.json).toMatchObject({ state: 'returned', suggested: { name: 'Carol' } });
  expect((await o.heard('bob')).at(-1)).toContain("Ada can't take Bob's review now: in meetings all day. Try Carol?");
  expect(await o.heard('carol')).toEqual([]);

  // Passed back, it waits for Bob: Ada cannot take it any more.
  expect((await o.say('ada', '!take bob')).status).toBe(409);

  await o.say('bob', '!redirect @carol');
  const carolSees = (await o.poll('carol')).requests;
  expect(carolSees).toHaveLength(1);
  expect(carolSees[0]).toMatchObject({ state: 'open', to: { name: 'Carol' } });
  // Ada, asked before, still follows the thread.
  expect((await o.poll('ada')).requests).toHaveLength(1);

  await o.say('bob', '!redirect everyone');
  expect((await o.poll('carol')).requests[0]).toMatchObject({ visibility: 'office', to: null });
  expect(o.shown()?.requests).toHaveLength(1);
  expect((await o.say('carol', '!take bob')).json.text).toBe("Carol is on Bob's review");
});

test('a kind named in a pass is only one when the asker has that kind open', async () => {
  const o = await office('Bob');
  await o.say('bob', '!help @ada lost');
  await o.say('ada', '!pass bob review the docs first, then ping me');
  const [req] = (await o.poll('bob')).requests;
  expect(req.state).toBe('returned');
  expect(req.replies[0].text).toBe('review the docs first, then ping me');
});

test('who may do what', async () => {
  const o = await office('Bob', 'Carol');
  await o.say('bob', '!help @ada stuck');
  const [req] = (await o.poll('ada')).requests;
  const op = (who: string, body: object) => o.people[who]!.post(`/api/offices/main/requests/${req.id}`, body);

  expect((await op('carol', { op: 'take' })).status).toBe(404);
  expect((await op('bob', { op: 'take' })).json.error.message).toBe('That is your own request.');
  expect((await op('ada', { op: 'cancel' })).json.error.message).toBe('Only the asker can cancel it.');
  expect((await op('carol', { op: 'done' })).status).toBe(404);
  expect((await o.say('bob', '!help everyone again')).json.error.message).toContain('You have a help request open');
  expect((await o.say('bob', '!help @bob me')).json.error.message).toBe('That is you. Pick somebody else.');
  expect((await o.people.carol!.get('/api/offices/main/requests')).json).toEqual([]);

  expect((await op('bob', { op: 'cancel', note: 'found it' })).json.state).toBe('cancelled');
  expect((await o.heard('ada')).at(-1)).toBe("Bob doesn't need a hand any more: found it");
  expect((await op('ada', { op: 'take' })).json.error.message).toBe('It is not waiting for anyone right now.');
});

test('a colleague asked by name can close it without taking it first; one open to everyone must be taken', async () => {
  const o = await office('Bob', 'Carol');
  await o.say('bob', '!help @ada stuck');
  expect((await o.say('ada', '!done bob')).json.text).toBe("Ada solved Bob's help. Bob, still stuck? !stuck");
  expect((await o.poll('bob')).requests[0]).toMatchObject({
    state: 'solved',
    takenBy: { name: 'Ada' },
    closedBy: { name: 'Ada' },
  });
  expect((await o.say('bob', '!stuck')).json.text).toBe('Bob is still stuck: back to Ada');
  await o.say('ada', '!done bob');
  expect((await o.say('bob', '!thanks')).status).toBe(201);

  await o.say('bob', '!review the login change');
  const review = (await o.poll('carol')).requests.at(-1);
  const done = await o.people.carol!.post(`/api/offices/main/requests/${review.id}`, { op: 'done' });
  expect(done.json.error.message).toBe('Only the asker, or whoever took it, can close it.');
});

test('a notice says which part of it is a command to type, and members see who they can ask', async () => {
  const o = await office('Bob');
  const { text, request } = (await o.say('bob', '!help @ada lost')).json;
  expect(request.hint).toBe('(!take Bob, !later Bob 20, !pass Bob)');
  expect(text).toBe(`Bob asks Ada for a hand: lost ${request.hint}`);

  const people = await o.people.bob!.get('/api/offices/main/people');
  expect(people.json.map((p: { name: string }) => p.name)).toEqual(['Ada', 'Bob']);
  expect((await o.s.browser().get('/api/offices/main/people')).status).toBeOneOf([401, 403]);
});

test('one person can have only so many requests waiting on them', async () => {
  const o = await office('Bob', 'Carol', 'Dan', 'Eve');
  await o.say('bob', '!help @ada one');
  await o.say('carol', '!help @ada two');
  await o.say('dan', '!review @ada three');
  expect(MAX_REQUESTS_FOR_ONE).toBe(3);
  const refused = await o.say('eve', '!ask @ada four?');
  expect(refused.status).toBe(409);
  expect(refused.json.error.message).toContain('Ada has 3 requests waiting already');
});

test('and only so many from the same colleague, so one person cannot take all the places', async () => {
  const o = await office('Bob', 'Carol');
  expect((await o.say('bob', '!help @ada one')).status).toBe(201);
  expect((await o.say('bob', '!review @ada two')).status).toBe(201);
  const third = await o.say('bob', '!ask @ada three?');
  expect([third.status, third.json.error.message]).toEqual([
    409,
    'Ada has 2 requests of yours already. Ask someone else, or everyone.',
  ]);
  expect((await o.say('carol', '!help @ada mine')).status).toBe(201);
});

test('closed requests do not pile up: a few of each asker are kept, and a few of all sent', async () => {
  const o = await office('Bob', 'Carol', 'Dan');
  const main = o.s.ctx.offices.bySlug('main')!.id;
  for (const who of ['bob', 'carol', 'dan'])
    for (let i = 0; i < MAX_CLOSED_KEPT + 3; i++) {
      expect((await o.say(who, `!help @ada ${who} ${i}`)).status).toBe(201);
      expect((await o.say(who, '!done help')).status).toBe(201);
      o.s.tick(MIN);
    }
  const kept = o.s.ctx.requests.ofOffice(main);
  // The oldest go when somebody asks anew, so the last one closed comes on top.
  expect(kept).toHaveLength(3 * (MAX_CLOSED_KEPT + 1));
  expect(kept.some((r) => r.text === 'bob 0')).toBe(false);
  const seen = (await o.poll('ada')).requests;
  expect(seen).toHaveLength(MAX_CLOSED_SHOWN);
  expect(seen.at(-1).text).toBe('dan 12');
  expect((await o.poll('bob')).requests).toHaveLength(MAX_CLOSED_KEPT + 1);
});

test('a thread is full at some point, notes of a pass included, and only its newest lines are sent', async () => {
  const o = await office('Bob');
  await o.say('bob', '!help @ada the build');
  const { requests } = o.s.ctx;
  const id = (await o.poll('bob')).requests[0].id;
  const [ada, bob] = [await o.idOf('ada'), await o.idOf('bob')];
  for (let i = 1; i < MAX_REPLIES; i++)
    requests.addReply({ requestId: id, accountId: bob, text: `line ${i}`, choice: null, at: o.s.ctx.now() });
  const change = (who: string, body: object) => o.people[who]!.post(`/api/offices/main/requests/${id}`, body);
  const last = await change('ada', { op: 'pass', note: 'not today' });
  expect(last.json.replies).toHaveLength(MAX_REPLIES_SHOWN);
  expect(last.json.replies.at(-1).text).toBe('not today');
  // Full: passing it back still works, but adds nothing to it.
  expect((await change('bob', { op: 'redirect', to: ada })).status).toBe(200);
  expect((await change('ada', { op: 'pass', note: 'still not' })).json.state).toBe('returned');
  expect((await change('bob', { op: 'reply', text: 'one more' })).status).toBe(409);
  expect(requests.replyCount(id)).toBe(MAX_REPLIES);
});

test('later: the helper is reminded when it is time, and only then walks over', async () => {
  const o = await office('Bob');
  await o.say('bob', '!help @ada flaky test');
  expect((await o.say('ada', '!later bob 20')).json.text).toBe("Ada will get to Bob's help in 20 min");
  expect(o.shown()?.requests).toEqual([]);

  o.tick(19 * MIN);
  expect(o.shown()?.requests).toEqual([]);
  o.tick(2 * MIN);
  expect((await o.heard('ada')).at(-1)).toBe("Time for Bob's help, Ada");
  expect(o.shown()?.requests).toHaveLength(1);
  const count = (await o.heard('ada')).length;
  o.tick(MIN);
  expect(await o.heard('ada')).toHaveLength(count);
});

test('the asker hears when nobody answers, and old requests are closed, then forgotten', async () => {
  const o = await office('Bob');
  await o.say('bob', '!help @ada anyone?');
  o.tick(REQUEST_NUDGE_MS - MIN);
  expect(await o.heard('bob')).toHaveLength(1);
  o.tick(2 * MIN);
  expect((await o.heard('bob')).at(-1)).toContain("Ada hasn't taken your help request yet");
  expect(await o.heard('ada')).toHaveLength(1);

  o.tick(2 * 60 * MIN);
  expect((await o.poll('bob')).requests[0].state).toBe('expired');
  expect((await o.heard('ada')).at(-1)).toBe("Bob's help ran out of time and is closed");

  o.tick(REQUEST_GRACE_MS - MIN);
  expect((await o.poll('bob')).requests).toHaveLength(1);
  o.tick(2 * MIN);
  expect((await o.poll('bob')).requests).toEqual([]);
  expect(o.s.ctx.requests.ofOffice(o.s.ctx.offices.bySlug('main')!.id)).toEqual([]);
});

test('a poll: one vote each, which the asker sees, then closes', async () => {
  const o = await office('Bob', 'Carol');
  const made = await o.say('ada', '!poll Lunch at? | 12:30 | 13:00 | 13:30');
  expect(made.json.text).toContain('1) 12:30 2) 13:00 3) 13:30 (!vote Ada <number>)');
  expect(await o.heard('carol')).toEqual([made.json.text]);

  await o.say('bob', '!vote ada 2');
  await o.say('carol', '!vote ada 1');
  await o.say('bob', '!vote ada 3');
  expect((await o.say('bob', '!vote ada 9')).json.error.message).toBe('There is no such choice.');
  expect((await o.say('bob', '!take ada')).status).toBe(409);

  const [poll] = (await o.poll('ada')).requests;
  expect(poll.replies.map((r: { by: { name: string }; choice: number }) => [r.by.name, r.choice])).toEqual([
    ['Carol', 0],
    ['Bob', 2],
  ]);
  // A vote is said to the asker, not to the room.
  expect((await o.heard('carol')).some((t) => t.includes('Bob voted'))).toBe(false);
  expect((await o.say('ada', '!done')).json.text).toBe("Ada's poll is closed");
});

test('the REST API makes and lists requests', async () => {
  const o = await office('Bob');
  const made = await o.people.bob!.post('/api/offices/main/requests', {
    kind: 'question',
    text: 'Where do the deploy keys live?',
  });
  expect(made.status).toBe(201);
  expect(made.json).toMatchObject({ kind: 'question', visibility: 'office', source: 'person', to: null });
  expect((await o.people.ada!.post('/api/offices/main/requests', { kind: 'poll', text: 'x' })).status).toBe(400);
  expect((await o.people.ada!.post(`/api/offices/main/requests/${made.json.id}`, { op: 'take' })).status).toBe(409);
  await o.say('ada', '!re bob in the vault, under ops');
  const [q] = (await o.people.bob!.get('/api/offices/main/requests')).json;
  expect(q.replies[0]).toMatchObject({ by: { name: 'Ada' }, text: 'in the vault, under ops' });
});

test('commands need both the chat and requests on, and bad ones get help back, privately', async () => {
  const o = await office('Bob');
  const usage = await o.say('bob', '!poll lunch?');
  expect(usage.json).toMatchObject({ name: 'Office' });
  expect(usage.json.text).toContain('A poll needs two choices');
  expect(await o.heard('ada')).toEqual([]);

  await o.people.ada!.patch('/api/offices/main', {
    settings: { ...DEFAULT_SETTINGS, features: { ...DEFAULT_SETTINGS.features, requests: false } },
  });
  expect((await o.say('bob', '!help @ada x')).status).toBe(409);
  expect((await o.people.bob!.get('/api/offices/main/requests')).status).toBe(404);
  expect((await o.poll('bob')).requests).toEqual([]);
  expect((await o.say('bob', 'plain chat still works')).status).toBe(201);
});

test('a private request goes to the one person named, never to somebody whose name starts like that', async () => {
  const { say, heard, s } = await office('MariaPapas', 'Nikos');
  const officeId = s.ctx.offices.bySlug('main')!.id;
  const refused = async (line: string) => {
    const res = await say('ada', line);
    expect([line, res.status]).toEqual([line, 409]);
    return res.json.error.message as string;
  };
  expect(await refused('!help @nik my review was unfair')).toContain('Did you mean @Nikos?');
  expect(await refused('!help @maria my review was unfair')).toContain('Did you mean @MariaPapas?');
  expect(s.ctx.requests.ofOffice(officeId)).toHaveLength(0);

  expect((await say('ada', '!help @mariapapas, my review was unfair')).status).toBe(201);
  expect((await heard('mariapapas')).join()).toContain('my review was unfair');
  expect((await heard('nikos')).join()).not.toContain('unfair');
});

test('with two requests open, a command that could mean either does nothing and says how to pick', async () => {
  const { say, s } = await office('Maria');
  const officeId = s.ctx.offices.bySlug('main')!.id;
  const states = () => s.ctx.requests.ofOffice(officeId).map((r) => `${r.kind} ${r.state}`);
  await say('ada', '!help the build fails');
  await say('ada', '!review the login change');
  for (const [line, hint] of [
    ['!done', '!done help'],
    ['!cancel', '!cancel help'],
    ['!redirect @maria', '!redirect help @maria'],
    ['!re it is the cache', '!re help <text>'],
  ] as const) {
    const res = await say('ada', line);
    expect([line, res.status]).toEqual([line, 409]);
    expect(res.json.error.message).toContain(hint);
  }
  expect(states()).toEqual(['help open', 'review open']);
  expect((await say('ada', '!cancel review')).status).toBe(201);
  expect(states()).toEqual(['help open', 'review cancelled']);
});
