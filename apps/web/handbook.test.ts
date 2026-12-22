import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLI_VERSION } from '@agents-coworkers/protocol';
import { DOCS_DIR, makeHandbook, readDocs } from './handbook.ts';

const repo = resolve(DOCS_DIR, '..');

describe('the docs in this repository', () => {
  const book = makeHandbook(readDocs());

  test('every link leads somewhere and every page is in the index', () => {
    expect(book.problems).toEqual([]);
    expect(book.outside.filter((path) => !existsSync(resolve(repo, path)))).toEqual([]);
  });

  test('llms.txt links to every page as Markdown', () => {
    const text = book.files['llms.txt']!;
    expect(text).toStartWith('# ');
    expect(text).toContain('\n> ');
    const linked = [...text.matchAll(/\]\(\/(docs\/[\w-]+\.md)\)/g)].map((m) => m[1]!);
    expect(linked.sort()).toEqual(
      Object.keys(book.articles)
        .map((n) => `docs/${n}.md`)
        .sort(),
    );
    for (const file of linked) expect(book.files[file]).toStartWith('# ');
  });

  test('the image to run is the one of this version', () => {
    const tags = Object.values(readDocs()).flatMap((text) =>
      [...text.matchAll(/ghcr\.io\/chr314\/agents-coworkers:([\w.]+)/g)].map((m) => m[1]!),
    );
    expect(tags).not.toBeEmpty();
    expect([...new Set(tags)]).toEqual([CLI_VERSION.split('.').slice(0, 2).join('.')]);
  });

  test("the README's links lead somewhere too", async () => {
    const readme = await Bun.file(resolve(repo, 'README.md')).text();
    const paths = [...readme.matchAll(/\]\(([^)#:]+)(?:#[^)]*)?\)/g)].map((m) => m[1]!);
    expect(paths).not.toBeEmpty();
    expect(paths.filter((path) => !existsSync(resolve(repo, path)))).toEqual([]);
  });
});

test('links and headings match what GitHub makes of them', () => {
  const book = makeHandbook({
    README: '# Book\n\nAbout.\n\n## Start\n\n- [One](one.md): The first.\n',
    one: '# One\n\n## Rooms, `lines` & looks\n\n## Twice\n\n## Twice\n\n[a](#twice-1) [b](README.md) [c](../LICENSE) [d](one.md#rooms-lines--looks)\n',
  });
  expect(book.problems).toEqual([]);
  expect(book.outside).toEqual(['LICENSE']);
  const { html, parts } = book.articles.one!;
  expect(parts.map((p) => p.id)).toEqual(['rooms-lines--looks', 'twice', 'twice-1']);
  expect(html).toContain('href="#twice-1"');
  expect(html).toContain('href="/docs"');
  expect(html).toContain('href="/docs/one#rooms-lines--looks"');
  expect(html).toContain('/blob/main/LICENSE"');
  expect(book.files['llms.txt']).toBe('# Book\n\n> About.\n\n## Start\n\n- [One](/docs/one.md): The first.\n');
});

test('a broken link, a missing page and an unlisted page are named', () => {
  const { problems } = makeHandbook({
    README: '# Book\n\nAbout.\n\n## Start\n\n- [Gone](gone.md): Not there.\n',
    one: '# One\n\n[x](#nowhere)\n',
  });
  expect(problems).toEqual([
    'README.md links to gone.md, which does not exist',
    'one.md links to one.md#nowhere, which does not exist',
    'README.md does not list one.md',
  ]);
});

test('headings between the tabs comments become tabs, and stay headings in the Markdown', () => {
  const index = '# Book\n\nAbout.\n\n## Start\n\n- [One](one.md): The first.\n';
  const group = '<!-- tabs -->\n\n### Docker\n\nA\n\n### Backup with Podman\n\nB\n\n<!-- /tabs -->\n';
  const book = makeHandbook({ README: index, one: `# One\n\n${group}\n[x](#backup-with-podman)\n` });
  expect(book.problems).toEqual([]);
  const { html } = book.articles.one!;
  expect([...html.matchAll(/type="radio" name="tabs-1" value="(\w+)"/g)].map((m) => m[1]!)).toEqual([
    'Docker',
    'Podman',
  ]);
  expect(html).toContain('<section data-tab="Podman" hidden><h3 id="backup-with-podman">');
  expect(html).not.toContain('<!--');
  expect(book.files['docs/one.md']).toContain('### Backup with Podman');

  const wrong = (text: string) => makeHandbook({ README: index, one: `# One\n\n${text}` }).problems;
  expect(wrong('<!-- tabs -->\n\n### Docker\n')).toEqual(['one.md: a group of tabs is not closed, or not opened']);
  expect(wrong(group.replace('### Docker', '### Other'))).toEqual([
    'one.md: the tab "Other" names none of Docker, Podman',
  ]);
});
