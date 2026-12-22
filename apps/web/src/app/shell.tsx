import { useQueryClient } from '@tanstack/preact-query';
import type { ComponentChildren } from 'preact';
import { useLocation } from 'preact-iso';
import { ApiError, api, explain } from '../api';
import { Button, Swatch, toast } from '../ui';
import icon from './assets/icon.svg';
import wordmark from './assets/wordmark.svg';
import { keys, useMe, useServer } from './queries';

export const REPOSITORY = 'https://github.com/chr314/agents-coworkers';

export function Shell({ children }: { children: ComponentChildren }) {
  const me = useMe().data;
  const server = useServer().data;
  const { route, path } = useLocation();
  const client = useQueryClient();
  const home = me?.home ?? server?.main ?? null;
  const runsHome =
    home !== null &&
    (me?.account.admin || me?.memberships.some((m) => m.office.id === home.id && m.role === 'owner') === true);
  const links: [href: string, label: string][] = [
    ...(me ? [['/new', 'Home'] as [string, string]] : []),
    ...(runsHome ? [[`/${home.slug}/settings`, 'Office settings'] as [string, string]] : []),
    ...(me ? [['/settings', 'You'] as [string, string]] : []),
    ...(me?.account.admin ? [['/admin', 'Server'] as [string, string]] : []),
    ['/docs', 'Docs'],
    ...(me ? [] : [[REPOSITORY, 'GitHub'] as [string, string]]),
  ];

  const signOut = async () => {
    try {
      await api.signOut();
    } catch (e) {
      // Saying "signed out" while the cookie still works would leave this browser open to whoever is next.
      if (!(e instanceof ApiError && e.status === 401)) return toast(`You are still signed in: ${explain(e)}`, 6000);
    }
    client.setQueryData(keys.me, null);
    route('/');
  };

  return (
    <div class="shell">
      <header class="top">
        <nav aria-label="Main">
          <a href={home ? `/${home.slug}` : '/'} class="brand">
            <img src={icon} alt="" width="32" height="32" />
            <img src={wordmark} alt="Agents coworkers" width="248" height="30" />
          </a>
          {links.map(([href, label]) => (
            <a
              key={href}
              href={href}
              aria-current={
                (href === '/docs' ? path.startsWith(href) : path === href || (href === '/new' && path === '/'))
                  ? 'page'
                  : undefined
              }
            >
              {label}
            </a>
          ))}
        </nav>
        {me ? (
          <div class="row">
            <Swatch color={me.account.color} />
            <span>{me.account.name}</span>
            <Button kind="quiet" onClick={signOut}>
              Sign out
            </Button>
          </div>
        ) : null}
      </header>
      <main class="page">{children}</main>
    </div>
  );
}
