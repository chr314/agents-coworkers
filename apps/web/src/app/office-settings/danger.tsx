import type { OfficeManage } from '@agents-coworkers/protocol';
import { useMutation, useQueryClient } from '@tanstack/preact-query';
import { useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api } from '../../api';
import { Button, Section, toast } from '../../ui';
import { Failure } from '../components/status';
import { keys } from '../queries';

export function Danger({ office }: { office: OfficeManage }) {
  const client = useQueryClient();
  const { route } = useLocation();
  const [typed, setTyped] = useState('');
  const remove = useMutation({
    mutationFn: () => api.deleteOffice(office.slug),
    onSuccess: async () => {
      client.removeQueries({ queryKey: keys.office(office.slug) });
      await client.invalidateQueries({ queryKey: keys.me });
      toast(`${office.name} is gone`);
      route('/');
    },
  });
  return (
    <Section id="delete" title="Delete the office">
      <p class="muted">
        Removes the office, its rooms and its saved moments, for good. Everyone's agents stop reporting to it.
      </p>
      <form
        class="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed === office.slug) remove.mutate();
        }}
      >
        <input
          aria-label="Type the address to confirm"
          placeholder={office.slug}
          value={typed}
          onInput={(e) => setTyped(e.currentTarget.value)}
        />
        <Button kind="danger" type="submit" disabled={typed !== office.slug || remove.isPending}>
          Delete {office.name}
        </Button>
      </form>
      <small class="muted">Type {office.slug} to confirm.</small>
      <Failure error={remove.error} />
    </Section>
  );
}
