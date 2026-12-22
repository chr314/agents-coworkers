import { describe, expect, test } from 'bun:test';
import { parseRoom, SPOT_ROLES } from '@agents-coworkers/protocol';
import { len } from '../art/layout';
import { Room } from './room';
import { defaultCatalogue, defaultRoom, defaultRoomFile } from './testing';

const ROOMS = ['office', 'loft'];

const minimal = {
  id: 'tiny',
  size: { w: 200, h: 140 },
  props: [{ kind: 'door', x: 20, y: 12 }],
  desks: [{ x: 100, y: 100 }],
};

describe('the default rooms', () => {
  for (const id of ROOMS) {
    test(`${id}: is a valid room file with nothing out of reach`, () => {
      const parsed = parseRoom(defaultRoomFile(id));
      expect(parsed.ok ? [] : parsed.problems).toEqual([]);
      const room = defaultRoom(id);
      expect(room.id).toBe(id);
      expect(room.problems).toEqual([]);
      expect(room.byRole('door').length).toBe(1);
      expect(room.byRole('seat').length).toBeGreaterThan(0);
      expect(room.byRole('overflow').length).toBeGreaterThan(0);
    });

    test(`${id}: every route is straight legs over open floor`, () => {
      const room = defaultRoom(id);
      for (const spot of room.spots) {
        if (spot === room.door) continue;
        const path = room.route(room.door, spot);
        expect(path[path.length - 1]).toEqual({ x: spot.x, y: spot.y });
        let from = { x: room.door.x, y: room.door.y };
        let length = 0;
        for (const p of path) {
          expect(p.x === from.x || p.y === from.y).toBe(true);
          length += Math.abs(p.x - from.x) + Math.abs(p.y - from.y);
          from = p;
        }
        expect(length).toBeLessThan((room.w + room.h) * 2);
      }
    });
  }

  test('the office keeps the places it always had', () => {
    const room = defaultRoom('office');
    expect({ w: room.w, h: room.h, columns: room.columns }).toEqual({ w: 480, h: 270, columns: 6 });
    expect({ x: room.door.x, y: room.door.y }).toEqual({ x: 32, y: 68 });
    expect(room.byRole('coffee').map((s) => s.x)).toEqual([404, 378, 430, 352]);
    expect(room.byRole('board').map((s) => s.x)).toEqual([224, 196, 252, 168, 280]);
    expect(room.byRole('window').map((s) => s.x)).toEqual([92, 124, 320, 352]);
    expect(room.byRole('lounge').map((s) => [s.x, s.y])).toEqual([
      [194, 218],
      [218, 218],
    ]);
    expect(room.byRole('play').map((s) => [s.x, s.y, s.face])).toEqual([
      [256, 226, 'right'],
      [308, 226, 'left'],
    ]);
    expect(room.desks.filter((d) => d.permanent).length).toBe(6);
  });
});

describe('furniture a room stretches', () => {
  const stretched = (kind: string, w: number) => {
    const room = new Room(
      { ...parse(minimal), props: [...parse(minimal).props, { kind, x: 60, y: 90, w }] },
      defaultCatalogue(),
    );
    const p = room.propsOf(kind)[0]!;
    return { foot: len(p.art!.footprint?.w ?? 0, p.w), xs: room.spots.filter((s) => s.prop === p).map((s) => s.x) };
  };

  test('a wider window or sofa has room for more people', () => {
    expect([4, 48, 80, 112, 300].map((w) => stretched('window', w).xs.length)).toEqual([1, 1, 2, 3, 8]);
    expect([10, 32, 56, 80, 200].map((w) => stretched('sofa', w).xs.length)).toEqual([1, 1, 2, 3, 8]);
    expect(stretched('sofa', 80)).toEqual({ foot: 80, xs: [76, 100, 124] });
  });

  test('ping-pong players stand at the ends of the table', () => {
    expect(stretched('pingpong', 60)).toEqual({ foot: 60, xs: [52, 128] });
  });
});

function parse(value: unknown) {
  const parsed = parseRoom(value);
  if (!parsed.ok) throw new Error(parsed.problems.join('; '));
  return parsed.room;
}

describe('room files', () => {
  test('a small room needs only an id, a size, a door and a desk', () => {
    const room = new Room(parse(minimal), defaultCatalogue());
    expect(room.problems).toEqual([]);
    expect(room.version).toBe(1);
    expect(room.def.surfaces.floor.style).toBe('tiles');
  });

  test('furniture the packs do not have is named, and left out', () => {
    const room = new Room(
      parse({
        ...minimal,
        props: [...minimal.props, { kind: 'sofaa', x: 60, y: 90 }, { kind: 'other/sofa', x: 60, y: 90 }],
      }),
      defaultCatalogue(),
    );
    expect(room.problems).toEqual(['props.1: unknown kind "sofaa"', 'props.2: unknown kind "other/sofa"']);
    expect(room.props.map((p) => p.kind)).toEqual(['door']);
  });

  test('the default pack can be named or not', () => {
    const room = new Room(parse({ ...minimal, props: [{ kind: 'default/door', x: 20, y: 12 }] }), defaultCatalogue());
    expect(room.problems).toEqual([]);
    expect(room.propsOf('door').length).toBe(1);
    expect(room.propsOf('default/door').length).toBe(1);
  });

  test('sizes are kept within what a kind can stretch to, and fixed for the rest', () => {
    const room = new Room(
      parse({
        ...minimal,
        props: [
          ...minimal.props,
          { kind: 'rug', x: 30, y: 80, w: 4, h: 300 },
          { kind: 'fridge', x: 150, y: 70, w: 99 },
        ],
      }),
      defaultCatalogue(),
    );
    expect(room.propsOf('rug').map((p) => [p.w, p.h])).toEqual([[12, 300]]);
    expect(room.propsOf('fridge').map((p) => [p.w, p.h])).toEqual([[24, 50]]);
  });

  test('a room with no door, or a place walled in, says so', () => {
    expect(new Room(parse({ ...minimal, props: [] }), defaultCatalogue()).problems[0]).toContain('exactly one door');
    const walled = parse({
      ...minimal,
      spots: [{ role: 'picket', x: 160, y: 120 }],
      blocked: [
        { x: 140, y: 100, w: 40, h: 4 },
        { x: 140, y: 100, w: 4, h: 40 },
        { x: 176, y: 100, w: 4, h: 40 },
        { x: 140, y: 132, w: 40, h: 8 },
      ],
    });
    expect(new Room(walled, defaultCatalogue()).problems.join()).toContain('picket place at 160,120 cannot be reached');
  });

  test('a room without a lounge, a board or windows still works', () => {
    const room = new Room(parse(minimal), defaultCatalogue());
    for (const role of SPOT_ROLES) expect(Array.isArray(room.byRole(role))).toBe(true);
    expect(room.byRole('board').length).toBe(0);
    expect(room.propsOf('window').length).toBe(0);
  });
});
