/**
 * The plugin comes from the project's GitHub marketplace, where Claude Code can
 * update it by itself for those who switch that on; when GitHub cannot be reached,
 * from the copy this package carries. The token goes into Claude Code's secret store.
 */
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Context, Settings } from '../common.ts';
import { MARK, type McpAccess, type Plan, versionOf } from './common.ts';

export const PLUGIN_ID = 'agents-coworkers@agents-coworkers';
export const REPO = 'chr314/agents-coworkers';
/** A plugin of its own: one with an MCP server and no address yet would show as broken to everybody else. */
export const MCP_PLUGIN_ID = 'agents-coworkers-mcp@agents-coworkers';
/** Only the marketplace file and these plugins are checked out, not the whole repository. */
const SPARSE = ['--sparse', '.claude-plugin', 'plugins/claude', 'plugins/claude-mcp'];

type Marketplace = { name?: string; repo?: string; path?: string };
type InstalledPlugin = { id?: string };

const claudeJson = (ctx: Context, args: string[], input?: string) => {
  const { status, stdout, stderr } = ctx.run('claude', [...args, '--json'], input);
  const last = stdout.trim().split('\n').at(-1) ?? '';
  let data: unknown = null;
  try {
    data = JSON.parse(stdout.trim().startsWith('[') ? stdout : last);
  } catch {
    // not JSON
  }
  return { ok: status === 0, data, error: (stderr || stdout).trim().split('\n').at(-1) };
};

function market(ctx: Context): { theirs: Marketplace | null; ours: boolean } {
  const markets = claudeJson(ctx, ['plugin', 'marketplace', 'list']).data;
  const theirs = Array.isArray(markets) ? ((markets as Marketplace[]).find((m) => m.name === MARK) ?? null) : null;
  const ours = !theirs || theirs.repo === REPO || theirs.path === claude.marketplace(ctx);
  return { theirs, ours };
}

export const claude = {
  id: 'claude',
  name: 'Claude Code',
  detect: (ctx: Context) => versionOf(ctx, 'claude'),

  marketplace: (ctx: Context): string => join(ctx.dataDir, 'claude'),

  installed(ctx: Context, id = PLUGIN_ID): InstalledPlugin | null {
    const { data } = claudeJson(ctx, ['plugin', 'list']);
    return Array.isArray(data) ? ((data as InstalledPlugin[]).find((p) => p.id === id) ?? null) : null;
  },

  plan(ctx: Context): Plan & { own: boolean } {
    const { theirs, ours } = market(ctx);
    const source = !theirs
      ? `install the agents-coworkers plugin from github.com/${REPO}`
      : theirs.repo === REPO
        ? `update the agents-coworkers plugin from github.com/${REPO}`
        : ours
          ? `update the agents-coworkers plugin from ${claude.marketplace(ctx)}`
          : 'keep the agents-coworkers plugin from where it was installed before';
    return {
      changes: [
        source,
        "save the server address and your token in its settings (the token in Claude Code's secret store)",
      ],
      notes: claude.installed(ctx) ? [] : ['Start a new Claude Code session to load it.'],
      own: ours,
    };
  },

  apply(ctx: Context, settings: Settings): void {
    const { theirs, ours } = market(ctx);
    if (!theirs) {
      const fromGitHub = claudeJson(ctx, ['plugin', 'marketplace', 'add', REPO, ...SPARSE]);
      if (!fromGitHub.ok) claude.addCarried(ctx);
    } else if (ours && theirs.path === claude.marketplace(ctx)) {
      // Installed from the carried copy before: this version's copy replaces it.
      rmSync(claude.marketplace(ctx), { recursive: true, force: true });
      cpSync(new URL('claude/', ctx.assets), claude.marketplace(ctx), { recursive: true });
      claudeJson(ctx, ['plugin', 'marketplace', 'update', MARK]);
    } else if (ours) {
      claudeJson(ctx, ['plugin', 'marketplace', 'update', MARK]);
    }
    claude.install(ctx, PLUGIN_ID, { server_url: settings.url, token: settings.token });
  },

  install(ctx: Context, id: string, options: Record<string, string>): void {
    const step = claude.installed(ctx, id) ? ['plugin', 'update', id] : ['plugin', 'install', id];
    const done = claudeJson(ctx, step);
    if (!done.ok) throw new Error(`claude ${step.slice(0, 2).join(' ')} failed: ${done.error}`);
    // Tokens go in on stdin, never on a command line.
    const saved = claudeJson(ctx, ['plugin', 'configure', id, '--values-stdin'], JSON.stringify(options));
    if (!saved.ok) throw new Error(`claude plugin configure failed: ${saved.error}`);
  },

  uninstall(ctx: Context, id: string): boolean {
    if (!claude.installed(ctx, id)) return false;
    const gone = claudeJson(ctx, ['plugin', 'uninstall', id]);
    if (!gone.ok) throw new Error(`claude plugin uninstall failed: ${gone.error}`);
    return true;
  },

  addCarried(ctx: Context): void {
    rmSync(claude.marketplace(ctx), { recursive: true, force: true });
    cpSync(new URL('claude/', ctx.assets), claude.marketplace(ctx), { recursive: true });
    const added = claudeJson(ctx, ['plugin', 'marketplace', 'add', claude.marketplace(ctx)]);
    if (!added.ok) throw new Error(`claude plugin marketplace add failed: ${added.error}`);
  },

  remove(ctx: Context): boolean {
    if (!claude.uninstall(ctx, PLUGIN_ID)) return false;
    const { theirs, ours } = market(ctx);
    if (theirs && ours) claudeJson(ctx, ['plugin', 'marketplace', 'remove', MARK]);
    rmSync(claude.marketplace(ctx), { recursive: true, force: true });
    return true;
  },

  status: (ctx: Context): string => (claude.installed(ctx) ? 'connected' : 'not connected'),

  mcp: {
    add: (ctx: Context, { url, token }: McpAccess): void => claude.install(ctx, MCP_PLUGIN_ID, { url, token }),
    remove(ctx: Context): void {
      claude.uninstall(ctx, MCP_PLUGIN_ID);
    },
  },
};
