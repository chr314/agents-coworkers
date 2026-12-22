import {
  agentOf,
  type ChatMessage,
  cleanChatText,
  isActive,
  KINDS,
  MAX_CHOICE_TEXT,
  MAX_CLOSED_KEPT,
  MAX_CLOSED_SHOWN,
  MAX_REPLIES,
  MAX_REPLIES_SHOWN,
  MAX_REPLY_TEXT,
  MAX_REQUEST_TEXT,
  MAX_REQUESTS_FOR_ONE,
  MAX_REQUESTS_FROM_ONE,
  OFFICE_VOICE,
  type Person,
  REQUEST_GRACE_MS,
  REQUEST_NUDGE_MS,
  type RequestCreate,
  type RequestOp,
  type RequestView,
  readingAgentOf,
  type ServerMessage,
  type ShownRequest,
} from '@agents-coworkers/protocol';
import { toPerson } from '../auth/store.ts';
import type { Ctx } from '../context.ts';
import { fail, notFound } from '../lib/errors.ts';
import { settingsOf } from '../offices/store.ts';
import type { ReplyRow, RequestRow } from './store.ts';

// The rules of requests, kept apart from the routes and the chat commands that both use them.
// Every change tells the people concerned in the chat (a private request: only them) and the
// display (who asks and who helps, never what about).

const refuse = (message: string): never => fail(409, 'refused', message);

/** Requests go through the chat, so they need it on as well as their own switch. */
export const requestsOn = (settings: ReturnType<typeof settingsOf>): boolean =>
  settings.features.chat && settings.features.requests;

/** The asker, and everyone the request has been put to or taken by. */
function involved(row: RequestRow): number[] {
  return [...new Set([row.askedBy, ...row.sharedWith, ...(row.takenBy === null ? [] : [row.takenBy])])];
}

export function canSee(row: RequestRow, personId: number): boolean {
  return row.visibility === 'office' || involved(row).includes(personId);
}

/** Who made the request, or does something to it: the person, or their agent for them. */
export type By = { agent: false } | { agent: true; reads: boolean };
const PERSON: By = { agent: false };

/** Asks somebody for something, so it says when the agent will read what they answer. */
const askerName = (name: string, by: By): string =>
  by.agent ? (by.reads ? readingAgentOf(name) : agentOf(name)) : name;

/** A note as the end of a sentence. */
const ending = (note: string | null): string => (note ? `: ${/[.!?]$/.test(note) ? note : `${note}.`}` : '.');

function minutes(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m >= 90 ? `${Math.round(m / 60)} hours` : `${m} min`;
}

export class RequestDesk {
  private names = new Map<number, Person | null>();

  constructor(
    private ctx: Ctx,
    private officeId: string,
  ) {}

  private person(id: number | null): Person | null {
    if (id === null) return null;
    if (!this.names.has(id)) {
      const account = this.ctx.accounts.get(id);
      this.names.set(id, account ? toPerson(account) : null);
    }
    return this.names.get(id) ?? null;
  }

  private name(id: number | null): string {
    return this.person(id)?.name ?? 'someone';
  }

  /** "Nikos's help" */
  private label(row: RequestRow): string {
    return `${this.name(row.askedBy)}'s ${row.kind}`;
  }

  /** Keeps what somebody added to the thread; false when it is full. */
  private remember(row: RequestRow, by: Person, text: string, byAgent = false): boolean {
    if (this.ctx.requests.replyCount(row.id) >= MAX_REPLIES) return false;
    this.ctx.requests.addReply({
      requestId: row.id,
      accountId: by.id,
      text,
      byAgent,
      choice: null,
      at: this.ctx.now(),
    });
    return true;
  }

  /** Refuses to put one more request to somebody who has enough of them, or enough from this asker. */
  private checkRoom(to: number, from: Person): void {
    if (this.ctx.requests.waitingOn(this.officeId, to, from.id) >= MAX_REQUESTS_FROM_ONE)
      refuse(`${this.name(to)} has ${MAX_REQUESTS_FROM_ONE} requests of yours already. Ask someone else, or everyone.`);
    if (this.ctx.requests.waitingOn(this.officeId, to) >= MAX_REQUESTS_FOR_ONE)
      refuse(`${this.name(to)} has ${MAX_REQUESTS_FOR_ONE} requests waiting already. Ask someone else, or everyone.`);
  }

  private isMember(personId: number): boolean {
    return this.ctx.offices.membership(personId, this.officeId) !== null;
  }

