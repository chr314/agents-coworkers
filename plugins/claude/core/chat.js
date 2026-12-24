/**
 * Every UI (the Claude Code mod, the OpenCode TUI plugin, `npx agents-coworkers chat`)
 * hands this client its own way to make a request and to wait, so the same rules hold everywhere.
 *
 * It is a separate path from the reporter, which sends status and nothing
 * else: a message leaves this machine only because a person typed it. (An
 * agent that may write in the office does it through the server's MCP address, never here.)
 */
import { NO_REDIRECT, readAnswer, signInLink } from './server.js';
/** As many messages as the server remembers. */
export const KEEP = 50;
export const MAX_TEXT = 280;
/** A command (`!help @maria …`) may carry a request, which is longer than a chat line. */
export const MAX_COMMAND = 540;
export const WAIT_S = 20;
export const RETRY_MAX_MS = 60_000;
export const CLOSED_RETRY_MS = 10 * 60_000;
export function isMessage(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const m = value;
    return (typeof m.id === 'number' &&
        typeof m.personId === 'number' &&
        typeof m.name === 'string' &&
        typeof m.color === 'string' &&
        typeof m.text === 'string' &&
        typeof m.at === 'number');
}
const person = (value) => {
    const p = value;
    return typeof p?.id === 'number' && typeof p.name === 'string' ? { id: p.id, name: p.name } : null;
};
/** What the server said, read defensively: an older or newer server may differ. */
export function toRequest(value) {
    if (typeof value !== 'object' || value === null)
        return null;
    const r = value;
    const from = person(r.from);
    if (typeof r.id !== 'number' || typeof r.kind !== 'string' || typeof r.state !== 'string')
        return null;
    if (from === null || typeof r.text !== 'string')
        return null;
    const replies = Array.isArray(r.replies) ? r.replies : [];
    return {
        id: r.id,
        kind: r.kind,
        state: r.state,
        from,
        ...(r.source === 'agent' ? { source: 'agent' } : {}),
        ...(r.agentReads === true ? { agentReads: true } : {}),
        to: person(r.to),
        takenBy: person(r.takenBy),
        suggested: person(r.suggested),
        text: r.text,
        choices: Array.isArray(r.choices) ? r.choices.filter((c) => typeof c === 'string') : null,
        seenAt: typeof r.seenAt === 'number' ? r.seenAt : null,
        startsAt: typeof r.startsAt === 'number' ? r.startsAt : null,
        closedBy: person(r.closedBy),
        thanked: r.thanked === true,
        replies: replies.flatMap((x) => {
            const by = person(x?.by);
            const { text, choice } = x;
            return by
                ? [
                    {
                        by,
                        text: typeof text === 'string' ? text : null,
                        choice: typeof choice === 'number' ? choice : null,
                    },
                ]
                : [];
        }),
    };
}
/**
 * Ids as set keys. Strings, because some Bun builds answer `has` wrongly for
 * numbers past 2^31 (ids can be timestamps).
 */
