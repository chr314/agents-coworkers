import type { Chat, Done, OfficeRequest, RequestOp } from '@agents-coworkers/core/chat';
import {
  openRequests,
  type RequestAction,
  requestActions,
  requestStatus,
  requestTitle,
} from '@agents-coworkers/core/requests';

/** Meant for a request even when this one cannot take it now: not to be said to the whole office. */
const WORDS = ['take', 'later', 'done', 'pass', 're', 'ask', 'cancel', 'thanks', 'stuck', 'vote'];

const bare = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ς/g, 'σ').trim();

/** `take · later 20 · done`: what may be typed after the request's number. */
function words(r: OfficeRequest, actions: RequestAction[]): string {
  const said = actions
    .filter((a) => !a.key.startsWith('vote-'))
    .map((a) =>
      a.key === 'later' ? 'later 20' : a.key === 're' ? 're <text>' : a.key === 'ask' ? 'ask <name>' : a.key,
    );
  const votes = (r.choices ?? []).map((c, i) => `vote ${i + 1} (${c})`);
  return (actions.some((a) => a.key.startsWith('vote-')) ? [...votes, ...said] : said).join(' · ');
}

/** The requests of one terminal chat, each with a number that stays its own while the chat runs. */
export class Numbered {
  private numbers = new Map<string, number>();
  private last = new Map<string, string>();

  constructor(private chat: Chat) {}

  private numberOf(r: OfficeRequest): number {
    const key = String(r.id);
    const n = this.numbers.get(key) ?? this.numbers.size + 1;
    this.numbers.set(key, n);
    return n;
  }

  private get open(): OfficeRequest[] {
    return openRequests(this.chat.state.requests, this.chat.state.me);
  }

  private line(r: OfficeRequest): string {
    const { me } = this.chat.state;
    const status = requestStatus(r, me);
    return `[${this.numberOf(r)}] ${requestTitle(r, me)}: ${r.text}${status ? ` (${status})` : ''}\n    ${words(r, requestActions(r, me))}`;
  }

  list(): string[] {
    const { open } = this;
    return open.length > 0 ? open.map((r) => this.line(r)) : ['No open requests.'];
  }

  /** The requests that are new, or that this person can do something else with than before. */
  news(): string[] {
    const { me } = this.chat.state;
    return this.open.flatMap((r) => {
      const now = `${r.state} ${requestActions(r, me)
        .map((a) => a.key)
        .join()}`;
      if (this.last.get(String(r.id)) === now) return [];
      this.last.set(String(r.id), now);
      return [this.line(r)];
    });
  }

  /** null when the line is not about a request ("2 pizzas please"), and so is something to say. */
  async run(typed: string): Promise<Done | null> {
    const m = /^(\d{1,4})\s+([a-z]+)(?:\s+(.*))?$/i.exec(typed);
    const r = m && this.open.find((x) => this.numberOf(x) === Number(m[1]));
    if (!m || !r) return null;
    const word = m[2]!.toLowerCase();
    const rest = (m[3] ?? '').trim();
    const actions = requestActions(r, this.chat.state.me);
    const act = (op: RequestOp) => this.chat.act(r.id, op);

    if (word === 'vote' && actions.some((a) => a.key.startsWith('vote-'))) {
      const vote = actions.find((a) => a.key === `vote-${rest}`);
      return vote && 'op' in vote ? act(vote.op) : { ok: false, problem: `Say which: ${m[1]} vote 1` };
    }
    const action = actions.find((a) => a.key === word);
    if (!action) {
      if (!WORDS.includes(word) || (rest !== '' && word !== 'later')) return null;
      return { ok: false, problem: `Not with that one now. You can: ${words(r, actions)}` };
    }
    if ('op' in action) {
      if (word === 'pass') return act({ op: 'pass', ...(rest ? { note: rest } : {}) });
      return rest === '' ? act(action.op) : null;
    }
    switch (action.needs) {
      case 'minutes': {
        const minutes = Number(rest);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240)
          return { ok: false, problem: `Say in how many minutes, up to 240: ${m[1]} later 20` };
        return act({ op: 'take', inMinutes: minutes });
      }
      case 'text':
        return rest === ''
          ? { ok: false, problem: `Say something: ${m[1]} re <text>` }
          : act({ op: 'reply', text: rest });
      case 'person': {
        const who = rest.replace(/^@/, '');
        const name = bare(who);
        if (name === '') return { ok: false, problem: `Say who: ${m[1]} ask <name>, or ${m[1]} ask everyone` };
        if (name === 'everyone') return act({ op: 'redirect', to: null });
        // Whoever it is gets to read the request, so only the whole name will do.
        const people = await this.chat.colleagues();
        const found = people.find((p) => bare(p.name) === name);
        if (found) return act({ op: 'redirect', to: found.id });
        const near = people.filter((p) => bare(p.name).startsWith(name)).map((p) => p.name);
        const hint = near.length > 0 ? ` Did you mean ${near.join(' or ')}?` : '';
        return { ok: false, problem: `Nobody here is called ${who}.${hint}` };
      }
    }
  }
}
