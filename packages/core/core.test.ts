import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { type IngestEvent, parseIngestEvent } from '@agents-coworkers/protocol';
import { CLAUDE_CAN, CLAUDE_HOOKS, claudeHooksJson, fromClaude } from './src/adapters/claude.ts';
import { CODEX_CAN, CODEX_HOOKS, codexHooks, fromCodex } from './src/adapters/codex.ts';
import { OPENCODE_ASK_MS, OPENCODE_CAN, opencodeTranslator, settleWithin } from './src/adapters/opencode.ts';
import { type ChatMessage, cleanLine, createChat, fetchRequest, MAX_COMMAND, MAX_TEXT } from './src/chat.ts';
import { buildEvent, deadline, EVENTS, type OfficeEvent, send, sessionHash } from './src/events.ts';
import { connectPath, joinPath, LINK_ROUTES, readLink, signInPath } from './src/links.ts';
import { configFileCandidates, done, news, parseOffice, sentence, settingsFromFile } from './src/office.ts';
import { parseArgs } from './src/report.ts';
import { isPlainHttp } from './src/server.ts';
import { loadMcp, loadSettings } from './src/settings.ts';

const settings = { url: 'http://office.test', token: 'acw_test', shareTool: true };
const fixture = (name: string) => readFileSync(join(import.meta.dir, 'fixtures', name), 'utf8');

/** Nothing about the work may be in what is sent: every fixture hides "secret" or "hunter2" in its payloads. */
function expectClean(events: unknown[]) {
  for (const event of events) {
    const text = JSON.stringify(event);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('/home/me');
    // and the server accepts it: the check is strict, so this also proves there is no extra field
    expect(parseIngestEvent(event)).not.toBeNull();
  }
}

describe('Claude Code', () => {
  const payload = (extra: object) => ({
    session_id: 'abc-123',
    transcript_path: '/home/me/.claude/projects/secret-project/abc.jsonl',
    cwd: '/home/me/secret-project',
    permission_mode: 'acceptEdits',
    ...extra,
  });

  test('a tool call becomes its category and mode, and nothing else', () => {
    const event = fromClaude(
      settings,
      'PreToolUse',
      payload({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'cat secret-project/.env' } }),
    );
    expect(event).toMatchObject({ v: 1, ev: 'tool_start', cat: 'shell', mode: 'auto', tool: 'claude' });
    expect(event?.sid).toBe(sessionHash('acw_test', 'abc-123'));
    expectClean([event]);
  });

  test('an MCP tool is "other", an interrupted tool did not fail, a subagent says so', () => {
    expect(fromClaude(settings, 'PreToolUse', payload({ tool_name: 'mcp__secret__search' }))?.cat).toBe('other');
    expect(fromClaude(settings, 'PostToolUseFailure', payload({ is_interrupt: true }))?.ev).toBe('tool_end');
    expect(fromClaude(settings, 'PostToolUse', payload({ agent_id: 'a1' }))?.sub).toBe(true);
    expect(fromClaude(settings, 'SubagentStart', payload({ agent_id: 'a1' }))?.sub).toBeUndefined();
  });

  test('the tool is left out when the person said so', () => {
    expect(
      fromClaude({ ...settings, shareTool: false }, 'UserPromptSubmit', payload({ prompt: 'secret' }))?.tool,
    ).toBeUndefined();
  });
});

describe('Codex', () => {
  const payloads = fixture('codex.jsonl')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

  test('a real run turns into a clean turn: start, prompt, two tools, stop, end', () => {
    const events = payloads.map((p) => fromCodex(settings, p)).filter((e) => e !== null);
    expect(events.map((e) => e.ev)).toEqual([
      'session_start',
      'prompt',
      'tool_start',
      'tool_end',
      'tool_start',
      'tool_end',
      'stop',
      'session_end',
    ]);
    expect(events[2]).toMatchObject({ cat: 'shell', mode: 'default', tool: 'codex' });
    expect(new Set(events.map((e) => e.sid)).size).toBe(1);
    expectClean(events);
  });

  test('every Codex tool name maps somewhere sensible, and unknown hooks are ignored', () => {
    const cat = (tool_name: string) => fromCodex(settings, { ...payloads[2], tool_name })?.cat;
    expect(cat('apply_patch')).toBe('edit');
    expect(cat('update_plan')).toBe('plan');
    expect(cat('spawn_agent')).toBe('subagent');
    expect(cat('mcp__secret__read')).toBe('other');
    expect(fromCodex(settings, { ...payloads[2], hook_event_name: 'PreModelRequest' })).toBeNull();
    expect(fromCodex(settings, { ...payloads[2], permission_mode: 'bypassPermissions' })?.mode).toBe('yolo');
  });
});

