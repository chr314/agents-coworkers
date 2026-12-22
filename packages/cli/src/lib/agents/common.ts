import type { Context, Settings } from '../common.ts';

/** Every file and hook this package writes carries this, so it can find its own again. */
export const MARK = 'agents-coworkers';

export const versionOf = (ctx: Context, program: string): string | null => {
  const { status, stdout } = ctx.run(program, ['--version']);
  return status === 0 ? (stdout.trim().split('\n')[0] ?? null) : null;
};

/** What connect will change for an agent, and what the person should do afterwards. */
export type Plan = { changes: string[]; notes: string[] };

export type Agent = {
  id: string;
  name: string;
  /** Its version, or null when it is not installed. */
  detect(ctx: Context): string | null;
  plan(ctx: Context): Plan;
  apply(ctx: Context, settings: Settings): void;
  /** False when there was nothing to remove. */
  remove(ctx: Context): boolean;
  status(ctx: Context): string;
  /** Points the agent at the server's MCP address, so it may write in the office. Only `--mcp` adds it. */
  mcp: {
    /** Can run twice. */
    add(ctx: Context, to: McpAccess): void;
    remove(ctx: Context): void;
  };
};

export type McpAccess = { url: string; token: string };

/** Runs an agent's own program, and says what it said when that fails. */
export function must(ctx: Context, program: string, args: string[]): void {
  const { status, stdout, stderr } = ctx.run(program, args);
  if (status !== 0)
    throw new Error(`${program} ${args.slice(0, 2).join(' ')} failed: ${(stderr || stdout).trim().split('\n').at(-1)}`);
}
