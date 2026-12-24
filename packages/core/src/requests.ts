/**
 * Requests as every client offers them: what one says, and what this person can do with it now.
 * The server has the last word; this only decides what to show. No Node APIs, like office.ts.
 */
import type { ChatMe, NewRequest, OfficeRequest, RequestOp, RequestPerson } from './chat.ts';
import { clock } from './office.ts';

/** `needs`: something the person has to add first, then `requestOp` makes the op of it. */
export type RequestAction = { key: string; label: string; main?: true } & (
  | { op: RequestOp }
  | { needs: 'text' | 'minutes' | 'person' }
);

export const LATER_MIN = [15, 30, 60, 120] as const;
export const later = (minutes: number): string => (minutes < 60 ? `${minutes} min` : `${minutes / 60} h`);

export const REQUEST_KINDS = [
  { kind: 'help', label: 'Help', wants: 'a hand', placeholder: 'What are you stuck on?' },
  { kind: 'review', label: 'Review', wants: 'a review', placeholder: 'What should they look at?' },
  { kind: 'question', label: 'Question', wants: 'an answer', placeholder: 'What do you want to know?' },
  { kind: 'poll', label: 'Poll', wants: 'votes', placeholder: 'Lunch at? | 12:30 | 13:00' },
] as const;

const wants = (kind: string) => REQUEST_KINDS.find((k) => k.kind === kind)?.wants ?? kind;
const isActive = (r: OfficeRequest) => r.state === 'open' || r.state === 'returned' || r.state === 'taken';
const isClaim = (r: OfficeRequest) => r.kind === 'help' || r.kind === 'review';

/** A colleague marked it solved: the asker may thank them, or say it is not. */
const isToConfirm = (r: OfficeRequest, me: ChatMe) =>
  r.from.id === me.id && r.state === 'solved' && !r.thanked && r.takenBy !== null;

const GROUPS = ['forMe', 'mine', 'office'] as const;

/** Whether it waits for this person, is their own, or is just going on in the office. */
export function requestGroup(r: OfficeRequest, me: ChatMe): (typeof GROUPS)[number] {
  if (r.from.id === me.id) return 'mine';
  return r.takenBy?.id === me.id || (r.state === 'open' && r.to?.id === me.id) ? 'forMe' : 'office';
}

/** What waits for this person first, then what they asked, then the rest of the office's. */
export function openRequests<R extends OfficeRequest>(list: readonly R[], me: ChatMe | null): R[] {
  if (me === null) return [];
  const rank = (r: R) => GROUPS.indexOf(requestGroup(r, me));
  return list.filter((r) => isActive(r) || isToConfirm(r, me)).sort((a, b) => rank(a) - rank(b) || a.id - b.id);
}

/** Whom the asker can put it to instead: anyone but whoever it is waiting for now. */
export function askInstead<P extends { id: number }>(
  r: OfficeRequest,
  colleagues: readonly P[],
): { everyone: boolean; people: P[] } {
  const isWaiting = r.state === 'open';
  return {
    everyone: !isWaiting || r.to !== null,
    people: colleagues.filter((p) => !isWaiting || p.id !== r.to?.id),
  };
}

export function requestTitle(r: OfficeRequest, me: ChatMe | null): string {
  const to = r.to === null ? 'everyone' : r.to.id === me?.id ? 'you' : r.to.name;
  return r.from.id === me?.id
    ? `${r.source === 'agent' ? 'Your agent' : 'You'} asked ${to} for ${wants(r.kind)}`
    : `${r.from.name}${r.source === 'agent' ? "'s agent" : ''}${r.agentReads ? ', which reads the replies,' : ''} asks ${to} for ${wants(r.kind)}`;
}

/** Where it stands, or '' while it simply waits. */
export function requestStatus(r: OfficeRequest, me: ChatMe | null, now = Date.now()): string {
  const named = (p: RequestPerson | null) => (p === null ? null : p.id === me?.id ? 'you' : p.name);
  const taker = named(r.takenBy);
  if (r.state === 'open' && r.from.id === me?.id && r.to && r.seenAt) return `${r.to.name} has seen it`;
  if (r.state === 'returned') {
    const instead = named(r.suggested ?? null);
    return `${named(r.to) ?? 'they'} can't right now${instead ? `, try ${instead}` : ''}`;
  }
  if (r.state === 'solved') return taker === null ? 'solved' : `solved with ${taker}`;
  if (r.state !== 'taken' || taker === null) return '';
  if (r.startsAt !== null && r.startsAt > now) return `${taker} will start at ${clock(r.startsAt)}`;
  return taker === 'you' ? 'you are on it' : `${taker} is on it`;
}

export function requestActions(r: OfficeRequest, me: ChatMe | null): RequestAction[] {
  if (me === null) return [];
  if (isToConfirm(r, me)) {
    const thank: RequestAction = { key: 'thanks', label: `Thank ${r.takenBy!.name}`, main: true, op: { op: 'thanks' } };
    return r.closedBy?.id === r.takenBy!.id
      ? [thank, { key: 'stuck', label: 'Still stuck', op: { op: 'stuck' } }]
      : [thank];
  }
  if (!isActive(r)) return [];

  const actions: RequestAction[] = [];
  const own = r.from.id === me.id;
  if (r.kind === 'poll') {
    for (const [i, choice] of (r.choices ?? []).entries()) {
      const votes = r.replies.filter((x) => x.choice === i);
      const mine = votes.some((v) => v.by.id === me.id) ? ', yours' : '';
      actions.push({
        key: `vote-${i + 1}`,
        label: `${choice} (${votes.length}${mine})`,
        op: { op: 'reply', choice: i },
      });
    }
  }
  if (!own && isClaim(r)) {
    const byName = r.state === 'open' && r.to?.id === me.id;
    const holding = r.state === 'taken' && r.takenBy?.id === me.id;
    if (byName || (r.state === 'open' && r.to === null))
      actions.push(
        { key: 'take', label: "I'm on it", main: true, op: { op: 'take' } },
        { key: 'later', label: 'Later…', needs: 'minutes' },
      );
    if (byName || holding)
      actions.push(
        { key: 'done', label: 'Done', ...(holding ? { main: true } : {}), op: { op: 'done' } },
        { key: 'pass', label: "I can't", op: { op: 'pass' } },
      );
  }
  if (r.kind !== 'poll') actions.push({ key: 're', label: own || isClaim(r) ? 'Reply…' : 'Answer…', needs: 'text' });
  if (own) {
    actions.push({ key: 'done', label: isClaim(r) ? 'Solved' : 'Close it', op: { op: 'done' } });
    if (r.kind !== 'poll') actions.push({ key: 'ask', label: 'Ask someone else…', needs: 'person' });
    actions.push({ key: 'cancel', label: 'Cancel it', op: { op: 'cancel' } });
  }
  return actions;
}

/** A new request from one line; a poll's choices follow its question: `Lunch at? | 12:30 | 13:00`. */
export function newRequest(kind: string, to: number | null, line: string): NewRequest | { problem: string } {
  const [text = '', ...choices] = (kind === 'poll' ? line.split('|') : [line]).map((p) =>
    p.replace(/\s+/g, ' ').trim(),
  );
  if (text === '') return { problem: 'Say what you need.' };
  if (kind !== 'poll') return { kind, text, to };
  const filled = choices.filter((c) => c !== '');
  if (filled.length < 2) return { problem: 'A poll needs two choices or more: Lunch at? | 12:30 | 13:00' };
  return { kind, text, to: null, choices: filled };
}
