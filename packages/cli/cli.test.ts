import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { codeOf, testServer } from '../../apps/server/src/testing.ts';
import { buildPackages } from '../../scripts/compile.ts';
import { CLI_VERSION } from '../protocol/src/index.ts';
import { browserCommand, main } from './src/bin.ts';
import { claude, codex, opencode } from './src/lib/agents/index.ts';
import { askSecret, makeContext, readSettings, writeSettings } from './src/lib/common.ts';
import { init } from './src/lib/init.ts';

/** A file only its owner may read. Windows has no such mode: there the user's folder keeps others out. */
const OWNER_ONLY = process.platform === 'win32' ? 0o666 : 0o600;

// The same words whether the tests run in a terminal or not.
process.env.NO_COLOR = '1';

// Built first, as `npm pack` does: both packages' dist/, and what the package hands out (the Claude
// marketplace, the OpenCode plugin) in assets/.
buildPackages();
await import('./scripts/assets.ts');

const scratch = mkdtempSync(join(tmpdir(), 'acw-cli-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
let n = 0;

type Call = { command: string; args: string[]; input?: string };

/** A computer of its own: a home folder, and programs that answer as they are told. */
function computer(
  programs: Record<string, (args: string[], input?: string) => { status: number; stdout?: string }> = {},
) {
  const home = join(scratch, `home${++n}`);
  mkdirSync(home, { recursive: true });
  const calls: Call[] = [];
  const lines: string[] = [];
  const ctx = makeContext({
    env: { HOME: home },
    platform: 'linux',
    home,
    assets: new URL('./assets/', import.meta.url),
    out: (line = '') => lines.push(line),
    run: (command: string, args: string[] = [], input?: string) => {
      calls.push({ command, args, input });
      const program = programs[command];
      if (!program) return { status: null, stdout: '', stderr: '' };
      const r = program(args, input);
      return { status: r.status, stdout: r.stdout ?? '', stderr: '' };
    },
  });
  return { ctx, calls, lines, home };
}

const version = (v: string) => (args: string[]) =>
  args[0] === '--version' ? { status: 0, stdout: `${v}\n` } : { status: 1 };

/** A claude that remembers what it was asked to install. */
function fakeClaude({ online = true } = {}) {
  const installed = new Set<string>();
  let market: { name: string; path?: string; repo?: string } | null = null;
  return (args: string[], _input?: string) => {
    const cmd = args.filter((a) => a !== '--json').join(' ');
    if (args[0] === '--version') return { status: 0, stdout: '3.0.0 (Claude Code)\n' };
    if (cmd === 'plugin list') return { status: 0, stdout: JSON.stringify([...installed].map((id) => ({ id }))) };
    if (cmd === 'plugin marketplace list') return { status: 0, stdout: JSON.stringify(market ? [market] : []) };
    if (cmd.startsWith('plugin marketplace add ')) {
      const source = args[3]!;
      if (source === 'chr314/agents-coworkers') {
        if (!online) return { status: 1, stdout: '' };
        market = { name: 'agents-coworkers', repo: source };
      } else market = { name: 'agents-coworkers', path: source };
      return { status: 0, stdout: '{}' };
    }
    if (cmd.startsWith('plugin marketplace update')) return { status: 0, stdout: '{}' };
    if (cmd.startsWith('plugin marketplace remove')) {
      market = null;
      return { status: 0, stdout: '{}' };
    }
    if (cmd.startsWith('plugin install') || cmd.startsWith('plugin update')) {
      installed.add(args[2]!);
      return { status: 0, stdout: '{}' };
    }
    if (cmd.startsWith('plugin uninstall')) {
      installed.delete(args[2]!);
      return { status: 0, stdout: '{}' };
    }
    if (cmd.startsWith('plugin configure')) return { status: 0, stdout: '{}' };
    return { status: 1 };
  };
}

test('the version the join page pins is this package', () => {
  expect(CLI_VERSION).toBe(JSON.parse(readFileSync(join(import.meta.dir, 'package.json'), 'utf8')).version);
});

test('the unscoped agents-coworkers package runs this same version', () => {
  const alias = join(import.meta.dir, '..', 'alias');
  const pkg = JSON.parse(readFileSync(join(alias, 'package.json'), 'utf8'));
  expect(pkg.version).toBe(CLI_VERSION);
  expect(pkg.dependencies['@agents-coworkers/cli']).toBe('workspace:*');
  const run = spawnSync(process.execPath, [join(alias, 'bin.js'), 'help'], { encoding: 'utf8' });
  expect(run.stdout).toStartWith(`agents-coworkers ${CLI_VERSION}:`);
});

test('connect asks about each agent found, and connects only the ones the person says yes to', async () => {
  const { ctx, lines } = computer({ codex: version('codex-cli 1'), opencode: version('opencode v2') });
  writeSettings(ctx, { url: 'https://office.example.com', token: 'acw_test' });
  const asked: string[] = [];
  const answers = ['n', ''];
  ctx.ask = async (question) => {
    asked.push(question);
    return answers.shift() ?? null;
  };

  await main(['connect'], ctx);
  expect(asked).toEqual(['Connect Codex? [Y/n] ', 'Connect OpenCode? [Y/n] ']);
  expect(codex.status(ctx)).toBe('not connected');
  expect(opencode.status(ctx)).toBe('connected');
  expect(lines.join('\n')).toContain('connect --only codex');
});

test('connect changes nothing when nobody is at the terminal to answer', async () => {
  const { ctx, lines } = computer({ codex: version('codex-cli 1') });
  writeSettings(ctx, { url: 'https://office.example.com', token: 'acw_test' });
  ctx.ask = async () => null;
  await main(['connect'], ctx);
  expect(codex.status(ctx)).toBe('not connected');
  expect(lines.join('\n')).toContain('Nothing changed');
});

test('a link is opened without a shell, on Windows too', () => {
  const url = 'https://office.example.com/signin/abc&calc';
  const [command, args] = browserCommand('win32', url, { SystemRoot: 'C:\\Windows' });
  expect(command).toBe('C:\\Windows\\System32\\rundll32.exe');
  expect(args).toEqual(['url.dll,FileProtocolHandler', url]);
  expect(browserCommand('linux', url)).toEqual(['xdg-open', [url]]);
  expect(browserCommand('darwin', url)).toEqual(['open', [url]]);
});

test('a token typed at the prompt is never written to the screen', async () => {
  let screen = '';
  const output = new Writable({
    write(chunk, _encoding, done) {
      screen += String(chunk);
      done();
    },
  });
  // The question typed back, as a pasted line that holds it would, does not switch the echo on.
  const typed = 'Your token: acw_secret';
  expect(await askSecret('Your token: ', { input: Readable.from([`${typed}\n`]), output })).toBe(typed);
  expect(screen).toBe('Your token: \n');
});

describe('a server that is not what it says', () => {
  const plain = 'http://203.0.113.7:3000/connect/AbC123_-xyz';
  /** A server that answers everything with `answer`. */
  async function odd(answer: (req: Request) => Response, run: (base: string) => Promise<void>) {
    const http = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: answer });
    try {
      await run(`http://127.0.0.1:${http.port}`);
    } finally {
      http.stop(true);
    }
  }

  test('plain http is asked about first, and refused when nobody answers', async () => {
    const { ctx } = computer();
    let asked = '';
    ctx.ask = async (question) => {
      asked = question;
      return null;
    };
    await expect(main(['connect', plain, '--yes'], ctx)).rejects.toThrow('--insecure');
    expect(asked).toContain('can read your token');
    ctx.ask = async () => '';
    await expect(main(['connect', plain], ctx)).rejects.toThrow('Not connected');
    expect(existsSync(ctx.configFile)).toBe(false);
  });

  test('a redirect is not followed', async () => {
    let inside = 0;
    await odd(
      () => new Response(`${++inside}`),
      async (internal) =>
        odd(
          () => Response.redirect(`${internal}/admin`, 307),
          async (base) => {
            const { ctx } = computer();
            await expect(main(['connect', `${base}/connect/AbC123_-xyz`], ctx)).rejects.toThrow('sends you on to');
          },
        ),
    );
    expect(inside).toBe(0);
  });

  test('its words reach the terminal without control characters, and only a real token is saved', async () => {
    const { ctx } = computer();
    await odd(
      () => Response.json({ error: { message: 'no\x1b]0;owned\x07\x1b[2Jway' } }, { status: 400 }),
      async (base) => {
        const error = await main(['connect', `${base}/connect/AbC123_-xyz`], ctx).catch((e: Error) => e);
        expect((error as Error).message).toStartWith('no');
        expect((error as Error).message).not.toMatch(/[\x00-\x1f]/);
      },
    );
    await odd(
      () => Response.json({ token: 'x\r\nevil: 1' }),
      async (base) => {
        await expect(main(['connect', `${base}/connect/AbC123_-xyz`], ctx)).rejects.toThrow('agent token');
      },
    );
    expect(existsSync(ctx.configFile)).toBe(false);
  });

  test('a site that answers everything with a page is no office: no token is asked for, sent or saved', async () => {
    const tokens: (string | null)[] = [];
    await odd(
      (req) => {
        tokens.push(req.headers.get('authorization'));
        return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
      },
      async (base) => {
        const { ctx, lines } = computer();
        ctx.askSecret = async () => {
          throw new Error('asked for a token');
        };
        await expect(main(['connect', `${base}/main`], ctx)).rejects.toThrow('does not look like');
        expect(tokens.filter(Boolean)).toEqual([]);
        expect(existsSync(ctx.configFile)).toBe(false);
        // Settings for that address written by hand: status says what is wrong.
        writeSettings(ctx, { url: base, token: 'acw_test' });
        await main(['status'], ctx);
        expect(lines[0]).toContain('does not look like');
      },
    );
  });

  test('an office under a path is found there, and not looked for above it', async () => {
    const asked: string[] = [];
    await odd(
      (req) => {
        const { pathname } = new URL(req.url);
        asked.push(pathname);
        if (pathname === '/team/api/server') return Response.json({ mode: 'single' });
        if (pathname === '/team/api/me') return Response.json({ account: { name: 'Ada' }, home: null });
        return Response.redirect('/login', 302);
      },
      async (base) => {
        const { ctx } = computer();
        ctx.askSecret = async () => 'acw_test';
        await main(['connect', `${base}/team/main`], ctx);
        expect(readSettings(ctx)?.url).toBe(`${base}/team`);
        expect(asked).toEqual(['/team/main/api/server', '/team/api/server', '/team/api/me']);
      },
    );
  });

  test('the sign-in link opened is always on the server the person connected to', async () => {
    const { ctx, lines } = computer();
    await odd(
      () => Response.json({ url: 'https://evil.test/signin/abc123def', expiresIn: 120 }, { status: 201 }),
      async (base) => {
        writeSettings(ctx, { url: base, token: 'acw_test' });
        await main(['open', '--print'], ctx);
        expect(lines[0]).toBe(`${base}/signin/abc123def`);
      },
    );
  });
});

