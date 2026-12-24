import { afterEach, describe, expect, test } from 'bun:test';
import {
  DEFAULT_SETTINGS,
  type EventName,
  IDLE_STRETCH_MS,
  type IngestEvent,
  idleTime,
  type ServerMessage,
} from '@agents-coworkers/protocol';
import { testServer } from '../testing.ts';
import { IdleBoard } from './idle.ts';
import { chatTopicOf } from './live.ts';

const ada = { id: 1, name: 'Ada', color: '#e4572e', look: null };
const bob = { id: 2, name: 'Bob', color: '#17bebb', look: null };
const MIN = 60_000;

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanup) done();
  cleanup = [];
});

function office(leaderboard = true) {
  const s = testServer();
  cleanup.push(s.done);
  const { ctx } = s;
  const main = ctx.offices.bySlug('main')!;
  const set = (on: boolean) => {
    ctx.offices.update(
      main.id,
      { settings: { ...DEFAULT_SETTINGS, features: { ...DEFAULT_SETTINGS.features, leaderboard: on } } },
      ctx.now(),
    );
    ctx.live.changed(main.id, ctx.now());
  };
  set(leaderboard);
  let ts = 0;
  const say = (person: typeof ada, ev: EventName, sid = 'a', extra: Partial<IngestEvent> = {}) =>
    ctx.live.office(main.id).hub.ingest(person, { v: 1, sid: sid.repeat(16), ev, ts: ++ts, ...extra }, ctx.now());
  const time = (person: typeof ada) => {
    const board = ctx.live.leaderboard(main.id, ctx.now());
    const score = board?.t === 'leaderboard' ? board.people.find((p) => p.personId === person.id) : undefined;
    return score ? idleTime(score, ctx.now()) : null;
  };
  const sent = () => s.heard.filter((m): m is Extract<ServerMessage, { t: 'leaderboard' }> => m.t === 'leaderboard');
  return { ...s, main, set, say, time, sent };
}

