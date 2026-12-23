import { expect, test } from 'bun:test';
import type { EventName, IngestEvent, ServerMessage } from '@agents-coworkers/protocol';
import { Hub } from './hub.ts';

const user = { id: 1, name: 'Ada', color: '#e4572e', look: null };
const sid = 'b'.repeat(16);
let ts = 0;
const desks = () => [
  { x: 50, y: 100 },
  { x: 90, y: 100 },
  { x: 50, y: 150, spare: true },
];
const ev = (name: EventName, extra: Partial<IngestEvent> = {}): IngestEvent => ({
  v: 1,
  sid,
  ev: name,
  ts: ++ts,
  ...extra,
});

function makeHub(maxSessionsPerPerson = 5, room = desks) {
  const out: ServerMessage[] = [];
  const hub = new Hub({
    staleMs: 1000,
    expireMs: 5000,
    maxSessionsPerPerson,
    publish: (m) => out.push(m),
    desks: room,
  });
  return { hub, out };
}

test('a session appears, updates and leaves', () => {
  const { hub, out } = makeHub();
  hub.ingest(user, ev('session_start'), 0);
  hub.ingest(user, ev('prompt'), 10);
  hub.ingest(user, ev('session_end'), 20);
  expect(out.map((m) => m.t)).toEqual(['agent', 'agent', 'gone']);
  expect(hub.size).toBe(0);
});

test('events for a session nobody announced still create it', () => {
  const { hub } = makeHub();
  hub.ingest(user, ev('tool_start', { cat: 'edit' }), 0);
  const snap = hub.snapshot(1);
  expect(snap.t === 'snapshot' && snap.agents[0]?.state).toBe('working');
});

test('a late event after the end does not create a ghost, but a resume does', () => {
  const { hub } = makeHub();
  hub.ingest(user, ev('prompt'), 0);
  hub.ingest(user, ev('session_end'), 10);
  hub.ingest(user, ev('stop'), 20);
  expect(hub.size).toBe(0);
  hub.ingest(user, ev('session_start'), 30);
  expect(hub.size).toBe(1);
});

test('the per-person session cap holds', () => {
  const { hub } = makeHub(2);
  const other = (n: number) => ({ ...ev('prompt'), sid: String(n).repeat(16) });
  expect(hub.ingest(user, other(1), 0)).toBe(true);
  expect(hub.ingest(user, other(2), 0)).toBe(true);
  expect(hub.ingest(user, other(3), 0)).toBe(false);
  expect(hub.size).toBe(2);
});

test('silent sessions go idle and then expire', () => {
  const { hub, out } = makeHub();
  hub.ingest(user, ev('prompt'), 0);
  hub.sweep(1500);
  const last = out.at(-1);
  expect(last?.t === 'agent' && last.agent.state).toBe('idle');
  hub.sweep(6000);
  expect(out.at(-1)?.t).toBe('gone');
  expect(hub.size).toBe(0);
});

test('views never carry anything beyond the public fields', () => {
  const { hub } = makeHub();
  hub.ingest(user, ev('tool_start', { cat: 'shell', mode: 'yolo' }), 0);
  const snap = hub.snapshot(1);
  if (snap.t !== 'snapshot') throw new Error('expected snapshot');
  expect(Object.keys(snap.agents[0]!).sort()).toEqual([
    'activity',
    'color',
    'failStreak',
    'id',
    'joinedAt',
    'look',
    'mode',
    'name',
    'personId',
    'seat',
    'since',
    'state',
    'subagents',
    'tool',
    'toolCount',
    'turnStartedAt',
  ]);
});

test('a view carries the look its person picked, and null for someone who has not', () => {
  const { hub } = makeHub();
  const look = { rig: 'robot', skin: 2, hair: 5, hairStyle: 1, accessory: 'cap' } as const;
  hub.ingest({ ...user, look }, ev('prompt'), 0);
  hub.ingest({ id: 2, name: 'Bob', color: '#17bebb', look: null }, ev('prompt'), 0);
  const snap = hub.snapshot(1);
  if (snap.t !== 'snapshot') throw new Error('expected snapshot');
  expect(snap.agents.map((a) => a.look)).toEqual([look, null]);
});

test('an idle session of a tool that cannot say goodbye leaves sooner; a busy one and others do not', () => {
  const out: ServerMessage[] = [];
  const hub = new Hub({
    staleMs: 1000,
    expireMs: 10_000,
    quietExpireMs: 3000,
    maxSessionsPerPerson: 5,
    publish: (m) => out.push(m),
    desks,
  });
  const quiet = (s: string) => s.repeat(16);
  hub.ingest(user, { v: 1, sid: quiet('1'), ev: 'stop', ts: ++ts, tool: 'opencode' }, 0);
  hub.ingest(user, { v: 1, sid: quiet('2'), ev: 'stop', ts: ++ts, tool: 'codex' }, 0);
  hub.ingest(user, { v: 1, sid: quiet('3'), ev: 'stop', ts: ++ts }, 0);
  hub.sweep(3500);
  expect(hub.size).toBe(2);
  hub.sweep(10_000);
  expect(hub.size).toBe(0);
});

test('demo mode fills an office with pretend people who are nobody in the database', async () => {
  const { loadConfig } = await import('../config.ts');
  const { MemoryBus, MemoryLiveStore } = await import('./live.ts');
  const { Live } = await import('./runtime.ts');
  const { Demo } = await import('./demo.ts');
  const live = new Live({
    config: loadConfig({}),
    store: new MemoryLiveStore(),
    bus: new MemoryBus(),
    desksOf: desks,
    hasLeaderboard: () => false,
  });
  const demo = new Demo(live, 1);
  demo.open('office-1');
  // The first events of each pretend session come within its first few (pretend) seconds.
  await new Promise((r) => setTimeout(r, 50));
  demo.stop();
  const snapshot = live.snapshot('office-1');
  if (snapshot.t !== 'snapshot') throw new Error('expected a snapshot');
  expect(snapshot.agents.every((a) => a.personId < 0)).toBe(true);
  expect(loadConfig({ DEMO: '1' }).demo).toBe(true);
  expect(loadConfig({}).demo).toBe(false);
  expect(loadConfig({ DEMO: 'demo' }).demo).toBe('demo');
  for (const DEMO of ['admin', 'main', 'a demo']) expect(() => loadConfig({ DEMO })).toThrow('DEMO=');
});

test('seats: a column each, then what is free, then standing; a seat left is given again', () => {
  let room = desks();
  const { hub } = makeHub(5, () => room);
  const at = (personId: number, sid: string, ev: EventName = 'prompt') =>
    hub.ingest({ ...user, id: personId }, { v: 1, sid: sid.repeat(16), ev, ts: ++ts }, ts);
  const seats = () => {
    const snap = hub.snapshot(1);
    return snap.t === 'snapshot' ? snap.agents.map((a) => a.seat) : [];
  };
  at(1, 'a');
  at(2, 'b');
  at(1, 'c');
  at(2, 'd');
  expect(seats()).toEqual([0, 1, 2, 3]);
  at(1, 'a', 'session_end');
  at(2, 'e');
  expect(seats()).toEqual([1, 2, 3, 0]);
  hub.reseat();
  expect(seats()).toEqual([1, 2, 3, 0]);
  // Another room: in the order they came, as if they had all just walked in.
  room = desks().slice(0, 2);
  hub.reseat();
  expect(seats()).toEqual([1, 0, 2, 3]);
});
