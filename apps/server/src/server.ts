import { join } from 'node:path';
import { DEFAULT_SETTINGS, MAX_CHAT_WAIT_S } from '@agents-coworkers/protocol';
import { websocket } from '@hono/bun';
import { createApp } from './app.ts';
import { claimCode } from './auth/service.ts';
import { Accounts } from './auth/store.ts';
import { type Config, ConfigError } from './config.ts';
import type { Ctx } from './context.ts';
import { openDb } from './db/client.ts';
import { hash } from './lib/secrets.ts';
import { ServerState } from './lib/state.ts';
import { MAX_MOMENT_BYTES } from './moments/routes.ts';
import { Moments } from './moments/store.ts';
import { demoOffice, mainOffice } from './offices/main.ts';
import { type OfficeRow, Offices, settingsOf } from './offices/store.ts';
import { Streams } from './realtime/streams.ts';
import { Requests } from './requests/store.ts';
import { desksOf } from './rooms/desks.ts';
import { Packs } from './rooms/packs.ts';
import { Rooms } from './rooms/store.ts';
import { Demo } from './sessions/demo.ts';
import { MemoryBus, MemoryLiveStore } from './sessions/live.ts';
import { Live } from './sessions/runtime.ts';

export interface ServerParts {
  ctx: Ctx;
  app: ReturnType<typeof createApp>;
  claim: string | null;
}

export function createServer(
  config: Config,
  opts: {
    now?: () => number;
    log?: (line: string) => void;
    /** For the admin command line, which may run next to the server and must not decide anything for it. */
    onlyOpen?: boolean;
  } = {},
): ServerParts {
  const now = opts.now ?? Date.now;
  const log = opts.log ?? ((line: string) => console.log(line));
  const db = openDb(config.dataDir);
  const extraPacks = config.dataDir === ':memory:' ? [] : [join(config.dataDir, 'packs')];
  const offices = new Offices(db);
  const rooms = new Rooms(db, config.dataDir);
  const packs = new Packs([config.packsDir, ...extraPacks], log);
  const live = new Live({
    config,
    store: new MemoryLiveStore(),
    bus: new MemoryBus(),
    desksOf: (officeId) => desksOf({ offices, rooms, packs }, officeId),
    hasLeaderboard: (officeId) => {
      const office = offices.byId(officeId);
      return office !== null && settingsOf(office).features.leaderboard;
    },
  });
  const ctx: Ctx = {
    config,
    db,
    accounts: new Accounts(db),
    offices,
    moments: new Moments(db),
    requests: new Requests(db),
    rooms,
    state: new ServerState(db),
    packs,
    live,
    streams: new Streams(),
    demo: config.demo ? new Demo(live) : null,
    now,
    log,
  };
  if (opts.onlyOpen) return { ctx, app: createApp(ctx), claim: null };
  if (config.offices === 'single') applyInviteCode(ctx, ensureMainOffice(ctx));
  ensureDemoOffice(ctx);
  return { ctx, app: createApp(ctx), claim: claimCode(ctx) };
}

export function serveOptions(config: Config, app: ServerParts['app']) {
  return {
    port: config.port,
    fetch: app.fetch,
    // Displays only listen: a client that sends much, or reads too slowly, is let go.
    websocket: {
      ...websocket,
      maxPayloadLength: 1024,
      backpressureLimit: 1024 * 1024,
      closeOnBackpressureLimit: true,
    },
    // Bun drops a request idle for 10 s unless told otherwise; a chat poll is held open longer.
    idleTimeout: MAX_CHAT_WAIT_S + 15,
    // The largest body any route takes; each route refuses well below this by itself.
    maxRequestBodySize: Math.max(config.maxAssetBytes, MAX_MOMENT_BYTES) + 4096,
  };
}

/** `fresh`: made just now, so no owner has had a say about its invite yet. */
function ensureMainOffice(ctx: Ctx): { main: OfficeRow; fresh: boolean; known: boolean } {
  const { config, offices, accounts, state, now, log } = ctx;
  const known = mainOffice(ctx);
  if (known) {
    if (known.slug === config.mainSlug) return { main: known, fresh: false, known: true };
    if (offices.slugFree(config.mainSlug, { except: known.id, reuse: true })) {
      offices.releaseSlug(known, now());
      return { main: offices.update(known.id, { slug: config.mainSlug }, now())!, fresh: false, known: true };
    }
    log(`OFFICE_SLUG=${config.mainSlug}: another office has that address, so the main one stays at /${known.slug}`);
    return { main: known, fresh: false, known: true };
  }

  const there = offices.bySlug(config.mainSlug);
  if (there) {
    // The server's own office was made by nobody. One that a person made while the server was open
    // to everyone would hand them the front page, and the admin's agents with it.
    if (there.createdBy !== null && !accounts.get(there.createdBy)?.admin) {
      const owners = offices.memberList(there.id).filter((m) => m.role === 'owner');
      throw new ConfigError(
        `OFFICE_SLUG=${config.mainSlug}: that is the office "${there.name}", made by somebody else (owners: ${owners.map((m) => m.name).join(', ') || 'none'}).\n` +
          'Set OFFICE_SLUG to another address and the server makes its own office there.',
      );
    }
    state.set('main_office', there.id);
    return { main: there, fresh: false, known: false };
  }

  const main = offices.create({ slug: config.mainSlug, name: 'The office' }, now());
  state.set('main_office', main.id);
  return { main, fresh: true, known: false };
}

function ensureDemoOffice(ctx: Ctx): void {
  const { config, offices, state, now } = ctx;
  const slug = config.demo;
  if (typeof slug !== 'string') return;
  const known = demoOffice(ctx);
  if (known?.slug === slug) return;
  const there = offices.bySlug(slug);
  if (there)
    throw new ConfigError(`DEMO=${slug}: the office "${there.name}" has that address. Set DEMO to one that is free.`);
  if (known) {
    offices.releaseSlug(known, now());
    offices.update(known.id, { slug }, now());
    return;
  }
  const settings = { ...DEFAULT_SETTINGS, visibility: 'public' as const };
  state.set('demo_office', offices.create({ slug, name: 'Demo office', settings }, now()).id);
}

/** INVITE_CODE counts once, when it is new: an owner who replaced or switched off the invite since is not overruled. */
function applyInviteCode(ctx: Ctx, { main, fresh, known }: ReturnType<typeof ensureMainOffice>): void {
  const { config, offices, state, now, log } = ctx;
  if (!config.inviteCode) return;
  const wanted = hash(config.inviteCode);
  if (state.get('invite_code') === wanted) return;
  state.set('invite_code', wanted);
  // An office from when the server was open: a different invite is its owner's doing.
  if (!fresh && !known && main.inviteHash !== wanted) {
    log('INVITE_CODE left alone: the invite was changed on the settings page. Set another code to use one again');
    return;
  }
  offices.update(main.id, { inviteHash: wanted }, now());
}
