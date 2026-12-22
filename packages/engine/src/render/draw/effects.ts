import type { IconName } from '../../sim/types';
import { type G, INK, pixels, R } from './base';

/** A helper's shadow and legs; its body is the agent's logo. */
export function drawLegs(g: G, x: number, y: number, color: number): void {
  R(g, x - 4, y - 1, 9, 1, 0x000000, 0.18);
  R(g, x - 2, y - 3, 1, 3, color);
  R(g, x + 2, y - 3, 1, 3, color);
  R(g, x - 3, y - 1, 1, 1, color);
  R(g, x + 3, y - 1, 1, 1, color);
}

/** Feet at (0,0). `dir` is 1 when it faces right. */
export function drawCat(g: G, color: number, frame: number, sitting: boolean, dir: 1 | -1): void {
  g.clear();
  const P = (x: number, y: number, w: number, h: number, c: number) => R(g, dir === 1 ? x : -x - w, y, w, h, c);
  const dark = 0x26222e;
  if (sitting) {
    P(-4, -5, 7, 5, color);
    P(1, -9, 4, 4, color);
    P(1, -10, 1, 1, color);
    P(4, -10, 1, 1, color);
    P(2, -8, 1, 1, dark);
    P(4, -8, 1, 1, dark);
    const tail = frame % 8 < 4 ? -6 : -5;
    P(tail, -2, 2, 1, color);
    P(tail, -4 + (frame % 8 < 4 ? 0 : 1), 1, 2, color);
    return;
  }
  R(g, -4, -1, 9, 1, 0x000000, 0.18);
  P(-4, -5, 8, 3, color);
  P(3, -8, 4, 4, color);
  P(3, -9, 1, 1, color);
  P(6, -9, 1, 1, color);
  P(5, -7, 1, 1, dark);
  P(-5, -7, 1, 3, color);
  const step = frame % 4 < 2;
  P(-4, -2, 1, step ? 2 : 1, color);
  P(-2, -2, 1, step ? 1 : 2, color);
  P(1, -2, 1, step ? 2 : 1, color);
  P(3, -2, 1, step ? 1 : 2, color);
}

/**
 * A text balloon whose tail tip is at (0,0); the box starts at `boxX`. `lift`
 * raises the box on a longer tail, to clear a neighbour who is also talking.
 */
export function drawSpeech(g: G, boxX: number, w: number, h: number, lift: number): void {
  g.clear();
  const y = -h - 3 - lift;
  R(g, boxX + 1, y - 1, w - 2, h + 2, INK);
  R(g, boxX, y, w, h, INK);
  R(g, boxX + 1, y, w - 2, h, 0xffffff);
  R(g, -1, -3 - lift, 3, 1, INK);
  R(g, 0, -2 - lift, 1, 1 + lift, INK);
  R(g, 0, -4 - lift, 1, 1, 0xffffff);
}

const ICON_COLORS: Record<string, number> = {
  '#': INK,
  r: 0xe5383b,
  g: 0x4caf50,
  b: 0x2f80ed,
  y: 0xf2c94c,
  o: 0xf2994a,
  w: 0xffffff,
};

const ICONS = {
  excl: ['..rr...', '..rr...', '..rr...', '..rr...', '.......', '..rr...', '..rr...'],
  question: ['.bbbb..', 'bb..bb.', '....bb.', '...bb..', '..bb...', '.......', '..bb...'],
  startled: ['rr..bbb', 'rr....b', 'rr...bb', 'rr..bb.', '....b..', 'rr.....', 'rr..b..'],
  edit: ['.....oo', '....oyo', '...oyo.', '..oyo..', '.#yo...', '.##....', '#......'],
  read: ['.......', 'bbb.bbb', 'bwb.bwb', 'bwb.bwb', 'bwb.bwb', 'bbbbbbb', '.......'],
  search: ['.###...', '#...#..', '#...#..', '#...#..', '.###...', '....##.', '.....##'],
  shell: ['#######', '#######', '#g#####', '##g####', '#g#gg##', '#######', '#######'],
  web: ['..bbb..', '.bgbgb.', 'bggbbgb', 'bbgbbbb', 'bgbbggb', '.bbbgb.', '..bbb..'],
  subagent: ['.o...o.', 'ooo.ooo', '.o...o.', '...o...', '..ooo..', '...o...', '..o.o..'],
  plan: ['#######', '#.....#', '#.ggg.#', '#.....#', '#.ggg.#', '#.....#', '#######'],
  other: ['..#.#..', '.#####.', '##...##', '.#...#.', '##...##', '.#####.', '..#.#..'],
  compact: ['#.....#', '.#...#.', '..#.#..', '...r...', '..#.#..', '.#...#.', '#.....#'],
  hand: ['..o.o..', '.oo.oo.', '.ooooo.', 'oooooo.', '.ooooo.', '..oooo.', '..ooo..'],
  review: ['.......', '.....gg', '....gg.', 'gg.gg..', '.ggg...', '..g....', '.......'],
  ask: ['bbbbbbb', 'bwwwwwb', 'bw#w#wb', 'bwwwwwb', 'bbbbbbb', '.bb....', '.b.....'],
  poll: ['.......', '.....g.', '.....g.', '..y..g.', '..y..g.', 'b.y..g.', 'b.y..g.'],
} satisfies Record<Exclude<IconName, `dots${number}`>, string[]>;