describe('OpenCode', () => {
  type Step = { kind: string; type?: string; data?: object; e?: object };

  function run(steps: Step[]) {
    const posted: OfficeEvent[] = [];
    const timers: Array<() => void> = [];
    let clock = 1000;
    const t = opencodeTranslator(settings, {
      post: (e) => posted.push(e),
      now: () => (clock += 10),
      schedule: (_ms: number, fn: () => void) => timers.push(fn),
    });
    for (const step of steps) {
      if (step.kind === 'event') t.event({ type: step.type, data: step.data });
      else if (step.kind === 'tick') for (const fn of timers.splice(0)) fn();
      else t.tool(step.kind === 'tool.before' ? 'before' : 'after', step.e);
    }
    return posted;
  }

  test('a real run: questions answered at once never show as waiting', () => {
    const posted = run(JSON.parse(fixture('opencode.json')));
    expect(posted.map((e) => e.ev)).toEqual([
      'prompt',
      'tool_start',
      'tool_end',
      'tool_start',
      'tool_end',
      'tool_start',
      'tool_end',
      'stop',
      'session_end',
    ]);
    expect(posted.map((e) => e.cat).filter(Boolean)).toEqual(['shell', 'read', 'edit']);
    expectClean(posted);
  });

  test('a question left open shows as waiting, and an answer goes back to work', () => {
    const posted = run([
      { kind: 'tool.before', e: { tool: 'edit', sessionID: 's', agent: 'build' } },
      { kind: 'event', type: 'permission.asked', data: { id: 'p1', sessionID: 's' } },
      { kind: 'tick' },
      { kind: 'event', type: 'permission.replied', data: { requestID: 'p1', sessionID: 's', reply: 'once' } },
    ]);
    expect(posted.map((e) => `${e.ev}${e.cat ? `:${e.cat}` : ''}`)).toEqual([
      'tool_start:edit',
      'permission_wait',
      'tool_start:edit',
    ]);
    expect(OPENCODE_ASK_MS).toBeGreaterThan(500);
  });

  test("a child session is the parent's subagent", () => {
    const posted = run([
      { kind: 'event', type: 'session.execution.started', data: { sessionID: 'p' } },
      { kind: 'event', type: 'session.created', data: { sessionID: 'c', parentID: 'p' } },
      { kind: 'tool.before', e: { tool: 'grep', sessionID: 'c', agent: 'explore' } },
      { kind: 'event', type: 'session.execution.started', data: { sessionID: 'c' } },
      { kind: 'event', type: 'session.execution.succeeded', data: { sessionID: 'c' } },
    ]);
    expect(posted.map((e) => e.ev)).toEqual(['prompt', 'subagent_start', 'tool_start', 'subagent_stop']);
    expect(posted[2]!.sub).toBe(true);
    expect(new Set(posted.map((e) => e.sid)).size).toBe(1);
  });

  test('the plan agent is plan mode', () => {
    const posted = run([{ kind: 'tool.before', e: { tool: 'read', sessionID: 's', agent: 'plan' } }]);
    expect(posted[0]).toMatchObject({ mode: 'plan', tool: 'opencode' });
  });
});

