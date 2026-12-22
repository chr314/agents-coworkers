import type { Person } from './api.ts';
import { Color, Nullable, type Static, Strict, Type } from './schema.ts';

// A request is one person asking the office, or one colleague, for something: a hand, a review, an
// answer, a vote. A person makes it, or their agent for them (over MCP), and it says which. Unlike the
// chat it is kept in the database while it is open, so a restart does not lose it, and deleted with
// its thread a day after it closes.

export const REQUEST_KINDS = ['help', 'review', 'question', 'poll'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

/** `claim`: one person takes it and does it. `reply`: people answer, or vote, until the asker closes it. */
export type RequestShape = 'claim' | 'reply';

export interface KindInfo {
  shape: RequestShape;
  /** The chat command that makes one: `!help`, `!ask`... */
  word: string;
  /** Reads after "asks for": "a hand". */
  wants: string;
  /** The taker's character walks over to the asker's desk. */
  visit: boolean;
  /** How long it waits for someone, and how long it may stay taken. */
  openMs: number;
  takenMs: number;
}

const HOUR = 3_600_000;

export const KINDS: Readonly<Record<RequestKind, KindInfo>> = {
  help: { shape: 'claim', word: 'help', wants: 'a hand', visit: true, openMs: 2 * HOUR, takenMs: 4 * HOUR },
  review: { shape: 'claim', word: 'review', wants: 'a review', visit: false, openMs: 8 * HOUR, takenMs: 8 * HOUR },
  question: { shape: 'reply', word: 'ask', wants: 'an answer', visit: false, openMs: 8 * HOUR, takenMs: 0 },
  poll: { shape: 'reply', word: 'poll', wants: 'votes', visit: false, openMs: 8 * HOUR, takenMs: 0 },
};

/**
 * `open`: waiting for its colleague, or for anyone. `returned`: the colleague passed it back, and
 * the asker picks who next. `taken`: someone is on it (from `startsAt`, which may be later).
 */
export const REQUEST_STATES = ['open', 'returned', 'taken', 'solved', 'cancelled', 'expired'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];
export const ACTIVE_STATES: readonly RequestState[] = ['open', 'returned', 'taken'];
export const isActive = (state: RequestState): boolean => ACTIVE_STATES.includes(state);

/** `private`: only the asker and the colleagues it was put to see it. Only a request to one person may be. */
export const REQUEST_VISIBILITY = ['private', 'office'] as const;

export const MAX_REQUEST_TEXT = 500;
export const MAX_REPLY_TEXT = 500;
export const MAX_CHOICES = 6;
export const MAX_CHOICE_TEXT = 40;
export const MAX_REPLIES = 100;
export const MAX_LATER_MIN = 240;
/** Requests waiting on one person at once; past it, ask someone else. */
export const MAX_REQUESTS_FOR_ONE = 3;
/** How many of those may come from the same asker. */
export const MAX_REQUESTS_FROM_ONE = 2;
/** Closed requests kept for each asker, and handed out to each reader; the newest of them. */
export const MAX_CLOSED_KEPT = 10;
export const MAX_CLOSED_SHOWN = 20;
/** Of a long thread only the newest replies are handed out; votes always all. */
export const MAX_REPLIES_SHOWN = 30;
/** A closed request, and its thread, stay readable this long, then are deleted. */
export const REQUEST_GRACE_MS = 24 * HOUR;
/** A request to one person that nobody has acted on for this long: the asker hears about it. */
export const REQUEST_NUDGE_MS = 15 * 60_000;

const Id = Type.Integer({ minimum: 1 });
const Time = Type.Integer({ minimum: 0 });

export const RequestPerson = Type.Object({ id: Type.Integer(), name: Type.String(), color: Color }, Strict);

export const RequestReply = Type.Object(
  {
    id: Id,
    by: RequestPerson,
    /** Their agent wrote it, over MCP. */
    byAgent: Type.Boolean(),
    text: Nullable(Type.String()),
    /** A vote, by index into `choices`. */
    choice: Nullable(Type.Integer({ minimum: 0 })),
    at: Time,
  },
  Strict,
);
export type RequestReply = Static<typeof RequestReply>;

/** A request as its asker and the colleagues who may see it get it. */
export const RequestView = Type.Object(
  {
    id: Id,
    kind: Type.Enum(REQUEST_KINDS),
    state: Type.Enum(REQUEST_STATES),
    visibility: Type.Enum(REQUEST_VISIBILITY),
    source: Type.Enum(['person', 'agent']),
    /** The agent that made it may read its thread: everyone asked is told so, before they answer. */
    agentReads: Type.Boolean(),
    from: RequestPerson,
    /** null: anyone in the office. */
    to: Nullable(RequestPerson),
    takenBy: Nullable(RequestPerson),
    /** Who `to` suggested asking instead, when they passed it back. */
    suggested: Nullable(RequestPerson),
    text: Type.String(),
    choices: Nullable(Type.Array(Type.String())),
    createdAt: Time,
    /** When `to` first had it on a screen, and when they opened it. */
    deliveredAt: Nullable(Time),
    seenAt: Nullable(Time),
    takenAt: Nullable(Time),
    startsAt: Nullable(Time),
    expiresAt: Time,
    closedAt: Nullable(Time),
    closedBy: Nullable(RequestPerson),
    thanked: Type.Boolean(),
    replies: Type.Array(RequestReply),
  },
  Strict,
);
export type RequestView = Static<typeof RequestView>;

/** What the office's display gets: who asks and who helps, never what about. */
export interface ShownRequest {
  id: number;
  kind: RequestKind;
  personId: number;
  takenBy: number | null;
  startsAt: number | null;
}

export const RequestCreate = Type.Object(
  {
    kind: Type.Enum(REQUEST_KINDS),
    text: Type.String({ minLength: 1, maxLength: 2000 }),
    to: Type.Optional(Nullable(Type.Integer())),
    visibility: Type.Optional(Type.Enum(REQUEST_VISIBILITY)),
    choices: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { minItems: 2, maxItems: MAX_CHOICES }),
    ),
  },
  Strict,
);
export type RequestCreate = Static<typeof RequestCreate>;