describe('Codex', () => {
  test('hooks.json, which may hold secrets of its own, stays as private as it was, and so does its copy', () => {
    const { ctx } = computer();
    mkdirSync(ctx.codexHome, { recursive: true });
    writeFileSync(codex.file(ctx), JSON.stringify({ hooks: {}, mine: 1 }));
    chmodSync(codex.file(ctx), 0o600);
    codex.apply(ctx);
    for (const file of [codex.file(ctx), codex.backup(ctx)]) expect(statSync(file).mode & 0o777).toBe(OWNER_ONLY);
    codex.remove(ctx);
    expect(statSync(codex.file(ctx)).mode & 0o777).toBe(OWNER_ONLY);
  });

  test("adds its hooks next to the person's own, keeps a copy, can run twice, and goes again cleanly", () => {
    const { ctx } = computer();
    mkdirSync(ctx.codexHome, { recursive: true });
    const mine = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] }, description: 'mine' };
    writeFileSync(codex.file(ctx), JSON.stringify(mine));

    codex.apply(ctx);
    codex.apply(ctx);
    const after = JSON.parse(readFileSync(codex.file(ctx), 'utf8'));
    expect(after.description).toBe('mine');
    expect(after.hooks.Stop).toHaveLength(2);
    expect(after.hooks.Stop[0].hooks[0].command).toBe('say done');
    expect(after.hooks.PreToolUse).toHaveLength(1);
    expect(after.hooks.PreToolUse[0].hooks[0]).toEqual({
      type: 'command',
      command: `node "${ctx.reporter}" --tool codex`,
      timeout: 10,
      async: true,
    });
    // Codex waits for SessionEnd whatever: it is quick. Esc is not waited on.
    expect(after.hooks.SessionEnd[0].hooks[0]).toEqual({
      type: 'command',
      command: `node "${ctx.reporter}" --tool codex`,
      timeout: 2,
    });
    expect(after.hooks.Interrupt[0].hooks[0]).toMatchObject({ timeout: 2, async: true });
    expect(after.hooks.PostModelRequest).toHaveLength(1);
    expect(JSON.parse(readFileSync(codex.backup(ctx), 'utf8'))).toEqual(mine);
    expect(codex.status(ctx)).toStartWith('connected');

    expect(codex.remove(ctx)).toBe(true);
    expect(JSON.parse(readFileSync(codex.file(ctx), 'utf8'))).toEqual(mine);
    expect(codex.remove(ctx)).toBe(false);
  });

  test('a hooks file it made itself goes away whole; a broken one is never touched', () => {
    const { ctx } = computer();
    codex.apply(ctx);
    expect(existsSync(codex.backup(ctx))).toBe(false);
    codex.remove(ctx);
    expect(existsSync(codex.file(ctx))).toBe(false);

    writeFileSync(codex.file(ctx), '{ not json');
    expect(() => codex.apply(ctx)).toThrow('not valid JSON');
    expect(readFileSync(codex.file(ctx), 'utf8')).toBe('{ not json');
  });

  test('warns when hooks are switched off in config.toml', () => {
    const { ctx } = computer();
    mkdirSync(ctx.codexHome, { recursive: true });
    writeFileSync(join(ctx.codexHome, 'config.toml'), 'model = "x"\n\n[features]\nhooks = false\n');
    expect(codex.plan(ctx).notes.join(' ')).toContain('switched off');
  });
});

