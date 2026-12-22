#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readLink } from '@agents-coworkers/core/links';
import { isPlainHttp } from '@agents-coworkers/core/server';
import { mcpUrl } from '@agents-coworkers/core/settings';
import type { Plan } from './lib/agents/common.ts';
import { AGENTS, type Agent } from './lib/agents/index.ts';
import { chat } from './lib/chat.ts';
import {
  type Context,
  color,
  confirm,
  endMcpToken,
  exchange,
  findServer,
  isToken,
  loginLink,
  makeContext,
  messageOf,
  newMcpToken,
  readSettings,
  type Settings,
  setMcpReads,
  type Who,
  whoami,
  writeSettings,
} from './lib/common.ts';
import { init } from './lib/init.ts';

const pkg: { version: string; agentsCoworkers?: { image?: string } } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

const HELP = `agents-coworkers ${pkg.version}: your coding agents on the team's office screen.

  npx agents-coworkers connect <setup link>     set up Claude Code, Codex and OpenCode on this computer
  npx agents-coworkers connect <server address> the same, with a token you already have (it asks for it)
  npx agents-coworkers status                   what is connected, and to which office
  npx agents-coworkers chat                     the office chat in this terminal (/open, /quit)
  npx agents-coworkers chat <message>           send one line to the office chat
  npx agents-coworkers open                     a personal link to the office in your browser
  npx agents-coworkers remove                   undo everything connect did
  npx agents-coworkers init [folder]            a docker-compose.yml and .env for running a server
                                                (in ~/agents-coworkers unless a folder is given)

Options:
  --only claude,codex,opencode   connect or remove only these (connect asks about each agent otherwise)
  --yes                          do not ask: connect every agent found, or remove without asking
  --mcp                          connect: also let your agents write in the office chat and make requests,
                                 signed as your agent; remove: take only that away again
  --read                         connect: the same as --mcp, and they may read the replies to requests they
                                 made; remove: take only the reading away again
  --private-tool                 do not tell the office which agent you use
  --print                        open: print the link instead of opening a browser
  --insecure                     connect: accept a server reached over plain http
  init: --open (anyone may make an office), --port 3000, --image <image>, --force,
        --name <name> (a second server on this computer: its own volume, and ~/agents-coworkers-<name>)

Only coarse status is ever sent (thinking, editing, waiting...), never project
names, prompts, commands or files. The chat sends only what you type into it.
With --mcp your agents can write there too: what they write is up to them.
With --read, what colleagues answer them goes to your agent's AI provider.`;

/** `--only`, `--port`, `--image` and `--name` take a value; every other flag is a switch. */
type Opts = { _: string[]; only?: string; port?: string; image?: string; name?: string } & {
  [flag in 'yes' | 'mcp' | 'read' | 'private-tool' | 'print' | 'open' | 'force' | 'version' | 'insecure']?: boolean;
};

function flags(argv: string[]): Opts {
  const out: Opts = { _: [] };
  const set = out as Record<string, unknown>;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (!a.startsWith('--')) out._.push(a);
    else if (['--only', '--port', '--image', '--name'].includes(a)) set[a.slice(2)] = argv[++i];
    else set[a.slice(2)] = true;
  }
  return out;
}

function chosenTools(opts: Opts): readonly Agent[] {
  if (!opts.only) return AGENTS;
  const wanted = String(opts.only)
    .split(',')
    .map((s) => s.trim());
  const unknown = wanted.filter((id) => !AGENTS.some((t) => t.id === id));
  if (unknown.length)
    throw new Error(`Unknown tool: ${unknown.join(', ')}. Known: ${AGENTS.map((t) => t.id).join(', ')}.`);
  return AGENTS.filter((t) => wanted.includes(t.id));
}

/**
 * AGENTS_COWORKERS_URL and AGENTS_COWORKERS_TOKEN in the environment win over
 * the settings file (they are for trying things out), so say when they point
 * somewhere else: otherwise sessions quietly report to the wrong office.
 */
function overrideWarning(ctx: Context, settings: Settings | null): string | null {
  const url = (ctx.env.AGENTS_COWORKERS_URL ?? '').trim().replace(/\/+$/, '');
  const token = (ctx.env.AGENTS_COWORKERS_TOKEN ?? '').trim();
  if (!url || !token || !settings || (url === settings.url && token === settings.token)) return null;
  return `AGENTS_COWORKERS_URL and AGENTS_COWORKERS_TOKEN are set in your environment (to ${url}) and win over these settings. Unset them to report here.`;
}