const Note = Type.Optional(Type.String({ maxLength: 2000 }));

export const RequestOp = Type.Union([
  Type.Object(
    { op: Type.Literal('take'), inMinutes: Type.Optional(Type.Integer({ minimum: 0, maximum: MAX_LATER_MIN })) },
    Strict,
  ),
  Type.Object({ op: Type.Literal('pass'), note: Note, suggest: Type.Optional(Type.Integer()) }, Strict),
  Type.Object(
    {
      op: Type.Literal('reply'),
      text: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
      choice: Type.Optional(Type.Integer({ minimum: 0, maximum: MAX_CHOICES - 1 })),
    },
    Strict,
  ),
  Type.Object({ op: Type.Literal('done') }, Strict),
  Type.Object({ op: Type.Literal('stuck') }, Strict),
  Type.Object({ op: Type.Literal('cancel'), note: Note }, Strict),
  Type.Object({ op: Type.Literal('redirect'), to: Nullable(Type.Integer()) }, Strict),
  Type.Object({ op: Type.Literal('thanks') }, Strict),
  Type.Object({ op: Type.Literal('seen') }, Strict),
]);
export type RequestOp = Static<typeof RequestOp>;

/**
 * The chat commands, so every client can use requests by typing, with nothing new to install:
 *
 *   !help [@name] <what>      !review [@name] <what>      !ask [@name] <question>
 *   !poll <question> | <choice> | <choice>...
 *   !take <name> [kind]   !later <name> <minutes>   !pass <name> [note]   !vote <name> <number>
 *   !re [@name] [kind] <text>   !done [name]   !stuck   !cancel [kind] [note]
 *   !redirect [kind] @name|everyone   !thanks   !requests
 *
 * `<name>` is the asker's, or the start of it; `[kind]` picks between requests. After an @, where
 * what follows may go to that one person only, it is the whole name.
 */
export type RequestCommand =
  | { cmd: 'create'; kind: RequestKind; to: string | null; text: string; choices: string[] | null }
  | { cmd: 'take'; who: string; kind: RequestKind | null; minutes: number }
  /** `whole`: the note with the kind word left in, for when that word was not meant as one. */
  | { cmd: 'pass'; who: string; kind: RequestKind | null; note: string; whole: string }
  | { cmd: 'vote'; who: string; choice: number }
  /** `at`: the first word was typed as a name, with an @. */
  | { cmd: 'reply'; at: boolean; first: string; rest: string; all: string }
  | { cmd: 'done'; who: string | null; kind: RequestKind | null }
  | { cmd: 'stuck' }
  | { cmd: 'cancel'; note: string }
  | { cmd: 'redirect'; kind: RequestKind | null; to: string | null }
  | { cmd: 'thanks' }
  | { cmd: 'list' }
  | { cmd: 'usage'; text: string };