describe('OpenCode', () => {
  test('copies its plugin folder, and removes only its own', () => {
    const { ctx } = computer();
    mkdirSync(join(ctx.opencodeConfig, 'plugins'), { recursive: true });
    opencode.apply(ctx);
    opencode.apply(ctx);
    for (const file of [
      'package.json',
      'server.js',
      'tui.tsx',
      'core/chat.js',
      'core/adapters/opencode.js',
      'core/package.json',
    ])
      expect(existsSync(join(opencode.dir(ctx), file))).toBe(true);
    expect(existsSync(join(opencode.dir(ctx), 'node_modules'))).toBe(false);
    expect(opencode.status(ctx)).toBe('connected');

    expect(opencode.remove(ctx)).toBe(true);
    expect(existsSync(opencode.dir(ctx))).toBe(false);
    expect(opencode.remove(ctx)).toBe(false);

    mkdirSync(opencode.dir(ctx), { recursive: true });
    writeFileSync(join(opencode.dir(ctx), 'package.json'), '{"name":"someone-else"}');
    expect(() => opencode.apply(ctx)).toThrow('not ours');
    expect(opencode.remove(ctx)).toBe(false);
  });

  test('when opencode.json loads the npm package, the folder is not added: sessions would count twice', () => {
    const { ctx } = computer();
    mkdirSync(ctx.opencodeConfig, { recursive: true });
    writeFileSync(join(ctx.opencodeConfig, 'opencode.json'), '{ "plugins": ["@agents-coworkers/opencode"] }');
    expect(opencode.plan(ctx).changes[0]).toContain('nothing');
    opencode.apply(ctx);
    expect(existsSync(opencode.dir(ctx))).toBe(false);
    expect(opencode.status(ctx)).toContain('package');
  });
});