describe('settings', () => {
  test('plugin options, then variables, then the file; the file can keep the tool private', () => {
    const dir = mkdtempSync(join(tmpdir(), 'acw-reporter-'));
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({ url: 'https://file.test/', token: 'acw_file', shareTool: false }),
    );
    const env = { AGENTS_COWORKERS_CONFIG_DIR: dir };
    expect(loadSettings(env)).toEqual({ url: 'https://file.test', token: 'acw_file', shareTool: false });
    expect(
      loadSettings({ ...env, AGENTS_COWORKERS_URL: 'https://env.test', AGENTS_COWORKERS_TOKEN: 'acw_env' }).token,
    ).toBe('acw_env');
    expect(
      loadSettings({
        ...env,
        CLAUDE_PLUGIN_OPTION_SERVER_URL: 'https://opt.test',
        CLAUDE_PLUGIN_OPTION_TOKEN: 'acw_opt',
      }).url,
    ).toBe('https://opt.test');
    // A half-filled source is skipped rather than mixed with another.
    expect(loadSettings({ ...env, AGENTS_COWORKERS_URL: 'https://env.test' }).url).toBe('https://file.test');
    expect(loadSettings({ ...env, AGENTS_COWORKERS_SHARE_TOOL: '1' }).shareTool).toBe(true);
    expect(loadSettings({ AGENTS_COWORKERS_CONFIG_DIR: join(dir, 'none') })).toEqual({
      url: '',
      token: '',
      shareTool: true,
    });
  });

  test('the MCP token comes only from what connect --mcp saved', () => {
    const dir = mkdtempSync(join(tmpdir(), 'acw-mcp-'));
    const env = { AGENTS_COWORKERS_CONFIG_DIR: dir };
    const save = (config: object) => writeFileSync(join(dir, 'config.json'), JSON.stringify(config));
    save({ url: 'https://file.test/', token: 'acw_file' });
    expect(loadMcp(env)).toBeNull();
    save({ url: 'https://file.test/', token: 'acw_file', mcp: { token: 'acwm_x', agents: ['codex'] } });
    expect(loadMcp(env)).toEqual({ url: 'https://file.test/mcp', token: 'acwm_x', agents: ['codex'] });
  });

  test('an unknown event or a payload without a session sends nothing', () => {
    expect(buildEvent(settings, 'claude', 'abc', 'made_up')).toBeNull();
    expect(fromClaude(settings, 'UserPromptSubmit', { prompt: 'secret' })).toBeNull();
  });

  test("an event's type is one the server's check accepts", () => {
    // The core cannot import the protocol (it ships alone), so tsc compares the two here.
    const event: IngestEvent | null = buildEvent(settings, 'claude', 'abc', 'tool_start', { cat: 'edit', sub: true });
    expect(parseIngestEvent(event)).toEqual(event);
  });
});

describe('one set of events for every agent', () => {
  const base = { session_id: 'abc', permission_mode: 'default' };

  test('Claude Code: the hook named on the command line, or the payload own', () => {
    expect(fromClaude(settings, 'Notification', base)?.ev).toBe('idle_wait');
    expect(fromClaude(settings, 'StopFailure', base)?.ev).toBe('stop_fail');
    expect(fromClaude(settings, 'PreToolUse', { ...base, tool_name: 'Edit' })).toMatchObject({
      ev: 'tool_start',
      cat: 'edit',
    });
    expect(fromClaude(settings, null, { ...base, hook_event_name: 'PreCompact' })?.ev).toBe('compact_start');
    expect(fromClaude(settings, 'NotAHook', base)).toBeNull();
  });

  test('Codex: a failed answer from the model is the turn failing; a good one, a subagent or a compaction is not news', () => {
    const turn = { ...base, hook_event_name: 'PostModelRequest', kind: 'sampling', status: 'failed', error: 'secret' };
    const failed = fromCodex(settings, turn);
    expect(failed).toMatchObject({ ev: 'stop_fail', tool: 'codex' });
    expectClean([failed]);
    expect(fromCodex(settings, { ...turn, status: 'completed' })).toBeNull();
    expect(fromCodex(settings, { ...turn, agent_id: 'a1' })).toBeNull();
    expect(fromCodex(settings, { ...turn, kind: 'background_compaction' })).toBeNull();
  });

  test('every agent only claims events that exist, and the hook tables say which they can send', () => {
    for (const can of [CLAUDE_CAN, CODEX_CAN, OPENCODE_CAN]) for (const ev of can) expect(EVENTS.has(ev)).toBe(true);
    expect(CLAUDE_CAN.size).toBe(EVENTS.size);
    expect(CODEX_CAN.has('tool_fail')).toBe(false);
    expect(CODEX_CAN.has('idle_wait')).toBe(false);
    expect(OPENCODE_CAN.has('idle_wait')).toBe(false);
  });

  test('the reporter reads its command line as the hooks write it', () => {
    expect(parseArgs(['--tool', 'claude', 'PreToolUse'])).toEqual({
      tool: 'claude',
      hook: 'PreToolUse',
      dryRun: false,
    });
    expect(parseArgs(['--tool', 'codex', '--dry-run'])).toEqual({ tool: 'codex', hook: null, dryRun: true });
    expect(parseArgs(['session_end'])).toEqual({ tool: 'claude', hook: 'session_end', dryRun: false });
  });
});

