import { clock } from './office.js';
export const LATER_MIN = [15, 30, 60, 120];
export const later = (minutes) => (minutes < 60 ? `${minutes} min` : `${minutes / 60} h`);
export const REQUEST_KINDS = [
    { kind: 'help', label: 'Help', wants: 'a hand', placeholder: 'What are you stuck on?' },
    { kind: 'review', label: 'Review', wants: 'a review', placeholder: 'What should they look at?' },
    { kind: 'question', label: 'Question', wants: 'an answer', placeholder: 'What do you want to know?' },
    { kind: 'poll', label: 'Poll', wants: 'votes', placeholder: 'Lunch at? | 12:30 | 13:00' },
];
const wants = (kind) => REQUEST_KINDS.find((k) => k.kind === kind)?.wants ?? kind;
const isActive = (r) => r.state === 'open' || r.state === 'returned' || r.state === 'taken';
const isClaim = (r) => r.kind === 'help' || r.kind === 'review';
/** A colleague marked it solved: the asker may thank them, or say it is not. */
const isToConfirm = (r, me) => r.from.id === me.id && r.state === 'solved' && !r.thanked && r.takenBy !== null;
/** What waits for this person first, then what they asked, then the rest of the office's. */
export function openRequests(list, me) {
    if (me === null)
        return [];
    const rank = (r) => r.from.id === me.id ? 1 : r.takenBy?.id === me.id || (r.state === 'open' && r.to?.id === me.id) ? 0 : 2;
    return list.filter((r) => isActive(r) || isToConfirm(r, me)).sort((a, b) => rank(a) - rank(b) || a.id - b.id);
}
export function requestTitle(r, me) {
    const to = r.to === null ? 'everyone' : r.to.id === me?.id ? 'you' : r.to.name;
    return r.from.id === me?.id
        ? `${r.byAgent ? 'Your agent' : 'You'} asked ${to} for ${wants(r.kind)}`
        : `${r.from.name}${r.byAgent ? "'s agent" : ''}${r.agentReads ? ', which reads the replies,' : ''} asks ${to} for ${wants(r.kind)}`;
}
/** Where it stands, or '' while it simply waits. */
export function requestStatus(r, me, now = Date.now()) {
    const taker = r.takenBy === null ? null : r.takenBy.id === me?.id ? 'you' : r.takenBy.name;
    if (r.state === 'returned')
        return `${r.to?.name ?? 'they'} can't right now`;
    if (r.state === 'solved')
        return taker === null ? 'solved' : `solved with ${taker}`;
    if (r.state !== 'taken' || taker === null)
        return '';
    if (r.startsAt !== null && r.startsAt > now)
        return `${taker} will start at ${clock(r.startsAt)}`;
    return taker === 'you' ? 'you are on it' : `${taker} is on it`;
}
export function requestActions(r, me) {
    if (me === null)
        return [];
    if (isToConfirm(r, me)) {
        const thank = { key: 'thanks', label: `Thank ${r.takenBy.name}`, main: true, op: { op: 'thanks' } };
        return r.closedBy?.id === r.takenBy.id
            ? [thank, { key: 'stuck', label: 'Still stuck', op: { op: 'stuck' } }]
            : [thank];
    }
    if (!isActive(r))
        return [];
    const actions = [];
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
            actions.push({ key: 'take', label: "I'm on it", main: true, op: { op: 'take' } }, { key: 'later', label: 'Later…', needs: 'minutes' });
        if (byName || holding)
            actions.push({ key: 'done', label: 'Done', ...(holding ? { main: true } : {}), op: { op: 'done' } }, { key: 'pass', label: "I can't", op: { op: 'pass' } });
    }
    if (r.kind !== 'poll')
        actions.push({ key: 're', label: own || isClaim(r) ? 'Reply…' : 'Answer…', needs: 'text' });
    if (own) {
        actions.push({ key: 'done', label: isClaim(r) ? 'Solved' : 'Close it', op: { op: 'done' } });
        if (r.kind !== 'poll')
            actions.push({ key: 'ask', label: 'Ask someone else…', needs: 'person' });
        actions.push({ key: 'cancel', label: 'Cancel it', op: { op: 'cancel' } });
    }
    return actions;
}
/** A new request from one line; a poll's choices follow its question: `Lunch at? | 12:30 | 13:00`. */
export function newRequest(kind, to, line) {
    const [text = '', ...choices] = (kind === 'poll' ? line.split('|') : [line]).map((p) => p.replace(/\s+/g, ' ').trim());
    if (text === '')
        return { problem: 'Say what you need.' };
    if (kind !== 'poll')
        return { kind, text, to };
    const filled = choices.filter((c) => c !== '');
    if (filled.length < 2)
        return { problem: 'A poll needs two choices or more: Lunch at? | 12:30 | 13:00' };
    return { kind, text, to: null, choices: filled };
}