  view(row: RequestRow, replies: ReplyRow[]): RequestView {
    const placeholder = { id: 0, name: 'someone', color: '#888888' };
    return {
      id: row.id,
      kind: row.kind,
      state: row.state,
      visibility: row.visibility,
      source: row.source,
      agentReads: row.agentReads,
      from: this.person(row.askedBy) ?? placeholder,
      to: this.person(row.askedOf),
      takenBy: this.person(row.takenBy),
      suggested: this.person(row.suggested),
      text: row.text,
      choices: row.choices,
      createdAt: row.createdAt,
      deliveredAt: row.deliveredAt,
      seenAt: row.seenAt,
      takenAt: row.takenAt,
      startsAt: row.startsAt,
      expiresAt: row.expiresAt,
      closedAt: row.closedAt,
      closedBy: this.person(row.closedBy),
      thanked: row.thanked,
      replies: replies.map((r) => ({
        id: r.id,
        by: this.person(r.accountId) ?? placeholder,
        byAgent: r.byAgent,
        text: r.text,
        choice: r.choice,
        at: r.at,
      })),
    };
  }

  /** What one person may see: open requests, and for a day after the last closed ones that concern them. */
  listFor(personId: number): RequestView[] {
    const { requests } = this.ctx;
    const open = requests.active(this.officeId).filter((r) => canSee(r, personId));
    const rows = [...requests.closedWith(this.officeId, personId, MAX_CLOSED_SHOWN), ...open];
    const threads = requests.threads(
      rows.map((r) => r.id),
      MAX_REPLIES_SHOWN,
    );
    return rows.sort((a, b) => a.id - b.id).map((r) => this.view(r, threads.get(r.id) ?? []));
  }

  viewOf(row: RequestRow): RequestView {
    return this.view(row, this.ctx.requests.threads([row.id], MAX_REPLIES_SHOWN).get(row.id) ?? []);
  }

  shown(now: number): ShownRequest[] {
    const office = this.ctx.offices.byId(this.officeId);
    if (!office || !requestsOn(settingsOf(office))) return [];
    return this.ctx.requests
      .active(this.officeId)
      .filter(
        (r) =>
          r.visibility === 'office' ||
          // A private one shows only once its colleague is walking over, which says it anyway.
          (r.state === 'taken' && KINDS[r.kind].visit && (r.startsAt ?? 0) <= now),
      )
      .map((r) => ({ id: r.id, kind: r.kind, personId: r.askedBy, takenBy: r.takenBy, startsAt: r.startsAt }));
  }

  shownMessage(now: number, solved: number[] = []): ServerMessage {
    return { t: 'requests', now, requests: this.shown(now), solved };
  }

  private publish(solved: number[] = []): void {
    this.ctx.live.publish(this.officeId, this.shownMessage(this.ctx.now(), solved));
  }

  /**
   * Posts a line about `row` in the chat. `news` goes to the whole office when the request is the
   * office's; a thread line only to the people in the conversation. A private request's lines go
   * only to the people it involves. `hint` ends the line with what to type next.
   */
  private say(
    row: RequestRow,
    text: string,
    opts: { from?: Person; byAgent?: boolean; thread?: boolean; to?: number[]; hint?: string } = {},
  ): ChatMessage {
    let to: number[] | undefined = opts.to;
    if (to === undefined && (row.visibility === 'private' || opts.thread)) {
      const repliers = this.ctx.requests.replies([row.id]).map((r) => r.accountId);
      to = [...new Set([...involved(row), ...repliers, ...(opts.from ? [opts.from.id] : [])])];
    }
    const { hint } = opts;
    const request = { id: row.id, kind: row.kind, ...(hint ? { hint } : {}) };
    return this.ctx.live
      .office(this.officeId)
      .chat.post(opts.from ?? OFFICE_VOICE, hint ? `${text} ${hint}` : text, this.ctx.now(), {
        request,
        to,
        ...(opts.byAgent ? { byAgent: true } : {}),
      });
  }

  private hint(row: RequestRow): string {
    const h = this.name(row.askedBy);
    if (row.kind === 'poll') return `(!vote ${h} <number>)`;
    if (KINDS[row.kind].shape === 'reply') return `(!re @${h} <answer>)`;
    return row.askedOf === null ? `(!take ${h})` : `(!take ${h}, !later ${h} 20, !pass ${h})`;
  }

