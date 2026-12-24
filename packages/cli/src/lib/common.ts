/** No dependencies, Node 22 or newer. */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { cleanText, isRedirect, NO_REDIRECT, readAnswer, signInLink } from '@agents-coworkers/core/server';
import type { Mcp } from '@agents-coworkers/core/settings';

export type Env = Record<string, string | undefined>;

export type Run = (
  command: string,
  args?: string[],
  input?: string,
) => { status: number | null; stdout: string; stderr: string };

export type Context = {
  env: Env;
  platform: string;
  home: string;
  configDir: string;
  configFile: string;
  dataDir: string;
  reporter: string;
  codexHome: string;
  opencodeConfig: string;
  assets: URL;
  run: Run;
  out: (line?: string) => void;
  /** Asks the person at the terminal; null when nobody is there to answer. */
  ask: (question: string) => Promise<string | null>;
  /** The same, without showing what is typed. */
  askSecret: (question: string) => Promise<string | null>;
  /** What the chat reads typed lines from; stdin when unset. */
  input?: NodeJS.ReadableStream;
};

/** What `connect` saves, and every agent is set up with. */
export type Settings = { url: string; token: string; shareTool?: boolean; mcp?: Mcp };

export function makeContext(overrides: Partial<Context> = {}): Context {
  const env = overrides.env ?? process.env;
  const platform = overrides.platform ?? process.platform;
  const home = overrides.home ?? env.HOME ?? env.USERPROFILE ?? homedir();
  const xdgConfig = env.XDG_CONFIG_HOME || join(home, '.config');
  const configDir =
    env.AGENTS_COWORKERS_CONFIG_DIR ||
    (platform === 'win32'
      ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'agents-coworkers')
      : join(xdgConfig, 'agents-coworkers'));
  const dataDir =
    env.AGENTS_COWORKERS_DATA_DIR ||
    (platform === 'win32'
      ? join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'agents-coworkers')
      : join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'agents-coworkers'));
  return {
    env,
    platform,
    home,
    configDir,
    configFile: join(configDir, 'config.json'),
    dataDir,
    /** Where the hooks of every tool point: a fixed place, never the npx cache. */
    reporter: join(dataDir, 'report.js'),
    codexHome: env.CODEX_HOME || join(home, '.codex'),
    opencodeConfig: join(xdgConfig, 'opencode'),
    assets: overrides.assets ?? new URL('../../assets/', import.meta.url),
    run: overrides.run ?? runProgram(env, platform),
    out: overrides.out ?? ((line = '') => process.stdout.write(`${line}\n`)),
    ask: overrides.ask ?? (async (question) => (process.stdin.isTTY ? askTerminal(question) : null)),
    askSecret: overrides.askSecret ?? (async (question) => (process.stdin.isTTY ? askSecret(question) : null)),
    ...overrides,
  };
}

/** A missing program is `{ status: null }`. */
export function runProgram(env: Env, platform: string): Run {
  return (command, args = [], input) => {
    const result = spawnSync(command, args, {
      encoding: 'utf8',
      env,
      input,
      // Windows starts claude, codex and opencode through .cmd shims.
      shell: platform === 'win32',
      timeout: 120_000,
    });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };
}

export function readSettings(ctx: Context): Settings | null {
  try {
    const value = JSON.parse(readFileSync(ctx.configFile, 'utf8'));
    if (typeof value?.url === 'string' && typeof value?.token === 'string') return value;
  } catch {
    // none, or unreadable: not connected
  }
  return null;
}

export function writeSettings(ctx: Context, settings: Settings): void {
  writeFileAtomic(ctx.configFile, `${JSON.stringify(settings, null, 2)}\n`, 0o600);
}

export function writeFileAtomic(path: string, text: string, mode = 0o644): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, text, { mode });
  chmodSync(temp, mode);
  renameSync(temp, path);
}

/** The permissions a file has now, to write it again as private as it was; `fresh` when there is none. */
export const modeOf = (path: string, fresh = 0o600): number => (existsSync(path) ? statSync(path).mode & 0o777 : fresh);

