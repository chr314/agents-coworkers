import type { On } from 'claude-code';
import { expect, mock, test } from 'claude-code/testing';

const OPTIONS = { server_url: 'http://office.test/', token: 'acw_test' };
const ME = { id: 1, name: 'Ada' };

const PANE = {
  plugin: 'agents-coworkers',
  component: 'Pane',
  requestId: 'office-chat',
  props: {
    title: 'Office chat',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const;

const line = (id: number, personId: number, name: string, text: string) => ({
  id,
  personId,
  name,
  color: '#17bebb',
  text,
  at: id,
});

const typed = (args: string) =>
  ({
    command: 'office',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 170 },
  }) as const;

type Call = { method: string; url: string; auth: string | undefined; body: unknown };
type Answer = { status: number; body: unknown };

/**
 * Stands for the engine and the office server beneath the mod: polls are
 * answered from `polls` in turn and then held like the server holds them,
 * posts by `post`.
 */
function office(
  on: On,
  polls: Answer[],
  post: (text: string) => Answer = () => ({ status: 500, body: {} }),
  /** What the server says to a request for a personal link, and whether the surface has a clipboard. */
  door: { link?: Answer; hasClipboard?: boolean } = {},
  /** What the server says to anything done with a request. */
  onRequest: (path: string, body: unknown) => Answer = () => ({ status: 500, body: {} }),
) {
  const clock = mock.clock(on, { now: 1_700_000_000_000 });
  const calls: Call[] = [];
  const toasts: string[] = [];
  const statuses: (string | undefined)[] = [];
  const shown = { isOpen: false };
  const copies: string[] = [];

  on('session.start', (_, e) => ({ cwd: e.cwd }));
  on('command.register', () => ({ value: { command: 'office' } }));
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text));

    return { value: undefined };
  });
  on('ui.status', (_, e) => {
    statuses.push(e.text);

    return { value: undefined };
  });
  on('ui.panes', () => ({
    value: shown.isOpen
      ? [{ id: 'office-chat', title: 'Office chat', isShown: true, isFocused: true, isPlaced: true }]
      : [],
  }));
  on('ui.open', () => {
    shown.isOpen = true;

    return { value: { isPlaced: true } };
  });
  on('ui.copy', (_, e) => {
    if (door.hasClipboard === false) return { value: { isCopied: false, reason: 'no-clipboard' as const } };
    copies.push(e.text);

    return { value: { isCopied: true } };
  });
  on('ui.scroll', () => ({}));
  on('ui.focus', () => ({}));
  on('http.fetch', async (_, e) => {
    const method = e.init?.method ?? 'GET';
    const body: unknown = typeof e.init?.body === 'string' ? JSON.parse(e.init.body) : undefined;
    let answer: Answer;
    if (method === 'GET' && e.url.endsWith('/api/me')) {
      // Where the chat is: the person's home office.
      answer = { status: 200, body: { account: ME, memberships: [], home: { id: 'o1', slug: 'red', name: 'Red' } } };
      return { value: { status: answer.status, ok: true, headers: {}, text: JSON.stringify(answer.body) } };
    }
    calls.push({ method, url: e.url, auth: e.init?.headers?.authorization, body });
    const path = e.url.replace(/^.*\/api\/offices\/red/, '');
    if (path === '/people') {
      const everyone = [ME, { id: 2, name: 'Bob' }, { id: 3, name: 'Cleo' }];
      return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(everyone) } };
    }
    if (method === 'POST' && e.url.endsWith('/api/me/signin-link')) {
      answer = door.link ?? { status: 404, body: {} };
    } else if (path.startsWith('/requests')) {
      answer = onRequest(path, body);
    } else if (method === 'POST') {
      answer = post((body as { text: string }).text);
    } else {
      const next = polls.shift();
      if (next) {
        answer = next;
      } else {
        // Nothing new: the server holds the poll, then answers empty.
        await clock.sleep(20_000);
        answer = { status: 200, body: { me: ME, messages: [] } };
      }
    }

    return {
      value: {
        status: answer.status,
        ok: answer.status >= 200 && answer.status < 300,
        headers: {},
        text: JSON.stringify(answer.body),
      },
    };
  });

  return { clock, calls, toasts, statuses, shown, copies };
}

