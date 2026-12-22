import { expect, test } from 'bun:test';
import {
  ChatSend,
  check,
  DEFAULT_SETTINGS,
  isSlug,
  OfficeSettings,
  parseIngestEvent,
  parseRoom,
  problems,
  slugify,
} from './index.ts';

test('an ingest event is refused when it carries anything extra', () => {
  const ok = { v: 1, sid: 'a'.repeat(16), ev: 'tool_start', cat: 'edit', tool: 'codex', ts: 1 };
  expect(parseIngestEvent(ok)).toEqual(ok as never);
  expect(parseIngestEvent({ ...ok, project: 'secret' })).toBeNull();
  expect(parseIngestEvent({ ...ok, cat: 'Bash' })).toBeNull();
  expect(parseIngestEvent({ ...ok, sid: 'short' })).toBeNull();
});

test('a value with any number of fields too many is never without a problem', () => {
  for (const n of [1, 7, 8, 9, 40]) {
    const extra = Object.fromEntries(Array.from({ length: n }, (_, i) => [`x${i}`, 1]));
    const value = { ...DEFAULT_SETTINGS, ...extra };
    expect(check(OfficeSettings, value)).toBe(false);
    expect([n, problems(OfficeSettings, value).length > 0]).toEqual([n, true]);
  }
});

test('problems name the place and say what is wrong', () => {
  const found = problems(OfficeSettings, { ...DEFAULT_SETTINGS, pace: 9, extra: 1 });
  expect(found).toContain('extra: is not allowed here');
  expect(found.some((p) => p.startsWith('pace:'))).toBe(true);
  expect(check(OfficeSettings, DEFAULT_SETTINGS)).toBe(true);
});

test('chat sends are a text or an action, nothing else', () => {
  expect(check(ChatSend, { text: 'hi' })).toBe(true);
  expect(check(ChatSend, { action: 'tomato', targetId: 3 })).toBe(true);
  expect(check(ChatSend, { text: 'hi', action: 'tomato' })).toBe(false);
});

test('slugs are plain, and the server keeps some for itself', () => {
  expect(isSlug('acme')).toBe(true);
  expect(isSlug('api')).toBe(false);
  expect(isSlug('-x-')).toBe(false);
  expect(slugify('Acme Ltd.')).toBe('acme-ltd');
  expect(slugify('Γραφείο Αθήνα')).toBe('grafeio-athina');
  expect(slugify('!')).toBe('');
});

test('a room file is filled in, or refused with every problem at once', () => {
  const tiny = parseRoom({ id: 'tiny', size: { w: 200, h: 140 }, desks: [{ x: 100, y: 100 }] });
  expect(tiny.ok).toBe(true);
  if (tiny.ok) expect(tiny.room.wallH).toBe(64);
  const bad = parseRoom({ id: 'Bad Id', size: { w: 10, h: 140 }, desks: [], colour: 1 });
  expect(bad.ok).toBe(false);
  if (!bad.ok) expect(bad.problems.length).toBeGreaterThanOrEqual(3);
  const outside = parseRoom({ id: 'x', size: { w: 200, h: 140 }, desks: [{ x: 5, y: 100 }] });
  expect(outside.ok).toBe(false);
});
