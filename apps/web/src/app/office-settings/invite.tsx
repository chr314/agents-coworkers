import type { Link, OfficeManage } from '@agents-coworkers/protocol';
import { useMutation } from '@tanstack/preact-query';
import { useState } from 'preact/hooks';
import { api } from '../../api';
import { Button, CopyText, Section } from '../../ui';
import { expiresIn } from '../components/command';
import { onError, useInvalidate } from './shared';

export function Invite({ office }: { office: OfficeManage }) {
  const invalidate = useInvalidate(office.slug);
  const [link, setLink] = useState<Link | null>(null);
  const make = useMutation({
    mutationFn: () => api.newInvite(office.slug),
    onSuccess: async (l) => {
      // First the office as it is now: the link is shown only while an invite is out.
      await invalidate();
      setLink(l);
    },
    onError,
  });
  const stop = useMutation({
    mutationFn: () => api.stopInvites(office.slug),
    onSuccess: () => {
      setLink(null);
      void invalidate();
    },
    onError,
  });
  return (
    <Section id="invite" title="Invite people">
      <p class="muted">
        Anyone with the invite link can join, up to {office.maxMembers} people. Only one link works at a time: a new one
        replaces the old.
      </p>
      {link && office.invite ? (
        <>
          <CopyText text={link.url} />
          <small class="muted">This link {expiresIn(link.expiresIn)}. It is not shown again.</small>
        </>
      ) : (
        <p>{office.invite ? 'An invite link is out.' : 'Invites are off.'}</p>
      )}
      <div class="row">
        <Button disabled={make.isPending} onClick={() => make.mutate()}>
          {office.invite ? 'New invite link' : 'Make an invite link'}
        </Button>
        {office.invite ? (
          <Button kind="quiet" disabled={stop.isPending} onClick={() => stop.mutate()}>
            Switch invites off
          </Button>
        ) : null}
      </div>
    </Section>
  );
}