const key = (m) => String(m.id);
export function merge(list, more) {
    const seen = new Set(list.map(key));
    const fresh = more.filter((m) => !seen.has(key(m)));
    return [...list, ...fresh].sort((a, b) => a.id - b.id).slice(-KEEP);
}
export function refusal(body) {
    try {
        const parsed = readAnswer(body);
        const code = typeof parsed?.error?.code === 'string' ? parsed.error.code : '';
        const message = typeof parsed?.error?.message === 'string' ? parsed.error.message.trim() : '';
        return { code, message: message === '' ? null : [...message].slice(0, 120).join('') };
    }
    catch {
        return { code: '', message: null };
    }
}
export function cleanLine(typed) {
    const line = String(typed).replace(/\s+/g, ' ').trim();
    return [...line].slice(0, line.startsWith('!') ? MAX_COMMAND : MAX_TEXT).join('');
}
export async function fetchRequest(url, { method = 'GET', headers = {}, body, timeoutMs = 8000 } = {}) {
    const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs), ...NO_REDIRECT });
    return { status: res.status, text: await res.text() };
}
export const timerAfter = (ms, fn) => {
    setTimeout(fn, ms);
};
/** `url` has no trailing slash ('' when not set up). */
export function createChat({ url, token, request, after, onChange = () => { }, setupHint = 'set it up first', }) {
    const state = {
        status: url && token ? 'connecting' : 'off',
        me: null,
        messages: [],
        requests: [],
    };
    let chat = null;
    /** null until the history has been fetched. */
    let cursor = null;
    /** Raised to stop the poll loop of an earlier start. */
    let run = 0;
    let failures = 0;
    const headers = () => ({ authorization: `Bearer ${token}` });
    const changed = async (fresh = [], history = false) => {
        try {
            await onChange({ fresh, history });
        }
        catch {
            // The client could not draw it, as when its session is closing: not the server's fault, and
            // the next poll must still be asked.
        }
    };
    async function chatUrl() {
        if (chat)
            return chat;
        const res = await request(`${url}/api/me`, { headers: headers(), timeoutMs: 8000 });
        if (res.status === 401)
            return 'denied';
        if (res.status < 200 || res.status > 299)
            throw new Error(`status ${res.status}`);
        const me = readAnswer(res.text);
        if (typeof me?.home?.slug !== 'string')
            return 'none';
        chat = `${url}/api/offices/${encodeURIComponent(me.home.slug)}/chat`;
        return chat;
    }
    async function receive(incoming, me, requests) {
        const history = cursor === null;
        const known = new Set(state.messages.map(key));
        const fresh = history ? [] : incoming.filter((m) => !known.has(key(m)) && m.personId !== me?.id);
        state.messages = merge(history ? [] : state.messages, incoming);
        for (const m of incoming)
            cursor = Math.max(cursor ?? 0, m.id);
        cursor ??= 0;
        state.status = 'online';
        state.me = me;
        state.requests = requests;
        await changed(fresh, history);
    }
    /** A call beside the chat in the same office. `body` left out: a GET. */
    async function office(path, body) {
        if (!url || !token)
            return { ok: false, problem: `Not done: ${setupHint}.` };
        try {
            const where = await chatUrl();
            if (where === 'denied')
                return { ok: false, problem: 'Not done: the server refused your token.' };
            if (where === 'none')
                return { ok: false, problem: 'Not done: you are in no office yet.' };
            const res = await request(`${where.replace(/\/chat$/, '')}${path}`, {
                ...(body === undefined
                    ? { headers: headers() }
                    : {
                        method: 'POST',
                        headers: { ...headers(), 'content-type': 'application/json' },
                        body: JSON.stringify(body),
                    }),
                timeoutMs: 8000,
            });
            if (res.status >= 200 && res.status < 300)
                return { ok: true, body: readAnswer(res.text) };
            if (res.status === 401)
                return { ok: false, problem: 'Not done: the server refused your token.' };
            if (res.status === 429)
                return { ok: false, problem: 'Not done: too much at once. Try again in a moment.' };
            return { ok: false, problem: refusal(res.text).message ?? `Not done: the server answered ${res.status}.` };
        }
        catch {
            return { ok: false, problem: 'Not done: the office server did not answer.' };
        }
    }
    async function change(path, body) {
        const done = await office(path, body);
        if (!done.ok)
            return done;
        const now = toRequest(done.body);
        if (now) {
            state.requests = [...state.requests.filter((r) => r.id !== now.id), now].sort((a, b) => a.id - b.id);
            await changed();
        }
        return { ok: true };
    }
    async function poll(mine) {
        if (mine !== run)
            return;
        let waitMs = 50;
        try {
            const where = await chatUrl();
            if (mine !== run)
                return;
            if (where === 'denied' || where === 'none') {
                state.status = where === 'denied' ? 'denied' : 'closed';
                state.me = null;
                state.requests = [];
                await changed();
                after(where === 'denied' ? RETRY_MAX_MS : CLOSED_RETRY_MS, () => void poll(mine));
                return;
            }
            const query = cursor === null ? '' : `?after=${cursor}&wait=${WAIT_S}`;
            const res = await request(`${where}${query}`, { headers: headers(), timeoutMs: (WAIT_S + 15) * 1000 });
            if (mine !== run)
                return;
            if (res.status === 401) {
                state.status = 'denied';
                state.me = null;
                state.requests = [];
                await changed();
                waitMs = RETRY_MAX_MS;
            }
            else if (res.status === 403 || (res.status === 404 && refusal(res.text).code === 'not_found')) {
                // No longer in that office, or it is gone: find the home office again.
                chat = null;
                cursor = null;
                waitMs = 5000;
            }
            else if (res.status === 429) {
                waitMs = 15_000;
            }
            else if (res.status === 404 && refusal(res.text).code === 'chat_off') {
                // The owner switched the chat off: say so and leave the server alone.
                state.status = 'closed';
                state.me = null;
                state.requests = [];
                await changed();
                waitMs = CLOSED_RETRY_MS;
            }
            else if (res.status < 200 || res.status > 299) {
                throw new Error(`status ${res.status}`);
            }
            else {
                const body = readAnswer(res.text);
                const me = person(body?.me);
                const list = Array.isArray(body?.messages) ? body.messages.filter(isMessage) : [];
                const requests = Array.isArray(body?.requests)
                    ? body.requests.map(toRequest).filter((r) => r !== null)
                    : [];
                await receive(list, me, requests);
                failures = 0;
            }
        }
        catch {
            if (mine !== run)
                return;
            failures += 1;
            state.status = 'offline';
            await changed();
            waitMs = Math.min(RETRY_MAX_MS, 2000 * 2 ** Math.min(failures, 5));
        }
        after(waitMs, () => void poll(mine));
    }
    return {
        state,
        start(firstMs = 50) {
            run += 1;
            chat = null;
            cursor = null;
            failures = 0;
            if (!url || !token) {
                state.status = 'off';
                return;
            }
            state.status = 'connecting';
            const mine = run;
            after(firstMs, () => void poll(mine));
        },
        /** A poll in flight is ignored when it comes back. */
        stop() {
            run += 1;
        },
        async send(typed) {
            const line = cleanLine(typed);
            if (line === '')
                return { ok: false, problem: null };
            if (!url || !token)
                return { ok: false, problem: `Not sent: ${setupHint}.` };
            try {
                const where = await chatUrl();
                if (where === 'denied')
                    return { ok: false, problem: 'Not sent: the server refused your token.' };
                if (where === 'none')
                    return { ok: false, problem: 'Not sent: you are in no office yet.' };
                const res = await request(where, {
                    method: 'POST',
                    headers: { ...headers(), 'content-type': 'application/json' },
                    body: JSON.stringify({ text: line }),
                    timeoutMs: 8000,
                });
                if (res.status === 201) {
                    const made = readAnswer(res.text);
                    if (!isMessage(made))
                        return { ok: true, message: null };
                    state.messages = merge(state.messages, [made]);
                    await changed();
                    return { ok: true, message: made };
                }
                if (res.status === 429)
                    return { ok: false, problem: 'Not sent: too many messages this minute. Try again in a moment.' };
                if (res.status === 401)
                    return { ok: false, problem: 'Not sent: the server refused your token.' };
                if (res.status === 404 && refusal(res.text).code === 'chat_off') {
                    state.status = 'closed';
                    state.me = null;
                    state.requests = [];
                    await changed();
                    return { ok: false, problem: 'Not sent: chat is switched off in this office.' };
                }
                // `!tomato Bob` when there is no Bob, or Bob is not in: the server says which.
                if (res.status === 409)
                    return { ok: false, problem: refusal(res.text).message ?? 'Not done: the server turned that down.' };
                return { ok: false, problem: `Not sent: the server answered ${res.status}.` };
            }
            catch {
                return { ok: false, problem: 'Not sent: the office server did not answer.' };
            }
        },
        act: (id, op) => change(`/requests/${id}`, op),
        ask: (what) => change('/requests', what),
        async colleagues() {
            const got = await office('/people');
            if (!got.ok || !Array.isArray(got.body))
                return [];
            return got.body.map(person).filter((p) => p !== null && p.id !== state.me?.id);
        },
        /**
         * The link is good once and for a short while, and signs a browser in as
         * this person. The token stays here; only the link goes to the UI.
         */
        async personalLink() {
            if (!url || !token)
                return { problem: `No link: ${setupHint}.` };
            try {
                const res = await request(`${url}/api/me/signin-link`, { method: 'POST', headers: headers(), timeoutMs: 8000 });
                if (res.status === 401)
                    return { problem: 'No link: the server refused your token.' };
                if (res.status === 429)
                    return { problem: 'No link: too many this minute. Try again in a moment.' };
                if (res.status === 404)
                    return { problem: 'No link: this office server is too old for this version.' };
                if (res.status < 200 || res.status > 299)
                    return { problem: `No link: the server answered ${res.status}.` };
                const body = readAnswer(res.text);
                const link = signInLink(url, body?.url);
                if (link === null)
                    return { problem: 'No link: the server answered oddly.' };
                const seconds = typeof body?.expiresIn === 'number' && body.expiresIn > 0 ? body.expiresIn : 120;
                return { url: link, seconds };
            }
            catch {
                return { problem: 'No link: the office server did not answer.' };
            }
        },
    };
}
