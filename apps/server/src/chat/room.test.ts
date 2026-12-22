import { expect, test } from 'bun:test';
import {
  CHAT_HISTORY,
  type ChatMessage,
  cleanChatText,
  findColleague,
  MAX_CHAT_TEXT,
  officeActionText,
  parseOfficeAction,
} from '@agents-coworkers/protocol';
import { ChatRoom } from './room.ts';

const ada = { id: 1, name: 'Ada', color: '#e4572e' };
const bob = { id: 2, name: 'Bob', color: '#17bebb' };

test('a poll with no cursor gets the history at once', async () => {
  const room = new ChatRoom({ maxWaitersPerPerson: 4 });
  room.post(ada, 'one', 1000);
  room.post(bob, 'two', 1001);
  const got = await room.wait(ada.id, null, 10_000);
  expect(got.map((m) => m.text)).toEqual(['one', 'two']);
  expect(room.waiting).toBe(0);
});

test('a held poll is answered the moment a message arrives', async () => {
  const room = new ChatRoom({ maxWaitersPerPerson: 4 });
  const first = room.post(ada, 'old', 1000);
  const pending = room.wait(bob.id, first.id, 10_000);
  expect(room.waiting).toBe(1);
  room.post(ada, 'new', 2000);
  const got = await pending;
  expect(got.map((m) => m.text)).toEqual(['new']);
  expect(got[0]).toMatchObject({ personId: 1, name: 'Ada', color: '#e4572e', at: 2000 });
  expect(room.waiting).toBe(0);
});

test('a held poll comes back empty when its time is up', async () => {
  const room = new ChatRoom({ maxWaitersPerPerson: 4 });
  const got = await room.wait(bob.id, 0, 15);
  expect(got).toEqual([]);
  expect(room.waiting).toBe(0);
});

test('a client that hangs up stops waiting', async () => {
  const room = new ChatRoom({ maxWaitersPerPerson: 4 });
  const gone = new AbortController();
  const pending = room.wait(bob.id, 0, 10_000, gone.signal);
  gone.abort();
  expect(await pending).toEqual([]);
  expect(room.waiting).toBe(0);
});

test('one person cannot hold more polls open than allowed', async () => {
  const room = new ChatRoom({ maxWaitersPerPerson: 2 });
  void room.wait(bob.id, 0, 10_000);
  void room.wait(bob.id, 0, 10_000);
  expect(await room.wait(bob.id, 0, 10_000)).toEqual([]);
  expect(room.waiting).toBe(2);
  // Someone else still gets in.
  void room.wait(ada.id, 0, 10_000);
  expect(room.waiting).toBe(3);
  room.post(ada, 'bye', 1);
  expect(room.waiting).toBe(0);
});

test('ids keep growing, also within one millisecond and across a restart', () => {
  const before = new ChatRoom({ maxWaitersPerPerson: 4 });
  const a = before.post(ada, 'a', 5000);
  const b = before.post(ada, 'b', 5000);
  expect(b.id).toBeGreaterThan(a.id);
  const after = new ChatRoom({ maxWaitersPerPerson: 4 });
  const c = after.post(ada, 'c', 6000);
  expect(c.id).toBeGreaterThan(b.id);
  expect(after.since(b.id, ada.id).map((m) => m.text)).toEqual(['c']);
});

test('only the newest messages are remembered', () => {
  const room = new ChatRoom({ maxWaitersPerPerson: 4 });
  for (let i = 0; i < CHAT_HISTORY + 7; i++) room.post(ada, `m${i}`, 1000 + i);
  const all = room.since(null, ada.id);
  expect(all).toHaveLength(CHAT_HISTORY);
  expect(all[0]?.text).toBe('m7');
});