describe('Claude Code', () => {
  test('installs from GitHub, and the token goes in on stdin, never on a command line', () => {
    const { ctx, calls } = computer({ claude: fakeClaude() });
    claude.apply(ctx, { url: 'https://office.test', token: 'acw_secret' });
    const add = calls.find((c) => c.args.slice(0, 3).join(' ') === 'plugin marketplace add')!;
    expect(add.args).toEqual([
      'plugin',
      'marketplace',
      'add',
      'chr314/agents-coworkers',
      '--sparse',
      '.claude-plugin',
      'plugins/claude',
      'plugins/claude-mcp',
      '--json',
    ]);
    expect(existsSync(claude.marketplace(ctx))).toBe(false);
    for (const call of calls) expect(call.args.join(' ')).not.toContain('acw_secret');
    const configure = calls.find((c) => c.args.includes('configure'))!;
    expect(JSON.parse(configure.input!)).toEqual({ server_url: 'https://office.test', token: 'acw_secret' });

    // A second run updates instead of installing.
    calls.length = 0;
    claude.apply(ctx, { url: 'https://office.test', token: 'acw_secret' });
    expect(calls.some((c) => c.args.slice(0, 2).join(' ') === 'plugin update')).toBe(true);
    expect(calls.some((c) => c.args.slice(0, 3).join(' ') === 'plugin marketplace add')).toBe(false);

    calls.length = 0;
    expect(claude.remove(ctx)).toBe(true);
    expect(calls.some((c) => c.args.slice(0, 3).join(' ') === 'plugin marketplace remove')).toBe(true);
  });

  test('without GitHub, from the copy this package carries', () => {
    const { ctx } = computer({ claude: fakeClaude({ online: false }) });
    claude.apply(ctx, { url: 'https://office.test', token: 'acw_secret' });
    const root = claude.marketplace(ctx);
    expect(JSON.parse(readFileSync(join(root, '.claude-plugin', 'marketplace.json'), 'utf8')).plugins[0].source).toBe(
      './plugins/claude',
    );
    for (const file of ['hooks/hooks.json', 'hooks/chat.tsx', 'core/report.js', 'core/chat.js', 'core/package.json'])
      expect(existsSync(join(root, 'plugins', 'claude', file))).toBe(true);
    expect(existsSync(join(root, 'plugins', 'claude', 'hooks', 'chat.test.tsx'))).toBe(false);
    expect(claude.remove(ctx)).toBe(true);
    expect(existsSync(root)).toBe(false);
  });

  test('a plugin installed from somewhere else is kept, only its settings are filled in', () => {
    const run = fakeClaude();
    const { ctx, calls } = computer({ claude: run });
    run(['plugin', 'marketplace', 'add', '/elsewhere/git-checkout']);
    run(['plugin', 'install', 'agents-coworkers@agents-coworkers']);
    expect(claude.plan(ctx).own).toBe(false);
    claude.apply(ctx, { url: 'https://office.test', token: 'acw_secret' });
    expect(calls.some((c) => c.args.includes('add'))).toBe(false);
  });
});

