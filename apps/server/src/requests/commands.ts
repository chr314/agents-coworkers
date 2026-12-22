import {
  type ChatMessage,
  findColleague,
  KINDS,
  nameColleague,
  OFFICE_VOICE,
  type Person,
  type RequestCommand,
  type RequestKind,
  requestKindOf,
} from '@agents-coworkers/protocol';
import type { Ctx } from '../context.ts';
import { fail } from '../lib/errors.ts';
import { canSee, RequestDesk } from './service.ts';
import type { RequestRow } from './store.ts';

const refuse = (message: string): never => fail(409, 'refused', message);

/**
 * A command means one request or is refused: guessing which would show what somebody wrote to
 * people it was not meant for.
 *
 * Runs a request command typed in the chat (`!help @maria …`, `!take nikos`), so every client can
 * use requests. Returns the line it posted, which the sender gets back like one of their own.
 */
export function runRequestCommand(ctx: Ctx, officeId: string, me: Person, cmd: RequestCommand): ChatMessage {
  const desk = new RequestDesk(ctx, officeId);
  const toMe = (text: string) => ctx.live.office(officeId).chat.post(OFFICE_VOICE, text, ctx.now(), { to: [me.id] });
  const members = ctx.offices.memberList(officeId);
  const colleague = (who: string): Person => {
    const found = findColleague(members, who, me.id);
    return found.ok ? found.person : refuse(found.error);
  };
  const all = ctx.requests.ofOffice(officeId).filter((r) => canSee(r, me.id));
  const active = all.filter((r) => r.state === 'open' || r.state === 'returned' || r.state === 'taken');
  /** For what only that person should read. */
  const reader = (who: string): Person => {
    const found = nameColleague(members, who, me.id);
    return found.ok ? found.person : refuse(found.error);
  };
  const latest = (rows: RequestRow[], none: string) =>
    [...rows].sort((a, b) => (a.closedAt ?? 0) - (b.closedAt ?? 0)).at(-1) ?? refuse(none);
  const one = (rows: RequestRow[], none: string, whose: string, example: (kind: RequestKind) => string) => {
    if (rows.length === 0) refuse(none);
    if (rows.length > 1)
      refuse(`${whose} a ${rows.map((r) => r.kind).join(' and a ')} open: say which, e.g. ${example(rows[0]!.kind)}`);
    return rows[0]!;
  };
  const own = (kind: RequestKind | null) =>
    active.filter((r) => r.askedBy === me.id && (kind === null || r.kind === kind));
  const NONE = 'You have no request open.';

  switch (cmd.cmd) {
    case 'usage':
      return toMe(cmd.text);

    case 'list': {
      const name = (p: { id: number; name: string } | null) =>
        p === null ? 'everyone' : p.id === me.id ? 'you' : p.name;
      const lines = active.map((r) => {
        const v = desk.viewOf(r);
        const state =
          r.state === 'taken' ? `, ${name(v.takenBy)} on it` : r.state === 'returned' ? ', passed back' : '';
        const reads = r.agentReads ? ', their agent reads the replies' : '';
        return `${name(v.from)}: ${r.kind} for ${name(v.to)}${state}${reads}`;
      });
      return toMe(lines.length ? `Open requests: ${lines.join('; ')}` : 'No open requests.');
    }

    case 'create': {
      const to = cmd.to === null ? null : reader(cmd.to).id;
      return desk.create(me, { kind: cmd.kind, text: cmd.text, to, ...(cmd.choices ? { choices: cmd.choices } : {}) })
        .notice;
    }

    case 'take': {
      const who = colleague(cmd.who);
      const rows = active.filter(
        (r) =>
          r.askedBy === who.id &&
          KINDS[r.kind].shape === 'claim' &&
          (cmd.kind === null || r.kind === cmd.kind) &&
          r.state === 'open' &&
          (r.askedOf === null || r.askedOf === me.id),
      );
      const row = one(
        rows,
        `${who.name} has nothing open you can take.`,
        `${who.name} has`,
        (kind) => `!take ${cmd.who} ${kind}`,
      );
      return desk.act(me, row, { op: 'take', inMinutes: cmd.minutes }).notice!;
    }

    case 'pass': {
      const who = colleague(cmd.who);
      const held = active.filter(
        (r) =>
          r.askedBy === who.id &&
          ((r.state === 'open' && r.askedOf === me.id) || (r.state === 'taken' && r.takenBy === me.id)),
      );
      const ofKind = held.filter((r) => r.kind === cmd.kind);
      // "!pass nikos review it after lunch" about his help: "review" was part of the note.
      const [rows, note] = cmd.kind !== null && ofKind.length > 0 ? [ofKind, cmd.note] : [held, cmd.whole];
      const row = one(
        rows,
        `${who.name} has asked you for nothing you can pass.`,
        `${who.name} has`,
        (kind) => `!pass ${cmd.who} ${kind}`,
      );
      return desk.act(me, row, { op: 'pass', ...(note ? { note } : {}) }).notice!;
    }

    case 'vote': {
      const who = colleague(cmd.who);
      const row = one(
        active.filter((r) => r.askedBy === who.id && r.kind === 'poll'),
        `${who.name} has no poll open.`,
        `${who.name} has`,
        () => `!vote ${cmd.who} 1`,
      );
      return desk.act(me, row, { op: 'reply', choice: cmd.choice }).notice!;
    }

    case 'reply': {
      // `!re help <text>`: your own help request. `!re @nikos <text>`: Nikos's. `!re <text>`: your own.
      const threads = active.filter((r) => r.kind !== 'poll');
      const answer = (row: RequestRow, text: string) => {
        if (text === '') refuse('Say something after the name.');
        return desk.act(me, row, { op: 'reply', text }).notice!;
      };
      const kind = requestKindOf(cmd.first);
      if (!cmd.at && kind !== null) {
        const row = threads.find((r) => r.askedBy === me.id && r.kind === kind);
        if (row) return answer(row, cmd.rest);
      }

      const found = nameColleague(members, cmd.first, me.id);
      if (found.ok) return answer(...theirThread(threads, all, me, found.person, cmd.rest));
      if (cmd.at) refuse(found.error);
      // Not a name, but the start of one: "!re nik in the vault" may be for Nikos.
      const near = findColleague(members, cmd.first, me.id);
      if (near.ok && threads.some((r) => r.askedBy === near.person.id))
        refuse(`Is that for ${near.person.name}? Type the whole name: !re @${near.person.name} …`);
      const row = one(
        threads.filter((r) => r.askedBy === me.id),
        'Say whose: !re @name <text>',
        'You have',
        (k) => `!re ${k} <text>`,
      );
      return answer(row, cmd.all);
    }

    case 'done': {
      const ownKind = requestKindOf(cmd.who ?? undefined);
      if (cmd.who === null || ownKind !== null) {
        const row = one(own(ownKind), NONE, 'You have', (kind) => `!done ${kind}`);
        return desk.act(me, row, { op: 'done' }).notice!;
      }
      const who = colleague(cmd.who);
      const theirs = active.filter((r) => r.askedBy === who.id && (cmd.kind === null || r.kind === cmd.kind));
      const taken = theirs.filter((r) => r.state === 'taken' && r.takenBy === me.id);
      const asked = theirs.filter((r) => r.state === 'open' && r.askedOf === me.id && KINDS[r.kind].shape === 'claim');
      const row = one(
        taken.length > 0 ? taken : asked,
        `${who.name} has nothing with you to close.`,
        `${who.name} has`,
        (kind) => `!done ${cmd.who} ${kind}`,
      );
      return desk.act(me, row, { op: 'done' }).notice!;
    }

    case 'stuck': {
      const row = latest(
        all.filter(
          (r) => r.askedBy === me.id && r.state === 'solved' && r.takenBy !== null && r.closedBy === r.takenBy,
        ),
        'Nobody has marked a request of yours solved.',
      );
      return desk.act(me, row, { op: 'stuck' }).notice!;
    }

    case 'cancel': {
      const [first = '', ...more] = cmd.note.split(' ');
      const kind = requestKindOf(first);
      const named = kind !== null && own(kind).length > 0;
      const row = one(own(named ? kind : null), NONE, 'You have', (k) => `!cancel ${k}`);
      const note = (named ? more.join(' ') : cmd.note).trim();
      return desk.act(me, row, { op: 'cancel', ...(note ? { note } : {}) }).notice!;
    }

    case 'redirect': {
      const to = cmd.to === null ? null : reader(cmd.to).id;
      const row = one(
        own(cmd.kind),
        NONE,
        'You have',
        (k) => `!redirect ${k} ${cmd.to === null ? 'everyone' : `@${cmd.to}`}`,
      );
      return desk.act(me, row, { op: 'redirect', to }).notice!;
    }

    case 'thanks': {
      const row = latest(
        all.filter((r) => r.askedBy === me.id && r.state === 'solved' && !r.thanked),
        'You have nothing solved to say thanks for.',
      );
      return desk.act(me, row, { op: 'thanks' }).notice!;
    }
  }
}