/** Puts this version's reporter (the core) where Codex's hooks point. The path never changes between versions. */
function installReporter(ctx: Context): void {
  mkdirSync(ctx.dataDir, { recursive: true });
  const core = new URL('./dist/', import.meta.resolve('@agents-coworkers/core/package.json'));
  cpSync(fileURLToPath(core), ctx.dataDir, { recursive: true });
  // Node reads report.js as a module only below a package.json that says so.
  writeFileSync(join(ctx.dataDir, 'package.json'), `${JSON.stringify({ type: 'module' })}\n`);
}

const UNENCRYPTED = 'uses plain http: whoever is on the network between can read your token, and use it as you';

async function acceptPlainHttp(ctx: Context, server: string, opts: Opts): Promise<void> {
  if (!isPlainHttp(server)) return;
  const warning = `${server} ${UNENCRYPTED}.`;
  if (opts.insecure) return ctx.out(`${color.yellow('!')} ${warning}`);
  const answer = await ctx.ask(`${warning}\nConnect anyway? [y/N] `);
  if (!/^y(es)?$/i.test(answer ?? ''))
    throw new Error(
      `Not connected: ${warning} Ask for its https:// address, or add --insecure if you trust the network.`,
    );
}

/** The program that opens a link, started without a shell: on Windows `cmd` would run what follows a `&` in it. */
export function browserCommand(platform: string, url: string, env: Context['env'] = {}): [string, string[]] {
  if (platform === 'darwin') return ['open', [url]];
  if (platform !== 'win32') return ['xdg-open', [url]];
  const system = win32.join(env.SystemRoot || 'C:\\Windows', 'System32');
  return [win32.join(system, 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]];
}

/** Gets this computer a token from what was pasted: a connect link, or the server's address and a token to type. */
async function signUp(ctx: Context, target: string, opts: Opts): Promise<{ url: string; token: string; who: Who }> {
  const link = readLink(target);
  if (!link) throw new Error(`${target} is not a link. It should look like https://office.example.com/connect/<code>.`);
  switch (link.kind) {
    case 'join':
      throw new Error(
        'That is an invite. Open it in a browser and join: the page then shows the command for this computer.',
      );
    case 'signin':
      throw new Error(
        'That link is for a browser: open it there. For this computer, make a connect link in your settings, under Computers.',
      );
    case 'connect': {
      if (link.code === null) throw new Error('That connect link is not complete. Copy the whole of it and try again.');
      await acceptPlainHttp(ctx, link.server, opts);
      return { url: link.server, ...(await exchange(link.server, link.code)) };
    }
    case 'address': {
      const url = await findServer(link.server);
      await acceptPlainHttp(ctx, url, opts);
      const token = await ctx.askSecret(`Your token for ${url} (starts with acw_, it is not shown): `);
      if (token === null) throw new Error('Without a setup link, run this in a terminal: it asks for your token.');
      if (!isToken(token)) throw new Error('That is not an agent token: they start with acw_. Nothing was sent.');
      const who = await whoami(url, token);
      if (!who) throw new Error('The server does not know that token.');
      return { url, token, who };
    }
  }
}

