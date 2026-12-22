import { parseRoom, type RoomDef, type RoomInfo, SaveRoom } from '@agents-coworkers/protocol';
import { type Context, Hono } from 'hono';
import { type OfficeAccess, officeAccess } from '../auth/access.ts';
import type { Ctx, Env } from '../context.ts';
import { readBody, readBytes } from '../lib/body.ts';
import { fail, notFound, slowDown } from '../lib/errors.ts';
import { RateLimiter } from '../lib/ratelimit.ts';
import { bodyRoute } from '../lib/route.ts';
import { hash } from '../lib/secrets.ts';
import { settingsOf } from '../offices/store.ts';
import { assetInfo, roomInfo } from './store.ts';

const MAX_ROOM_BYTES = 64_000;
/** Rooms and pictures saved, per person: the editor saves when told to, a loop does not stop. */
const SAVES_PER_MINUTE = 60;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 33 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

export function roomRoutes(ctx: Ctx): Hono<Env> {
  const { config, rooms, offices, live, now } = ctx;
  const routes = new Hono<Env>();
  const saves = new RateLimiter(SAVES_PER_MINUTE);
  const owning = (c: Context<Env>) => officeAccess(c, ctx, 'owner');
  const saving = (_: Context<Env>, { account }: OfficeAccess) => {
    if (!saves.allow(account?.id ?? 0, now())) slowDown();
  };
  const assetUrl = (slug: string, h: string) => `/api/offices/${slug}/assets/${h}.png`;

  const checkRoom = (officeId: string, room: RoomDef): RoomDef => {
    const parsed = parseRoom(room);
    if (!parsed.ok) return fail(400, 'invalid', 'The room does not fit together', parsed.problems);
    const missing = parsed.room.props
      .filter((p) => p.src !== undefined && /^[a-f0-9]{64}$/.test(p.src) && !rooms.asset(officeId, p.src))
      .map((p) => `props: picture ${p.src!.slice(0, 8)}… was never uploaded here`);
    if (missing.length > 0) fail(400, 'invalid', 'The room does not fit together', missing);
    return parsed.room;
  };

  routes.get('/:slug/rooms', (c) => {
    const { office } = officeAccess(c, ctx, 'view');
    return c.json(rooms.list(office.id).map(roomInfo) satisfies RoomInfo[]);
  });

  routes.get('/:slug/rooms/:id', (c) => {
    const { office } = officeAccess(c, ctx, 'view');
    const row = rooms.get(office.id, c.req.param('id')) ?? notFound('There is no such room');
    return c.json(row.def as RoomDef);
  });

  routes.post(
    '/:slug/rooms',
    bodyRoute(ctx, {
      may: owning,
      limit: saving,
      read: (c) => readBody(c, SaveRoom, MAX_ROOM_BYTES),
      run: (c, { office }, { room }) => {
        if (rooms.count(office.id) >= config.maxRoomsPerOffice)
          fail(409, 'full', 'This office has all the rooms it can take');
        return c.json(roomInfo(rooms.create(office.id, checkRoom(office.id, room), now())), 201);
      },
    }),
  );

  routes.put(
    '/:slug/rooms/:id',
    bodyRoute(ctx, {
      may: (c) => {
        const access = owning(c);
        const row = rooms.get(access.office.id, c.req.param('id') ?? '') ?? notFound('There is no such room');
        return { ...access, row };
      },
      limit: saving,
      read: (c) => readBody(c, SaveRoom, MAX_ROOM_BYTES),
      run: (c, { office, row }, { room }) => {
        // The editor sends the version it started from, so two owners do not silently undo each other.
        if (room.version !== row.version)
          fail(409, 'changed', 'Somebody else saved this room meanwhile; reload it first');
        const saved = rooms.save(row, checkRoom(office.id, room), now());
        if (settingsOf(office).room === `@${saved.id}`) live.changed(office.id, now());
        return c.json(roomInfo(saved));
      },
    }),
  );

  routes.delete('/:slug/rooms/:id', (c) => {
    const { office } = officeAccess(c, ctx, 'owner');
    const id = c.req.param('id');
    if (settingsOf(office).room === `@${id}`)
      fail(409, 'in_use', 'This is the room the office uses; pick another first');
    if (!rooms.remove(office.id, id)) notFound();
    return c.body(null, 204);
  });

  routes.get('/:slug/assets', (c) => {
    const { office } = officeAccess(c, ctx, 'owner');
    return c.json(rooms.assets(office.id).map((a) => assetInfo(a, assetUrl(office.slug, a.hash))));
  });

  routes.post(
    '/:slug/assets',
    bodyRoute(ctx, {
      may: owning,
      limit: saving,
      read: async (c) => {
        if (c.req.header('content-type') !== 'image/png') fail(415, 'not_png', 'Send a PNG picture');
        if (Number(c.req.header('content-length') ?? 0) > config.maxAssetBytes)
          fail(413, 'too_large', `Pictures may be ${config.maxAssetBytes / 1024} KB at most`);
        return readBytes(c, config.maxAssetBytes);
      },
      run: (c, { office }, bytes) => {
        const size = pngSize(bytes) ?? fail(415, 'not_png', 'That is not a PNG picture');
        if (size.width < 1 || size.height < 1 || size.width > 960 || size.height > 540) {
          fail(400, 'invalid', 'Pictures may be 960 by 540 pixels at most');
        }
        const h = hash(bytes);
        if (!rooms.asset(office.id, h) && rooms.assetCount(office.id) >= config.maxAssetsPerOffice) {
          fail(409, 'full', 'This office has all the pictures it can take');
        }
        const row = rooms.addAsset(office.id, h, bytes, size, now());
        offices.touch(office.id, now());
        return c.json(assetInfo(row, assetUrl(office.slug, h)), 201);
      },
    }),
  );

  routes.get('/:slug/assets/:file{[a-f0-9]{64}\\.png}', async (c) => {
    const { office } = officeAccess(c, ctx, 'view');
    const h = c.req.param('file').slice(0, 64);
    if (!rooms.asset(office.id, h)) notFound();
    const file = Bun.file(rooms.assetPath(h));
    if (!(await file.exists())) notFound();
    return new Response(file, {
      headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000, immutable' },
    });
  });

  routes.delete('/:slug/assets/:hash{[a-f0-9]{64}}', (c) => {
    const { office } = officeAccess(c, ctx, 'owner');
    if (!rooms.removeAsset(office.id, c.req.param('hash'))) notFound();
    return c.body(null, 204);
  });

  return routes;
}