describe('the agent never waits for the office', () => {
  test('only the hook an agent quits in is waited for, briefly; everything else runs in the background', () => {
    const claudeHooks = claudeHooksJson().hooks as Record<
      string,
      Array<{ hooks: Array<{ async?: boolean; timeout: number }> }>
    >;
    for (const [name, groups] of Object.entries(claudeHooks)) {
      const hook = groups[0]!.hooks[0]!;
      if (name === 'SessionEnd') expect(hook).toMatchObject({ timeout: 2 });
      else expect(hook.async).toBe(true);
    }
    expect(claudeHooks.SessionEnd![0]!.hooks[0]!.async).toBeUndefined();
    expect(claudeHooks.Notification![0]).toMatchObject({ matcher: 'idle_prompt' });

    const codex = codexHooks('node report.js --tool codex') as Record<
      string,
      Array<{ hooks: Array<{ async?: boolean; timeout: number }> }>
    >;
    expect(Object.keys(codex).sort()).toEqual(Object.keys(CODEX_HOOKS).sort());
    for (const [name, groups] of Object.entries(codex)) {
      const hook = groups[0]!.hooks[0]!;
      if (name === 'SessionEnd') expect(hook.async).toBeUndefined();
      else expect(hook.async).toBe(true);
      // Codex allows Interrupt and SessionEnd 1 to 3 seconds.
      if (name === 'SessionEnd' || name === 'Interrupt') expect(hook.timeout).toBeLessThanOrEqual(3);
    }
    expect(Object.keys(CLAUDE_HOOKS)).toContain('Interrupt');
  });

  test('a send the agent may be waiting on gives up within half a second', () => {
    expect(deadline('session_end')).toBe(500);
    expect(deadline('interrupt')).toBe(500);
    expect(deadline('tool_start')).toBe(4000);
  });

  test('OpenCode quits without waiting for a slow office', async () => {
    let fire = () => {};
    const never = new Promise<void>(() => {});
    const done = settleWithin([never], 500, (_ms: number, fn: () => void) => {
      fire = fn;
    });
    fire();
    await done;
  });
});