async function connect(ctx: Context, opts: Opts): Promise<void> {
  const { out } = ctx;
  let settings = readSettings(ctx);
  const target = opts._[1];
  // A new token means a new one for the agents that may write in the office, too.
  const writers = settings?.mcp?.agents ?? [];
  const reads = Boolean(opts.read || settings?.mcp?.reads);
  const mayWrite = (tool: Agent) => Boolean(opts.mcp || opts.read) || writers.includes(tool.id);

  if (target) {
    const { url, token, who } = await signUp(ctx, target, opts);
    settings = { url, token, shareTool: !opts['private-tool'] };
    writeSettings(ctx, settings);
    out(
      `${color.green('✓')} Connected as ${color.bold(who.name)} to ${color.bold(who.office)}. Saved in ${ctx.configFile}`,
    );
  } else if (!settings) {
    throw new Error('Not connected yet. Run: npx agents-coworkers connect <the setup link from the office page>');
  } else if (opts['private-tool'] && settings.shareTool !== false) {
    settings = { ...settings, shareTool: false };
    writeSettings(ctx, settings);
  }

  installReporter(ctx);

  const found: { tool: Agent; version: string }[] = [];
  for (const tool of chosenTools(opts)) {
    const version = tool.detect(ctx);
    if (version) found.push({ tool, version });
    else out(color.dim(`  ${tool.name}: not found on this computer`));
  }
  if (!found.length) {
    out('No coding agent found to connect. Install Claude Code, Codex or OpenCode, then run connect again.');
    return;
  }

  const plans = new Map<Agent, Plan>();
  const skipped: Agent[] = [];
  for (const { tool, version } of found) {
    out('');
    let plan: Plan;
    try {
      plan = tool.plan(ctx);
    } catch (error) {
      out(`${color.bold(tool.name)} (${version}): ${color.red(messageOf(error))}`);
      continue;
    }
    if (mayWrite(tool)) {
      plan.changes.push('let it write in the office chat and make requests, signed as your agent (an MCP server)');
      if (reads)
        plan.changes.push(
          'let it read the replies to requests it made, if the office allows it: what colleagues answer goes to its model',
        );
      plan.notes.push('A new session has the office tools.');
    }
    out(`${color.bold(tool.name)} (${version}), connecting it will:`);
    for (const change of plan.changes) out(`  - ${change}`);
    if (opts.yes || (await confirm(ctx, `Connect ${tool.name}?`, false))) plans.set(tool, plan);
    else skipped.push(tool);
  }
  out('');
  if (!plans.size) {
    out('Nothing changed. Run it again with --yes to connect every agent found without asking.');
    return;
  }

  const notes: string[] = [];
  for (const [tool, plan] of plans) {
    try {
      tool.apply(ctx, settings);
      if (mayWrite(tool)) settings = await letWrite(ctx, settings, tool, reads);
      out(`${color.green('✓')} ${tool.name}`);
      notes.push(...plan.notes.map((note) => `${tool.name}: ${note}`));
    } catch (error) {
      out(`${color.red('✗')} ${tool.name}: ${messageOf(error)}`);
    }
  }
  const override = overrideWarning(ctx, settings);
  if (override) notes.push(override);
  if (notes.length) {
    out('');
    for (const note of notes) out(`${color.yellow('!')} ${note}`);
  }
  if (skipped.length)
    out(`Connect the others later: npx agents-coworkers connect --only ${skipped.map((t) => t.id).join(',')}`);
  out('');
  out('Watch the office: npx agents-coworkers open');
  out('Chat with the team: /office in Claude Code and OpenCode, or npx agents-coworkers chat');
}

async function letWrite(ctx: Context, settings: Settings, tool: Agent, reads: boolean): Promise<Settings> {
  const token = settings.mcp?.token ?? (await newMcpToken(settings, reads));
  if (settings.mcp && reads && !settings.mcp.reads) {
    await setMcpReads(settings, true);
    // At once, so that `remove --read` knows of it even if the rest of this fails.
    writeSettings(ctx, { ...settings, mcp: { ...settings.mcp, reads } });
  }
  tool.mcp.add(ctx, { url: mcpUrl(settings.url), token });
  const agents = [...new Set([...(settings.mcp?.agents ?? []), tool.id])];
  const now = { ...settings, mcp: { token, agents, ...(reads ? { reads } : {}) } };
  writeSettings(ctx, now);
  return now;
}

/** Without any agent left to use it, the token ends too. */
async function stopWriting(ctx: Context, tool: Agent): Promise<boolean> {
  if (tool.detect(ctx)) tool.mcp.remove(ctx);
  const settings = readSettings(ctx);
  if (!settings?.mcp?.agents.includes(tool.id)) return false;
  const { mcp, ...rest } = settings;
  const agents = mcp.agents.filter((id) => id !== tool.id);
  writeSettings(ctx, agents.length > 0 ? { ...rest, mcp: { ...mcp, agents } } : rest);
  if (agents.length === 0) await endMcpToken(settings);
  return true;
}

async function status(ctx: Context): Promise<void> {
  const { out } = ctx;
  const settings = readSettings(ctx);
  if (!settings) {
    out('Not connected. Run: npx agents-coworkers connect <setup link>');
  } else {
    let line: string;
    try {
      const who = await whoami(settings.url, settings.token);
      line = who
        ? `${color.bold(who.name)} in ${color.bold(who.office)} at ${settings.url}`
        : color.red(`${settings.url} does not know this token any more`);
    } catch (error) {
      line = color.red(messageOf(error));
    }
    out(`Office:   ${line}`);
    if (isPlainHttp(settings.url)) out(`${color.yellow('!')} ${settings.url} ${UNENCRYPTED}`);
    out(`Settings: ${ctx.configFile}${settings.shareTool === false ? ' (which agent you use is kept private)' : ''}`);
    out(`Reporter: ${existsSync(ctx.reporter) ? ctx.reporter : color.red('missing: run connect again')}`);
    const override = overrideWarning(ctx, settings);
    if (override) out(`${color.yellow('!')} ${override}`);
  }
  for (const tool of AGENTS) {
    const version = tool.detect(ctx);
    const mcp = settings?.mcp?.agents.includes(tool.id)
      ? `, may write in the office${settings.mcp.reads ? ' and read replies' : ''}`
      : '';
    out(`${tool.name.padEnd(12)} ${version ? tool.status(ctx) + mcp : color.dim('not found')}`);
  }
}