test(
  'the history fills the pane, and the next poll waits after the newest message',
  { options: OPTIONS },
  async ($, on) => {
    const { clock, calls, toasts } = office(on, [
      { status: 200, body: { me: ME, messages: [line(10, 2, 'Bob', 'πάμε για καφέ;'), line(11, 1, 'Ada', 'σε 5')] } },
    ]);

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
    await clock.advance(200);

    expect(calls[0]).toMatchObject({
      method: 'GET',
      url: 'http://office.test/api/offices/red/chat',
      auth: 'Bearer acw_test',
    });
    expect(calls[1]?.url).toBe('http://office.test/api/offices/red/chat?after=11&wait=20');
    // What was said before this session opened is not news.
    expect(toasts).toEqual([]);

    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({ ...PANE, surface });
      expect((await ui.find({ type: 'Text', text: /καφέ/ }))?.text).toContain('Bob: πάμε για καφέ;');
      expect(await ui.find({ type: 'Input', key: 'say-0' })).toBeDefined();
      expect((await ui.find({ type: 'Text', text: /You are/ }))?.text).toBe(
        'You are Ada. Claude does not see this chat.',
      );
      await ui.unmount();
    }
  },
);

test(
  'a message from someone else is a toast and an unread count; opening the chat reads it',
  { options: OPTIONS },
  async ($, on) => {
    const { clock, toasts, statuses } = office(on, [
      { status: 200, body: { me: ME, messages: [line(10, 2, 'Bob', 'old')] } },
      {
        status: 200,
        body: { me: ME, messages: [line(12, 2, 'Bob', 'έλα ρε'), line(13, 1, 'Ada', 'mine, from another window')] },
      },
    ]);

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
    await clock.advance(200);

    expect(toasts).toEqual(['Bob: έλα ρε']);
    expect(statuses.at(-1)).toBe('Office chat: 1 new (/office)');

    const ran = await $.command.run(typed(''));
    expect(ran.text).toBeUndefined();
    expect(statuses.at(-1)).toBeUndefined();
  },
);

test('nothing is announced while the pane is open', { options: OPTIONS }, async ($, on) => {
  const { clock, toasts, statuses, shown } = office(on, [
    { status: 200, body: { me: ME, messages: [] } },
    { status: 200, body: { me: ME, messages: [line(12, 2, 'Bob', 'hi')] } },
  ]);
  shown.isOpen = true;

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(200);

  expect(toasts).toEqual([]);
  expect(statuses).toEqual([]);
});

test('Enter in the field sends one clean line and gives a fresh field', { options: OPTIONS }, async ($, on) => {
  const { clock, calls } = office(on, [{ status: 200, body: { me: ME, messages: [] } }], (text) => ({
    status: 201,
    body: line(20, 1, 'Ada', text),
  }));

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(200);

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await ui.input({ key: 'say-0', text: '  hello\n  there  ' });

  const post = calls.find((c) => c.method === 'POST');
  expect(post).toMatchObject({
    url: 'http://office.test/api/offices/red/chat',
    auth: 'Bearer acw_test',
    body: { text: 'hello there' },
  });
  expect((await ui.find({ type: 'Text', text: /hello there/ }))?.text).toContain('Ada: hello there');
  expect(await ui.find({ type: 'Input', key: 'say-0' })).toBeUndefined();
  expect(await ui.find({ type: 'Input', key: 'say-1' })).toBeDefined();
  await ui.unmount();
});

test('a message the server turns down stays in the field, with the reason', { options: OPTIONS }, async ($, on) => {
  const { clock } = office(on, [{ status: 200, body: { me: ME, messages: [] } }], () => ({
    status: 429,
    body: { error: { code: 'slow_down', message: 'Slow down' } },
  }));

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(200);

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await ui.input({ key: 'say-0', text: 'again' });

  expect(await ui.find({ type: 'Text', text: /too many messages/ })).toBeDefined();
  expect(await ui.find({ type: 'Input', key: 'say-0' })).toBeDefined();
  await ui.unmount();
});

test(
  'something done to a colleague reads as a sentence, in the pane and in the toast',
  { options: OPTIONS },
  async ($, on) => {
    const { clock, toasts } = office(on, [
      { status: 200, body: { me: ME, messages: [] } },
      {
        status: 200,
        body: { me: ME, messages: [{ ...line(30, 2, 'Γιώργος', 'threw a tomato at Ada'), action: 'tomato' }] },
      },
    ]);

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
    await clock.advance(400);

    expect(toasts).toEqual(['Γιώργος threw a tomato at Ada']);
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    expect(await ui.find({ type: 'Text', text: / threw a tomato at Ada/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /: threw a tomato/ })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /!tomato, !paper, !coffee or !cat/ })).toBeDefined();
    await ui.unmount();
  },
);

const thrown = (id: number, targetId: number, at: string) => ({
  ...line(id, 2, 'Bob', `threw a tomato at ${at}`),
  action: 'tomato',
  targetId,
});

