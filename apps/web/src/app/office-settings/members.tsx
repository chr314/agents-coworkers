import type { Member, OfficeManage } from '@agents-coworkers/protocol';
import { useMutation } from '@tanstack/preact-query';
import { useState } from 'preact/hooks';
import { api } from '../../api';
import { Button, Confirm, Section, when } from '../../ui';
import { onError, useInvalidate } from './shared';

export function Members({ office }: { office: OfficeManage }) {
  const invalidate = useInvalidate(office.slug);
  const [removing, setRemoving] = useState<Member | null>(null);
  const role = useMutation({
    mutationFn: ({ id, to }: { id: number; to: 'owner' | 'member' }) => api.setRole(office.slug, id, to),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.removeMember(office.slug, id),
    onSuccess: invalidate,
    onError,
  });
  return (
    <Section id="people" title={`People (${office.members.length} of ${office.maxMembers})`}>
      <div class="table-wrap">
        <table class="grid">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Joined</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {office.members.map((m) => (
              <tr key={m.id}>
                <td>
                  <span class="row">
                    <span class="swatch" style={{ background: m.color }} />
                    {m.name}
                    {m.fullName ? <span class="muted">{m.fullName}</span> : null}
                    {m.id === office.me?.id ? <span class="muted">(you)</span> : null}
                  </span>
                </td>
                <td>
                  <select
                    aria-label={`Role of ${m.name}`}
                    value={m.role}
                    disabled={role.isPending}
                    onChange={(e) => role.mutate({ id: m.id, to: e.currentTarget.value as 'owner' | 'member' })}
                  >
                    <option value="member">Member</option>
                    <option value="owner">Owner</option>
                  </select>
                </td>
                <td>{when(m.joinedAt)}</td>
                <td>
                  <Button kind="quiet" onClick={() => setRemoving(m)}>
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Confirm
        open={removing !== null}
        title={`Remove ${removing?.name ?? ''}?`}
        confirm="Remove"
        onConfirm={() => removing && remove.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      >
        <p>
          Their agents leave the office. The invite link stops working, so they cannot come back with it: make a new one
          for whoever still needs it.
        </p>
      </Confirm>
    </Section>
  );
}
