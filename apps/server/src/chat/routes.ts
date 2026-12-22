import {
  type ChatPoll,
  ChatSend,
  cleanChatText,
  findColleague,
  MAX_CHAT_WAIT_S,
  MAX_REQUEST_TEXT,
  type OfficeAction,
  officeActionText,
  type Person,
  parseOfficeAction,
  parseRequestCommand,
} from '@agents-coworkers/protocol';
import { type Context, Hono } from 'hono';
import { officeAccess, refreshWho } from '../auth/access.ts';
import { toPerson } from '../auth/store.ts';
import type { Ctx, Env } from '../context.ts';
import { readBody } from '../lib/body.ts';
import { fail, HttpError, slowDown } from '../lib/errors.ts';
import { RateLimiter } from '../lib/ratelimit.ts';
import { bodyRoute } from '../lib/route.ts';
import { settingsOf } from '../offices/store.ts';
import { runRequestCommand } from '../requests/commands.ts';
import { RequestDesk, requestsOn } from '../requests/service.ts';

/** A held poll counts once; this only stops a runaway loop. */
const POLLS_PER_MINUTE = 240;
const ACTIONS_PER_MINUTE = 6;

// What the members of an office type to each other, from the plugin's chat pane or a browser. A
// separate path from the status events, kept in memory only, never read by anyone's agent (which
// may write here, through mcp/tools.ts).
export function chatRoutes(ctx: Ctx): Hono<Env> {
  const { config, offices, live, now } = ctx;
  const sendLimiter = new RateLimiter(config.chatPerMinute);
  const pollLimiter = new RateLimiter(POLLS_PER_MINUTE);
  const actionLimiter = new RateLimiter(ACTIONS_PER_MINUTE);
  const routes = new Hono<Env>();

  const open = (c: Context<Env>) => {
    const access = officeAccess(c, ctx, 'member');
    const settings = settingsOf(access.office);
    if (!settings.features.chat) fail(404, 'chat_off', 'The chat is switched off in this office');
    return { ...access, me: toPerson(access.account!), settings };
  };

  /** The same, asked again after a wait; null when they may not read the chat any more. */
  const stillOpen = (c: Context<Env>) => {
    try {
      refreshWho(ctx, c);
      return open(c);
    } catch (error) {
      if (error instanceof HttpError) return null;
      throw error;
    }
  };

  routes.get('/:slug/chat', async (c) => {
    const { office, me } = open(c);
    if (!pollLimiter.allow(me.id, now())) slowDown();
    const afterText = c.req.query('after');
    const after = afterText === undefined ? null : Number(afterText);
    if (after !== null && !(Number.isSafeInteger(after) && after >= 0))
      fail(400, 'invalid', 'That cursor is not a number');
    const wait = Number(c.req.query('wait') ?? 0);
    const waitMs = Number.isFinite(wait) ? Math.min(Math.max(wait, 0), MAX_CHAT_WAIT_S) * 1000 : 0;
    const messages = await live.office(office.id).chat.wait(me.id, after, waitMs, c.req.raw.signal);
    const still = stillOpen(c);
    // An empty answer: the next poll is told why.
    if (!still) return c.json({ me: { id: me.id, name: me.name }, messages: [], requests: [] } satisfies ChatPoll);
    let requests: ChatPoll['requests'] = [];
    if (requestsOn(still.settings)) {
      // Whatever was put to this person is on their screen now.
      ctx.requests.deliver(office.id, me.id, now());
      requests = new RequestDesk(ctx, office.id).listFor(me.id);
    }
    return c.json({ me: { id: me.id, name: me.name }, messages, requests } satisfies ChatPoll);
  });

  routes.post(
    '/:slug/chat',
    bodyRoute(ctx, {
      may: open,
      limit: (_, { me }) => {
        if (!sendLimiter.allow(me.id, now())) slowDown();
      },
      read: (c) => readBody(c, ChatSend, 4000),
      run: (c, { office, me, settings }, body) => {
        const { chat } = live.office(office.id);

        let act: { action: OfficeAction; target: Person; agentId?: string } | null = null;
        let said = '';
        if ('action' in body) {
          const target = offices.members(office.id).find((m) => m.account.id === body.targetId)?.account;
          if (!target) fail(409, 'not_here', 'Nobody here is that person.');
          act = { action: body.action, target: toPerson(target!), agentId: body.agentId };
        } else {
          // Room for a request's longer text; anything else is cut to a chat line.
          const line = cleanChatText(body.text, MAX_REQUEST_TEXT + 40) ?? fail(400, 'invalid', 'Say something');
          const command = parseRequestCommand(line);
          if (command) {
            if (!requestsOn(settings)) fail(409, 'off', 'Requests are switched off in this office.');
            return c.json(runRequestCommand(ctx, office.id, me, command), 201);
          }
          said = cleanChatText(line) ?? '';
          const typed = parseOfficeAction(said);
          if (typed) {
            const found = findColleague(offices.memberList(office.id), typed.who);
            if (!found.ok) fail(409, 'not_here', found.error);
            else act = { action: typed.action, target: found.person };
          }
        }

        if (act) {
          if (!settings.features.actions) fail(409, 'off', 'Actions are switched off in this office.');
          const { target } = act;
          const own = target.id === me.id;
          const agentId =
            live.characterOf(office.id, target.id, act.agentId) ??
            fail(
              409,
              'not_here',
              own ? 'You have no agent in the office right now.' : `${target.name} is not in the office right now.`,
            );
          // Only what is actually done counts: a mistyped name costs nothing.
          if (!actionLimiter.allow(me.id, now())) slowDown();
          const sentence = officeActionText(act.action, own ? 'their own agent' : target.name);
          return c.json(chat.post(me, sentence, now(), { action: act.action, targetId: target.id, agentId }), 201);
        }
        return c.json(chat.post(me, said, now()), 201);
      },
    }),
  );

  return routes;
}
