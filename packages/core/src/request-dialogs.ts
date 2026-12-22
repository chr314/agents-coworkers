/**
 * Requests through pick-one and type-a-line dialogs, for a client that has those and no buttons
 * (OpenCode). Closing any dialog stops there, with nothing sent.
 */
import type { Chat, Done, OfficeRequest, RequestPerson } from './chat.ts';
import { short } from './office.ts';
import {
  LATER_MIN,
  later,
  newRequest,
  openRequests,
  REQUEST_KINDS,
  requestActions,
  requestStatus,
  requestTitle,
} from './requests.ts';

export type Dialogs = {
  /** undefined when it was closed. */
  select(title: string, options: { title: string; value: string; description?: string }[]): Promise<string | undefined>;
  prompt(title: string, placeholder: string): Promise<string | null | undefined>;
};

const ASK = 'ask';
const EVERYONE = 'everyone';

async function pickPerson(
  ui: Dialogs,
  title: string,
  people: RequestPerson[],
  everyone: boolean,
): Promise<number | null | undefined> {
  const picked = await ui.select(title, [
    ...(everyone ? [{ title: 'Everyone in the office', value: EVERYONE }] : []),
    ...people.map((p) => ({ title: p.name, value: String(p.id) })),
  ]);
  return picked === undefined ? undefined : picked === EVERYONE ? null : Number(picked);
}

async function askFor(chat: Chat, ui: Dialogs): Promise<Done | null> {
  const kind = await ui.select(
    'Ask for',
    REQUEST_KINDS.map((k) => ({ title: k.label, value: k.kind })),
  );
  const info = REQUEST_KINDS.find((k) => k.kind === kind);
  if (!info) return null;
  const to = info.kind === 'poll' ? null : await pickPerson(ui, 'Ask whom?', await chat.colleagues(), true);
  if (to === undefined) return null;
  const typed = await ui.prompt(`Ask for ${info.wants}`, info.placeholder);
  if (!typed?.trim()) return null;
  const made = newRequest(info.kind, to, typed);
  return 'problem' in made ? { ok: false, problem: made.problem } : chat.ask(made);
}

async function answer(chat: Chat, ui: Dialogs, r: OfficeRequest): Promise<Done | null> {
  const { me } = chat.state;
  const actions = requestActions(r, me);
  const key = await ui.select(
    `${requestTitle(r, me)}: ${short(r.text, 120)}`,
    actions.map((a) => ({ title: a.label, value: a.key })),
  );
  const action = actions.find((a) => a.key === key);
  if (!action) return null;
  if ('op' in action) return chat.act(r.id, action.op);
  switch (action.needs) {
    case 'minutes': {
      const minutes = await ui.select(
        'In how long?',
        LATER_MIN.map((m) => ({ title: later(m), value: String(m) })),
      );
      return minutes === undefined ? null : chat.act(r.id, { op: 'take', inMinutes: Number(minutes) });
    }
    case 'person': {
      const others = (await chat.colleagues()).filter((p) => p.id !== r.to?.id || r.state !== 'open');
      const to = await pickPerson(ui, 'Ask whom instead?', others, r.to !== null || r.state !== 'open');
      return to === undefined ? null : chat.act(r.id, { op: 'redirect', to });
    }
    case 'text': {
      const text = (await ui.prompt(action.label, r.text))?.trim();
      return text ? chat.act(r.id, { op: 'reply', text }) : null;
    }
  }
}

/** null when the person closed a dialog. */
export async function requestDialogs(chat: Chat, ui: Dialogs): Promise<Done | null> {
  const { me, requests } = chat.state;
  const list = openRequests(requests, me);
  if (list.length === 0) return askFor(chat, ui);
  const picked = await ui.select('Requests', [
    ...list.map((r) => {
      const status = requestStatus(r, me);
      return {
        title: requestTitle(r, me) + (status ? ` (${status})` : ''),
        value: String(r.id),
        description: short(r.text, 90),
      };
    }),
    { title: 'Ask for something', value: ASK },
  ]);
  if (picked === ASK) return askFor(chat, ui);
  const r = list.find((x) => String(x.id) === picked);
  return r ? answer(chat, ui, r) : null;
}
