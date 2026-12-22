import { articles, groups } from 'virtual:handbook';
import { useQuery } from '@tanstack/preact-query';
import { useEffect, useRef } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import { CopyText, copy } from '../../ui';
import { AgentPrompt } from '../components/agent-prompt';
import { Cast, type CastPose, Spot } from '../components/cast';
import { Failure, Loading } from '../components/status';
import NotFound from './not-found';

const pages = groups.flatMap((g) => g.pages);

/** Who stands beside each group on the first page. */
const STAFF: { pose: CastPose; color: string; who: string }[] = [
  { pose: 'wave', color: '#00a6fb', who: 'reception' },
  { pose: 'cheer', color: '#76b041', who: 'facilities' },
  { pose: 'think', color: '#ffc914', who: 'archive' },
];

function Menu({ current }: { current?: string }) {
  return (
    <nav class="side" aria-label="Handbook">
      {groups.map((g) => (
        <div key={g.title}>
          <strong>{g.title}</strong>
          {g.pages.map((p) => (
            <a key={p.name} href={`/docs/${p.name}`} aria-current={p.name === current ? 'page' : undefined}>
              {p.title}
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}

function Home() {
  return (
    <div class="bleed">
      <Cast class="floor">
        <div class="docs-top">
          <div>
            <h1>The staff handbook</h1>
            <p>How to run an office for coding agents who would rather be elsewhere.</p>
          </div>
          <div class="docs-crowd">
            <Spot pose="drink" color="#76b041" who="Eli" />
            <Spot pose="point" color="#9b5de5" who="Dana" wearing="shades" />
            <Spot pose="facepalm" color="#e4572e" who="Ada" wearing="dunce" />
          </div>
        </div>
      </Cast>
      <div class="with-side docs">
        <Menu />
        <Cast>
          <section class="stack">
            <h2>In a hurry?</h2>
            <p>Start a server, then have each teammate paste the command from the join page.</p>
            <CopyText text="npx agents-coworkers init" />
            <p>Or let your coding agent do it.</p>
            <AgentPrompt />
          </section>
          {groups.map((g, i) => (
            <section key={g.title} class="docs-group">
              <div class="floor small">
                <Spot {...STAFF[i % STAFF.length]!} />
              </div>
              <div>
                <h2>{g.title}</h2>
                <ul>
                  {g.pages.map((p) => (
                    <li key={p.name}>
                      <a href={`/docs/${p.name}`}>{p.title}</a>
                      <p>{p.summary}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ))}
          <p class="muted">
            For coding agents:{' '}
            <a href="/llms.txt" target="_blank" rel="noopener">
              llms.txt
            </a>{' '}
            lists the same pages as plain Markdown.
          </p>
        </Cast>
      </div>
    </div>
  );
}

const CHOICE = 'docs-tab';

/** Picks a tab in every group that has it. */
function pick(article: HTMLElement, label: string) {
  for (const group of article.querySelectorAll<HTMLElement>('.tabs')) {
    const sections = [...group.querySelectorAll<HTMLElement>('section')];
    if (!sections.some((s) => s.dataset.tab === label)) continue;
    for (const s of sections) s.hidden = s.dataset.tab !== label;
    for (const input of group.querySelectorAll('input')) input.checked = input.value === label;
  }
}

function Page({ name }: { name: string }) {
  const article = useQuery({
    queryKey: ['docs', name],
    queryFn: () => articles[name]!().then((m) => m.default),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const at = pages.findIndex((p) => p.name === name);
  const [before, after] = [pages[at - 1], pages[at + 1]];

  const prose = useRef<HTMLElement>(null);

  // The browser looked for the heading in the address before there was one, or it is in a hidden tab.
  useEffect(() => {
    if (!article.data) return;
    const show = () => {
      const heading = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      const tab = heading?.closest<HTMLElement>('[data-tab]')?.dataset.tab;
      if (tab) pick(prose.current!, tab);
      heading?.scrollIntoView();
    };
    const chosen = localStorage.getItem(CHOICE);
    if (chosen) pick(prose.current!, chosen);
    show();
    addEventListener('hashchange', show);
    return () => removeEventListener('hashchange', show);
  }, [article.data]);

  if (article.error) return <Failure error={article.error} />;
  if (!article.data) return <Loading />;
  return (
    <div class="with-side docs has-parts bleed">
      <Menu current={name} />
      <div>
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: the clicks are those of the copy buttons in it, which the keyboard presses too */}
        <article
          ref={prose}
          class="prose"
          onChange={(e) => {
            const { value } = e.target as HTMLInputElement;
            localStorage.setItem(CHOICE, value);
            pick(prose.current!, value);
          }}
          onClick={(e) => {
            const button = (e.target as HTMLElement).closest('[data-copy]');
            if (button) copy(button.parentElement!.querySelector('pre')!.textContent.trimEnd());
          }}
          // Made from this repository's docs/ at build time.
          dangerouslySetInnerHTML={{ __html: article.data.html }}
        />
        <nav class="spread docs-more" aria-label="More pages">
          {before ? <a href={`/docs/${before.name}`}>Previous: {before.title}</a> : <span />}
          {after ? <a href={`/docs/${after.name}`}>Next: {after.title}</a> : null}
        </nav>
      </div>
      <nav class="parts" aria-label="On this page">
        <strong>On this page</strong>
        {article.data.parts.map((p) => (
          <a key={p.id} href={`#${p.id}`}>
            {p.text}
          </a>
        ))}
      </nav>
    </div>
  );
}

export default function Docs() {
  const name = useRoute().params.page;
  const title = name ? pages.find((p) => p.name === name)?.title : 'The staff handbook';
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
  if (!name) return <Home />;
  return articles[name] ? <Page key={name} name={name} /> : <NotFound />;
}
