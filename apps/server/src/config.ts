import { fileURLToPath } from 'node:url';
import { isSlug } from '@agents-coworkers/protocol';

export class ConfigError extends Error {}

const yes = (value: string | undefined) => ['1', 'true', 'yes'].includes((value ?? '').trim().toLowerCase());

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const problems: string[] = [];
  const num = (name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number => {
    const value = env[name];
    if (value === undefined || value.trim() === '') return fallback;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > max) {
      problems.push(`${name}=${value}: needs a number from 0 to ${max}`);
      return fallback;
    }
    return n;
  };
  const mode = (value: string | undefined): 'single' | 'open' => {
    const v = (value ?? '').trim().toLowerCase();
    if (v === 'open') return 'open';
    if (v !== '' && v !== 'single') problems.push(`OFFICES=${value}: needs single or open`);
    return 'single';
  };
  const proxies = (value: string | undefined): number => {
    const v = (value ?? '').trim().toLowerCase();
    if (['', 'false', 'no'].includes(v)) return 0;
    if (yes(v)) return 1;
    if (/^\d$/.test(v)) return Number(v);
    problems.push(`TRUST_PROXY=${value}: needs how many proxies are in front, from 0 to 9`);
    return 0;
  };
  const demo = (value: string | undefined): boolean | string => {
    const v = (value ?? '').trim().toLowerCase();
    if (['', '0', 'false', 'no', 'off'].includes(v)) return false;
    if (yes(v)) return true;
    if (!isSlug(v)) problems.push(`DEMO=${value}: needs 1, or the address of a demo office, such as demo`);
    return v;
  };
  const config = {
    port: num('PORT', 3000, 65_535),
    /** The port of the machine that a container's port is published on, set by the compose file; 0: none. */
    publishedPort: num('PUBLISHED_PORT', 0, 65_535),
    dataDir: env.DATA_DIR ?? './data',
    webDist: env.WEB_DIST ?? fileURLToPath(new URL('../../web/dist', import.meta.url)),
    packsDir: env.PACKS_DIR ?? fileURLToPath(new URL('../../../packs', import.meta.url)),
    /** Used for links the server prints or hands out; otherwise taken from each request. */
    publicUrl: (env.PUBLIC_URL ?? '').trim().replace(/\/+$/, ''),
    /** single: one office, shown at `/`. open: anyone can make an office on the front page. */
    offices: mode(env.OFFICES),
    mainSlug: (env.OFFICE_SLUG ?? 'main').trim() || 'main',
    /** A fixed invite code for the main office, for setups without the owner pages. */
    inviteCode: (env.INVITE_CODE ?? '').trim(),
    maxOffices: num('MAX_OFFICES', 200),
    officesPerIpPerHour: num('OFFICES_PER_IP_PER_HOUR', 3),
    /** An office nothing has happened in for this long is removed. 0 keeps them for ever. */
    officeIdleMs: num('OFFICE_IDLE_DAYS', 60) * 86_400_000,
    sessionMs: num('SESSION_DAYS', 30) * 86_400_000,
    screenMs: num('SCREEN_DAYS', 365) * 86_400_000,
    /** How many reverse proxies a request passes; 0 believes no X-Forwarded-* header. */
    trustProxy: proxies(env.TRUST_PROXY),
    maxMembers: num('MAX_MEMBERS', 30),
    pluginSource: (env.PLUGIN_SOURCE ?? '').trim(),
    /** true: a pretend team in every office. An address: one public office for them, which the server makes there. */
    demo: demo(env.DEMO),
    /** The command the join page shows; empty means the published package at this server's version. */
    connectCommand: (env.CONNECT_COMMAND ?? '').trim(),
    staleMs: num('STALE_MINUTES', 20) * 60_000,
    expireMs: num('EXPIRE_MINUTES', 180) * 60_000,
    quietExpireMs: num('QUIET_EXPIRE_MINUTES', 45) * 60_000,
    ratePerMinute: num('RATE_PER_MINUTE', 600),
    chatPerMinute: num('CHAT_PER_MINUTE', 20),
    maxSessionsPerPerson: num('MAX_SESSIONS_PER_PERSON', 24),
    maxRoomsPerOffice: num('MAX_ROOMS_PER_OFFICE', 20),
    maxAssetsPerOffice: num('MAX_ASSETS_PER_OFFICE', 60),
    maxAssetBytes: num('MAX_ASSET_KB', 256, 10_240) * 1024,
    streamsPerOffice: num('STREAMS_PER_OFFICE', 50),
    streamsPerAddress: num('STREAMS_PER_ADDRESS', 20),
  };
  if (config.publicUrl && !/^https?:\/\/[^/]/i.test(config.publicUrl))
    problems.push(`PUBLIC_URL=${config.publicUrl}: needs an address like https://office.example.com`);
  if (config.demo === config.mainSlug)
    problems.push(`DEMO=${config.demo}: that is the address of the server's own office (OFFICE_SLUG)`);
  if (problems.length > 0) throw new ConfigError(`Some settings are not right:\n  ${problems.join('\n  ')}`);
  return config;
}

export type Config = ReturnType<typeof loadConfig>;

/** Where to open this server, for links printed with no request to take the address from. */
export const printedBase = (config: Config, port = config.port): string =>
  config.publicUrl || `http://localhost:${config.publishedPort || port}`;

export const loadConfigOrExit = (): Config => orExit(() => loadConfig());

/** A setting that is not right is told in a line, not in a stack trace. */
export function orExit<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}