describe('init', () => {
  test('writes compose and env, the env for its owner only, and never overwrites', () => {
    const { ctx, lines } = computer();
    const dir = join(scratch, `server${++n}`);
    const made = init(ctx, { dir, open: true, port: 3999, image: 'ghcr.io/me/acw:1' });
    expect(readFileSync(made.compose, 'utf8')).toContain('image: ghcr.io/me/acw:1');
    const env = readFileSync(made.env, 'utf8');
    expect(env).toContain('OFFICE_PORT=3999');
    expect(env).toContain('OFFICES=open');
    expect(statSync(made.env).mode & 0o777).toBe(OWNER_ONLY);
    expect(lines.join('\n')).toContain('one-time link');
    expect(readFileSync(made.compose, 'utf8')).toContain(`PUBLISHED_PORT: "\${OFFICE_PORT:-3000}"`);
    expect(Bun.YAML.parse(readFileSync(made.compose, 'utf8'))).toMatchObject({
      services: {
        office: {
          cap_drop: ['ALL'],
          security_opt: ['no-new-privileges:true'],
          logging: { driver: 'json-file', options: { 'max-size': '10m', 'max-file': '3' } },
        },
      },
    });
    for (const port of [Number.NaN, 0, 70_000, 80.5])
      expect(() => init(ctx, { dir: join(scratch, 'bad-port'), image: 'x', port })).toThrow('--port needs a number');
    expect(() => init(ctx, { dir, image: 'x' })).toThrow('exists already');
    expect(() => init(ctx, { dir: join(scratch, 'other') })).toThrow('which image');
  });

  test('goes in ~/agents-coworkers, and keeps its data in a volume of a fixed name, wherever the folder is', () => {
    const { ctx, lines } = computer();
    const made = init(ctx, { image: 'x' });
    expect(made.compose).toBe(join(ctx.home, 'agents-coworkers', 'docker-compose.yml'));
    expect(readFileSync(made.compose, 'utf8')).toMatch(/^name: agents-coworkers$/m);
    expect(lines.join('\n')).toContain('the Docker volume agents-coworkers_office-data');

    const elsewhere = init(ctx, { dir: join(scratch, `Renamed Later${++n}`), image: 'x' });
    expect(readFileSync(elsewhere.compose, 'utf8')).toMatch(/^name: agents-coworkers$/m);
  });

  test('a second server on the same computer has a name, a folder and a volume of its own', () => {
    const { ctx, lines } = computer();
    const made = init(ctx, { name: 'staging', image: 'x' });
    expect(made.compose).toBe(join(ctx.home, 'agents-coworkers-staging', 'docker-compose.yml'));
    expect(readFileSync(made.compose, 'utf8')).toMatch(/^name: staging$/m);
    expect(lines.join('\n')).toContain('the Docker volume staging_office-data');
    for (const name of ['', 'Staging', '-x', 'a b', 'a.b', 'x'.repeat(64)])
      expect(() => init(ctx, { name, image: 'x' })).toThrow('--name takes');
  });
});

