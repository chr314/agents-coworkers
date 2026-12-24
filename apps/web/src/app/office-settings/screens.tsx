import type { Link, OfficeManage, ScreenInfo, ScreenLink } from '@agents-coworkers/protocol';
import { useMutation } from '@tanstack/preact-query';
import { useState } from 'preact/hooks';
import { api } from '../../api';
import { Button, Confirm, CopyText, Section, when } from '../../ui';
import { expiresIn } from '../components/command';
import { onError, useInvalidate } from './shared';

export function Screens({ office }: { office: OfficeManage }) {
  const invalidate = useInvalidate(office.slug);
  const [label, setLabel] = useState('');
  const [link, setLink] = useState<Link | null>(null);
  const [removing, setRemoving] = useState<ScreenInfo | null>(null);
  const add = useMutation({
    mutationFn: () => api.newScreen(office.slug, label.trim() || 'Screen'),
    onSuccess: (l) => {
      setLink(l);
      setLabel('');
      void invalidate();
    },
    onError,
  });
  const cancel = useMutation({
    mutationFn: (l: ScreenLink) => api.cancelScreenLink(office.slug, l.id),
    onSuccess: () => {
      // The one shown below may be the one cancelled.
      setLink(null);
      void invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.removeScreen(office.slug, id),
    onSuccess: invalidate,
    onError,
  });

  return (
    <Section id="screens" title="Screens">
      <p class="muted">
        A screen is a browser that shows the office without anyone signed in, like the TV on the wall.
      </p>
      {office.screens.length > 0 ? (
        <div class="table-wrap">
          <table class="grid">
            <thead>
              <tr>
                <th>Name</th>
                <th>Added</th>
                <th>By</th>
                <th>Last seen</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {office.screens.map((s) => (
                <tr key={s.id}>
                  <td>{s.label}</td>
                  <td>{when(s.createdAt)}</td>
                  <td>{s.by ?? 'not known'}</td>
                  <td>{when(s.lastSeenAt)}</td>
                  <td>
                    <Button kind="quiet" onClick={() => setRemoving(s)}>
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {office.screenLinks.length > 0 ? (
        <>
          <h3>Links nobody has opened yet</h3>
          <div class="table-wrap">
            <table class="grid">
              <tbody>
                {office.screenLinks.map((l) => (
                  <tr key={l.id}>
                    <td>{l.label}</td>
                    <td>
                      {when(l.createdAt)}
                      {l.by ? `, by ${l.by}` : ''}
                    </td>
                    <td>works until {when(l.expiresAt)}</td>
                    <td>
                      <Button kind="quiet" disabled={cancel.isPending} onClick={() => cancel.mutate(l)}>
                        Cancel
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      {link ? (
        <div class="stack">
          <CopyText text={link.url} />
          <small class="muted">Open it on the screen; it {expiresIn(link.expiresIn)} and works once.</small>
        </div>
      ) : null}
      <form
        class="row"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <input
          aria-label="Screen name"
          placeholder="Kitchen TV"
          maxLength={40}
          value={label}
          onInput={(e) => setLabel(e.currentTarget.value)}
        />
        <Button type="submit" disabled={add.isPending}>
          Add a screen
        </Button>
      </form>
      <Confirm
        open={removing !== null}
        title={`Remove ${removing?.label ?? ''}?`}
        confirm="Remove"
        onConfirm={() => removing && remove.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      >
        <p>It stops showing the office straight away.</p>
      </Confirm>
    </Section>
  );
}
