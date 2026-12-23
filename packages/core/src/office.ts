/** No Node APIs, so the Claude Code mod and the OpenCode TUI can load it too. */
import type { ChatMe, ChatMessage, ChatStatus } from './chat.ts';

export const COMMAND = 'office';
export const OPEN_WORD = 'open';

export function parseOffice(
  args: string | null | undefined,
): { kind: 'show' } | { kind: 'open' } | { kind: 'say'; text: string } {
  const line = String(args ?? '').trim();
  if (line === '') return { kind: 'show' };
  if (line.toLowerCase() === OPEN_WORD) return { kind: 'open' };
  return { kind: 'say', text: line };
}

export const TEXT = {
  title: 'Office chat',
  description:
    'Open the office chat, send a message to it (/office <message>), or get a link to the office in a browser (/office open)',
  argumentHint: '[message | open]',
  empty: 'Nobody has said anything yet.',
  placeholder: 'Say something to the office',
  closed: 'Chat is switched off in this office.',
  denied: 'The server refused your token. Ask for a new one.',
  offline: 'The office server is not answering. Trying again…',
  connecting: 'Connecting…',
  actions: 'Or do something to a colleague: !tomato, !paper, !coffee or !cat, then a name.',
  requests: 'Need something? !help, !review or !ask [@name] <what>, or !poll <question> | <a> | <b>.',
  numbered: 'Answer one by its number: 1 done. /requests lists them.',
  requestsTitle: 'Requests',
  ask: 'Ask for something',
  openHint: `/${COMMAND} ${OPEN_WORD} gives a link to watch the office in a browser, signed in as you.`,
  sent: 'Sent to the office.',
  nothingToSend: 'Nothing to send.',
  linkNote: '(works once, for a short while)',
  linkLabel: 'Open the office as you',
  online: (name: string | undefined, agent: string | null): string =>
    `You are ${name ?? 'connected'}.${agent ? ` ${agent} does not see this chat.` : ''}`,
  unread: (n: number): string => `Office chat: ${n} new (/${COMMAND})`,
} as const;

/** What a line says, without the commands a notice ends with: every chat has its own way to answer. */
export function said(m: ChatMessage): string {
  const hint = m.request?.hint;
  return hint && m.text.endsWith(hint) ? m.text.slice(0, -hint.length).trimEnd() : m.text;
}

export function sentence(m: ChatMessage): string {
  return `${m.name}${m.action === undefined ? ':' : ''} ${said(m)}`;
}

const DONE_TO_YOU = new Map([
  ['tomato', 'threw a tomato at you'],
  ['paper', 'threw a ball of paper at you'],
  ['coffee', 'brought you a coffee'],
  ['cat', 'sent the cat to you'],
]);

const isPoke = (m: ChatMessage, me: ChatMe | null): boolean =>
  m.action !== undefined && me !== null && m.targetId === me.id && m.personId !== me.id;

/** What an action's line says to this person: "threw a tomato at you" when it was at them. */
export function done(m: ChatMessage, me: ChatMe | null): string {
  return (isPoke(m, me) && DONE_TO_YOU.get(m.action ?? '')) || m.text;
}

/**
 * What to pop up for new messages: something done to this person first, else the newest line. What
 * colleagues do to each other is left to the chat. A `poke` is shown even while the chat is open.
 */
export function news(fresh: readonly ChatMessage[], me: ChatMe | null): { text: string; poke: boolean } | null {
  const poke = fresh.filter((m) => isPoke(m, me)).at(-1);
  if (poke) return { text: `${poke.name} ${done(poke, me)}`, poke: true };
  // An older server does not say whom it was done to: then it is shown like any line.
  const last = fresh.filter((m) => m.action === undefined || m.targetId === undefined).at(-1);
  return last ? { text: sentence(last), poke: false } : null;
}

export function clock(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function short(line: string, max: number): string {
  const chars = [...line];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : line;
}

export function lifetime(seconds: number): string {
  return seconds >= 120 ? `${Math.round(seconds / 60)} minutes` : `${seconds} seconds`;
}

export function footer(status: ChatStatus, me: ChatMe | null, agent: string | null, setupHint: string): string {
  switch (status) {
    case 'off':
      return setupHint;
    case 'denied':
      return TEXT.denied;
    case 'closed':
      return TEXT.closed;
    case 'offline':
      return TEXT.offline;
    case 'connecting':
      return TEXT.connecting;
    default:
      return TEXT.online(me?.name, agent);
  }
}

/**
 * Most likely first. For UIs that cannot ask Node (the Claude Code mod), so
 * they find the same file as the reporter.
 */
export function configFileCandidates({
  configDir,
  xdgConfigHome,
  appData,
  home,
}: {
  configDir?: string | undefined;
  xdgConfigHome?: string | undefined;
  appData?: string | undefined;
  home?: string | undefined;
}): string[] {
  const dirs = configDir
    ? [configDir]
    : [
        xdgConfigHome && `${xdgConfigHome}/agents-coworkers`,
        appData && `${appData}/agents-coworkers`,
        home && `${home}/.config/agents-coworkers`,
      ].filter((dir): dir is string => Boolean(dir));
  return [...new Set(dirs)].map((dir) => `${dir}/config.json`);
}

export function settingsFromFile(text: string): { url: string; token: string } | null {
  try {
    const value = JSON.parse(text);
    const url = typeof value?.url === 'string' ? value.url.trim().replace(/\/+$/, '') : '';
    const token = typeof value?.token === 'string' ? value.token.trim() : '';
    return url && token ? { url, token } : null;
  } catch {
    return null;
  }
}