/** The one open thread of a colleague's that an answer is for, and the answer without the word that picked it. */
function theirThread(
  threads: RequestRow[],
  all: RequestRow[],
  me: Person,
  who: Person,
  text: string,
): [RequestRow, string] {
  const rows = threads.filter((r) => r.askedBy === who.id);
  const [first = '', ...more] = text.split(' ');
  const picked = rows.find((r) => r.kind === requestKindOf(first));
  if (picked) return [picked, more.join(' ').trim()];
  if (rows.length === 0) refuse(`${who.name} has nothing open to answer.`);
  if (rows.length > 1)
    refuse(
      `${who.name} has a ${rows.map((r) => r.kind).join(' and a ')} open: say which, e.g. !re @${who.name} ${rows[0]!.kind} <text>`,
    );
  const row = rows[0]!;
  // What they asked this person privately is closed; the open one is read by the whole office.
  const wasPrivate = all.some((r) => r.askedBy === who.id && r.visibility === 'private' && r.closedAt !== null);
  if (row.visibility === 'office' && wasPrivate && row.takenBy !== me.id)
    refuse(
      `What ${who.name} asked you privately is closed. To answer their ${row.kind} where everybody reads it: !re @${who.name} ${row.kind} <text>`,
    );
  return [row, text];
}
