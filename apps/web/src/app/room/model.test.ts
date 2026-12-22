import { describe, expect, test } from 'bun:test';
import { DEFAULT_SURFACES, type RoomDef } from '@agents-coworkers/protocol';
import { add, freeId, History, itemAt, moveTo, problemsOf, remove, updateProp } from './model';

const room: RoomDef = {
  id: 'test',
  version: 1,
  name: 'Test',
  size: { w: 320, h: 200 },
  wallH: 64,
  surfaces: DEFAULT_SURFACES,
  props: [
    { kind: 'sofa', x: 100, y: 120, w: 48 },
    { kind: 'plant', x: 110, y: 130 },
  ],
  desks: [{ x: 60, y: 108 }],
  spots: [{ role: 'coffee', x: 200, y: 100 }],
  blocked: [],
};
const sizeOf = () => ({ w: 40, h: 30 });

describe('the room editor', () => {
  test('finds a spot before a desk before the prop in front', () => {
    expect(itemAt(room, 201, 101, sizeOf)).toEqual({ type: 'spot', index: 0 });
    expect(itemAt(room, 60, 110, sizeOf)).toEqual({ type: 'desk', index: 0 });
    expect(itemAt(room, 120, 140, sizeOf)).toEqual({ type: 'prop', index: 1 });
    expect(itemAt(room, 5, 190, sizeOf)).toBeNull();
  });

  test('moves, snaps and removes without touching the rest', () => {
    const moved = moveTo(room, { type: 'prop', index: 0 }, 103.4, 121.6, 4);
    expect(moved.props[0]).toMatchObject({ x: 104, y: 120 });
    expect(moved.props[1]).toBe(room.props[1]!);
    expect(remove(room, { type: 'spot', index: 0 }).spots).toEqual([]);
    // The last desk stays: a room needs one.
    expect(remove(room, { type: 'desk', index: 0 })).toBe(room);
  });

  test('a cleared field drops the setting rather than saving an empty one', () => {
    expect(updateProp(room, 0, { w: undefined }).props[0]).toEqual({ kind: 'sofa', x: 100, y: 120 });
  });

  test('new things land on the floor and come back selected', () => {
    const made = add(room, { type: 'spot', role: 'lounge' });
    expect(made.item).toEqual({ type: 'spot', index: 1 });
    expect(problemsOf(made.def)).toEqual([]);
    expect(problemsOf({ ...room, desks: [{ x: 1, y: 1 }] })[0]).toContain('desks.0');
  });

  test('undo and redo walk the history', () => {
    const history = new History();
    const moved = moveTo(room, { type: 'desk', index: 0 }, 80, 120);
    history.push(room);
    expect(history.undo(moved)).toBe(room);
    expect(history.redo(room)).toBe(moved);
    expect(freeId('office', ['office', 'office-2'])).toBe('office-3');
  });
});
