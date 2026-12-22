import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Settings = { url: string; token: string; shareTool: boolean };
export type Env = Readonly<Record<string, string | undefined>>;

export function configDir(env: Env = process.env, platform: string = process.platform, home = homedir()): string {
  if (env.AGENTS_COWORKERS_CONFIG_DIR) return env.AGENTS_COWORKERS_CONFIG_DIR;
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'agents-coworkers');
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'agents-coworkers');
}

export const configFile = (env: Env = process.env, platform: string = process.platform, home = homedir()): string =>
  join(configDir(env, platform, home), 'config.json');

function readConfig(env: Env): Record<string, unknown> {
  try {
    const value = JSON.parse(readFileSync(configFile(env), 'utf8'));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

/**
 * What `connect --mcp` saves: a token for the server's MCP address, and the agents that may use it.
 * `reads`: they may read replies too, which the server decides by the token; here it is a note of that.
 */
export type Mcp = { token: string; agents: string[]; reads?: boolean };

export const mcpUrl = (server: string): string => `${server.replace(/\/+$/, '')}/mcp`;

/** Only from the file: `connect --mcp` is the one way to switch this on. */
export function loadMcp(env: Env = process.env): (Omit<Mcp, 'reads'> & { url: string }) | null {
  const { url, mcp } = readConfig(env);
  const { token, agents } = (mcp ?? {}) as Partial<Record<keyof Mcp, unknown>>;
  if (!clean(url) || !clean(token) || !Array.isArray(agents)) return null;
  return { url: mcpUrl(clean(url)), token: clean(token), agents: agents.map(String) };
}

const clean = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function loadSettings(env: Env = process.env): Settings {
  const file = readConfig(env);
  const sources: [unknown, unknown][] = [
    [env.CLAUDE_PLUGIN_OPTION_SERVER_URL, env.CLAUDE_PLUGIN_OPTION_TOKEN],
    [env.AGENTS_COWORKERS_URL, env.AGENTS_COWORKERS_TOKEN],
    [file.url, file.token],
  ];
  const cleaned = sources.map(([u, t]): [string, string] => [clean(u), clean(t)]);
  const [url, token] = cleaned.find(([u, t]) => u && t) ?? ['', ''];
  const shareTool =
    env.AGENTS_COWORKERS_SHARE_TOOL !== undefined ? env.AGENTS_COWORKERS_SHARE_TOOL !== '0' : file.shareTool !== false;
  return { url: url.replace(/\/+$/, ''), token, shareTool };
}
