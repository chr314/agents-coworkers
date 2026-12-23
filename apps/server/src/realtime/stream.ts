import { type ServerMessage, STREAM_CLOSED_TO_YOU, type Viewer } from '@agents-coworkers/protocol';
import { upgradeWebSocket } from '@hono/bun';
import type { ServerWebSocket } from 'bun';
import { Hono } from 'hono';
import { clientIp, credentialsOf, officeAccess, ownOrigin, viewerNow } from '../auth/access.ts';
import type { Ctx, Env } from '../context.ts';
import { fail, forbidden } from '../lib/errors.ts';
import { hash } from '../lib/secrets.ts';
import { demoOffice } from '../offices/main.ts';
import { RequestDesk } from '../requests/service.ts';
import { chatTopicOf, topicOf } from '../sessions/live.ts';
import type { OpenStream } from './streams.ts';

/** Under common proxy idle timeouts, so a quiet office's displays stay connected. */
const PING_MS = 25_000;

/** The demo office has only visitors, and its link is the one that gets passed around. */
const MAX_DEMO_VISITORS = 1000;

function count(map: Map<string, number>, key: string, by: number): void {
  const n = (map.get(key) ?? 0) + by;
  if (n > 0) map.set(key, n);
  else map.delete(key);
}

export function streamRoutes(ctx: Ctx): Hono<Env> {
  const { config } = ctx;
  // Visitors have their own, smaller share, so they cannot take the places of the office's own people.
  const maxVisitors = Math.ceil(config.streamsPerOffice / 2);
  const perOffice = new Map<string, number>();
  const perSource = new Map<string, number>();
  const routes = new Hono<Env>();

  routes.get(
    '/:slug/stream',
    upgradeWebSocket((c) => {
      // Refused before the upgrade, so a refusal is an ordinary error response.
      const { office, viewer, account } = officeAccess(c, ctx, 'view');
      const officeId = office.id;
      // Browsers send a socket's cookies whatever page opened it, and never ask first.
      if (!ownOrigin(c, config)) forbidden('Displays connect from this site');
      const credentials = credentialsOf(c);
      const visitor = viewer === 'visitor';
      const pool = visitor ? `${officeId}:visitors` : officeId;
      // An office behind one address is many people: only visitors are counted by where they come from.
      const source = visitor
        ? clientIp(c, ctx)
        : viewer === 'screen'
          ? `screen:${hash(credentials.screen ?? '')}`
          : `account:${account?.id}`;
      const most = !visitor
        ? config.streamsPerOffice
        : officeId === demoOffice(ctx)?.id
          ? MAX_DEMO_VISITORS
          : maxVisitors;
      if ((perOffice.get(pool) ?? 0) >= most) fail(429, 'slow_down', 'This office has all the displays it can take');
      if ((perSource.get(source) ?? 0) >= config.streamsPerAddress)
        fail(429, 'slow_down', visitor ? 'Too many displays from one address' : 'You have too many displays open');

      let timer: ReturnType<typeof setInterval> | null = null;
      let stream: OpenStream | null = null;
      return {
        onOpen(_event, ws) {
          count(perOffice, pool, 1);
          count(perSource, source, 1);
          const raw = ws.raw as ServerWebSocket<unknown>;
          const send = (message: ServerMessage) => ws.send(JSON.stringify(message));
          send(ctx.live.snapshot(officeId, ctx.now()));
          send(new RequestDesk(ctx, officeId).shownMessage(ctx.now()));
          // Bun sends what the bus publishes to this topic itself, and unsubscribes on close.
          raw.subscribe(topicOf(officeId));
          const hears = (now: Viewer | null) => {
            if (now !== null && now !== 'visitor') raw.subscribe(chatTopicOf(officeId));
            else raw.unsubscribe(chatTopicOf(officeId));
          };
          hears(viewer);
          const board = visitor ? null : ctx.live.leaderboard(officeId, ctx.now());
          if (board) send(board);
          stream = {
            officeId,
            recheck: () => {
              const now = viewerNow(ctx, officeId, credentials);
              hears(now);
              if (now !== null) return;
              raw.unsubscribe(topicOf(officeId));
              ws.close(STREAM_CLOSED_TO_YOU, 'This office is closed to you now');
            },
          };
          ctx.streams.add(stream);
          timer = setInterval(() => {
            stream?.recheck();
            send({ t: 'ping', now: ctx.now() });
          }, PING_MS);
        },
        onMessage(_event, ws) {
          ws.close(1008, 'Displays only listen');
        },
        onClose() {
          count(perOffice, pool, -1);
          count(perSource, source, -1);
          if (timer) clearInterval(timer);
          if (stream) ctx.streams.delete(stream);
        },
      };
    }),
  );

  return routes;
}
