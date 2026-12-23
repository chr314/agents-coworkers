/**
 * This file only draws the shared chat client (core/chat.js). A message leaves
 * this machine only because a person typed it here and pressed Enter. Nothing in
 * this file reads the conversation, and nothing it shows is ever handed to Claude:
 * the pane, the toasts and the status line are drawn for the person alone, and the
 * command answers with no text.
 */

import type { EngineInterface, Register } from 'claude-code';
import { atom, read, update } from 'claude-code';

import { type Chat, type ChatMessage, createChat, type Done, type RequestOp } from '../core/chat.js';
import {
  COMMAND,
  clock,
  configFileCandidates,
  footer,
  lifetime,
  news,
  parseOffice,
  said,
  settingsFromFile,
  short,
  TEXT,
} from '../core/office.js';
import {
  LATER_MIN,
  later,
  newRequest,
  openRequests,
  REQUEST_KINDS,
  requestActions,
  requestStatus,
  requestTitle,
} from '../core/requests.js';
import { NO_REDIRECT } from '../core/server.js';
import type { Doing } from '../types';

const PANE = 'office-chat';
const SETUP_HINT = 'Not set up: give the plugin its server URL and your token in /plugin.';
const SETUP_STEP = 'set the server URL and your token first (/plugin)';

const messages = atom({ plugin: 'agents-coworkers', key: 'messages' } as const, [], { shape: 'chat-2' });
const link = atom({ plugin: 'agents-coworkers', key: 'link' } as const, { status: 'connecting', me: null });
const unread = atom({ plugin: 'agents-coworkers', key: 'unread' } as const, 0);
const sent = atom({ plugin: 'agents-coworkers', key: 'sent' } as const, 0);
const note = atom({ plugin: 'agents-coworkers', key: 'note' } as const, null);
const door = atom({ plugin: 'agents-coworkers', key: 'door' } as const, null);
const requests = atom({ plugin: 'agents-coworkers', key: 'requests' } as const, [], { shape: 'requests-2' });
const doing = atom({ plugin: 'agents-coworkers', key: 'doing' } as const, null);
const people = atom({ plugin: 'agents-coworkers', key: 'people' } as const, []);

/** More would push the chat out of the pane; the web page shows all of them. */
const MAX_SHOWN = 5;

type Engine = EngineInterface;

let chat: Chat | null = null;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Moving the view or the ring is a nicety: where the surface cannot, nothing is lost. */
function toEnd($: Engine): void {
  $.ui.scroll({ in: PANE, to: 'end' }).catch(() => {});
}

async function isPaneShown($: Engine): Promise<boolean> {
  const panes = await $.ui.panes();
  return panes.some((p) => p.id === PANE && p.isPlaced && p.isShown);
}

async function showUnread($: Engine): Promise<void> {
  const n = await read($, unread);
  $.ui.status(n > 0 ? TEXT.unread(n) : undefined);
}

async function markRead($: Engine): Promise<void> {
  await update($, unread, () => 0);
  $.ui.status(undefined);
}

/** For a plugin installed by hand, with nothing set in /plugin. */
async function fromFile($: Engine): Promise<{ url: string; token: string } | null> {
  const candidates = configFileCandidates({
    configDir: await $.env.get('AGENTS_COWORKERS_CONFIG_DIR'),
    xdgConfigHome: await $.env.get('XDG_CONFIG_HOME'),
    appData: await $.env.get('APPDATA'),
    home: await $.env.get('HOME'),
  });
  for (const path of candidates) {
    try {
      const found = settingsFromFile(String(await $.fs.read(path)));
      if (found) return found;
    } catch {
      // not there: the next place
    }
  }
  return null;
}

async function mirror($: Engine, from: Chat, fresh: readonly ChatMessage[]) {
  if (from !== chat) return;
  await update($, messages, () => [...from.state.messages]);
  await update($, link, () => ({ status: from.state.status, me: from.state.me }));
  await update($, requests, () => openRequests(from.state.requests, from.state.me));
  if (fresh.length === 0) return;
  const isShown = await isPaneShown($);
  if (isShown) {
    toEnd($);
  } else {
    await update($, unread, (n) => n + fresh.length);
    await showUnread($);
  }
  const pop = news(fresh, from.state.me);
  if (pop && (pop.poke || !isShown)) $.ui.toast(short(pop.text, 160), { timeoutMs: 6000 });
}

async function send($: Engine, typed: string): Promise<boolean> {
  if (!chat) return false;
  const result = await chat.send(typed);
  if (!result.ok) {
    if (result.problem !== null) await update($, note, () => result.problem);
    return false;
  }
  await update($, note, () => null);
  // A new key draws a fresh, empty field, and the ring follows it.
  const n = await update($, sent, (count) => count + 1);
  $.ui.focus({ requestId: PANE, key: `say-${n}` }).catch(() => {});
  toEnd($);
  return true;
}

