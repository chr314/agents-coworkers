import { expect, test } from 'bun:test';
import {
  KINDS,
  MAX_LATER_MIN,
  REQUEST_KINDS as PROTOCOL_KINDS,
  type RequestOp as ProtocolOp,
  type RequestView,
} from '@agents-coworkers/protocol';
import { type Chat, type NewRequest, type OfficeRequest, type RequestOp, toRequest } from './src/chat.ts';
import { requestDialogs } from './src/request-dialogs.ts';
import {
  askInstead,
  LATER_MIN,
  newRequest,
  openRequests,
  REQUEST_KINDS,
  requestActions,
  requestStatus,
  requestTitle,
} from './src/requests.ts';

const ada = { id: 1, name: 'Ada' };
const bob = { id: 2, name: 'Bob' };
const cleo = { id: 3, name: 'Cleo' };

const request = (over: Partial<OfficeRequest> = {}): OfficeRequest => ({
  id: 4,
  kind: 'help',
  state: 'open',
  from: bob,
  to: ada,
  takenBy: null,
  text: 'the build fails',
  choices: null,
  startsAt: null,
  closedBy: null,
  thanked: false,
  replies: [],
  ...over,
});
const keys = (r: OfficeRequest, me = ada) => requestActions(r, me).map((a) => a.key);

test('each person is offered what the server would let them do', () => {
  expect(keys(request())).toEqual(['take', 'later', 'done', 'pass', 're']);
  // Open to everyone, it must be taken before it can be closed.
  expect(keys(request({ to: null }))).toEqual(['take', 'later', 're']);
  expect(keys(request({ to: cleo }))).toEqual(['re']);
  expect(keys(request({ state: 'taken', takenBy: ada }))).toEqual(['done', 'pass', 're']);
  expect(keys(request({ state: 'taken', takenBy: cleo, to: null }))).toEqual(['re']);
  expect(keys(request(), bob)).toEqual(['re', 'done', 'ask', 'cancel']);
  expect(keys(request({ kind: 'question' }))).toEqual(['re']);

  const solved = request({ state: 'solved', takenBy: ada, closedBy: ada });
  expect(keys(solved, bob)).toEqual(['thanks', 'stuck']);
  expect(keys({ ...solved, closedBy: bob }, bob)).toEqual(['thanks']);
  expect(keys({ ...solved, thanked: true }, bob)).toEqual([]);
  expect(keys(solved)).toEqual([]);
});

test('the kinds, ops and fields are those of the protocol, which the core cannot import', () => {
  const op = (x: RequestOp): ProtocolOp => x;
  const fields = (x: RequestView): OfficeRequest => x;
  expect([op, fields]).toHaveLength(2);

  expect(REQUEST_KINDS.map((k) => k.kind)).toEqual([...PROTOCOL_KINDS]);
  for (const { kind, wants } of REQUEST_KINDS) {
    expect<string>(wants).toBe(KINDS[kind].wants);
    expect(keys(request({ kind })).includes('take')).toBe(KINDS[kind].shape === 'claim');
  }
  expect(Math.max(...LATER_MIN)).toBeLessThanOrEqual(MAX_LATER_MIN);
});

test('the asker hears it was seen, and whom to try when it comes back', () => {
  const seen = toRequest({ ...request(), seenAt: 5 })!;
  expect(requestStatus(seen, bob)).toBe('Ada has seen it');
  expect(requestStatus(seen, ada)).toBe('');
  expect(requestStatus(request(), bob)).toBe('');

  const back = toRequest({ ...request({ state: 'returned' }), suggested: cleo })!;
  expect(requestStatus(back, bob)).toBe("Ada can't right now, try Cleo");
  expect(requestStatus(back, ada)).toBe("you can't right now, try Cleo");
  expect(requestStatus(request({ state: 'returned' }), bob)).toBe("Ada can't right now");
});

test('it can be put to anyone but whoever has it in front of them now', () => {
  const colleagues = [ada, cleo];
  expect(askInstead(request(), colleagues)).toEqual({ everyone: true, people: [cleo] });
  expect(askInstead(request({ to: null }), colleagues)).toEqual({ everyone: false, people: colleagues });
  // Passed back, the same colleague may be asked again.
  expect(askInstead(request({ state: 'returned' }), colleagues)).toEqual({ everyone: true, people: colleagues });
});

