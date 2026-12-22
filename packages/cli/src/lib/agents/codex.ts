/**
 * The hook command never changes between versions (the reporter stays at one
 * path), because Codex asks to trust a hook again whenever its command does.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { codexHooks } from '@agents-coworkers/core/adapters/codex';
import { type Context, messageOf, modeOf, readJson, writeFileAtomic } from '../common.ts';
import { MARK, type McpAccess, must, type Plan, versionOf } from './common.ts';

/** Codex's hooks.json: whatever else is in it is the person's, and kept as it is. */
type HooksFile = { hooks?: Record<string, unknown>; [field: string]: unknown };

const isOurs = (group: unknown): boolean => {
  const hooks = (group as { hooks?: unknown } | null)?.hooks;
  return (
    Array.isArray(hooks) &&
    hooks.some(
      (h) =>
        typeof h?.command === 'string' && (h.command.includes(MARK) || /report\.m?js"? --tool codex$/.test(h.command)),
    )
  );
};

function withoutOurs(hooks: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [event, groups] of Object.entries(hooks ?? {})) {
    const kept = Array.isArray(groups) ? groups.filter((g) => !isOurs(g)) : groups;
    if (!Array.isArray(kept) || kept.length) out[event] = kept;
  }
  return out;
}

/** The table as `mcp.add` wrote it, when nobody has added to it: another table follows, or nothing. */
const OURS = new RegExp(
  `(^|\\n)\\n?\\[mcp_servers\\.${MARK}\\]\\nurl = .*\\nhttp_headers_helper = .*\\n(?=\\s*(?:\\[|$))`,
);

export const codex = {
  id: 'codex',
  name: 'Codex',
  detect: (ctx: Context) => versionOf(ctx, 'codex'),
  file: (ctx: Context): string => join(ctx.codexHome, 'hooks.json'),
  backup: (ctx: Context): string => `${codex.file(ctx)}.before-${MARK}`,

  command: (ctx: Context): string => `node "${ctx.reporter}" --tool codex`,

  plan(ctx: Context): Plan {
    const notes = [
      'Codex runs a new hook only once you trust it: open Codex, type /hooks and trust the agents-coworkers ones.',
      'Codex has no chat pane: use npx agents-coworkers chat beside it.',
    ];
    const toml = join(ctx.codexHome, 'config.toml');
    const config = existsSync(toml) ? readFileSync(toml, 'utf8') : '';
    if (/^\s*\[features\][^[]*^\s*hooks\s*=\s*false/m.test(config))
      notes.push(
        'Hooks are switched off in your Codex config.toml ([features] hooks = false): switch them on, or nothing is reported.',
      );
    if (/^\s*\[\[?hooks[.\]]/m.test(config))
      notes.push('Your config.toml has hooks of its own: Codex loads both and warns once at start.');
    const count = Object.keys(codexHooks('')).length;
    return {
      changes: [
        `add ${count} hooks to ${codex.file(ctx)}${existsSync(codex.file(ctx)) ? ` (a copy of it is kept as ${codex.backup(ctx)})` : ''}`,
      ],
      notes,
    };
  },

  apply(ctx: Context): void {
    const file = codex.file(ctx);
    const current = readJson<HooksFile>(file, {});
    if (existsSync(file) && !existsSync(codex.backup(ctx)))
      writeFileAtomic(codex.backup(ctx), readFileSync(file, 'utf8'), modeOf(file));
    const hooks = withoutOurs(current.hooks);
    for (const [event, groups] of Object.entries(codexHooks(codex.command(ctx)))) {
      const theirs = hooks[event];
      hooks[event] = [...(Array.isArray(theirs) ? theirs : []), ...groups];
    }
    writeFileAtomic(file, `${JSON.stringify({ ...current, hooks }, null, 2)}\n`, modeOf(file));
  },

  remove(ctx: Context): boolean {
    const file = codex.file(ctx);
    if (!existsSync(file)) return false;
    const current = readJson<HooksFile>(file, {});
    const before = JSON.stringify(current.hooks ?? {});
    const hooks = withoutOurs(current.hooks);
    if (JSON.stringify(hooks) === before) return false;
    const rest: HooksFile = { ...current, hooks };
    if (!Object.keys(hooks).length) delete rest.hooks;
    if (!Object.keys(rest).length) rmSync(file);
    else writeFileAtomic(file, `${JSON.stringify(rest, null, 2)}\n`, modeOf(file));
    return true;
  },

  status(ctx: Context): string {
    try {
      const hooks = readJson<HooksFile>(codex.file(ctx), {}).hooks ?? {};
      return Object.values(hooks).some((groups) => Array.isArray(groups) && groups.some(isOurs))
        ? 'connected (trust the hooks with /hooks in Codex)'
        : 'not connected';
    } catch (error) {
      return messageOf(error);
    }
  },

  mcp: {
    /** Written here because `codex mcp add` has no option for the helper, which keeps the token out of this file. */
    add(ctx: Context, { url }: McpAccess): void {
      codex.mcp.remove(ctx);
      const file = join(ctx.codexHome, 'config.toml');
      const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
      const helper = `node "${join(ctx.dataDir, 'mcp-headers.js')}" "${ctx.configDir}"`;
      // A JSON string is a TOML string too.
      const table = `[mcp_servers.${MARK}]\nurl = ${JSON.stringify(url)}\nhttp_headers_helper = ${JSON.stringify(helper)}\n`;
      writeFileAtomic(file, `${before.trimEnd()}${before.trim() ? '\n\n' : ''}${table}`, modeOf(file));
      if (codex.mcp.has(ctx)) return;
      if (before) writeFileAtomic(file, before, modeOf(file));
      else rmSync(file);
      throw new Error(`${file} did not take the MCP server, so it is as it was.`);
    },
    has: (ctx: Context): boolean => ctx.run('codex', ['mcp', 'get', MARK]).status === 0,
    remove(ctx: Context): void {
      const file = join(ctx.codexHome, 'config.toml');
      const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
      // `codex mcp remove` takes the comments above the table with it, which are somebody's own.
      const rest = before.replace(OURS, (_, start: string) => (start ? '\n' : ''));
      if (rest !== before) writeFileAtomic(file, rest, modeOf(file));
      if (codex.mcp.has(ctx)) must(ctx, 'codex', ['mcp', 'remove', MARK]);
    },
  },
};