test(
  'a throw at you pops up as a poke, whatever was said after it and with the pane open',
  { options: OPTIONS },
  async ($, on) => {
    const { clock, toasts, shown } = office(on, [
      { status: 200, body: { me: ME, messages: [] } },
      { status: 200, body: { me: ME, messages: [thrown(30, 1, 'Ada'), line(31, 3, 'Cleo', 'lol')] } },
    ]);
    shown.isOpen = true;

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
    await clock.advance(400);

    expect(toasts).toEqual(['Bob threw a tomato at you']);
  },
);

test('a throw at a colleague is counted, not popped up', { options: OPTIONS }, async ($, on) => {
  const { clock, toasts, statuses } = office(on, [
    { status: 200, body: { me: ME, messages: [] } },
    { status: 200, body: { me: ME, messages: [thrown(30, 3, 'Cleo')] } },
  ]);

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(400);

  expect(toasts).toEqual([]);
  expect(statuses.at(-1)).toBe('Office chat: 1 new (/office)');
});

test('when the server will not do it, its reason is shown and the line stays', { options: OPTIONS }, async ($, on) => {
  const { clock, calls } = office(on, [{ status: 200, body: { me: ME, messages: [] } }], () => ({
    status: 409,
    body: { error: { code: 'not_here', message: 'Nobody here is called bob.' } },
  }));

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(200);

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await ui.input({ key: 'say-0', text: '!tomato bob' });

  expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { text: '!tomato bob' } });
  expect(await ui.find({ type: 'Text', text: /Nobody here is called bob\./ })).toBeDefined();
  expect(await ui.find({ type: 'Input', key: 'say-0' })).toBeDefined();
  await ui.unmount();
});

test('/office <message> sends it and hands Claude no text', { options: OPTIONS }, async ($, on) => {
  const { clock, calls, toasts } = office(on, [{ status: 200, body: { me: ME, messages: [] } }], (text) => ({
    status: 201,
    body: line(21, 1, 'Ada', text),
  }));

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(200);

  const ran = await $.command.run(typed(' ποιος έσπασε το build; '));

  expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ text: 'ποιος έσπασε το build;' });
  expect(ran.text).toBeUndefined();
  expect(ran.context).toBeUndefined();
  expect(toasts).toEqual(['Sent to the office.']);
});

test('a refused token is said in the pane, and the mod stops hammering', { options: OPTIONS }, async ($, on) => {
  const { clock, calls } = office(on, [
    { status: 401, body: { error: { code: 'signed_out', message: 'Sign in first' } } },
  ]);

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(30_000);

  expect(calls).toHaveLength(1);
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  expect(await ui.find({ type: 'Text', text: /refused your token/ })).toBeDefined();
  await ui.unmount();
});

test('a chat that is switched off on the server is said so, and left alone', { options: OPTIONS }, async ($, on) => {
  const off = {
    status: 404,
    body: { error: { code: 'chat_off', message: 'The chat is switched off in this office' } },
  };
  const { clock, calls, toasts } = office(on, [off, off, off], () => off);

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(5 * 60_000);
  // One look, then nothing for a long while: no loop against a server that said no.
  expect(calls).toHaveLength(1);

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  expect(await ui.find({ type: 'Text', text: 'Chat is switched off in this office.' })).toBeDefined();
  expect(await ui.find({ type: 'Input' })).toBeUndefined();
  await ui.unmount();

  expect(await $.command.run(typed('anyone there?'))).toEqual({});
  expect(toasts).toEqual(['Not sent: chat is switched off in this office.']);

  // It looks again now and then, in case the owner switches it back on.
  await clock.advance(6 * 60_000);
  expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2);
});

test('a server that is down is retried, slower each time', { options: OPTIONS }, async ($, on) => {
  const { clock, calls } = office(on, [
    { status: 502, body: {} },
    { status: 502, body: {} },
    { status: 200, body: { me: ME, messages: [line(30, 2, 'Bob', 'back')] } },
  ]);

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(100);
  expect(calls).toHaveLength(1);

  const down = await $.ui.mount({ ...PANE, surface: 'terminal' });
  expect(await down.find({ type: 'Text', text: /not answering/ })).toBeDefined();
  await down.unmount();

  await clock.advance(4000);
  expect(calls).toHaveLength(2);
  await clock.advance(7900);
  expect(calls).toHaveLength(2);
  await clock.advance(100);
  // The third poll is answered, and the one after it is already being held.
  expect(calls).toHaveLength(4);
  expect(calls[3]?.url).toBe('http://office.test/api/offices/red/chat?after=30&wait=20');

  const up = await $.ui.mount({ ...PANE, surface: 'terminal' });
  expect((await up.find({ type: 'Text', text: /back/ }))?.text).toContain('Bob: back');
  await up.unmount();
});

