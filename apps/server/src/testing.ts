import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServerMessage } from '@agents-coworkers/protocol';
import { type Config, loadConfig } from './config.ts';
import { createServer } from './server.ts';

const REPO_PACK = fileURLToPath(new URL('../../../packs/default', import.meta.url));

/** A pack folder with the real rooms and lines, and stand-ins for the art the server never reads. */
export function scratchPacks(): { dir: string; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'acw-packs-'));
  const pack = join(dir, 'default');
  mkdirSync(pack);
  for (const part of ['pack.json', 'rooms', 'lines'])
    cpSync(join(REPO_PACK, part), join(pack, part), { recursive: true });
  for (const file of [
    'furniture/furniture.json',
    'logos/logos.atlas.json',
    'characters/human.json',
    'characters/robot.json',
  ]) {
    mkdirSync(join(pack, file, '..'), { recursive: true });
    writeFileSync(join(pack, file), '{}');
  }
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

export function testServer(env: Record<string, string> = {}, config: Partial<Config> = {}) {
  const packs = scratchPacks();
  let clock = 1_700_000_000_000;
  const logs: string[] = [];
  const parts = createServer(
    {
      ...loadConfig({ DATA_DIR: ':memory:', ...env }),
      packsDir: packs.dir,
      webDist: join(packs.dir, 'no-web'),
      ...config,
    },
    { now: () => clock, log: (line) => logs.push(line) },
  );
  const heard: ServerMessage[] = [];
  const main = parts.ctx.offices.bySlug(parts.ctx.config.mainSlug);
  if (main) parts.ctx.live.subscribe(main.id, (m) => heard.push(m));

  return {
    ...parts,
    heard,
    logs,
    tick: (ms: number) => {
      clock += ms;
    },
    /** A browser: keeps its cookies, and says its requests come from the site's own pages. */
    browser: () => client(parts.app, true),
    tool: (token?: string) => client(parts.app, false, token),
    done: packs.done,
  };
}

type App = ReturnType<typeof createServer>['app'];

function client(app: App, browser: boolean, token?: string) {
  const cookies = new Map<string, string>();
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const h: Record<string, string> = { ...headers };
    if (browser) h['sec-fetch-site'] = h['sec-fetch-site'] ?? 'same-origin';
    if (token) h.authorization = `Bearer ${token}`;
    if (cookies.size > 0) h.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload: string | Uint8Array | undefined;
    if (body instanceof Uint8Array) payload = body;
    else if (body !== undefined) {
      payload = JSON.stringify(body);
      h['content-type'] = 'application/json';
    }
    const res = await app.request(`http://office.test${path}`, { method, headers: h, body: payload });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const [name, value] = pair!.split('=');
      if (/max-age=0/i.test(line) || value === '') cookies.delete(name!);
      else cookies.set(name!, value!);
    }
    const text = await res.text();
    // biome-ignore lint/suspicious/noExplicitAny: tests read whatever the server answered
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, json, res };
  };
  return {
    cookies,
    get: (path: string, headers?: Record<string, string>) => call('GET', path, undefined, headers),
    post: (path: string, body?: unknown, headers?: Record<string, string>) => call('POST', path, body ?? {}, headers),
    put: (path: string, body?: unknown) => call('PUT', path, body ?? {}),
    patch: (path: string, body?: unknown) => call('PATCH', path, body ?? {}),
    del: (path: string) => call('DELETE', path),
  };
}

export const codeOf = (url: string) => url.split('/').at(-1)!;

/** As much of a PNG as the server looks at; another `mark` makes another picture. */
export function png(mark = 0): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(40);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, 32);
  new DataView(bytes.buffer).setUint32(20, 16);
  bytes[39] = mark;
  return bytes;
}
