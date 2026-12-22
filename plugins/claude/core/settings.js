import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
export function configDir(env = process.env, platform = process.platform, home = homedir()) {
    if (env.AGENTS_COWORKERS_CONFIG_DIR)
        return env.AGENTS_COWORKERS_CONFIG_DIR;
    if (platform === 'win32')
        return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'agents-coworkers');
    return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'agents-coworkers');
}
export const configFile = (env = process.env, platform = process.platform, home = homedir()) => join(configDir(env, platform, home), 'config.json');
function readConfig(env) {
    try {
        const value = JSON.parse(readFileSync(configFile(env), 'utf8'));
        return value && typeof value === 'object' ? value : {};
    }
    catch {
        return {};
    }
}
export const mcpUrl = (server) => `${server.replace(/\/+$/, '')}/mcp`;
/** Only from the file: `connect --mcp` is the one way to switch this on. */
export function loadMcp(env = process.env) {
    const { url, mcp } = readConfig(env);
    const { token, agents } = (mcp ?? {});
    if (!clean(url) || !clean(token) || !Array.isArray(agents))
        return null;
    return { url: mcpUrl(clean(url)), token: clean(token), agents: agents.map(String) };
}
const clean = (value) => (typeof value === 'string' ? value.trim() : '');
export function loadSettings(env = process.env) {
    const file = readConfig(env);
    const sources = [
        [env.CLAUDE_PLUGIN_OPTION_SERVER_URL, env.CLAUDE_PLUGIN_OPTION_TOKEN],
        [env.AGENTS_COWORKERS_URL, env.AGENTS_COWORKERS_TOKEN],
        [file.url, file.token],
    ];
    const cleaned = sources.map(([u, t]) => [clean(u), clean(t)]);
    const [url, token] = cleaned.find(([u, t]) => u && t) ?? ['', ''];
    const shareTool = env.AGENTS_COWORKERS_SHARE_TOOL !== undefined ? env.AGENTS_COWORKERS_SHARE_TOOL !== '0' : file.shareTool !== false;
    return { url: url.replace(/\/+$/, ''), token, shareTool };
}