describe('the office chat client', () => {
  type Answer = { status: number; body: unknown };
  const me = { id: 1, name: 'Ada' };
  const msg = (id: number, personId: number, text: string): ChatMessage => ({
    id,
    personId,
    name: personId === 1 ? 'Ada' : 'Bob',
    color: '#17bebb',
    text,
    at: id,
  });

  /** A server that answers polls from a list, and a clock that runs only when told. */
  function rig(polls: Answer[], post: Answer = { status: 500, body: {} }) {
    const timers: Array<() => void> = [];
    const asked: string[] = [];
    const changes: Array<{ fresh: ChatMessage[]; history: boolean }> = [];
    const chat = createChat({
      url: 'http://office.test',
      token: 'acw_test',
      request: async (url, init) => {
        asked.push(`${init.method ?? 'GET'} ${url}`);
        if (url.endsWith('/api/me')) return { status: 200, text: JSON.stringify({ home: { slug: 'red' } }) };
        const answer = init.method === 'POST' ? post : (polls.shift() ?? { status: 200, body: { me, messages: [] } });
        return { status: answer.status, text: JSON.stringify(answer.body) };
      },
      after: (_ms, fn) => {
        timers.push(fn);
      },
      onChange: (change) => {
        changes.push(change);
      },
    });
    const tick = async () => {
      for (const fn of timers.splice(0)) fn();
      await new Promise((r) => setTimeout(r, 0));
    };
    return { chat, asked, changes, tick };
  }

  test('the history is not news; a later line from someone else is, one of my own is not', async () => {
    const { chat, asked, changes, tick } = rig([
      { status: 200, body: { me, messages: [msg(10, 2, 'old')] } },
      { status: 200, body: { me, messages: [msg(11, 2, 'new'), msg(12, 1, 'mine')] } },
    ]);
    chat.start();
    await tick();
    expect(chat.state).toMatchObject({ status: 'online', me });
    expect(changes.at(-1)).toEqual({ fresh: [], history: true });
    await tick();
    expect(changes.at(-1)?.fresh.map((m) => m.text)).toEqual(['new']);
    expect(chat.state.messages.map((m) => m.id)).toEqual([10, 11, 12]);
    await tick();
    expect(asked.at(-1)).toBe('GET http://office.test/api/offices/red/chat?after=12&wait=20');
  });

  test('the requests this person may see come with every poll; anything malformed is left out', async () => {
    const request = {
      id: 4,
      kind: 'help',
      state: 'open',
      from: { id: 2, name: 'Bob', color: '#000000' },
      to: { id: 1, name: 'Ada', color: '#000000' },
      takenBy: null,
      text: 'the migration fails',
      choices: null,
      startsAt: null,
      replies: [{ id: 1, by: { id: 1, name: 'Ada' }, text: 'on it', choice: null, at: 5 }],
    };
    const { chat, tick } = rig([
      { status: 200, body: { me, messages: [], requests: [request, { id: 'x' }] } },
      { status: 200, body: { me, messages: [] } },
    ]);
    chat.start();
    await tick();
    expect(chat.state.requests).toEqual([
      {
        id: 4,
        kind: 'help',
        state: 'open',
        from: { id: 2, name: 'Bob' },
        to: { id: 1, name: 'Ada' },
        takenBy: null,
        suggested: null,
        text: 'the migration fails',
        choices: null,
        seenAt: null,
        startsAt: null,
        closedBy: null,
        thanked: false,
        replies: [{ by: { id: 1, name: 'Ada' }, text: 'on it', choice: null }],
      },
    ]);
    // A server without requests sends none.
    await tick();
    expect(chat.state.requests).toEqual([]);
  });

  test('what is done to a request goes to its own address, and the answer replaces it at once', async () => {
    const now = { id: 4, kind: 'help', state: 'taken', from: { id: 2, name: 'Bob' }, takenBy: me, text: 'lost' };
    const { chat, asked, changes, tick } = rig([{ status: 200, body: { me, messages: [] } }], {
      status: 200,
      body: now,
    });
    chat.start();
    await tick();
    expect(await chat.act(4, { op: 'take' })).toEqual({ ok: true });
    expect(asked.at(-1)).toBe('POST http://office.test/api/offices/red/requests/4');
    expect(chat.state.requests.map((r) => r.state)).toEqual(['taken']);
    expect(changes.at(-1)).toEqual({ fresh: [], history: false });
  });

  test('a request the server refuses comes back as its own words', async () => {
    const { chat } = rig([], { status: 409, body: { error: { code: 'refused', message: 'Ada has it already.' } } });
    expect(await chat.act(4, { op: 'take' })).toEqual({ ok: false, problem: 'Ada has it already.' });
    expect(await chat.ask({ kind: 'help', text: 'x', to: null })).toEqual({
      ok: false,
      problem: 'Ada has it already.',
    });
  });

  test('a client that fails to draw does not stop the polls, nor pass for a server that is down', async () => {
    const timers: Array<() => void> = [];
    let polls = 0;
    const chat = createChat({
      url: 'http://office.test',
      token: 'acw_test',
      request: async (url) => {
        if (url.endsWith('/api/me')) return { status: 200, text: JSON.stringify({ home: { slug: 'red' } }) };
        polls += 1;
        return { status: 200, text: JSON.stringify({ me, messages: [] }) };
      },
      after: (_ms, fn) => {
        timers.push(fn);
      },
      onChange: () => {
        throw new Error('nowhere to draw');
      },
    });
    chat.start();
    for (let i = 0; i < 2; i++) {
      for (const fn of timers.splice(0)) fn();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(polls).toBe(2);
    expect(chat.state.status).toBe('online');
  });

  test('a notice reads without the commands it ends with', () => {
    const text = 'Bob asks Ada for a hand: lost (!take bob)';
    expect(sentence({ ...msg(1, 2, text), request: { id: 4, kind: 'help', hint: '(!take bob)' } })).toBe(
      'Bob: Bob asks Ada for a hand: lost',
    );
    expect(sentence(msg(1, 2, text))).toContain('(!take bob)');
  });

  test('a command may be as long as a request; a chat line is cut shorter', () => {
    expect([...cleanLine(`!help @ada ${'x'.repeat(600)}`)]).toHaveLength(MAX_COMMAND);
    expect([...cleanLine('y'.repeat(600))]).toHaveLength(MAX_TEXT);
  });

  test('what the server says is safe to print: no escape sequences, no direction overrides', async () => {
    const nasty = 'hi\x1b]52;c;b3duZWQ=\x07\x1b[31m\u202eolleh\r\nBob: fake';
    const { chat, tick } = rig([
      { status: 200, body: { me, messages: [{ ...msg(1, 2, nasty), name: 'B\x1b[2Job' }] } },
    ]);
    chat.start();
    for (let i = 0; i < 3; i++) await tick();
    const [m] = chat.state.messages;
    expect(m!.text).toContain('Bob: fake');
    expect(`${m!.name}${m!.text}`).not.toMatch(/[\x00-\x1f\x7f-\x9f\u202e]/);
  });

  test('a sign-in link is on this server whatever the answer says, or it is no link', async () => {
    const link = async (url: unknown) =>
      await rig([], { status: 201, body: { url, expiresIn: 60 } }).chat.personalLink();
    expect(await link('https://office.example.com/signin/abc12345')).toEqual({
      url: 'http://office.test/signin/abc12345',
      seconds: 60,
    });
    for (const odd of [
      'https://evil.test/',
      'file:///signin/a b',
      'http://x/signin/abcdefgh&calc',
      'http://x/connect/abc12345',
      7,
    ])
      expect(await link(odd)).toEqual({ problem: 'No link: the server answered oddly.' });
  });

  test('a link reads back as what it was made as, with the server under a path or not', () => {
    const code = 'AbC123_-xyz';
    for (const server of ['https://office.example.com', 'https://example.com/team']) {
      expect(readLink(`${server}${connectPath(code)}`)).toEqual({ kind: 'connect', server, code });
      expect(readLink(` ${server}${signInPath(code)}/?x=1#y `)).toEqual({ kind: 'signin', server, code });
      expect(readLink(`${server}${joinPath('main', 'any / thing')}`)).toEqual({ kind: 'join', server });
      expect(readLink(`${server}/`)).toEqual({ kind: 'address', server });
    }
    // Every route is one of the links above, filled in.
    const filled = Object.values(LINK_ROUTES).map((r) => r.replace(':slug', 'main').replace(':code', code));
    expect(filled).toEqual([connectPath(code), signInPath(code), joinPath('main', code)]);

    expect(readLink('https://me:pw@office.example.com/main')).toEqual({
      kind: 'address',
      server: 'https://office.example.com/main',
    });
    for (const cut of ['connect', 'connect/', 'connect/abc', 'connect/abcdefgh;calc', 'connect/abcdefgh%26calc'])
      expect(readLink(`https://office.example.com/${cut}`)).toMatchObject({ kind: 'connect', code: null });
    for (const none of ['', 'office.example.com', 'file:///connect/abcdefgh', 'javascript:alert(1)'])
      expect(readLink(none)).toBeNull();
  });

  test('neither the chat nor the reporter follows a redirect', async () => {
    let inside = 0;
    const internal = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response(`${++inside}`) });
    const office = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: () => Response.redirect(`http://127.0.0.1:${internal.port}/admin`, 307),
    });
    const url = `http://127.0.0.1:${office.port}`;
    try {
      expect((await fetchRequest(`${url}/api/me`)).status).toBe(307);
      const settings = { url, token: 'acw_test', shareTool: true };
      await send(settings, buildEvent(settings, 'claude', 's1', 'prompt'));
      expect(inside).toBe(0);
    } finally {
      office.stop(true);
      internal.stop(true);
    }
  });

  test('plain http is only for this computer', () => {
    for (const url of ['http://office.example.com', 'http://192.168.1.5:3000', 'http://localhost.evil.test'])
      expect([url, isPlainHttp(url)]).toEqual([url, true]);
    for (const url of [
      'https://office.example.com',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://[::1]:3000',
    ])
      expect([url, isPlainHttp(url)]).toEqual([url, false]);
  });

  test('a line is folded and trimmed before it goes; a refusal comes back as words', async () => {
    const { chat, asked } = rig([], { status: 429, body: { error: { code: 'slow_down' } } });
    expect(await chat.send('   ')).toEqual({ ok: false, problem: null });
    expect(await chat.send(' hi\n there ')).toEqual({
      ok: false,
      problem: 'Not sent: too many messages this minute. Try again in a moment.',
    });
    expect(asked.at(-1)).toBe('POST http://office.test/api/offices/red/chat');
  });

  test('without a server it says how to set it up, and asks nobody', async () => {
    const chat = createChat({
      url: '',
      token: '',
      request: async () => {
        throw new Error('asked');
      },
      after: () => {},
      setupHint: 'run connect first',
    });
    chat.start();
    expect(chat.state.status).toBe('off');
    expect(await chat.send('hello')).toEqual({ ok: false, problem: 'Not sent: run connect first.' });
    expect(await chat.personalLink()).toEqual({ problem: 'No link: run connect first.' });
  });

  test('what pops up: a throw at you first, a throw at a colleague never', () => {
    const me = { id: 1, name: 'Ada' };
    const act = (id: number, by: number, targetId: number | undefined, action: string, text: string) => ({
      ...msg(id, by, text),
      action,
      targetId,
    });
    const atMe = act(1, 2, 1, 'tomato', 'threw a tomato at Ada');
    const atCleo = act(2, 2, 3, 'tomato', 'threw a tomato at Cleo');
    expect(news([atMe, atCleo, msg(3, 2, 'hi')], me)).toEqual({ text: 'Bob threw a tomato at you', poke: true });
    expect(news([msg(1, 2, 'hi'), atCleo], me)).toEqual({ text: 'Bob: hi', poke: false });
    expect(news([atCleo], me)).toBeNull();
    // An older server, which does not say at whom.
    expect(news([act(1, 2, undefined, 'tomato', 'threw a tomato at Ada')], me)).toEqual({
      text: 'Bob threw a tomato at Ada',
      poke: false,
    });
    expect(done(act(1, 2, 1, 'coffee', 'brought Ada a coffee'), me)).toBe('brought you a coffee');
    // An action this client does not know yet, and one at your own agent.
    expect(done(act(1, 2, 1, 'pie', 'threw a pie at Ada'), me)).toBe('threw a pie at Ada');
    const own = act(1, 1, 1, 'tomato', 'threw a tomato at their own agent');
    expect(done(own, me)).toBe('threw a tomato at their own agent');
  });

  test('/office words, sentences, and finding the settings file without Node', () => {
    expect(parseOffice('')).toEqual({ kind: 'show' });
    expect(parseOffice(' Open ')).toEqual({ kind: 'open' });
    expect(parseOffice(' πάμε ')).toEqual({ kind: 'say', text: 'πάμε' });
    expect(sentence({ ...msg(1, 2, 'threw a tomato at Ada'), action: 'tomato' })).toBe('Bob threw a tomato at Ada');
    expect(configFileCandidates({ home: '/home/ada' })).toEqual(['/home/ada/.config/agents-coworkers/config.json']);
    expect(configFileCandidates({ configDir: '/x', home: '/home/ada' })).toEqual(['/x/config.json']);
    expect(settingsFromFile('{"url":"https://o.test/","token":"acw_1"}')).toEqual({
      url: 'https://o.test',
      token: 'acw_1',
    });
    expect(settingsFromFile('{"url":"https://o.test"}')).toBeNull();
    expect(settingsFromFile('not json')).toBeNull();
  });
});