/** Tail tip at (0,0). */
export function drawBubble(g: G, icon: IconName, urgent: boolean): void {
  g.clear();
  const bg = urgent ? 0xffe66d : 0xffffff;
  R(g, -4, -15, 9, 11, INK);
  R(g, -5, -14, 11, 9, INK);
  R(g, -4, -14, 9, 9, bg);
  R(g, -1, -4, 3, 1, INK);
  R(g, 0, -3, 1, 1, INK);
  R(g, 0, -5, 1, 1, bg);

  // Thinking: the agent's logo goes here.
  if (icon.startsWith('dots')) return;
  const rows = ICONS[icon as keyof typeof ICONS];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = ICON_COLORS[row[x]!];
      if (color !== undefined) R(g, -3 + x, -13 + y, 1, 1, color);
    }
  });
}

export function drawThrown(g: G, kind: 'tomato' | 'paper' | 'coffee', x: number, y: number, frame: number): void {
  if (kind === 'tomato') {
    R(g, x - 2, y - 1, 5, 3, 0xd62828);
    R(g, x - 1, y - 2, 3, 5, 0xd62828);
    R(g, x - 1, y - 1, 1, 1, 0xf28482);
    R(g, x - 1, y - 3, 3, 1, 0x4caf50);
    R(g, x, y - 4, 1, 1, 0x3a8d3e);
  } else if (kind === 'paper') {
    R(g, x - 2, y - 1, 5, 3, 0xf4f4f8);
    R(g, x - 1, y - 2, 3, 5, 0xf4f4f8);
    R(g, x - 1 + (frame % 3), y - 1, 1, 2, 0xc9d1dc);
    R(g, x + 1 - (frame % 2), y + 1, 1, 1, 0xb5bcc4);
  } else {
    R(g, x - 2, y - 3, 5, 6, 0xffffff);
    R(g, x - 2, y - 3, 5, 1, 0x6f4e37);
    R(g, x + 3, y - 1, 1, 2, 0xffffff);
    R(g, x - 2, y + 2, 5, 1, 0xc9d1dc);
    if (frame % 2 === 0) R(g, x, y - 5, 1, 1, 0xffffff, 0.7);
  }
}

/** (x, y) is the middle of its underside. */
export function drawEscKey(g: G, x: number, y: number): void {
  R(g, x - 9, y - 12, 18, 12, INK);
  R(g, x - 8, y - 11, 16, 10, 0x3d4451);
  R(g, x - 7, y - 11, 14, 8, 0x6b7480);
  R(g, x - 7, y - 11, 14, 1, 0x9aa3ae);
  pixels(g, ['###.###.###', '#...#...#..', '##..###.#..', '#.....#.#..', '###.###.###'], x - 5, y - 9, {
    '#': 0xffffff,
  });
}

const POINTER = [
  '.....##...',
  '##..#oo#..',
  '#o#.#oo#..',
  '#oo#oo#...',
  '#oooo#####',
  '#ooooooo#.',
  '#oooooo#..',
  '#ooooo#...',
  '#oooo#....',
  '#ooo#.....',
  '#oo#......',
  '#o#.......',
  '##........',
  '#.........',
];

/** Its tip is at (x, y), pointing down. */
export function drawPointer(g: G, x: number, y: number): void {
  pixels(g, POINTER, x, y - POINTER.length + 1, { '#': INK, o: 0xffffff });
}

/** The compaction hose. Its mouth sits at (x, y). */
export function drawVacuum(g: G, x: number, y: number, frame: number): void {
  const sway = (frame >> 2) % 2;
  for (let i = 0; i < 5; i++) {
    R(g, x - 2 + ((i + sway) % 2), y - 8 - i * 3, 4, 3, i % 2 === 0 ? 0x8a939d : 0x6b7480);
  }
  R(g, x - 3, y - 6, 6, 3, 0x5c6570);
  R(g, x - 6, y - 3, 12, 3, INK);
  R(g, x - 5, y - 3, 10, 2, 0x8a939d);
}

export function drawBall(g: G, table: { x: number; y: number; w: number }, frame: number): void {
  g.clear();
  const { x, y, w } = table;
  const t = (frame % 14) / 14;
  const along = t < 0.5 ? t * 2 : 2 - t * 2;
  const arc = Math.sin(along * Math.PI);
  R(g, Math.round(x + 3 + along * (w - 7)), Math.round(y + 3 - arc * 7), 2, 2, 0xffffff);
}