test('a line for some people reaches only them, and wakes only their polls', async () => {
  const room = new ChatRoom({ maxWaitersPerPerson: 4 });
  const first = room.post(ada, 'for everyone', 1000);
  const bobWaits = room.wait(bob.id, first.id, 10_000);
  const carolWaits = room.wait(3, first.id, 20);
  const secret = room.post(ada, 'just bob', 2000, { to: [bob.id] });
  expect(secret).not.toHaveProperty('to');
  expect((await bobWaits).map((m) => m.text)).toEqual(['just bob']);
  expect(await carolWaits).toEqual([]);
  expect(room.since(null, 3).map((m) => m.text)).toEqual(['for everyone']);
  expect(room.since(null, bob.id).map((m) => m.text)).toEqual(['for everyone', 'just bob']);
});

test('every message is handed to the listener', () => {
  const seen: string[] = [];
  const room = new ChatRoom({ maxWaitersPerPerson: 4, onMessage: (m) => seen.push(m.text) });
  room.post(ada, 'hi', 1);
  expect(seen).toEqual(['hi']);
});

test('chat text is cleaned to one bounded line', () => {
  expect(cleanChatText('  hello\n\tworld  ')).toBe('hello world');
  expect(cleanChatText('a\u0000b\u001b[31mc')).toBe('a b [31mc');
  expect(cleanChatText('\u202egnp.exe')).toBe('gnp.exe');
  expect(cleanChatText('Γεια σου ρε 👨‍👩‍👧')).toBe('Γεια σου ρε 👨‍👩‍👧');
  expect(cleanChatText('   \n ')).toBeNull();
  expect(cleanChatText(42)).toBeNull();
  expect(cleanChatText(null)).toBeNull();
  const long = cleanChatText('😀'.repeat(MAX_CHAT_TEXT + 50));
  expect([...(long ?? '')]).toHaveLength(MAX_CHAT_TEXT);
});

test('only a known action word after ! is an action', () => {
  expect(parseOfficeAction('!tomato Ada')).toEqual({ action: 'tomato', who: 'Ada' });
  expect(parseOfficeAction('!COFFEE @γιώρ')).toEqual({ action: 'coffee', who: 'γιώρ' });
  expect(parseOfficeAction('!cat')).toEqual({ action: 'cat', who: '' });
  for (const text of ['tomato Ada', '!!! wow', '!tomatoes Ada', 'hello !tomato Ada', '!deploy now']) {
    expect(parseOfficeAction(text)).toBeNull();
  }
});

test('a typed name finds one colleague, whatever its accents, case or length', () => {
  const users = [
    { id: 1, name: 'Ada' },
    { id: 2, name: 'Γιώργος' },
    { id: 3, name: 'Γιάννης' },
    { id: 4, name: 'Adam' },
  ];
  const who = (typed: string, self = 9) => findColleague(users, typed, self);
  expect(who('γιωργ')).toEqual({ ok: true, person: users[1]! });
  expect(who('ΓΙΩΡΓΟΣ')).toEqual({ ok: true, person: users[1]! });
  // The whole name wins over a longer one that starts the same.
  expect(who('ada')).toEqual({ ok: true, person: users[0]! });
  expect(who('adam')).toEqual({ ok: true, person: users[3]! });
  expect(who('γι')).toEqual({ ok: false, error: 'Γιώργος or Γιάννης? Type more of the name.' });
  expect(who('bob')).toEqual({ ok: false, error: 'Nobody here is called bob.' });
  expect(who('')).toMatchObject({ ok: false });
  expect(who('ada', 1)).toEqual({ ok: false, error: 'That is you. Pick somebody else.' });
  expect(findColleague(users, 'ada')).toEqual({ ok: true, person: users[0]! });
});

test('an action is kept as a sentence, with what was done and to whom', () => {
  const heard: ChatMessage[] = [];
  const room = new ChatRoom({ maxWaitersPerPerson: 2, onMessage: (m) => heard.push(m) });
  const m = room.post(ada, officeActionText('tomato', 'Γιώργος'), 1000, { action: 'tomato', targetId: 2 });
  expect(m).toMatchObject({ text: 'threw a tomato at Γιώργος', action: 'tomato', targetId: 2, personId: ada.id });
  expect(heard).toEqual([m]);
  expect(room.post(ada, 'hello', 2000)).not.toHaveProperty('action');
});