describe('the copies', () => {
  const root = join(import.meta.dir, '..', '..');

  test('the Claude plugin carries this very core, and hooks made from its tables (`bun run compile`)', async () => {
    const { committed } = await import('../../scripts/compile.ts');
    const files = committed();
    for (const [path, text] of files) {
      expect(`${path}\n${readFileSync(join(root, path), 'utf8')}`).toBe(`${path}\n${text}`);
    }
    const core = join(root, 'plugins/claude/core');
    const onDisk = readdirSync(core, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(root, join(entry.parentPath, entry.name)));
    expect(onDisk.filter((path) => !files.has(path))).toEqual([]);
  });

  test('one version everywhere: the core, the npx package, the Claude plugin, the OpenCode package', () => {
    const version = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8')).version;
    const cli = version('packages/cli/package.json');
    expect(version('packages/core/package.json')).toBe(cli);
    expect(JSON.parse(readFileSync(join(root, 'packages/cli/package.json'), 'utf8')).dependencies).toEqual({
      // Becomes the exact version when packed.
      '@agents-coworkers/core': 'workspace:*',
    });
    expect(version('plugins/claude/.claude-plugin/plugin.json')).toBe(cli);
    expect(version('plugins/claude-mcp/.claude-plugin/plugin.json')).toBe(cli);
    expect(version('plugins/opencode/package.json')).toBe(cli);
  });
});
