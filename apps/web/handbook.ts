import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Marked, Renderer, type Tokens } from 'marked';
import type { Plugin } from 'vite';

// docs/*.md is the only copy of the documentation. This turns it into the pages under /docs, the
// raw Markdown next to them and llms.txt, all at build time. docs/README.md is the index: its
// headings and lists are the menu, the summaries and the order.

export const DOCS_DIR = resolve(import.meta.dirname, '../../docs');
const REPOSITORY = 'https://github.com/chr314/agents-coworkers/blob/main/';
const INDEX = 'README';

export interface DocLink {
  name: string;
  title: string;
  summary: string;
}

export interface DocGroup {
  title: string;
  pages: DocLink[];
}

export interface Article {
  html: string;
  /** Its second-level headings. */
  parts: { id: string; text: string }[];
}

export interface Handbook {
  groups: DocGroup[];
  articles: Record<string, Article>;
  /** The files under /docs, and llms.txt. */
  files: Record<string, string>;
  /** Links that lead nowhere and pages the index forgot. */
  problems: string[];
  /** Links out of docs/ to the rest of the repository, as paths from its root. */
  outside: string[];
}

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** The same ids GitHub gives headings, so that one link works in both places. */
function slugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const slug = text
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
      .replaceAll(' ', '-');
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    return n === 0 ? slug : `${slug}-${n}`;
  };
}

function readIndex(markdown: string): DocGroup[] {
  const groups: DocGroup[] = [];
  for (const line of markdown.split('\n')) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) groups.push({ title: heading[1]!, pages: [] });
    const page = /^- \[(.+?)\]\(([\w-]+)\.md\): (.+)$/.exec(line);
    if (page) groups.at(-1)?.pages.push({ title: page[1]!, name: page[2]!, summary: page[3]! });
  }
  return groups;
}

const TABS = /<!-- tabs -->([\s\S]*?)<!-- \/tabs -->/g;
/** What a tab is called, and what picking it picks in the page's other groups. */
const CHOICES = ['Docker', 'Podman'];

/**
 * The third-level headings between `<!-- tabs -->` and `<!-- /tabs -->` become tabs. GitHub and the
 * raw Markdown do not show the comments, so there they stay headings.
 */
function withTabs(html: string, wrong: (what: string) => void): string {
  let group = 0;
  const done = html.replace(TABS, (_, inside: string) => {
    group += 1;
    const panels = inside.trim().split(/(?=<h3 )/);
    if (panels.length < 2 || !panels[0]!.startsWith('<h3 '))
      wrong('a group of tabs needs two or more ### headings, and nothing first');
    const labels = panels.map((panel) => {
      const title = plain(/<h3 [^>]*>(.*?)<\/h3>/.exec(panel)?.[1] ?? '');
      const label = CHOICES.find((c) => title.includes(c));
      if (!label) wrong(`the tab "${title}" names none of ${CHOICES.join(', ')}`);
      return label ?? title;
    });
    const picks = labels.map(
      (label, i) =>
        `<label><input type="radio" name="tabs-${group}" value="${label}"${i === 0 ? ' checked' : ''}>${label}</label>`,
    );
    const sections = panels.map(
      (panel, i) => `<section data-tab="${labels[i]}"${i === 0 ? '' : ' hidden'}>${panel}</section>`,
    );
    return `<div class="tabs"><fieldset><legend class="sr-only">Show it for</legend>${picks.join('')}</fieldset>${sections.join('')}</div>`;
  });
  if (/<!-- \/?tabs -->/.test(done)) wrong('a group of tabs is not closed, or not opened');
  return done;
}

