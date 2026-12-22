import { expect, test } from 'bun:test';
import type { Spot } from '../room/room';
import { type ActorState, transition } from './state';

const spot = { role: 'coffee', x: 10, y: 10 } as Spot;
const still: ActorState = { place: { kind: 'desk' }, motion: { kind: 'still' } };
const path = () => [
  { x: 5, y: 5 },
  { x: 10, y: 10 },
];

test('sent somewhere, a character walks there and stops on arrival', () => {
  const walking = transition(still, { type: 'send', place: { kind: 'break', spot, until: 9 }, path: path() });
  expect(walking.motion.kind).toBe('walking');
  expect(transition(walking, { type: 'arrived' })).toEqual({ place: walking.place, motion: { kind: 'still' } });
  expect(transition(still, { type: 'send', place: { kind: 'desk' }, path: [] }).motion.kind).toBe('still');
});

test('a trip keeps the way ahead for when they get up', () => {
  const walking = transition(still, { type: 'send', place: { kind: 'desk' }, path: path() });
  const fallen = transition(walking, { type: 'trip', until: 100 });
  expect(fallen.motion).toEqual({ kind: 'fallen', path: path(), until: 100 });
  expect(transition(fallen, { type: 'getUp' }).motion).toEqual({ kind: 'walking', path: path() });
  expect(transition(still, { type: 'trip', until: 100 })).toBe(still);
});

test('a carried character goes straight to the end, even when sent elsewhere', () => {
  const carried = transition(still, { type: 'carry', to: { x: 1, y: 2 } });
  expect(carried).toEqual({ place: { kind: 'desk' }, motion: { kind: 'carried', path: [{ x: 1, y: 2 }] } });
  const elsewhere = transition(carried, { type: 'send', place: { kind: 'door', spot }, path: path() });
  expect(elsewhere.motion).toEqual({ kind: 'carried', path: [{ x: 10, y: 10 }] });
});
