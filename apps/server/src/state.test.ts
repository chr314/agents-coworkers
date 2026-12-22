import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError } from './config.ts';
import { DB_FILE } from './db/client.ts';
import { removeUnusedAccounts, tidy } from './jobs.ts';
import { codeOf, testServer } from './testing.ts';

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup.reverse()) done();
  cleanup = [];
});

/** One data folder, and a server started on it again and again with other settings. */
function restarts() {
  const parent = mkdtempSync(join(tmpdir(), 'acw-state-'));
  cleanup.push(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, 'data');
  const start = (env: Record<string, string> = {}) => {
    const s = testServer({ DATA_DIR: dir, ...env });
    cleanup.push(s.done);
    return s;
  };
  return { dir, start };
}

describe('the main office', () => {
  test('is the same office after OFFICE_SLUG changes', () => {
    const { start } = restarts();
    const before = start().ctx.offices.bySlug('main')!;
    const { ctx } = start({ OFFICE_SLUG: 'hq' });
    expect(ctx.offices.bySlug('hq')?.id).toBe(before.id);
    expect(ctx.offices.count()).toBe(1);
  });

  test('is never one that a stranger made at its address while the server was open', async () => {
    const { start } = restarts();
    const open = start({ OFFICES: 'open' });
    const made = await open.browser().post('/api/offices', { name: 'Mine', slug: 'hq', you: { name: 'Eve' } });
    expect(made.status).toBe(201);
    expect(() => start({ OFFICE_SLUG: 'hq' })).toThrow(ConfigError);
    expect(() => start({ OFFICE_SLUG: 'hq' })).toThrow(/made by somebody else \(owners: Eve\)/);
    expect(start({ OFFICE_SLUG: 'ours' }).ctx.offices.bySlug('ours')?.createdBy).toBeNull();
  });
});

test('INVITE_CODE opens the office once: an owner who switches invites off is not overruled at the next start', async () => {
  const { start } = restarts();
  const env = { INVITE_CODE: 'come-on-in-please' };
  const first = start(env);
  const ada = first.browser();
  await ada.post('/api/signin', { code: first.claim, you: { name: 'Ada' } });
  expect((await first.browser().get('/api/offices/main/join/come-on-in-please')).status).toBe(200);
  await ada.del('/api/offices/main/invite');

  expect((await start(env).browser().get('/api/offices/main/join/come-on-in-please')).status).toBe(404);
  const other = start({ INVITE_CODE: 'another-code-entirely' });
  expect((await other.browser().get('/api/offices/main/join/another-code-entirely')).status).toBe(200);
});

test('a new data folder and its database are for the server’s own user only', () => {
  const { dir, start } = restarts();
  start();
  expect(statSync(dir).mode & 0o777).toBe(0o700);
  for (const file of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`])
    expect([file, statSync(join(dir, file)).mode & 0o777]).toEqual([file, 0o600]);
});

test('what nobody ever used is tidied away: an office after a week, then its maker’s account', async () => {
  const s = testServer({ OFFICES: 'open' });
  cleanup.push(s.done);
  const DAY = 86_400_000;
  const used = s.browser();
  await used.post('/api/offices', { name: 'Used', slug: 'used', you: { name: 'Ada' } });
  const invite = codeOf((await used.post('/api/offices/used/invite')).json.url);
  await s.browser().post(`/api/offices/used/join/${invite}`, { you: { name: 'Bob' } });
  await s.browser().post('/api/offices', { name: 'Never', slug: 'never', you: { name: 'Eve' } });

  s.tick(6 * DAY);
  tidy(s.ctx);
  expect(s.ctx.offices.count()).toBe(2);
  s.tick(2 * DAY);
  tidy(s.ctx);
  expect([s.ctx.offices.bySlug('used')?.name, s.ctx.offices.bySlug('never')]).toEqual(['Used', null]);
  s.tick(60 * DAY);
  removeUnusedAccounts(s.ctx);
  expect(s.ctx.accounts.count()).toBe(2);
});

test('a proxy the server was not told about is named in the log, once', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  const s = testServer();
  cleanup.push(s.done, () => warn.mockRestore());
  for (let i = 0; i < 3; i++) await s.tool().get('/api/server', { 'x-forwarded-for': '203.0.113.9' });
  const said = [...s.logs, ...warn.mock.calls.map((c) => String(c[0]))].filter((l) => l.includes('TRUST_PROXY'));
  expect(said).toHaveLength(1);
});