test('with nothing set, nothing is fetched and the person is told how to set it up', async ($, on) => {
  const { clock, calls, toasts } = office(on, []);
  mock.env(on, {});

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(60_000);

  expect(calls).toEqual([]);
  expect(toasts).toEqual(['Not set up: give the plugin its server URL and your token in /plugin.']);
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  expect(await ui.find({ type: 'Text', text: /Not set up/ })).toBeDefined();
  expect(await ui.find({ type: 'Input' })).toBeUndefined();
  await ui.unmount();
});

test('the environment stands in for unset options', async ($, on) => {
  const { clock, calls, toasts } = office(on, [{ status: 200, body: { me: ME, messages: [] } }]);
  mock.env(on, { AGENTS_COWORKERS_URL: 'http://localhost:3000/', AGENTS_COWORKERS_TOKEN: 'acw_env' });

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(100);

  expect(calls[0]).toMatchObject({ url: 'http://localhost:3000/api/offices/red/chat', auth: 'Bearer acw_env' });
  expect(toasts).toEqual([]);
});

test('the options win over the environment', { options: OPTIONS }, async ($, on) => {
  const { clock, calls } = office(on, [{ status: 200, body: { me: ME, messages: [] } }]);
  mock.env(on, { AGENTS_COWORKERS_URL: 'http://localhost:3000', AGENTS_COWORKERS_TOKEN: 'acw_env' });

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(100);

  expect(calls[0]).toMatchObject({ url: 'http://office.test/api/offices/red/chat', auth: 'Bearer acw_test' });
});

test('a headless run does not poll', { options: OPTIONS }, async ($, on) => {
  const { clock, calls } = office(on, []);

  await $.session.start({ cwd: '/', surface: null, isInteractive: false });
  await clock.advance(60_000);

  expect(calls).toEqual([]);
});

test(
  '/office open puts a personal link on the clipboard and in the pane, and tells Claude nothing',
  { options: OPTIONS },
  async ($, on) => {
    const { clock, calls, toasts, copies } = office(on, [{ status: 200, body: { me: ME, messages: [] } }], undefined, {
      link: { status: 200, body: { url: 'http://office.test/signin/abc12345', expiresIn: 120 } },
    });

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
    await clock.advance(100);
    const answer = await $.command.run(typed(' Open '));

    expect(answer).toEqual({});
    const asked = calls.find((c) => c.url.endsWith('/api/me/signin-link'));
    expect(asked).toMatchObject({
      method: 'POST',
      url: 'http://office.test/api/me/signin-link',
      auth: 'Bearer acw_test',
    });
    // Nothing was sent to the chat, and the token is not in what was copied.
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(copies).toEqual(['http://office.test/signin/abc12345']);
    expect(toasts).toEqual(['Your office link is on the clipboard. Paste it in a browser within 2 minutes.']);

    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    expect(await ui.find({ type: 'Link' })).toMatchObject({ props: { href: 'http://office.test/signin/abc12345' } });
    await ui.unmount();

    // The link stops working: it leaves the pane.
    await clock.advance(120_000);
    const later = await $.ui.mount({ ...PANE, surface: 'terminal' });
    expect(await later.find({ type: 'Link' })).toBeUndefined();
    await later.unmount();
  },
);

test(
  'without a clipboard the pane opens to show the link; a refusal is said plainly',
  { options: OPTIONS },
  async ($, on) => {
    const first = office(on, [{ status: 200, body: { me: ME, messages: [] } }], undefined, {
      link: { status: 200, body: { url: 'http://office.test/signin/abc12345', expiresIn: 120 } },
      hasClipboard: false,
    });
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
    await first.clock.advance(100);
    await $.command.run(typed('open'));
    expect(first.shown.isOpen).toBe(true);
    expect(first.toasts).toEqual(['Your office link is in the chat pane. Open it within 2 minutes.']);
  },
);

test('an old server, or one that refuses, gets no link', { options: OPTIONS }, async ($, on) => {
  const { clock, toasts, copies } = office(on, [{ status: 200, body: { me: ME, messages: [] } }], undefined, {
    link: { status: 401, body: { error: { code: 'signed_out', message: 'Sign in first' } } },
  });
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(100);
  await $.command.run(typed('open'));
  expect(copies).toEqual([]);
  expect(toasts).toEqual(['No link: the server refused your token.']);
});