/** For a file another program owns: unreadable throws, so it is never overwritten. */
export function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  const text = readFileSync(path, 'utf8');
  if (!text.trim()) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${path} is not valid JSON, so it is left alone. Fix it, or set this tool up by hand.`);
  }
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What the server's answers may hold; nothing in them is trusted to be there. */
type Reply = {
  error?: { message?: string };
  token?: unknown;
  account?: { name?: unknown };
  home?: { name: string } | null;
  url?: string;
  expiresIn?: number;
  /** `GET /api/server` */
  mode?: unknown;
};

type Ask = { method?: string; token?: string; body?: object };

async function request(
  server: string,
  path: string,
  { method = 'GET', token, body }: Ask = {},
): Promise<{ status: number; data: Reply; redirect: string | null }> {
  let res: Response;
  try {
    res = await fetch(`${server}${path}`, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
      ...NO_REDIRECT,
    });
  } catch (error) {
    const e = error as { cause?: { code?: string }; name?: string } | undefined;
    throw new Error(`Could not reach ${server} (${e?.cause?.code ?? e?.name ?? 'network error'}).`);
  }
  const text = await res.text().catch(() => '');
  let data: Reply = {};
  try {
    data = (readAnswer(text) ?? {}) as Reply;
  } catch {
    // not JSON: the status says enough
  }
  const redirect = isRedirect(res.status) ? cleanText(res.headers.get('location') ?? 'another address') : null;
  return { status: res.status, data, redirect };
}

const sentOn = (server: string, to: string) =>
  new Error(`${server} sends you on to ${to}. If that is the office, use its own address.`);

const notAnOffice = (server: string) =>
  new Error(`${server} does not look like an agents-coworkers server, or it is too old for this version.`);

async function call(server: string, path: string, ask?: Ask): Promise<{ status: number; data: Reply }> {
  const { redirect, ...answer } = await request(server, path, ask);
  if (redirect !== null) throw sentOn(server, redirect);
  return answer;
}

/**
 * The office server at an address, which may be of a page on it, such as the office itself: the
 * nearest path upwards where one answers. Asked before anybody types a token for it.
 */
export async function findServer(address: string): Promise<string> {
  const { origin, pathname } = new URL(address);
  const parts = pathname.split('/').filter(Boolean);
  let redirect: string | null = null;
  for (let n = Math.min(parts.length, 6); n >= 0; n--) {
    const server = [origin, ...parts.slice(0, n)].join('/');
    const answer = await request(server, '/api/server');
    if (answer.status === 200 && (answer.data.mode === 'single' || answer.data.mode === 'open')) return server;
    redirect ??= answer.redirect;
  }
  throw redirect === null ? notAnOffice(address) : sentOn(address, redirect);
}

const said = (data: Reply, status: number) => data?.error?.message ?? `The server answered ${status}.`;

export type Who = { name: string; office: string };

/** An answer without an account came from something else, such as a page that is there for every address. */
function whoFrom(server: string, { account, home }: Reply): Who {
  if (typeof account?.name !== 'string' || account.name === '') throw notAnOffice(server);
  return { name: account.name, office: home ? home.name : 'no office yet' };
}

export const isToken = (text: unknown): text is string => typeof text === 'string' && /^acw_[A-Za-z0-9_-]+$/.test(text);

export async function exchange(server: string, code: string, label?: string): Promise<{ token: string; who: Who }> {
  const { status, data } = await call(server, '/api/setup', {
    method: 'POST',
    body: label ? { code, label } : { code },
  });
  if (status === 410)
    throw new Error(
      'This setup link was used already, has run out, or was not copied whole. Get a new one from the office page, or connect with the server address and your token.',
    );
  if (status === 404) throw notAnOffice(server);
  if (status !== 200) throw new Error(said(data, status));
  if (!isToken(data.token)) throw new Error(`${server} did not answer with an agent token.`);
  return { token: data.token, who: whoFrom(server, data) };
}

export async function whoami(server: string, token: string): Promise<Who | null> {
  const { status, data } = await call(server, '/api/me', { token });
  if (status === 401) return null;
  if (status !== 200) throw new Error(said(data, status));
  return whoFrom(server, data);
}

/** For the server's MCP address, which this computer's agents use instead of its own token. */
export async function newMcpToken({ url, token }: Settings, reads: boolean): Promise<string> {
  const { status, data } = await call(url, '/api/me/mcp-token', { method: 'POST', token, body: { reads } });
  if (status !== 201) throw new Error(said(data, status));
  if (typeof data.token !== 'string' || !/^acwm_[a-f0-9]+$/.test(data.token)) throw notAnOffice(url);
  return data.token;
}

/** Whether the agents may read the replies to their requests; the token they have stays. */
export async function setMcpReads({ url, token }: Settings, reads: boolean): Promise<void> {
  const { status, data } = await call(url, '/api/me/mcp-token', { method: 'PATCH', token, body: { reads } });
  if (status !== 204) throw new Error(said(data, status));
}

/** What was set up here is gone either way, so a server that does not answer is no reason to stop. */
export async function endMcpToken({ url, token }: Settings): Promise<void> {
  await call(url, '/api/me/mcp-token', { method: 'DELETE', token }).catch(() => {});
}

export async function loginLink(server: string, token: string): Promise<{ url: string; expiresIn: number }> {
  const { status, data } = await call(server, '/api/me/signin-link', { method: 'POST', token });
  if (status === 401)
    throw new Error('The server does not know this token any more. Run connect again with a new one.');
  if (status !== 201 && status !== 200) throw new Error(said(data, status));
  const url = signInLink(server, data.url);
  if (url === null) throw new Error(`${server} did not answer with a sign-in link.`);
  return { url, expiresIn: Number(data.expiresIn) };
}

type Paint = (text: unknown) => string;

export const color: Readonly<Record<'bold' | 'dim' | 'green' | 'yellow' | 'red', Paint>> = (() => {
  const on = () => process.stdout.isTTY && !process.env.NO_COLOR;
  const paint =
    (code: number): Paint =>
    (text) =>
      on() ? `\x1b[${code}m${text}\x1b[0m` : String(text);
  return { bold: paint(1), dim: paint(2), green: paint(32), yellow: paint(33), red: paint(31) };
})();

function askTerminal(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    }),
  );
}

export async function confirm(ctx: Context, question: string, fallback = false): Promise<boolean> {
  const answer = (await ctx.ask(`${question} [Y/n] `))?.toLowerCase();
  if (answer === undefined) return fallback;
  return answer === '' || answer === 'y' || answer === 'yes';
}

/** What readline would write, the typed characters among it, goes nowhere: only the question is shown. */
export function askSecret(
  question: string,
  { input = process.stdin, output = process.stdout }: { input?: NodeJS.ReadableStream; output?: Writable } = {},
): Promise<string> {
  return new Promise((resolve) => {
    output.write(question);
    const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() });
    const rl = createInterface({ input, output: nowhere, terminal: true });
    rl.question('', (answer) => {
      rl.close();
      output.write('\n');
      resolve(answer.trim());
    });
  });
}