describe('the leaderboard', () => {
  test('counts from the end of a turn to the next prompt', () => {
    const o = office();
    o.say(ada, 'session_start');
    o.tick(5 * MIN);
    expect(o.time(ada)).toBeNull();
    o.say(ada, 'prompt');
    o.tick(5 * MIN);
    o.say(ada, 'stop');
    o.tick(2 * MIN);
    o.say(ada, 'idle_wait');
    o.tick(MIN);
    expect(o.time(ada)).toBe(3 * MIN);
    o.say(ada, 'prompt');
    o.tick(5 * MIN);
    expect(o.time(ada)).toBe(3 * MIN);
    // One message for each start and stop of the clock, none for what happens in between.
    expect(o.sent()).toHaveLength(2);
  });

  test('switched on, it counts whoever is waiting already, from then on', () => {
    const o = office(false);
    o.say(ada, 'stop');
    o.say(bob, 'prompt', 'b');
    o.tick(5 * MIN);
    o.set(true);
    o.tick(2 * MIN);
    expect(o.time(ada)).toBe(2 * MIN);
    expect(o.time(bob)).toBeNull();
    // Saved again with something else changed, the clock runs on.
    o.set(true);
    o.tick(MIN);
    expect(o.time(ada)).toBe(3 * MIN);
  });

  test('a background subagent that outlives the turn holds the clock only while it works', () => {
    const o = office();
    const state = () => {
      const all = o.ctx.live.snapshot(o.main.id, o.ctx.now());
      return all.t === 'snapshot' ? all.agents[0]?.state : undefined;
    };
    o.say(ada, 'prompt');
    o.say(ada, 'subagent_start');
    o.say(ada, 'subagent_start');
    o.say(ada, 'stop');
    o.say(ada, 'tool_start', 'a', { sub: true, cat: 'edit' });
    o.say(ada, 'subagent_stop');
    o.tick(4 * MIN);
    expect(state()).toBe('working');
    expect(o.time(ada)).toBeNull();
    o.say(ada, 'subagent_stop');
    expect(state()).toBe('idle');
    o.tick(3 * MIN);
    expect(o.time(ada)).toBe(3 * MIN);
  });

  test('a subagent that ends within the turn does not end the turn', () => {
    const o = office();
    o.say(ada, 'prompt');
    o.say(ada, 'subagent_start');
    o.say(ada, 'tool_start', 'a', { sub: true, cat: 'edit' });
    o.say(ada, 'subagent_stop');
    o.tick(3 * MIN);
    expect(o.time(ada)).toBeNull();
  });

  test('a screen that connects just after midnight clears the board on all of them', () => {
    const o = office();
    o.say(ada, 'stop');
    o.tick(3 * MIN);
    o.say(ada, 'prompt');
    const midnight = new Date(o.ctx.now()).setHours(24, 0, 5, 0);
    o.tick(midnight - o.ctx.now());
    const before = o.sent().length;
    o.ctx.live.leaderboard(o.main.id, o.ctx.now());
    o.ctx.live.sweep(o.ctx.now());
    expect(o.sent().slice(before)).toMatchObject([{ people: [] }]);
  });

  test('one wait counts for ten minutes at most, and the next one adds to it', () => {
    const o = office();
    o.say(ada, 'stop');
    o.tick(60 * MIN);
    expect(o.time(ada)).toBe(IDLE_STRETCH_MS);
    o.say(ada, 'prompt');
    o.say(ada, 'stop');
    o.tick(MIN);
    expect(o.time(ada)).toBe(IDLE_STRETCH_MS + MIN);
  });

  test('a person with an agent at work is not idle', () => {
    const o = office();
    o.say(ada, 'stop', 'a');
    o.tick(MIN);
    o.say(ada, 'prompt', 'b');
    o.tick(MIN);
    expect(o.time(ada)).toBe(MIN);
    o.say(ada, 'permission_wait', 'b');
    o.tick(MIN);
    expect(o.time(ada)).toBe(MIN);
    o.say(ada, 'session_end', 'b');
    o.tick(MIN);
    expect(o.time(ada)).toBe(2 * MIN);
  });

  test('a session that only went silent is not one that waits', () => {
    const o = office();
    o.say(ada, 'tool_start', 'a', { cat: 'shell' });
    o.tick(30 * MIN);
    o.ctx.live.sweep(o.ctx.now());
    o.tick(MIN);
    expect(o.time(ada)).toBeNull();
  });

  test('the scores outlive an empty office, and go with the person', () => {
    const o = office();
    for (const person of [ada, bob]) {
      o.say(person, 'stop');
      o.tick(MIN);
      o.say(person, 'session_end');
    }
    o.tick(45 * MIN);
    o.ctx.live.sweep(o.ctx.now());
    expect(o.ctx.live.active).toBe(0);
    expect(o.time(ada)).toBe(MIN);
    o.ctx.live.dropPerson(o.main.id, ada.id, o.ctx.now());
    expect(o.time(ada)).toBeNull();
    expect(
      o
        .sent()
        .at(-1)
        ?.people.map((p) => p.name),
    ).toEqual(['Bob']);
  });

  test('off, nothing is counted, and switching it off forgets what was', () => {
    const o = office(false);
    o.say(ada, 'stop');
    expect(o.sent()).toEqual([]);
    expect(o.ctx.live.leaderboard(o.main.id, o.ctx.now())).toBeNull();
    o.set(true);
    o.say(ada, 'stop');
    o.tick(MIN);
    expect(o.time(ada)).toBe(MIN);
    o.set(false);
    o.set(true);
    // Still waiting, so counted again, from nothing.
    expect(o.time(ada)).toBe(0);
  });

  test('goes to members and screens, not to visitors', () => {
    const o = office();
    const topics: string[] = [];
    o.ctx.live.attach({
      publish: (topic, data) => JSON.parse(data).t === 'leaderboard' && topics.push(topic),
    });
    o.say(ada, 'stop');
    expect(topics).toEqual([chatTopicOf(o.main.id)]);
  });

  test('midnight clears it, and a wait that goes on counts only what is left of its ten minutes', () => {
    const at = (h: number, m: number, day = 5) => new Date(2026, 0, day, h, m).getTime();
    const board = new IdleBoard(at(23, 0));
    board.set(bob, true, at(23, 0));
    board.set(bob, false, at(23, 5));
    board.set(ada, true, at(23, 56));
    expect(board.turn(at(23, 59))).toBe(false);
    expect(board.turn(at(0, 0, 6))).toBe(true);
    const [score, ...others] = board.list();
    expect(others).toEqual([]);
    expect(score).toMatchObject({ name: 'Ada' });
    expect(idleTime(score!, at(0, 0, 6))).toBe(0);
    expect(idleTime(score!, at(0, 3, 6))).toBe(3 * MIN);
    expect(idleTime(score!, at(9, 0, 6))).toBe(6 * MIN);
  });
});
