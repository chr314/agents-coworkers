import { describe, expect, test } from 'bun:test';
import { type EventName, type IngestEvent, parseIngestEvent } from '@agents-coworkers/protocol';
import { newSession, reduce, sweep } from './reducer.ts';

const SID = 'a'.repeat(16);
let clock = 1_000;

function ev(name: EventName, extra: Partial<IngestEvent> = {}): IngestEvent {
  clock += 10;
  return { v: 1, sid: SID, ev: name, ts: clock, ...extra };
}

describe('reduce', () => {
  test('a turn goes thinking -> working -> thinking -> idle', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 100);
    expect(s.state).toBe('thinking');
    expect(s.turnStartedAt).toBe(100);

    reduce(s, ev('tool_start', { cat: 'shell' }), 200);
    expect(s.state).toBe('working');
    expect(s.activity).toBe('shell');
    expect(s.toolCount).toBe(1);

    reduce(s, ev('tool_end'), 300);
    expect(s.state).toBe('thinking');
    expect(s.activity).toBeNull();

    const { moments } = reduce(s, ev('stop'), 400);
    expect(s.state).toBe('idle');
    expect(s.turnStartedAt).toBeNull();
    expect(moments).toEqual([]);
  });

  test('a long turn ends with a celebration', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 0);
    expect(reduce(s, ev('stop'), 4 * 60_000).moments).toEqual(['celebrate']);
  });

  test('repeated failures facepalm, then recovering is a relief', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 0);
    expect(reduce(s, ev('tool_fail'), 1).moments).toEqual([]);
    expect(reduce(s, ev('tool_fail'), 2).moments).toEqual(['facepalm']);
    expect(reduce(s, ev('tool_fail'), 3).moments).toEqual(['facepalm']);
    expect(reduce(s, ev('tool_end'), 4).moments).toEqual(['relief']);
    expect(s.failStreak).toBe(0);
  });

  test('permission prompts block until work continues', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 0);
    reduce(s, ev('tool_start', { cat: 'edit' }), 1);
    reduce(s, ev('permission_wait'), 2);
    expect(s.state).toBe('blocked');
    expect(s.since).toBe(2);
    reduce(s, ev('tool_end'), 3);
    expect(s.state).toBe('thinking');
  });

  test('events arriving out of order do not rewind the state', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 0);
    const start = ev('tool_start', { cat: 'read' });
    const end = ev('tool_end');
    reduce(s, end, 1);
    reduce(s, start, 2);
    expect(s.state).toBe('thinking');
    expect(s.toolCount).toBe(1);
  });

  test('subagent work shows as delegating and is counted', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 0);
    reduce(s, ev('tool_start', { cat: 'subagent' }), 1);
    reduce(s, ev('subagent_start'), 2);
    reduce(s, ev('subagent_start'), 3);
    expect(s.subagents).toBe(2);

    reduce(s, ev('tool_start', { cat: 'edit', sub: true }), 4);
    reduce(s, ev('tool_end', { sub: true }), 5);
    expect(s.state).toBe('working');
    expect(s.activity).toBe('subagent');

    reduce(s, ev('subagent_stop'), 6);
    reduce(s, ev('subagent_stop'), 7);
    reduce(s, ev('subagent_stop'), 8);
    expect(s.subagents).toBe(0);
  });

  test('compaction returns to what the agent was doing', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 0);
    reduce(s, ev('compact_start'), 1);
    expect(s.state).toBe('compacting');
    reduce(s, ev('compact_end'), 2);
    expect(s.state).toBe('thinking');
  });

  test('interrupts and api errors end the turn with a moment', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 0);
    expect(reduce(s, ev('interrupt'), 1).moments).toEqual(['startled']);
    expect(s.state).toBe('idle');
    reduce(s, ev('prompt'), 2);
    expect(reduce(s, ev('stop_fail'), 3).moments).toEqual(['short_circuit']);
  });

  test('idle nudge only applies when idle, and session_end ends', () => {
    const s = newSession(0);
    reduce(s, ev('idle_wait'), 1);
    expect(s.state).toBe('asking');
    reduce(s, ev('prompt'), 2);
    reduce(s, ev('idle_wait'), 3);
    expect(s.state).toBe('thinking');
    expect(reduce(s, ev('session_end'), 4).ended).toBe(true);
  });
});

describe('sweep', () => {
  test('a silent busy session is put to rest, then expires', () => {
    const s = newSession(0);
    reduce(s, ev('prompt'), 0);
    expect(sweep(s, 60_000, 120_000, 600_000)).toBe('keep');
    expect(sweep(s, 120_000, 120_000, 600_000)).toBe('changed');
    expect(s.state).toBe('idle');
    expect(sweep(s, 130_000, 120_000, 600_000)).toBe('keep');
    expect(sweep(s, 600_000, 120_000, 600_000)).toBe('expire');
  });
});

describe('the event check', () => {
  const base = { v: 1, sid: SID, ev: 'prompt', ts: 1 };
  const ok = (value: unknown) => parseIngestEvent(value) !== null;

  test('accepts a minimal event, and one with every optional field', () => {
    expect(ok(base)).toBe(true);
    expect(ok({ ...base, ev: 'tool_start', cat: 'shell', mode: 'auto', sub: true, tool: 'codex' })).toBe(true);
  });

  test('rejects anything beyond the whitelisted fields', () => {
    expect(ok({ ...base, cwd: '/home/me/secret-project' })).toBe(false);
    expect(ok({ ...base, tool_name: 'Bash' })).toBe(false);
    expect(ok({ ...base, cat: 'mcp__gitlab__search' })).toBe(false);
    expect(ok({ ...base, sid: 'not-a-hash' })).toBe(false);
    expect(ok({ ...base, tool: 'my-secret-fork' })).toBe(false);
  });

  test('rejects wrong types and missing fields', () => {
    for (const bad of [
      null,
      [],
      'prompt',
      { ...base, v: 2 },
      { ...base, ts: 0 },
      { ...base, ts: 1.5 },
      { ...base, ts: '1' },
      { ...base, sub: 'yes' },
      { ...base, ev: 'made_up' },
      { v: 1, sid: SID, ts: 1 },
      { ...base, sid: SID.toUpperCase() },
    ]) {
      expect(ok(bad)).toBe(false);
    }
  });
});

test('the tool is remembered, and an event that does not say keeps it', () => {
  const s = newSession(0);
  reduce(s, ev('session_start', { tool: 'codex', ts: 1 }), 1);
  expect(s.tool).toBe('codex');
  reduce(s, ev('prompt', { ts: 2 }), 2);
  expect(s.tool).toBe('codex');
});