async function open(ctx: Context, opts: Opts): Promise<void> {
  const settings = readSettings(ctx);
  if (!settings) throw new Error('Not connected. Run: npx agents-coworkers connect <setup link>');
  const link = await loginLink(settings.url, settings.token);
  ctx.out(`${link.url}`);
  ctx.out(color.dim(`Works once, for ${Math.round(link.expiresIn / 60)} minutes, and signs that browser in as you.`));
  if (opts.print) return;
  const [command, args] = browserCommand(ctx.platform, link.url, ctx.env);
  try {
    spawn(command, args, { stdio: 'ignore', detached: true })
      .on('error', () => {})
      .unref();
  } catch {
    // printing it is enough
  }
}

/** For all agents of this computer, as they share the token. */
async function stopReading(ctx: Context): Promise<void> {
  const settings = readSettings(ctx);
  if (!settings?.mcp?.reads) return ctx.out('Your agents could not read replies.');
  await setMcpReads(settings, false);
  const { reads: _, ...mcp } = settings.mcp;
  writeSettings(ctx, { ...settings, mcp });
  ctx.out(`${color.green('✓')} Your agents can no longer read replies. They can still write in the office.`);
}

async function remove(ctx: Context, opts: Opts): Promise<void> {
  const { out } = ctx;
  if (opts.read && !opts.mcp) return stopReading(ctx);
  const tools = chosenTools(opts);
  if (
    !opts.yes &&
    !(await confirm(
      ctx,
      opts.mcp
        ? `Stop ${tools.map((t) => t.name).join(', ')} from writing in the office?`
        : `Remove agents-coworkers from ${tools.map((t) => t.name).join(', ')}${opts.only ? '' : ', and its settings'}?`,
      false,
    ))
  ) {
    out('Nothing changed. Run it again with --yes to skip this question.');
    return;
  }
  for (const tool of tools) {
    if (!tool.detect(ctx) && tool.id === 'claude') {
      out(color.dim(`  ${tool.name}: not found`));
      continue;
    }
    try {
      if (await stopWriting(ctx, tool)) {
        out(`${color.green('✓')} ${tool.name}: can no longer write in the office`);
      } else if (opts.mcp) out(color.dim(`  ${tool.name}: could not write in the office`));
    } catch (error) {
      out(`${color.red('✗')} ${tool.name}: ${messageOf(error)}`);
    }
    if (opts.mcp) continue;
    try {
      out(
        tool.remove(ctx) ? `${color.green('✓')} ${tool.name}: removed` : color.dim(`  ${tool.name}: nothing to remove`),
      );
    } catch (error) {
      out(`${color.red('✗')} ${tool.name}: ${messageOf(error)}`);
    }
  }
  if (!opts.only && !opts.mcp) {
    rmSync(ctx.configFile, { force: true });
    rmSync(ctx.dataDir, { recursive: true, force: true });
    out(`${color.green('✓')} settings and reporter removed`);
  }
}

export async function main(argv: string[], ctx: Context = makeContext()): Promise<void> {
  const opts = flags(argv);
  const command = opts._[0];
  if (opts.version) return ctx.out(pkg.version);
  switch (command) {
    case 'connect':
      return connect(ctx, opts);
    case 'status':
      return status(ctx);
    case 'chat':
      return chat(ctx, readSettings(ctx), opts._.slice(1));
    case 'open':
      return open(ctx, opts);
    case 'remove':
      return remove(ctx, opts);
    case 'init':
      init(ctx, {
        dir: opts._[1],
        name: opts.name,
        open: Boolean(opts.open),
        port: Number(opts.port ?? 3000),
        image: opts.image || pkg.agentsCoworkers?.image,
        force: Boolean(opts.force),
      });
      return;
    default:
      ctx.out(HELP);
      if (command && command !== 'help') process.exitCode = 1;
  }
}

const direct =
  process.argv[1] && fileURLToPath(import.meta.url) === (await import('node:fs')).realpathSync(process.argv[1]);
if (direct) {
  main(process.argv.slice(2))
    .then(() => {
      // The chat's last long poll may still be open: no need to wait for it.
      if (process.argv[2] === 'chat') process.exit(process.exitCode ?? 0);
    })
    .catch((error) => {
      process.stderr.write(`${color.red('Error:')} ${messageOf(error)}\n`);
      process.exitCode = 1;
    });
}