/** A kind by its full name only: "ask" or "poll" in a note is as likely plain words. */
export const requestKindOf = (word: string | undefined): RequestKind | null => {
  const w = (word ?? '').toLowerCase();
  return REQUEST_KINDS.find((k) => k === w) ?? null;
};

/** Splits off a name, which is the first word. */
function takeName(rest: string): { at: boolean; who: string; tail: string } {
  const [, at, who, tail] = /^(@?)(\S*)\s*(.*)$/.exec(rest)!;
  return { at: at === '@', who: who!, tail: tail! };
}

/** Splits off a name, and a request kind after it when there is one. */
function whoAndKind(rest: string): { who: string; kind: RequestKind | null; tail: string } {
  const { who, tail: after } = takeName(rest);
  const [second, ...more] = after.split(' ');
  const kind = requestKindOf(second);
  return kind ? { who, kind, tail: more.join(' ') } : { who, kind: null, tail: after.trim() };
}

/** `null` when the text is not a request command. Expects text already cleaned (one line). */
export function parseRequestCommand(text: string): RequestCommand | null {
  const m = /^!([a-z]+)(?:\s+(.*))?$/i.exec(text);
  if (!m) return null;
  const word = m[1]!.toLowerCase();
  const rest = (m[2] ?? '').trim();
  const usage = (what: string): RequestCommand => ({ cmd: 'usage', text: what });

  const created = REQUEST_KINDS.find((k) => KINDS[k].word === word);
  if (created) {
    const target = rest.startsWith('@') ? takeName(rest) : null;
    const to = target ? target.who : null;
    let body = (target ? target.tail : rest).trim();
    let choices: string[] | null = null;
    if (created === 'poll') {
      const parts = body.split('|').map((p) => p.trim());
      body = parts[0] ?? '';
      choices = parts.slice(1).filter((c) => c !== '');
      if (choices.length < 2) return usage('A poll needs two choices or more: !poll Lunch at 1 or 2? | 1 | 2');
    }
    if (body === '') return usage(`Say what about: !${word} ${to ? `@${to} ` : ''}<what you need>`);
    return { cmd: 'create', kind: created, to, text: body, choices };
  }

  switch (word) {
    case 'take': {
      if (rest === '') return usage('Say whose: !take <name>');
      const { who, kind } = whoAndKind(rest);
      return { cmd: 'take', who, kind, minutes: 0 };
    }
    case 'later': {
      const { who, kind, tail } = whoAndKind(rest);
      const minutes = Number.parseInt(tail, 10);
      if (who === '' || !(minutes >= 1 && minutes <= MAX_LATER_MIN))
        return usage(`Say whose and in how many minutes: !later <name> 20 (up to ${MAX_LATER_MIN})`);
      return { cmd: 'take', who, kind, minutes };
    }
    case 'pass': {
      if (rest === '') return usage('Say whose: !pass <name> [a note, such as who to ask instead]');
      const { who, kind, tail } = whoAndKind(rest);
      return { cmd: 'pass', who, kind, note: tail, whole: takeName(rest).tail.trim() };
    }
    case 'vote': {
      const { who, tail } = takeName(rest);
      const choice = Number.parseInt(tail, 10);
      if (who === '' || !(choice >= 1)) return usage('Say whose poll and which choice: !vote <name> 2');
      return { cmd: 'vote', who, choice: choice - 1 };
    }
    case 're': {
      if (rest === '') return usage('Say something: !re [@name] <text>');
      const { at, who, tail } = takeName(rest);
      return { cmd: 'reply', at, first: who, rest: tail.trim(), all: rest };
    }
    case 'done': {
      const { who, kind } = whoAndKind(rest);
      return { cmd: 'done', who: who === '' ? null : who, kind };
    }
    case 'stuck':
      return { cmd: 'stuck' };
    case 'cancel':
      return { cmd: 'cancel', note: rest };
    case 'redirect': {
      const [first = '', ...more] = rest.split(' ');
      const kind = more.length > 0 ? requestKindOf(first) : null;
      const { who } = takeName(kind ? more.join(' ').trim() : rest);
      if (who === '') return usage('Say who to: !redirect @name, or !redirect everyone');
      return { cmd: 'redirect', kind, to: /^(everyone|anyone|all)$/i.test(who) ? null : who };
    }
    case 'thanks':
    case 'thx':
      return { cmd: 'thanks' };
    case 'requests':
      return { cmd: 'list' };
    default:
      return null;
  }
}

/** The pseudo-person request notices come from. */
export const OFFICE_VOICE: Person = { id: 0, name: 'Office', color: '#8a8f98' };