test('a poll shows its votes, and which is yours', () => {
  const poll = request({
    kind: 'poll',
    to: null,
    choices: ['12:30', '13:00'],
    replies: [{ by: ada, text: null, choice: 1 }],
  });
  expect(requestActions(poll, ada)).toEqual([
    { key: 'vote-1', label: '12:30 (0)', op: { op: 'reply', choice: 0 } },
    { key: 'vote-2', label: '13:00 (1, yours)', op: { op: 'reply', choice: 1 } },
  ]);
});

test('what waits for this person comes first; closed ones go', () => {
  const list = [
    request({ id: 1, to: null }),
    request({ id: 2, from: ada, to: bob }),
    request({ id: 3 }),
    request({ id: 5, state: 'cancelled' }),
  ];
  expect(openRequests(list, ada).map((r) => r.id)).toEqual([3, 2, 1]);
  expect(requestTitle(list[2]!, ada)).toBe('Bob asks you for a hand');
  expect(requestTitle(list[1]!, ada)).toBe('You asked Bob for a hand');
  expect(requestStatus(request({ state: 'taken', takenBy: ada }), ada)).toBe('you are on it');
  expect(requestStatus(request({ state: 'taken', takenBy: ada, startsAt: 5000 }), bob, 1000)).toStartWith(
    'Ada will start at ',
  );
});

test('a poll is typed on one line', () => {
  expect(newRequest('poll', 2, ' Lunch at? | 12:30 |13:00| ')).toEqual({
    kind: 'poll',
    text: 'Lunch at?',
    to: null,
    choices: ['12:30', '13:00'],
  });
  expect(newRequest('poll', null, 'Lunch? | 1')).toHaveProperty('problem');
  expect(newRequest('help', 2, 'a | b')).toEqual({ kind: 'help', text: 'a | b', to: 2 });
});

/** Dialogs answered from a list; `undefined` closes one. */
function rig(requests: OfficeRequest[], answers: (string | undefined)[]) {
  const did: ([number, RequestOp] | NewRequest)[] = [];
  const offered: string[][] = [];
  const chat = {
    state: { status: 'online', me: ada, messages: [], requests },
    act: async (id: number, op: RequestOp) => {
      did.push([id, op]);
      return { ok: true };
    },
    ask: async (what: NewRequest) => {
      did.push(what);
      return { ok: true };
    },
    colleagues: async () => [bob, cleo],
  } as unknown as Chat;
  const run = () =>
    requestDialogs(chat, {
      select: async (_title, options) => {
        offered.push(options.map((o) => o.title));
        return answers.shift();
      },
      prompt: async () => answers.shift(),
    });
  return { run, did, offered };
}

test('dialogs: pick a request, then what to do', async () => {
  const now = rig([request()], ['4', 'done']);
  expect(await now.run()).toEqual({ ok: true });
  expect(now.did).toEqual([[4, { op: 'done' }]]);
  expect(now.offered[0]).toEqual(['Bob asks you for a hand', 'Ask for something']);

  const soon = rig([request()], ['4', 'later', '30']);
  await soon.run();
  expect(soon.did).toEqual([[4, { op: 'take', inMinutes: 30 }]]);

  const reply = rig([request()], ['4', 're', ' clear the cache ']);
  await reply.run();
  expect(reply.did).toEqual([[4, { op: 'reply', text: 'clear the cache' }]]);

  const other = rig([request({ from: ada, to: bob })], ['4', 'ask', '3']);
  await other.run();
  expect(other.offered.at(-1)).toEqual(['Everyone in the office', 'Cleo']);
  expect(other.did).toEqual([[4, { op: 'redirect', to: 3 }]]);
});

test('dialogs: ask for something, or close one and nothing is sent', async () => {
  const ask = rig([], ['review', '2', 'the login change']);
  await ask.run();
  expect(ask.did).toEqual([{ kind: 'review', text: 'the login change', to: 2 }]);

  for (const answers of [
    [undefined],
    ['4', undefined],
    ['4', 'later', undefined],
    ['ask', 'help', undefined],
    ['4', 're', ''],
  ]) {
    const closed = rig([request()], answers);
    expect(await closed.run()).toBeNull();
    expect(closed.did).toEqual([]);
  }
});