/** Opens a step of a request's answer, or a new request, with the field it needs ready to type in. */
async function start($: Engine, next: Doing): Promise<void> {
  await update($, note, () => null);
  if (chat && (next.what === 'new' || next.what === 'person')) {
    const found = await chat.colleagues();
    await update($, people, () => found);
  }
  await update($, doing, () => next);
  const key = next.what === 'text' ? `re-${next.id}` : next.what === 'new' ? 'ask-text' : null;
  if (key) $.ui.focus({ requestId: PANE, key }).catch(() => {});
}

/** What was typed or picked stays in the pane when the server turns it down. */
async function finish($: Engine, work: Promise<Done> | undefined): Promise<void> {
  const result = await work;
  if (!result) return;
  await update($, note, () => (result.ok ? null : result.problem));
  if (result.ok) await update($, doing, () => null);
}

const act = ($: Engine, id: number, op: RequestOp) => finish($, chat?.act(id, op));

async function ask($: Engine, kind: string, to: number | null, typed: string): Promise<void> {
  const made = newRequest(kind, to, typed);
  if ('problem' in made) await update($, note, () => made.problem);
  else await finish($, chat?.ask(made));
}

/** The link goes to the clipboard and the pane, never to Claude. */
async function personalLink($: Engine): Promise<string> {
  if (!chat) return SETUP_HINT;
  const made = await chat.personalLink();
  if ('problem' in made) return made.problem;

  const personal = { url: made.url };
  await update($, door, () => personal);
  // The link stops working by itself; it leaves the pane when it does.
  $.clock.after(made.seconds * 1000, () => void update($, door, (now) => (now?.url === personal.url ? null : now)));
  const minutes = lifetime(made.seconds);
  const copied = await $.ui.copy({ text: personal.url }).catch(() => null);
  if (copied?.isCopied === true)
    return `Your office link is on the clipboard. Paste it in a browser within ${minutes}.`;

  // No clipboard here: the pane shows it.
  const opened = await $.ui.open({ id: PANE, title: TEXT.title }).catch(() => null);
  return opened?.isPlaced === true
    ? `Your office link is in the chat pane. Open it within ${minutes}.`
    : `Open within ${minutes}: ${personal.url}`;
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    // The options, then the two variables the reporter reads too (how the plugin
    // runs straight from the repository), then the settings file.
    let url = (text(options.server_url) || text(await $.env.get('AGENTS_COWORKERS_URL'))).replace(/\/+$/, '');
    let token = text(options.token) || text(await $.env.get('AGENTS_COWORKERS_TOKEN'));
    if (url === '' || token === '') {
      const file = await fromFile($);
      if (file) ({ url, token } = file);
    }

    await $.command.register({
      name: 'office',
      description: TEXT.description,
      argumentHint: TEXT.argumentHint,
      // Chatting is for when Claude is busy too.
      immediate: true,
    });

    chat?.stop();
    const mine: Chat = createChat({
      url,
      token,
      request: async (to, init) => {
        const res = await $.http.fetch(to, { ...init, ...NO_REDIRECT });
        return { status: res.status, text: res.text };
      },
      after: (ms, fn) => $.clock.after(ms, fn),
      onChange: ({ fresh }) => mirror($, mine, fresh),
      setupHint: SETUP_STEP,
    });
    chat = mine;

    if (url === '' || token === '') {
      await update($, link, () => ({ status: 'off' as const, me: null }));
      // The options can be left empty at install: say so, or nothing would.
      if (e.isInteractive) $.ui.toast(SETUP_HINT, { timeoutMs: 8000 });
    } else if (e.isInteractive) {
      // Nobody reads a chat in a headless run.
      await update($, link, () => ({ status: 'connecting' as const, me: null }));
      mine.start();
    }

    return next(e);
  });

  on('session.end', (_$, e, next) => {
    chat?.stop();

    return next(e);
  });

  on('command.run', { command: 'office' }, async ($, e) => {
    const asked = parseOffice(e.args);
    if (asked.kind === 'open') {
      $.ui.toast(await personalLink($), { timeoutMs: 12_000 });

      // No text: the link signs a browser in, and is for the person alone.
      return {};
    }
    if (asked.kind === 'say') {
      const isSent = await send($, asked.text);
      $.ui.toast(isSent ? TEXT.sent : ((await read($, note)) ?? TEXT.nothingToSend));

      // No text: what was typed is for the team, not for Claude.
      return {};
    }

    const opened = await $.ui.open({ id: PANE, title: TEXT.title, focus: true });
    if (opened.isPlaced) {
      await markRead($);
      toEnd($);
    } else {
      $.ui.toast(`The chat pane cannot be shown here. Send with /${COMMAND} <message>.`);
    }

    return {};
  });

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e);
    const { Box, Text, Button } = ui;
    const list = await read($, messages);
    const state = await read($, link);
    const problem = await read($, note);
    const count = await read($, sent);
    const personal = await read($, door);
    const asked = await read($, requests);
    const step = await read($, doing);
    const others = await read($, people);
    const isOnline = state.status === 'online';
    const back = <Button key="back" label="Back" dimColor onPress={() => void update($, doing, () => null)} />;

    return (
      <Box flexDirection="column">
        <Box flexDirection="column" overflowY="scroll">
          {list.length === 0 && <Text dimColor>{TEXT.empty}</Text>}
          {list.map((m) => (
            <Text>
              <Text dimColor>{clock(m.at)} </Text>
              <Text bold color={m.color}>
                {m.name}
              </Text>
              {m.action === undefined ? `: ${said(m)}` : <Text dimColor>{` ${m.text}`}</Text>}
            </Text>
          ))}
        </Box>
        {asked.length > 0 && (
          <Box flexDirection="column">
            <Text bold>{TEXT.requestsTitle}</Text>
            {asked.slice(0, MAX_SHOWN).map((r) => {
              const status = requestStatus(r, state.me);
              const here = step !== null && step.what !== 'new' && step.id === r.id ? step.what : null;
              const id = `r${r.id}`;
              return (
                <Box flexDirection="column">
                  <Text>
                    <Text bold>{requestTitle(r, state.me)}</Text>
                    {`: ${short(r.text, 200)}`}
                    {status !== '' && <Text dimColor>{` (${status})`}</Text>}
                  </Text>
                  <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
                    {here === null &&
                      requestActions(r, state.me).map((a) => (
                        <Button
                          key={`${id}-${a.key}`}
                          label={a.label}
                          variant={a.main ? 'primary' : 'secondary'}
                          onPress={() => void ('op' in a ? act($, r.id, a.op) : start($, { what: a.needs, id: r.id }))}
                        />
                      ))}
                    {here === 'minutes' &&
                      LATER_MIN.map((m) => (
                        <Button
                          key={`${id}-in-${m}`}
                          label={`In ${later(m)}`}
                          onPress={() => void act($, r.id, { op: 'take', inMinutes: m })}
                        />
                      ))}
                    {here === 'person' && (r.to !== null || r.state !== 'open') && (
                      <Button
                        key={`${id}-to-all`}
                        label="Everyone"
                        onPress={() => void act($, r.id, { op: 'redirect', to: null })}
                      />
                    )}
                    {here === 'person' &&
                      others
                        .filter((p) => p.id !== r.to?.id || r.state !== 'open')
                        .map((p) => (
                          <Button
                            key={`${id}-to-${p.id}`}
                            label={p.name}
                            onPress={() => void act($, r.id, { op: 'redirect', to: p.id })}
                          />
                        ))}
                    {here !== null && back}
                  </Box>
                  {here === 'text' && 'Input' in ui && (
                    <ui.Input
                      key={`re-${r.id}`}
                      placeholder="Reply"
                      submitLabel="reply"
                      onSubmit={(value) => {
                        if (value.trim() !== '') void act($, r.id, { op: 'reply', text: value.trim() });
                      }}
                    />
                  )}
                </Box>
              );
            })}
            {asked.length > MAX_SHOWN && (
              <Text dimColor>{`and ${asked.length - MAX_SHOWN} more: /${COMMAND} open shows all`}</Text>
            )}
          </Box>
        )}
        {isOnline && step?.what !== 'new' && 'Input' in ui && (
          <Button key="ask" label={TEXT.ask} onPress={() => void start($, { what: 'new', kind: 'help', to: null })} />
        )}
        {isOnline && step?.what === 'new' && 'Input' in ui && (
          <Box flexDirection="column">
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {REQUEST_KINDS.map((k) => (
                <Button
                  key={`kind-${k.kind}`}
                  label={k.label}
                  variant={k.kind === step.kind ? 'primary' : 'secondary'}
                  onPress={() => void update($, doing, () => ({ ...step, kind: k.kind }))}
                />
              ))}
              {back}
            </Box>
            {step.kind !== 'poll' && (
              <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
                {[{ id: null, name: 'Everyone' }, ...others].map((p) => (
                  <Button
                    key={`to-${p.id ?? 'all'}`}
                    label={p.name}
                    variant={p.id === step.to ? 'primary' : 'secondary'}
                    onPress={() => void update($, doing, () => ({ ...step, to: p.id }))}
                  />
                ))}
              </Box>
            )}
            <ui.Input
              key="ask-text"
              placeholder={REQUEST_KINDS.find((k) => k.kind === step.kind)?.placeholder ?? ''}
              submitLabel="ask"
              onSubmit={(value) => void ask($, step.kind, step.to, value)}
            />
          </Box>
        )}
        {problem !== null && <Text color="error">{problem}</Text>}
        {personal !== null && (
          <Text>
            {'Link' in ui ? <ui.Link href={personal.url} label={TEXT.linkLabel} /> : personal.url}
            <Text dimColor> {TEXT.linkNote}</Text>
          </Text>
        )}
        {'Input' in ui && state.status !== 'off' && state.status !== 'closed' && (
          <ui.Input
            key={`say-${count}`}
            placeholder={TEXT.placeholder}
            submitLabel="send"
            autoFocus
            onSubmit={(value) => void send($, value)}
          />
        )}
        <Text dimColor>{footer(state.status, state.me, 'Claude', SETUP_HINT)}</Text>
        {isOnline && <Text dimColor>{TEXT.actions}</Text>}
        {isOnline && <Text dimColor>{TEXT.openHint}</Text>}
      </Box>
    );
  });

  // The person closed or reopened the pane themselves: what is in it is read.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    await markRead($);

    return next(e);
  });
};
