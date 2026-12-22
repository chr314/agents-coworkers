import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { fillLine, LineBook, parseLinePack, TRIGGERS } from './lines';

const PACKS = new URL('../../../../packs/', import.meta.url);
const shipped = readdirSync(PACKS).flatMap((pack) =>
  readdirSync(new URL(`${pack}/lines/`, PACKS)).map((file) => `${pack}/lines/${file}`),
);

/** Only ever said with somebody else there, so all of their lines may be about them. */
const IN_COMPANY = new Set(
  'roast roastReply scab fartNeighbour tomato paper coffeeGift thrower helpOnWay helped'.split(' '),
);

describe('the lines that ship with the server', () => {
  for (const file of shipped) {
    test(`${file}: every line is valid, none is there twice, and every trigger has something to say`, () => {
      const { pack, problems } = parseLinePack(JSON.parse(readFileSync(new URL(file, PACKS), 'utf8')), file);
      expect(problems).toEqual([]);
      for (const trigger of TRIGGERS) {
        const lines = pack.lines[trigger] ?? [];
        const said = lines.some((text) => IN_COMPANY.has(trigger) || !text.includes('{other}'));
        expect({ trigger, said }).toEqual({ trigger, said: true });
        expect(new Set(lines).size).toBe(lines.length);
        for (const text of lines) expect(text.replace(/\{(me|other)\}/g, '')).not.toMatch(/[{}]/);
      }
    });
  }
});

describe('a line pack', () => {
  test('lines that are wrong are left out and named; the rest are used', () => {
    const { pack, problems } = parseLinePack(
      { id: 'mine', lines: { arrive: ['Hi.', [0, 'Old.'], ''], dance: ['x'], leave: 'bye' } },
      'mine',
    );
    expect(pack.lines.arrive).toEqual(['Hi.']);
    expect(problems.join('\n')).toContain('arrive[1]');
    expect(problems.join('\n')).toContain('arrive[2]');
    expect(problems.join('\n')).toContain('"dance" is not a trigger');
    expect(problems.join('\n')).toContain('"leave" must be a list');
  });

  test('packs are mixed, names are filled in, and a line about somebody needs somebody', () => {
    const a = parseLinePack({ lines: { roast: ['{other}, really?'] } }).pack;
    const b = parseLinePack({ lines: { roast: ['{me} blames {other}'] } }).pack;
    const book = new LineBook([a, b]);
    expect(book.pick('roast', 'Ada', null)).toBeNull();
    const said = new Set<string>();
    for (let i = 0; i < 100; i++) said.add(book.pick('roast', 'Ada', 'Bob')!);
    expect(book.pick('leave', 'Ada', 'Bob')).toBeNull();
    expect([...said].sort()).toEqual(['Ada blames Bob', 'Bob, really?']);
  });
});

test('a name is only ever a name: no placeholder or pattern in it is filled in, and no line grows without end', () => {
  expect(fillLine('{me} blames {other}.', '{other}', '$&$1')).toBe('{other} blames $&$1.');
  expect([...fillLine('{other}'.repeat(28), 'Ada', 'x'.repeat(40))].length).toBeLessThanOrEqual(240);
});
