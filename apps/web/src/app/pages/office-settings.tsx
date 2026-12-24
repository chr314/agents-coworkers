import { useQuery } from '@tanstack/preact-query';
import { useRoute } from 'preact-iso';
import { ApiError, api } from '../../api';
import { Failure, Loading, NotAllowed, SignedOut } from '../components/status';
import { Danger } from '../office-settings/danger';
import { Settings } from '../office-settings/form';
import { Invite } from '../office-settings/invite';
import { Members } from '../office-settings/members';
import { Screens } from '../office-settings/screens';
import { keys, usePacks, useServer } from '../queries';

const MENU: [id: string, label: string][] = [
  ['look', 'Room'],
  ['chatter', 'Chatter'],
  ['general', 'General'],
  ['features', 'Features'],
  ['gags', 'Gags'],
  ['invite', 'Invite people'],
  ['people', 'People'],
  ['screens', 'Screens'],
];

function Menu({ canDelete }: { canDelete: boolean }) {
  return (
    <nav class="side sticky" aria-label="Settings sections">
      {[...MENU, ...(canDelete ? [['delete', 'Delete the office']] : [])].map(([id, label]) => (
        <a key={id} href={`#${id}`}>
          {label}
        </a>
      ))}
    </nav>
  );
}

export default function OfficeSettingsPage() {
  const slug = useRoute().params.slug ?? '';
  const manage = useQuery({ queryKey: keys.manage(slug), queryFn: () => api.manage(slug) });
  const packs = usePacks();
  const server = useServer();
  const rooms = useQuery({ queryKey: keys.rooms(slug), queryFn: () => api.rooms(slug), enabled: manage.isSuccess });

  if (manage.error instanceof ApiError) {
    if (manage.error.status === 401) return <SignedOut />;
    if (manage.error.status === 403)
      return <NotAllowed what="Only the office's owners and the server's admins can change it." />;
    if (manage.error.status === 404) return <NotAllowed what="There is no office at this address." />;
  }
  if (manage.error) return <Failure error={manage.error} />;
  if (packs.error) return <Failure error={packs.error} />;
  if (!manage.data || !packs.data || rooms.isPending) return <Loading />;
  const office = manage.data;
  const isMain = server.data?.mode === 'single' && server.data.main?.id === office.id;

  return (
    <div class="with-side bleed">
      <Menu canDelete={!isMain} />
      <div class="sections">
        <div class="spread">
          <h1>{office.name}</h1>
          <a href={`/${office.slug}`}>Open the office</a>
        </div>
        <Settings
          key={`${office.id}:${office.slug}`}
          office={office}
          packs={packs.data}
          rooms={rooms.data ?? []}
          isMain={isMain}
        />
        <Invite office={office} />
        <Members office={office} />
        <Screens office={office} />
        {isMain ? null : <Danger office={office} />}
      </div>
    </div>
  );
}
