/**
 * OpenCode loads the plugin folder by itself, so nothing in the person's
 * opencode.json changes. When that file already loads the npm package, it is
 * left to do so: both would report every session twice.
 */
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Context } from '../common.ts';
import { MARK, type Plan, versionOf } from './common.ts';

export const PACKAGE = '@agents-coworkers/opencode';

const isOursDir = (dir: string): boolean => {
  try {
    const { name } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return name === PACKAGE;
  } catch {
    return false;
  }
};

export const opencode = {
  id: 'opencode',
  name: 'OpenCode',
  detect: (ctx: Context) => versionOf(ctx, 'opencode'),
  dir: (ctx: Context): string => join(ctx.opencodeConfig, 'plugins', MARK),

  fromNpm(ctx: Context): string | null {
    for (const name of ['opencode.json', 'opencode.jsonc']) {
      const file = join(ctx.opencodeConfig, name);
      if (existsSync(file) && readFileSync(file, 'utf8').includes(`"${PACKAGE}`)) return file;
    }
    return null;
  },

  plan(ctx: Context): Plan {
    const npm = opencode.fromNpm(ctx);
    if (npm) return { changes: [`nothing: ${npm} loads the ${PACKAGE} package already`], notes: ['Restart OpenCode.'] };
    const changes = [`add the plugin folder ${opencode.dir(ctx)} (status, and the /office chat)`];
    return { changes, notes: ['Restart OpenCode to load it.'] };
  },

  apply(ctx: Context): void {
    if (opencode.fromNpm(ctx)) return;
    const dir = opencode.dir(ctx);
    if (existsSync(dir) && !isOursDir(dir)) throw new Error(`${dir} exists and is not ours: left alone.`);
    rmSync(dir, { recursive: true, force: true });
    cpSync(new URL('opencode/', ctx.assets), dir, { recursive: true });
  },

  remove(ctx: Context): boolean {
    const dir = opencode.dir(ctx);
    if (!existsSync(dir) || !isOursDir(dir)) return false;
    rmSync(dir, { recursive: true, force: true });
    return true;
  },

  status(ctx: Context): string {
    if (opencode.fromNpm(ctx)) return `connected (the ${PACKAGE} package)`;
    return isOursDir(opencode.dir(ctx)) ? 'connected' : 'not connected';
  },

  /** The plugin sees in the settings file that it may add the server, and does so while OpenCode runs. */
  mcp: { add(): void {}, remove(): void {} },
};