test('when the session ends the chat stops asking the server', { options: OPTIONS }, async ($, on) => {
  const { clock, calls } = office(on, [{ status: 200, body: { me: ME, messages: [] } }]);
  on('session.end', (_, e) => ({ sessionId: e.sessionId }));

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(200);
  await $.session.end({ reason: 'other', sessionId: 's1', resume: { id: 's1' } });
  const asked = calls.length;
  await clock.advance(10 * 60_000);
  expect(calls.length).toBe(asked);
});

test('with no options or variables, the settings file connect wrote is read', async ($, on) => {
  const { clock, calls, toasts } = office(on, [{ status: 200, body: { me: ME, messages: [] } }]);
  mock.env(on, { HOME: '/home/ada' });
  const read: string[] = [];
  on('fs.read', (_, e) => {
    read.push(e.path);
    if (e.path !== '/home/ada/.config/agents-coworkers/config.json') throw new Error('ENOENT');

    return { value: JSON.stringify({ url: 'http://file.test/', token: 'acw_file', shareTool: true }) };
  });

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(100);

  expect(read).toEqual(['/home/ada/.config/agents-coworkers/config.json']);
  expect(calls[0]).toMatchObject({ url: 'http://file.test/api/offices/red/chat', auth: 'Bearer acw_file' });
  expect(toasts).toEqual([]);
});

const HELP = {
  id: 4,
  kind: 'help',
  state: 'open',
  from: { id: 2, name: 'Bob' },
  to: ME,
  takenBy: null,
  text: 'the build fails',
  choices: null,
  startsAt: null,
  closedBy: null,
  thanked: false,
  replies: [],
};

test('a request is answered with buttons, and no command is shown', { options: OPTIONS }, async ($, on) => {
  const notice = {
    ...line(12, 0, 'Office', 'Bob asks Ada for a hand: the build fails (!take bob)'),
    request: { id: 4, kind: 'help', hint: '(!take bob)' },
  };
  const { clock, calls } = office(
    on,
    [{ status: 200, body: { me: ME, messages: [notice], requests: [HELP] } }],
    undefined,
    {},
    (_, body) => ({
      status: 200,
      body: (body as { op: string }).op === 'done' ? { ...HELP, state: 'solved', takenBy: ME, closedBy: ME } : HELP,
    }),
  );
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(200);

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    expect(await ui.find({ type: 'Text', text: /Bob asks you for a hand/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /!take|!help/ })).toBeUndefined();

    await ui.press({ key: 'r4-later' });
    await ui.press({ key: 'r4-in-30' });
    expect(calls.at(-1)).toMatchObject({
      method: 'POST',
      url: 'http://office.test/api/offices/red/requests/4',
      body: { op: 'take', inMinutes: 30 },
    });

    await ui.press({ key: 'r4-re' });
    await ui.input({ key: 're-4', text: ' clear the cache ' });
    expect(calls.at(-1)?.body).toEqual({ op: 'reply', text: 'clear the cache' });
    expect(await ui.find({ type: 'Input', key: 're-4' })).toBeUndefined();
    await ui.unmount();
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await ui.press({ key: 'r4-done' });
  expect(calls.at(-1)?.body).toEqual({ op: 'done' });
  expect(await ui.find({ type: 'Button', key: 'r4-done' })).toBeUndefined();
  await ui.unmount();
});

test('asking picks a kind and a colleague; a refusal keeps the form', { options: OPTIONS }, async ($, on) => {
  let refuse = true;
  const { clock, calls } = office(on, [{ status: 200, body: { me: ME, messages: [] } }], undefined, {}, () =>
    refuse
      ? { status: 409, body: { error: { code: 'refused', message: 'Cleo has 3 requests waiting already.' } } }
      : { status: 201, body: { ...HELP, kind: 'review', from: ME, to: { id: 3, name: 'Cleo' } } },
  );
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true });
  await clock.advance(200);

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await ui.press({ key: 'ask' });
  // Nobody asks themselves.
  expect(await ui.find({ type: 'Button', key: 'to-1' })).toBeUndefined();
  await ui.press({ key: 'kind-review' });
  await ui.press({ key: 'to-3' });
  await ui.input({ key: 'ask-text', text: 'the login change' });
  expect(calls.at(-1)).toMatchObject({
    url: 'http://office.test/api/offices/red/requests',
    body: { kind: 'review', text: 'the login change', to: 3 },
  });
  expect(await ui.find({ type: 'Text', text: /3 requests waiting/ })).toBeDefined();

  refuse = false;
  await ui.input({ key: 'ask-text', text: 'the login change' });
  expect(await ui.find({ type: 'Input', key: 'ask-text' })).toBeUndefined();
  expect(await ui.find({ type: 'Text', text: /You asked Cleo for a review/ })).toBeDefined();
  await ui.unmount();
});
