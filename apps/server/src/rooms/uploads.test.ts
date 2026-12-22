import { afterEach, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tidy } from '../jobs.ts';
import { hash } from '../lib/secrets.ts';
import { codeOf, png, testServer } from '../testing.ts';

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup.reverse()) done();
  cleanup = [];
});

const PNG = { 'content-type': 'image/png' };

/** Ada's office Red, with Bob in it as another owner, on a data folder of its own. */
async function red() {
  const dir = mkdtempSync(join(tmpdir(), 'acw-uploads-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const s = testServer({ DATA_DIR: dir, OFFICES: 'open' });
  cleanup.push(s.done);
  const ada = s.browser();
  await ada.post('/api/offices', { name: 'Red', slug: 'red', you: { name: 'Ada' } });
  const invite = codeOf((await ada.post('/api/offices/red/invite')).json.url);
  const bob = s.browser();
  expect((await bob.post(`/api/offices/red/join/${invite}`, { you: { name: 'Bob' } })).status).toBe(201);
  const bobId = (await bob.get('/api/me')).json.account.id as number;
  await ada.patch(`/api/offices/red/members/${bobId}`, { role: 'owner' });

  /** A request whose body stays on its way until `finish`. */
  const slow = (who: typeof ada, path: string, type: string, body: Uint8Array) => {
    let finish = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(body.slice(0, 10));
        finish = () => {
          controller.enqueue(body.slice(10));
          controller.close();
        };
      },
    });
    const answer = Promise.resolve(
      s.app.request(`http://office.test${path}`, {
        method: 'POST',
        headers: {
          'content-type': type,
          'sec-fetch-site': 'same-origin',
          cookie: [...who.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        },
        body: stream,
      }),
    );
    return {
      finish: async () => {
        finish();
        return (await answer).status;
      },
    };
  };
  const files = () => (existsSync(s.ctx.rooms.assetDir) ? readdirSync(s.ctx.rooms.assetDir) : []);
  return { s, ada, bob, bobId, invite, slow, files };
}

test('what somebody may do is asked again once a slow body is here', async () => {
  const o = await red();
  const upload = () => o.slow(o.bob, '/api/offices/red/assets', 'image/png', png());
  expect(await upload().finish()).toBe(201);

  const asOwner = o.slow(o.bob, '/api/offices/red/assets', 'image/png', png(1));
  await o.ada.patch(`/api/offices/red/members/${o.bobId}`, { role: 'member' });
  expect(await asOwner.finish()).toBe(403);

  await o.ada.patch(`/api/offices/red/members/${o.bobId}`, { role: 'owner' });
  const signedIn = o.slow(o.bob, '/api/offices/red/assets', 'image/png', png(2));
  await o.bob.post('/api/signout');
  expect(await signedIn.finish()).toBe(401);

  const you = new TextEncoder().encode(JSON.stringify({ you: { name: 'Eve' } }));
  const invited = o.slow(o.s.browser(), `/api/offices/red/join/${o.invite}`, 'application/json', you);
  await o.ada.post('/api/offices/red/invite');
  expect(await invited.finish()).toBe(404);

  expect(o.files()).toEqual([`${hash(png())}.png`]);
  expect(o.s.ctx.accounts.count()).toBe(2);
});

test('a picture still on its way when its office is deleted leaves no file', async () => {
  const o = await red();
  const upload = o.slow(o.bob, '/api/offices/red/assets', 'image/png', png());
  expect((await o.ada.del('/api/offices/red')).status).toBe(204);
  expect(await upload.finish()).toBe(404);
  expect(o.files()).toEqual([]);
});

test('files no office has any more are tidied away; a picture two offices share stays for the other', async () => {
  const o = await red();
  await o.ada.post('/api/offices', { name: 'Blue', slug: 'blue' });
  for (const slug of ['red', 'blue'])
    expect((await o.ada.post(`/api/offices/${slug}/assets`, png(), PNG)).status).toBe(201);
  expect((await o.ada.post('/api/offices/red/assets', png(1), PNG)).status).toBe(201);
  // Left behind by a crash, and something that is not the server's to delete.
  writeFileSync(join(o.s.ctx.rooms.assetDir, `${'ab'.repeat(32)}.png`), 'x');
  writeFileSync(join(o.s.ctx.rooms.assetDir, 'notes.txt'), 'x');
  tidy(o.s.ctx);
  expect(o.files().sort()).toEqual([`${hash(png())}.png`, `${hash(png(1))}.png`, 'notes.txt'].sort());
  await o.ada.del('/api/offices/red');
  expect(o.files().sort()).toEqual([`${hash(png())}.png`, 'notes.txt'].sort());
});