/** `sources`: each file's name without .md, and its text. */
export function makeHandbook(sources: Record<string, string>): Handbook {
  const index = sources[INDEX] ?? '';
  const groups = readIndex(index);
  const listed = groups.flatMap((g) => g.pages.map((p) => p.name));
  const problems: string[] = [];
  const outside: string[] = [];
  const articles: Record<string, Article> = {};
  const ids: Record<string, Set<string>> = {};
  const links: { from: string; to: string; id: string }[] = [];

  for (const [name, text] of Object.entries(sources)) {
    const slug = slugger();
    const found = new Set<string>();
    const parts: Article['parts'] = [];

    const address = (href: string): string => {
      if (/^[a-z]+:/.test(href)) return href;
      const [path = '', id = ''] = href.split('#');
      const page = path === '' ? name : /^([\w-]+)\.md$/.exec(path)?.[1];
      if (page) {
        links.push({ from: name, to: page, id });
        const hash = id ? `#${id}` : '';
        if (path === '') return hash;
        return page === INDEX ? `/docs${hash}` : `/docs/${page}${hash}`;
      }
      const target = join('docs', path);
      outside.push(target);
      return `${REPOSITORY}${target}${id ? `#${id}` : ''}`;
    };

    class Page extends Renderer {
      override heading({ tokens, depth }: Tokens.Heading): string {
        const html = this.parser.parseInline(tokens);
        const id = slug(plain(html));
        found.add(id);
        if (depth === 2) parts.push({ id, text: plain(html) });
        return `<h${depth} id="${id}">${html}</h${depth}>\n`;
      }
      override link(token: Tokens.Link): string {
        return super.link({ ...token, href: address(token.href) });
      }
      override table(token: Tokens.Table): string {
        return `<div class="table-wrap">${super.table(token)}</div>\n`;
      }
      override code(token: Tokens.Code): string {
        const copy = ['sh', 'yaml', 'ini'].includes(token.lang ?? '')
          ? '<button type="button" data-copy>Copy</button>'
          : '';
        return `<div class="code">${super.code(token)}${copy}</div>\n`;
      }
      override image(token: Tokens.Image): string {
        problems.push(`${name}.md: the picture ${token.href} would not show in the app`);
        return '';
      }
    }

    const html = withTabs(new Marked().parse(text, { renderer: new Page(), async: false }), (what) =>
      problems.push(`${name}.md: ${what}`),
    );
    ids[name] = found;
    if (name !== INDEX) articles[name] = { html, parts };
  }

  for (const { from, to, id } of links) {
    if (!sources[to]) problems.push(`${from}.md links to ${to}.md, which does not exist`);
    else if (id && !ids[to]!.has(id)) problems.push(`${from}.md links to ${to}.md#${id}, which does not exist`);
  }
  for (const name of Object.keys(articles))
    if (!listed.includes(name)) problems.push(`${INDEX}.md does not list ${name}.md`);

  const files: Record<string, string> = { 'llms.txt': llmsText(index) };
  for (const [name, text] of Object.entries(sources))
    files[`docs/${name}.md`] = text.replaceAll('](../', `](${REPOSITORY}`);
  return { groups, articles, files, problems, outside };
}

/** The index in the form of llmstxt.org: a title, a summary in a quote, then the lists of links. */
function llmsText(index: string): string {
  const [title = '', summary = '', ...rest] = index.trim().split('\n\n');
  return `${[title, summary.replace(/^/gm, '> '), ...rest].join('\n\n').replace(/\]\(([\w-]+\.md)\)/g, '](/docs/$1)')}\n`;
}

export function readDocs(dir = DOCS_DIR): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => [f.slice(0, -3), readFileSync(join(dir, f), 'utf8')]),
  );
}

const MENU = 'virtual:handbook';

/** `virtual:handbook` is the menu; each article is a module of its own, loaded when it is opened. */
export function handbook(): Plugin {
  let book: Handbook;
  const read = () => {
    book = makeHandbook(readDocs());
  };
  return {
    name: 'handbook',
    buildStart() {
      read();
      if (book.problems.length > 0) this.error(`docs/:\n${book.problems.join('\n')}`);
    },
    resolveId: (id) => (id === MENU || id.startsWith(`${MENU}/`) ? `\0${id}` : null),
    load(id) {
      if (id === `\0${MENU}`) {
        const loaders = Object.keys(book.articles).map((n) => `${JSON.stringify(n)}: () => import('${MENU}/${n}')`);
        return `export const groups = ${JSON.stringify(book.groups)};\nexport const articles = {${loaders.join(', ')}};`;
      }
      if (id.startsWith(`\0${MENU}/`))
        return `export default ${JSON.stringify(book.articles[id.slice(MENU.length + 2)])};`;
      return null;
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(book.files)) this.emitFile({ type: 'asset', fileName, source });
    },
    configureServer(server) {
      server.watcher.add(DOCS_DIR);
      server.watcher.on('all', (_, path) => {
        if (!path.startsWith(DOCS_DIR)) return;
        read();
        server.moduleGraph.invalidateAll();
        server.ws.send({ type: 'full-reload' });
      });
      server.middlewares.use((req, res, next) => {
        const text = book.files[(req.url ?? '').slice(1).split('?')[0]!];
        if (text === undefined) return next();
        res.setHeader('content-type', 'text/plain; charset=utf-8');
        res.end(text);
      });
    },
  };
}
