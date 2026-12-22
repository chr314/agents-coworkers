import { expect, test } from 'bun:test';
import { labelFor, mixedTools, spread, type Tag } from './labels';

test('the agent is named only in a room with more than one kind', () => {
  expect(mixedTools(['claude', 'claude', null])).toBe(false);
  expect(mixedTools(['claude', 'codex'])).toBe(true);
  // "other" has no name to show, so it does not make a room mixed.
  expect(mixedTools(['claude', 'other'])).toBe(false);
  expect(labelFor('Ada', 'codex', true)).toBe('Ada · Codex');
  expect(labelFor('Ada', 'codex', false)).toBe('Ada');
  expect(labelFor('Ada', null, true)).toBe('Ada');
});

const tops = (tags: Tag[]) => spread(tags).map(({ y }) => y);

test('a name that would cover another goes below it', () => {
  const bob = { x: 204, y: 112, w: 40, seated: true };
  const chen = { x: 228, y: 109, w: 60, seated: false };
  expect(tops([chen, bob])).toEqual([120, 112]);
  // Far enough apart, nothing moves.
  expect(tops([{ ...chen, x: 260 }, bob])).toEqual([109, 112]);
  // The desk's own name never moves.
  expect(tops([bob, { ...bob, x: 210 }])).toEqual([112, 112]);
  // Three side by side take turns, as in a queue.
  expect(tops([0, 28, 56].map((x) => ({ x, y: 84, w: 50, seated: false })))).toEqual([84, 92, 84]);
});

test('names that only just touch step aside', () => {
  const line = [
    { x: 100, y: 84, w: 62, seated: false },
    { x: 156, y: 84, w: 56, seated: false },
    { x: 212, y: 84, w: 50, seated: false },
  ];
  const [chen, maria, sam] = spread(line);
  expect([chen!.y, maria!.y, sam!.y]).toEqual([84, 84, 84]);
  expect(maria!.x - chen!.x).toBeGreaterThanOrEqual(58);
  expect(sam!.x - maria!.x).toBeGreaterThanOrEqual(52);
});
