import type { AgentView, Membership } from '@agents-coworkers/protocol';
import { useQuery, useQueryClient } from '@tanstack/preact-query';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../../api';
import { keys, useArt } from '../queries';

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function Now({ agents, me }: { agents: AgentView[]; me: number }) {
  if (agents.length === 0) return <p class="muted">Nobody is in.</p>;
  const waiting = agents.filter((a) => a.state === 'blocked');
  const yours = waiting.filter((a) => a.personId === me).length;
  const busy = agents.filter((a) => a.state !== 'blocked' && a.state !== 'idle').length;
  return (
    <p>
      {count(agents.length, 'agent')} in, {busy} busy
      {waiting.length > yours ? `, ${waiting.length - yours} waiting for somebody` : ''}
      {yours > 0 ? <strong class="yours">{yours === 1 ? 'One is' : `${yours} are`} waiting for you</strong> : null}
    </p>
  );
}

/** One of your offices, live, and what you can do about it. */
export function OfficeWindow({ membership, me, admin }: { membership: Membership; me: number; admin: boolean }) {
  const { slug, name } = membership.office;
  const owns = membership.role === 'owner';
  const client = useQueryClient();
  const office = useQuery({ queryKey: keys.office(slug), queryFn: () => api.office(slug) });
  const art = useArt().data;
  const host = useRef<HTMLDivElement>(null);
  const [agents, setAgents] = useState<AgentView[] | null>(null);
  const settings = office.data && JSON.stringify(office.data.settings);

  useEffect(() => {
    if (!art || !office.data) return;
    let gone = false;
    let close = () => {};
    const changed = () => {
      void client.invalidateQueries({ queryKey: keys.office(slug), exact: true });
    };
    void import('../live/office')
      .then((m) => m.openWindow(host.current!, art, office.data, { agents: setAgents, changed }))
      .then((done) => {
        if (gone) done();
        else close = done;
      })
      // Without WebGL there is no picture; the links still work.
      .catch((e) => console.warn(e));
    return () => {
      gone = true;
      close();
    };
  }, [art, slug, settings]);

  return (
    <li class="window">
      <a class="window-view" href={`/${slug}`}>
        <span class="sr-only">Look into {name}</span>
        <div class="live-office" ref={host} aria-hidden="true" />
      </a>
      <div class="window-sill">
        <div>
          <h2>{name}</h2>
          {agents ? <Now agents={agents} me={me} /> : <p class="muted">{owns ? 'You own it.' : 'You are a member.'}</p>}
        </div>
        <div class="row">
          {owns ? <a href={`/${slug}/settings#invite`}>Invite people</a> : null}
          {owns || admin ? <a href={`/${slug}/settings`}>Settings</a> : null}
          <a class="button primary" href={`/${slug}`}>
            Open
          </a>
        </div>
      </div>
    </li>
  );
}