  create(me: Person, input: RequestCreate, by: By = PERSON): { row: RequestRow; notice: ChatMessage } {
    const now = this.ctx.now();
    const kind = KINDS[input.kind];
    const text = cleanChatText(input.text, MAX_REQUEST_TEXT) ?? fail(400, 'invalid', 'Say what you need');
    const to = input.to ?? null;
    if (to !== null) {
      if (to === me.id) refuse('That is you. Ask somebody else.');
      if (!this.isMember(to)) refuse('Nobody here is that person.');
      this.checkRoom(to, me);
    }
    const visibility = input.visibility ?? (to === null ? 'office' : 'private');
    if (visibility === 'private' && to === null) refuse('Only a request to one person can be private.');

    let choices: string[] | null = null;
    if (input.kind === 'poll') {
      choices = (input.choices ?? []).map((c) => cleanChatText(c, MAX_CHOICE_TEXT) ?? '').filter((c) => c !== '');
      if (choices.length < 2) fail(400, 'invalid', 'A poll needs two choices or more');
    } else if (input.choices) fail(400, 'invalid', 'Only a poll has choices');

    const mine = this.ctx.requests.active(this.officeId).find((r) => r.askedBy === me.id && r.kind === input.kind);
    if (mine) refuse(`You have a ${input.kind} request open already: close or cancel it first.`);

    this.ctx.requests.trimClosed(this.officeId, me.id, MAX_CLOSED_KEPT);
    const row = this.ctx.requests.add({
      officeId: this.officeId,
      kind: input.kind,
      state: 'open',
      visibility,
      source: by.agent ? 'agent' : 'person',
      agentReads: by.agent && by.reads,
      askedBy: me.id,
      askedOf: to,
      sharedWith: to === null ? [] : [to],
      text,
      choices,
      createdAt: now,
      askedAt: now,
      expiresAt: now + kind.openMs,
    });
    const whom = to === null ? '' : ` ${this.name(to)}`;
    const listed = choices ? ` ${choices.map((c, i) => `${i + 1}) ${c}`).join(' ')}` : '';
    const notice = this.say(row, `${askerName(me.name, by)} asks${whom} for ${kind.wants}: ${text}${listed}`, {
      hint: this.hint(row),
    });
    this.publish();
    return { row, notice };
  }

  act(me: Person, row: RequestRow, op: RequestOp, by: By = PERSON): { row: RequestRow; notice: ChatMessage | null } {
    if (!canSee(row, me.id)) notFound('No such request');
    const now = this.ctx.now();
    const kind = KINDS[row.kind];
    const asker = row.askedBy === me.id;
    const actor = by.agent ? agentOf(me.name) : me.name;
    const update = (patch: Parameters<Ctx['requests']['update']>[1]) => this.ctx.requests.update(row.id, patch);
    const open = () => {
      if (!isActive(row.state)) refuse('That request is closed.');
    };

    switch (op.op) {
      case 'seen': {
        if (row.askedOf === me.id && row.seenAt === null)
          row = update({ seenAt: now, deliveredAt: row.deliveredAt ?? now });
        return { row, notice: null };
      }

      case 'take': {
        if (kind.shape !== 'claim') refuse('Answer it instead: nobody takes a question or a poll.');
        if (asker) refuse('That is your own request.');
        if (row.state === 'taken') refuse(`${this.name(row.takenBy)} has it already.`);
        if (row.state !== 'open') refuse('It is not waiting for anyone right now.');
        if (row.askedOf !== null && row.askedOf !== me.id) refuse(`It is for ${this.name(row.askedOf)}.`);
        const later = (op.inMinutes ?? 0) * 60_000;
        const startsAt = now + later;
        row = update({
          state: 'taken',
          takenBy: me.id,
          takenAt: now,
          startsAt,
          // Due at once: nobody needs reminding to go now.
          remindedAt: later > 0 ? null : now,
          seenAt: row.seenAt ?? now,
          deliveredAt: row.deliveredAt ?? now,
          expiresAt: startsAt + kind.takenMs,
        });
        const how =
          later > 0
            ? `${me.name} will get to ${this.label(row)} in ${minutes(later)}`
            : kind.visit
              ? `${me.name} is coming over to help ${this.name(row.askedBy)}`
              : `${me.name} is on ${this.label(row)}`;
        const notice = this.say(row, how);
        this.publish();
        return { row, notice };
      }

      case 'pass': {
        open();
        const holding = row.state === 'taken' ? row.takenBy === me.id : row.askedOf === me.id && row.state === 'open';
        if (!holding)
          refuse(row.askedOf === null ? 'It is open to everyone: just leave it.' : 'It is not yours to pass.');
        const suggest =
          op.suggest !== undefined && op.suggest !== row.askedBy && op.suggest !== me.id && this.isMember(op.suggest)
            ? op.suggest
            : null;
        row = update({
          state: 'returned',
          takenBy: null,
          takenAt: null,
          startsAt: null,
          suggested: suggest,
          seenAt: row.seenAt ?? now,
        });
        const note = cleanChatText(op.note ?? '', MAX_REPLY_TEXT);
        if (note) this.remember(row, me, note);
        const next = suggest === null ? '' : ` Try ${this.name(suggest)}?`;
        const typed = suggest === null ? '' : `(!redirect ${row.kind} @${this.name(suggest)}) `;
        const notice = this.say(row, `${me.name} can't take ${this.label(row)} now${ending(note)}${next}`, {
          to: [...new Set([...involved(row), me.id])],
          hint: `${typed}Or !redirect ${row.kind} everyone, or !cancel ${row.kind}.`,
        });
        this.publish();
        return { row, notice };
      }

      case 'reply': {
        open();
        if (row.kind === 'poll') {
          if (op.choice === undefined || op.text !== undefined) refuse('In a poll, vote for a choice.');
          if (op.choice! >= (row.choices?.length ?? 0)) refuse('There is no such choice.');
          this.ctx.requests.vote(row.id, me.id, op.choice!, now);
          const notice = this.say(
            row,
            `${me.name} voted ${op.choice! + 1}) ${row.choices![op.choice!]} in ${this.label(row)}`,
            { to: [row.askedBy, me.id] },
          );
          return { row, notice };
        }
        if (op.choice !== undefined) refuse('Only a poll has choices.');
        const text = cleanChatText(op.text ?? '', MAX_REPLY_TEXT) ?? fail(400, 'invalid', 'Say something');
        if (!this.remember(row, me, text, by.agent)) refuse('That thread is full. Talk in the chat.');
        if (row.askedOf === me.id && row.seenAt === null) row = update({ seenAt: now });
        const notice = this.say(row, `[${this.label(row)}] ${text}`, {
          from: me,
          thread: true,
          byAgent: by.agent,
        });
        return { row, notice };
      }

      case 'done': {
        open();
        const taker = row.state === 'taken' && row.takenBy === me.id;
        // Asked by name, a colleague may just do it, without saying first that they will.
        const asked = row.state === 'open' && row.askedOf === me.id && kind.shape === 'claim';
        if (!asker && !taker && !asked) refuse('Only the asker, or whoever took it, can close it.');
        row = update({
          state: 'solved',
          closedAt: now,
          closedBy: me.id,
          ...(asked ? { takenBy: me.id, takenAt: now, startsAt: now, seenAt: row.seenAt ?? now } : {}),
        });
        const helper = row.takenBy === null || row.takenBy === me.id ? '' : ` with ${this.name(row.takenBy)}`;
        const how =
          kind.shape === 'reply'
            ? `${this.label(row)} is closed${by.agent ? ` by ${actor}` : ''}`
            : asker
              ? `${actor} got ${kind.wants}${helper}: solved`
              : `${me.name} solved ${this.label(row)}. ${this.name(row.askedBy)}, still stuck?`;
        const notice = this.say(row, how, kind.shape === 'claim' && !asker ? { hint: '!stuck' } : {});
        this.publish([row.id]);
        return { row, notice };
      }

      case 'stuck': {
        if (!asker) refuse('Only the asker can say that.');
        if (row.state !== 'solved' || row.takenBy === null || row.closedBy !== row.takenBy)
          refuse('Only a request someone else marked solved can go back to them.');
        row = update({
          state: 'taken',
          closedAt: null,
          closedBy: null,
          startsAt: now,
          remindedAt: now,
          expiresAt: now + kind.takenMs,
        });
        const notice = this.say(row, `${me.name} is still stuck: back to ${this.name(row.takenBy)}`);
        this.publish();
        return { row, notice };
      }

      case 'cancel': {
        open();
        if (!asker) refuse('Only the asker can cancel it.');
        const note = cleanChatText(op.note ?? '', MAX_REPLY_TEXT);
        if (note) this.remember(row, me, note);
        row = update({ state: 'cancelled', closedAt: now, closedBy: me.id });
        const notice = this.say(row, `${actor} doesn't need ${kind.wants} any more${note ? `: ${note}` : ''}`, {
          to: row.visibility === 'private' ? undefined : involved(row),
        });
        this.publish();
        return { row, notice };
      }

      case 'redirect': {
        open();
        if (!asker) refuse('Only the asker can put it to someone else.');
        const to = op.to;
        if (to !== null) {
          if (to === me.id) refuse('That is you. Ask somebody else.');
          if (!this.isMember(to)) refuse('Nobody here is that person.');
          if (to === row.askedOf && row.state === 'open') refuse(`It is with ${this.name(to)} already.`);
          this.checkRoom(to, me);
        }
        const before = involved(row);
        const asking = askerName(me.name, row.agentReads ? { agent: true, reads: true } : by);
        row = update({
          state: 'open',
          askedOf: to,
          askedAt: now,
          // Opened to everyone, everyone sees it.
          visibility: to === null ? 'office' : row.visibility,
          sharedWith: to === null ? row.sharedWith : [...new Set([...row.sharedWith, to])],
          takenBy: null,
          takenAt: null,
          startsAt: null,
          suggested: null,
          deliveredAt: null,
          seenAt: null,
          nudgedAt: null,
          remindedAt: null,
          expiresAt: Math.max(row.expiresAt, now + kind.openMs / 2),
        });
        const notice = this.say(
          row,
          to === null
            ? `${asking} asks everyone for ${kind.wants}: ${row.text}`
            : `${asking} asks ${this.name(to)} for ${kind.wants}: ${row.text}`,
          {
            hint: this.hint(row),
            ...(row.visibility === 'private' ? { to: [...new Set([...before, ...involved(row)])] } : {}),
          },
        );
        this.publish();
        return { row, notice };
      }

      case 'thanks': {
        if (!asker) refuse('Only the asker can say thanks for it.');
        if (row.state !== 'solved') refuse('Say thanks once it is solved.');
        if (row.thanked) refuse('You said thanks already.');
        const helpers = row.takenBy === null ? this.repliers(row) : [row.takenBy];
        if (helpers.length === 0) refuse('Nobody helped with it to thank.');
        row = update({ thanked: true });
        const notice = this.say(
          row,
          `${me.name} thanks ${helpers.map((id) => this.name(id)).join(' and ')} for ${kind.wants}`,
          { to: [me.id, ...helpers] },
        );
        return { row, notice };
      }
    }
  }

  private repliers(row: RequestRow): number[] {
    const ids = this.ctx.requests.replies([row.id]).map((r) => r.accountId);
    return [...new Set(ids)].filter((id) => id !== row.askedBy);
  }

  /** Expires, reminds and nudges what is due in this office. */
  due(row: RequestRow, now: number): void {
    if (row.expiresAt <= now) {
      const closed = this.ctx.requests.update(row.id, { state: 'expired', closedAt: now, closedBy: null });
      this.say(closed, `${this.label(closed)} ran out of time and is closed`, { to: involved(closed) });
      this.publish();
      return;
    }
    if (row.state === 'taken' && row.remindedAt === null && row.startsAt !== null && row.startsAt <= now) {
      const reminded = this.ctx.requests.update(row.id, { remindedAt: now });
      this.say(reminded, `Time for ${this.label(reminded)}, ${this.name(reminded.takenBy)}`, {
        to: involved(reminded),
      });
      this.publish();
      return;
    }
    if (
      row.state === 'open' &&
      row.askedOf !== null &&
      row.nudgedAt === null &&
      row.askedAt + REQUEST_NUDGE_MS <= now
    ) {
      const nudged = this.ctx.requests.update(row.id, { nudgedAt: now });
      this.say(nudged, `${this.name(nudged.askedOf)} hasn't taken your ${nudged.kind} request yet.`, {
        to: [nudged.askedBy],
        hint: `Keep waiting, or !redirect ${nudged.kind} @name, !redirect ${nudged.kind} everyone, !cancel ${nudged.kind}`,
      });
    }
  }
}

/** Every office's due requests, then the ones closed for longer than the grace period go. */
export function tickRequests(ctx: Ctx): void {
  const now = ctx.now();
  for (const row of ctx.requests.due(now, now - REQUEST_NUDGE_MS)) new RequestDesk(ctx, row.officeId).due(row, now);
  ctx.requests.purge(now - REQUEST_GRACE_MS);
}