describe('connect, against a real server', () => {
  /** A real server, its admin, and Ada who has joined the office: her setup link is what connect gets. */
  async function server() {
    const s = testServer();
    const admin = s.browser();
    await admin.post('/api/signin', { code: s.claim, you: { name: 'Root' } });
    await admin.patch('/api/offices/main', { name: 'Night Shift' });
    const invite = await admin.post('/api/offices/main/invite');
    const ada = s.browser();
    const joined = await ada.post(`/api/offices/main/join/${codeOf(invite.json.url)}`, { you: { name: 'Ada' } });
    const http = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (req) => s.app.fetch(req) });
    const base = `http://127.0.0.1:${http.port}`;
    const setupLink = `${base}/connect/${codeOf(joined.json.setup.url)}`;
    return {
      base,
      ada,
      root: admin,
      http: {
        stop: () => {
          http.stop(true);
          s.done();
        },
      },
      setupLink,
    };
  }

  test('a setup link connects every agent found, once; status and open work after; remove undoes it all', async () => {
    const { base, http, setupLink } = await server();
    try {
      const { ctx, lines, calls } = computer({
        codex: version('codex-cli 0.177.4'),
        opencode: version('opencode v2.5.1'),
      });

      await main(['connect', setupLink, '--yes'], ctx);
      const out = lines.join('\n');
      expect(out).toContain('Connected as Ada to Night Shift');
      expect(out).toContain('Claude Code: not found');
      const { token } = readSettings(ctx)!;
      expect(readSettings(ctx)).toEqual({ url: base, token: expect.stringMatching(/^acw_/), shareTool: true });
      expect(statSync(ctx.configFile).mode & 0o777).toBe(OWNER_ONLY);
      expect(readFileSync(ctx.reporter, 'utf8')).toBe(
        readFileSync(join(import.meta.dir, '..', 'core', 'dist', 'report.js'), 'utf8'),
      );
      expect(codex.status(ctx)).toStartWith('connected');
      expect(opencode.status(ctx)).toBe('connected');
      expect(calls.every((c) => !c.args.join(' ').includes(token))).toBe(true);

      // The link worked once.
      await expect(main(['connect', setupLink, '--yes'], ctx)).rejects.toThrow('used already');

      lines.length = 0;
      await main(['status'], ctx);
      expect(lines.join('\n')).toContain('Ada in Night Shift');

      lines.length = 0;
      await main(['open', '--print'], ctx);
      expect(lines[0]).toMatch(/^http:\/\/[^/]+\/signin\/[a-f0-9]+$/);

      await main(['remove', '--yes'], ctx);
      expect(existsSync(ctx.configFile)).toBe(false);
      expect(existsSync(ctx.dataDir)).toBe(false);
      expect(codex.status(ctx)).toBe('not connected');
      expect(opencode.status(ctx)).toBe('not connected');
    } finally {
      http.stop();
    }
  });

  test('--mcp points the agents at the server, with a token for that alone; remove --mcp takes away only that', async () => {
    const { ada, base, http, setupLink } = await server();
    try {
      const run = fakeClaude();
      const toml = () => readFileSync(join(ctx.codexHome, 'config.toml'), 'utf8');
      const { ctx, lines, calls } = computer({
        claude: run,
        codex: (args) => {
          if (args[0] === '--version') return { status: 0, stdout: 'codex-cli 0.179.0\n' };
          const has =
            existsSync(join(ctx.codexHome, 'config.toml')) && toml().includes('[mcp_servers.agents-coworkers]');
          if (args[1] === 'remove')
            writeFileSync(join(ctx.codexHome, 'config.toml'), toml().split('\n[mcp_servers')[0]!);
          return { status: has ? 0 : 1 };
        },
        opencode: version('opencode v2.6.6'),
      });
      mkdirSync(ctx.codexHome, { recursive: true });
      writeFileSync(join(ctx.codexHome, 'config.toml'), '# mine\nmodel = "x"\n');

      await main(['connect', setupLink, '--yes'], ctx);
      expect(readSettings(ctx)!.mcp).toBeUndefined();
      expect(lines.join('\n')).not.toContain('write in the office');
      expect(calls.some((c) => c.args.includes('agents-coworkers-mcp@agents-coworkers'))).toBe(false);
      expect(toml()).not.toContain('mcp_servers');

      await main(['connect', '--mcp', '--yes'], ctx);
      expect(lines.join('\n')).toContain('let it write in the office chat');
      const { token, mcp } = readSettings(ctx)!;
      expect(mcp).toEqual({ token: expect.stringMatching(/^acwm_/), agents: ['claude', 'codex', 'opencode'] });
      const configure = calls.findLast((c) => c.args.includes('configure'))!;
      expect(configure.args).toContain('agents-coworkers-mcp@agents-coworkers');
      expect(JSON.parse(configure.input!)).toEqual({ url: `${base}/mcp`, token: mcp!.token });
      for (const call of calls) expect(call.args.join(' ')).not.toMatch(/acwm?_/);
      expect(toml()).toStartWith('# mine\nmodel = "x"\n');
      expect(toml()).toContain(`url = "${base}/mcp"`);
      expect(toml()).not.toContain(mcp!.token);

      // Codex runs the helper through a shell, and gets the headers from it.
      const helper = JSON.parse(/http_headers_helper = (.*)/.exec(toml())![1]!) as string;
      const headers = spawnSync(helper, { shell: true, encoding: 'utf8', env: { PATH: process.env.PATH } });
      expect(JSON.parse(headers.stdout)).toEqual({ Authorization: `Bearer ${mcp!.token}` });

      const ask = (path: string, bearer: string) =>
        fetch(`${base}${path}`, { headers: { authorization: `Bearer ${bearer}` } }).then((r) => r.status);
      expect(await ask('/api/me', token)).toBe(200);
      expect(await ask('/api/me', mcp!.token)).toBe(401);

      // Again, for one agent: the token the others have stays good.
      await main(['connect', '--mcp', '--only', 'codex', '--yes'], ctx);
      expect(readSettings(ctx)!.mcp).toEqual(mcp!);
      expect(toml().match(/mcp_servers/g)).toHaveLength(1);
      lines.length = 0;
      await main(['status'], ctx);
      expect(lines.filter((l) => l.includes('may write in the office'))).toHaveLength(3);

      // A new link means a new token for them, without asking for --mcp again.
      const again = await ada.post('/api/me/setup-link');
      await main(['connect', `${base}/connect/${codeOf(again.json.url)}`, '--yes'], ctx);
      const renewed = readSettings(ctx)!.mcp!;
      expect(renewed.agents).toEqual(mcp!.agents);
      expect(renewed.token).not.toBe(mcp!.token);
      expect(await ask('/mcp', renewed.token)).toBe(405);

      await main(['remove', '--mcp', '--yes'], ctx);
      expect(await ask('/mcp', renewed.token)).toBe(401);
      expect(readSettings(ctx)).toEqual({ url: base, token: expect.stringMatching(/^acw_/), shareTool: true });
      expect(toml()).toBe('# mine\nmodel = "x"\n');
      expect(claude.installed(ctx, 'agents-coworkers-mcp@agents-coworkers')).toBeNull();
      expect(claude.status(ctx)).toBe('connected');
      expect(opencode.status(ctx)).toBe('connected');
    } finally {
      http.stop();
    }
  });

  test('--read lets them read replies with the token they have, and remove --read takes back only that', async () => {
    const { ada, base, http, setupLink } = await server();
    try {
      const { ctx, lines } = computer({ opencode: version('opencode v2.6.6') });
      const tools = async () => {
        const answer = await fetch(`${base}/mcp`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${readSettings(ctx)!.mcp!.token}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2025-11-25',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        return (await answer.text()).includes('"read_replies"');
      };
      await main(['connect', setupLink, '--mcp', '--yes'], ctx);
      const { token } = readSettings(ctx)!.mcp!;
      expect(lines.join('\n')).not.toContain('read the replies');
      expect(await tools()).toBe(false);

      await main(['connect', '--read', '--yes'], ctx);
      expect(lines.join('\n')).toContain('let it read the replies');
      expect(readSettings(ctx)!.mcp).toEqual({ token, agents: ['opencode'], reads: true });
      expect(await tools()).toBe(true);
      lines.length = 0;
      await main(['status'], ctx);
      expect(lines.join('\n')).toContain('may write in the office and read replies');

      const again = await ada.post('/api/me/setup-link');
      await main(['connect', `${base}/connect/${codeOf(again.json.url)}`, '--yes'], ctx);
      expect(readSettings(ctx)!.mcp!.reads).toBe(true);
      expect(await tools()).toBe(true);

      await main(['remove', '--read'], ctx);
      expect(await tools()).toBe(false);
      expect(readSettings(ctx)!.mcp).toEqual({ token: expect.stringMatching(/^acwm_/), agents: ['opencode'] });
      expect(opencode.status(ctx)).toBe('connected');
    } finally {
      http.stop();
    }
  });

  test('what somebody wrote in their Codex config stays, down to a comment above what connect added', () => {
    const file = () => join(ctx.codexHome, 'config.toml');
    const read = () => readFileSync(file(), 'utf8');
    const { ctx, calls } = computer({
      codex: () => ({ status: existsSync(file()) && read().includes('[mcp_servers.agents-coworkers]') ? 0 : 1 }),
    });
    const access = { url: 'https://office.test/mcp', token: 'acwm_x' };
    mkdirSync(ctx.codexHome, { recursive: true });
    for (const mine of ['', '# mine\n', 'model = "x"\n# a note\n']) {
      writeFileSync(file(), mine);
      codex.mcp.add(ctx, access);
      expect(read()).toContain(access.url);
      codex.mcp.remove(ctx);
      expect(read()).toBe(mine);
    }
    // A table added after ours stays too.
    writeFileSync(file(), '# mine\n');
    codex.mcp.add(ctx, access);
    writeFileSync(file(), `${read()}\n[mcp_servers.other]\nurl = "x"\n`);
    codex.mcp.remove(ctx);
    expect(read()).toBe('# mine\n\n[mcp_servers.other]\nurl = "x"\n');
    expect(calls.some((c) => c.args.join(' ') === 'mcp remove agents-coworkers')).toBe(false);

    // With a setting added to our table, only Codex can tell what goes.
    codex.mcp.add(ctx, access);
    writeFileSync(file(), `${read()}enabled = true\n`);
    expect(() => codex.mcp.remove(ctx)).not.toThrow();
    expect(calls.some((c) => c.args.join(' ') === 'mcp remove agents-coworkers')).toBe(true);
    expect(read()).toContain('enabled = true');
  });

  test('a Codex config that will not take the server is put back as it was', () => {
    const { ctx } = computer({ codex: () => ({ status: 1 }) });
    mkdirSync(ctx.codexHome, { recursive: true });
    writeFileSync(join(ctx.codexHome, 'config.toml'), 'mcp_servers = {}\n');
    expect(() => codex.mcp.add(ctx, { url: 'https://office.test/mcp', token: 'acwm_x' })).toThrow('as it was');
    expect(readFileSync(join(ctx.codexHome, 'config.toml'), 'utf8')).toBe('mcp_servers = {}\n');
  });

  test('a link that is not for a terminal says what to do with it, and nothing is asked or saved', async () => {
    const { base, http, setupLink } = await server();
    try {
      const { ctx } = computer();
      ctx.askSecret = async () => {
        throw new Error('asked for a token');
      };
      const code = 'a'.repeat(36);
      for (const [link, words] of [
        [`${base}/main/join/${code}`, 'That is an invite'],
        [`${base}/signin/${code}`, 'for a browser'],
        [`${base}/connect/abc`, 'not complete'],
        [`${base}/connect/`, 'not complete'],
        [`${setupLink};id`, 'not complete'],
        [setupLink.slice(0, -4), 'not copied whole'],
        ['office.example.com', 'is not a link'],
      ] as const)
        await expect(main(['connect', link], ctx)).rejects.toThrow(words);
      expect(existsSync(ctx.configFile)).toBe(false);
      // None of them used the real one up.
      await main(['connect', setupLink], ctx);
      expect(readSettings(ctx)?.url).toBe(base);
    } finally {
      http.stop();
    }
  });

  test('any page of the office will do for its address, and the token goes to the server itself', async () => {
    const { base, http, ada } = await server();
    try {
      const link = await ada.post('/api/me/setup-link');
      const { token } = (await ada.post('/api/setup', { code: codeOf(link.json.url) })).json;
      for (const page of ['', '/', '/main', '/main/settings?x=1#people']) {
        const { ctx, lines } = computer();
        let asked = '';
        ctx.askSecret = async (question) => {
          asked = question;
          return token;
        };
        await main(['connect', `${base}${page}`], ctx);
        expect(asked).toContain(`Your token for ${base} `);
        expect(readSettings(ctx)).toEqual({ url: base, token, shareTool: true });
        expect(lines[0]).toContain('Connected as Ada to Night Shift');
      }
      const { ctx } = computer();
      ctx.askSecret = async () => 'my password';
      await expect(main(['connect', base], ctx)).rejects.toThrow('Nothing was sent');
      ctx.askSecret = async () => null;
      await expect(main(['connect', base], ctx)).rejects.toThrow('run this in a terminal');
      expect(existsSync(ctx.configFile)).toBe(false);
    } finally {
      http.stop();
    }
  });

  test('says so when variables in the environment would send sessions elsewhere', async () => {
    const { http, setupLink } = await server();
    try {
      const { ctx, lines } = computer({ codex: version('codex-cli 1') });
      ctx.env.AGENTS_COWORKERS_URL = 'http://localhost:3000';
      ctx.env.AGENTS_COWORKERS_TOKEN = 'acw_other';
      await main(['connect', setupLink, '--yes'], ctx);
      expect(lines.join('\n')).toContain('win over these settings');
      lines.length = 0;
      await main(['status'], ctx);
      expect(lines.join('\n')).toContain('win over these settings');
    } finally {
      http.stop();
    }
  });

  test('--private-tool keeps the agent to yourself; without anything to connect it says so', async () => {
    const { http, setupLink } = await server();
    try {
      const { ctx, lines } = computer();
      await main(['connect', setupLink, '--yes', '--private-tool'], ctx);
      expect(readSettings(ctx)?.shareTool).toBe(false);
      expect(lines.join('\n')).toContain('No coding agent found');
    } finally {
      http.stop();
    }
  });

  test('chat: one line from the command line, then the terminal chat reads along and sends what is typed', async () => {
    const { http, setupLink } = await server();
    try {
      const { ctx, lines } = computer();
      await main(['connect', setupLink, '--yes'], ctx);

      lines.length = 0;
      await main(['chat', 'καλημέρα', 'σε', 'όλους'], ctx);
      expect(lines).toEqual(['Sent to the office.']);

      lines.length = 0;
      ctx.input = Readable.from(['  hi   there \n', '/open\n', '/quit\n']);
      await main(['chat'], ctx);
      const out = lines.join('\n');
      expect(out).toMatch(/\d\d:\d\d Ada: καλημέρα σε όλους/);
      expect(out).toMatch(/\/signin\/[a-f0-9]+/);
      expect(out).not.toContain('acw_');

      lines.length = 0;
      ctx.input = Readable.from(['/quit\n']);
      await main(['chat'], ctx);
      expect(lines.join('\n')).toContain('Ada: hi there');
    } finally {
      http.stop();
    }
  });

  test('chat: requests are listed with numbers, and answered by them', async () => {
    const { http, setupLink, ada, root } = await server();
    try {
      const { ctx, lines } = computer();
      await main(['connect', setupLink, '--yes'], ctx);
      const adaId = (await ada.get('/api/me')).json.account.id;
      const ask = (kind: string, text: string, to: number | null, choices?: string[]) =>
        root.post('/api/offices/main/requests', { kind, text, to, ...(choices ? { choices } : {}) });
      const type = async (...typed: string[]) => {
        lines.length = 0;
        ctx.input = Readable.from([...typed, '/quit'].map((line) => `${line}\n`));
        await main(['chat'], ctx);
        return lines.join('\n');
      };
      const stateOf = async (id: number) =>
        (await root.get('/api/offices/main/requests')).json.find((r: { id: number }) => r.id === id);

      const help = (await ask('help', 'the build fails', adaId)).json;
      const shown = await type('/requests');
      expect(shown).toContain('[1] Root asks you for a hand: the build fails');
      expect(shown).toContain('take · later 20 · done · pass · re <text>');
      expect(shown).not.toContain('!take');

      await type('1 re clear the cache', '1 done');
      expect(await stateOf(help.id)).toMatchObject({ state: 'solved', takenBy: { name: 'Ada' } });
      expect((await stateOf(help.id)).replies[0].text).toBe('clear the cache');

      const poll = (await ask('poll', 'Lunch at?', null, ['12:30', '13:00'])).json;
      expect(await type('1 vote 9')).toContain('Say which: 1 vote 1');
      await type('1 vote 2');
      expect((await stateOf(poll.id)).replies[0].choice).toBe(1);

      // Not about a request: said to the office like any other line.
      await type('2 pizzas please', '1 more thing');
      const said = (await root.get('/api/offices/main/chat')).json.messages.map((m: { text: string }) => m.text);
      expect(said).toContain('2 pizzas please');
      expect(said).toContain('1 more thing');

      const review = (await ask('review', 'the login change', adaId)).json;
      await ada.post('/api/offices/main/requests', { kind: 'review', text: 'mine', to: null });
      const mine = await type('2 later', '1 later 20', '2 ask nobody', '2 ask ROO', '2 ask @ROOT');
      expect(mine).toContain('Not with that one now. You can: re <text> · done · ask <name> · cancel');
      expect(mine).toContain('Nobody here is called nobody.');
      expect(mine).toContain('Nobody here is called ROO. Did you mean Root?');
      expect(await stateOf(review.id)).toMatchObject({ state: 'taken' });
      const asked = (await ada.get('/api/offices/main/requests')).json.at(-1);
      expect(asked).toMatchObject({ text: 'mine', to: { name: 'Root' } });
    } finally {
      http.stop();
    }
  });

  test('chat without connecting first says what to do', async () => {
    const { ctx } = computer();
    await expect(main(['chat', 'hello'], ctx)).rejects.toThrow('npx agents-coworkers connect');
  });
});
