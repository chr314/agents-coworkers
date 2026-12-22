import type { AdminAccount, AdminOffice } from '@agents-coworkers/protocol';
import { useMutation, useQuery, useQueryClient } from '@tanstack/preact-query';
import { useMemo, useState } from 'preact/hooks';
import { api, explain } from '../../api';
import { Button, Confirm, Section, toast, when } from '../../ui';
import { columnsOf, DataTable } from '../components/data-table';
import { Failure, Loading, NotAllowed, SignedOut } from '../components/status';
import { keys, useMe } from '../queries';

const adminKey = ['admin'] as const;
const officesKey = [...adminKey, 'offices'] as const;
const accountsKey = [...adminKey, 'accounts'] as const;

const officeColumns = columnsOf<AdminOffice>();
const accountColumns = columnsOf<AdminAccount>();

function Overview() {
  const overview = useQuery({ queryKey: adminKey, queryFn: api.admin });
  if (overview.error) return <Failure error={overview.error} />;
  if (!overview.data) return <Loading />;
  const o = overview.data;
  const numbers: [string, string | number][] = [
    ['Offices', o.offices],
    ['Accounts', o.accounts],
    ['Live sessions', o.sessions],
    ['Mode', o.mode === 'open' ? 'Open' : 'One office'],
    ['Version', o.version],
  ];
  return (
    <div class="numbers">
      {numbers.map(([label, value]) => (
        <div key={label} class="number">
          <strong>{value}</strong>
          <span class="muted">{label}</span>
        </div>
      ))}
    </div>
  );
}

function Offices() {
  const client = useQueryClient();
  const offices = useQuery({ queryKey: officesKey, queryFn: api.adminOffices });
  const [removing, setRemoving] = useState<AdminOffice | null>(null);
  const remove = useMutation({
    mutationFn: api.adminDeleteOffice,
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: adminKey }), client.invalidateQueries({ queryKey: keys.me })]),
    onError: (e) => toast(explain(e)),
  });

  const columns = useMemo(
    () =>
      officeColumns.columns([
        officeColumns.accessor('name', { header: 'Name', sortFn: 'alphanumeric' }),
        officeColumns.accessor('slug', {
          header: 'Address',
          sortFn: 'alphanumeric',
          cell: (c) => <a href={`/${c.getValue()}`}>/{c.getValue()}</a>,
        }),
        officeColumns.accessor('members', { header: 'People', sortFn: 'basic' }),
        officeColumns.accessor('createdAt', { header: 'Made', sortFn: 'basic', cell: (c) => when(c.getValue()) }),
        officeColumns.accessor('lastActiveAt', {
          header: 'Last busy',
          sortFn: 'basic',
          cell: (c) => when(c.getValue()),
        }),
        officeColumns.display({
          id: 'actions',
          header: '',
          cell: (c) => (
            <span class="row">
              <a href={`/${c.row.original.slug}/settings`}>Settings</a>
              <Button kind="quiet" onClick={() => setRemoving(c.row.original)}>
                Delete
              </Button>
            </span>
          ),
        }),
      ]),
    [],
  );

  return (
    <Section title="Offices">
      {offices.error ? <Failure error={offices.error} /> : null}
      {offices.data ? <DataTable columns={columns} data={offices.data} empty="No offices yet." /> : <Loading />}
      <Confirm
        open={removing !== null}
        title={`Delete ${removing?.name ?? ''}?`}
        confirm="Delete it"
        onConfirm={() => removing && remove.mutate(removing.slug)}
        onClose={() => setRemoving(null)}
      >
        <p>The office, its rooms and its saved moments go for good. Its people keep their accounts.</p>
      </Confirm>
    </Section>
  );
}

function Accounts({ myId }: { myId: number }) {
  const client = useQueryClient();
  const accounts = useQuery({ queryKey: accountsKey, queryFn: api.adminAccounts });
  const [removing, setRemoving] = useState<AdminAccount | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: adminKey });
  const setAdmin = useMutation({
    mutationFn: ({ id, admin }: { id: number; admin: boolean }) => api.setAdmin(id, admin),
    onSuccess: () => Promise.all([refresh(), client.invalidateQueries({ queryKey: keys.me })]),
    onError: (e) => toast(explain(e)),
  });
  const remove = useMutation({ mutationFn: api.deleteAccount, onSuccess: refresh, onError: (e) => toast(explain(e)) });

  const columns = useMemo(
    () =>
      accountColumns.columns([
        accountColumns.accessor('name', {
          header: 'Name',
          sortFn: 'alphanumeric',
          cell: (c) => (
            <span class="row">
              <span class="swatch" style={{ background: c.row.original.color }} />
              {c.getValue()}
              {c.row.original.id === myId ? <span class="muted">(you)</span> : null}
            </span>
          ),
        }),
        accountColumns.accessor('admin', {
          header: 'Admin',
          sortFn: 'basic',
          cell: (c) => (
            <input
              type="checkbox"
              aria-label={`${c.row.original.name} is an admin`}
              checked={c.getValue()}
              onChange={(e) => setAdmin.mutate({ id: c.row.original.id, admin: e.currentTarget.checked })}
            />
          ),
        }),
        accountColumns.accessor('offices', { header: 'Offices', sortFn: 'basic' }),
        accountColumns.accessor('createdAt', { header: 'Joined', sortFn: 'basic', cell: (c) => when(c.getValue()) }),
        accountColumns.display({
          id: 'actions',
          header: '',
          cell: (c) =>
            c.row.original.id === myId ? null : (
              <Button kind="quiet" onClick={() => setRemoving(c.row.original)}>
                Delete
              </Button>
            ),
        }),
      ]),
    [myId, setAdmin.mutate],
  );

  return (
    <Section title="Accounts">
      {accounts.error ? <Failure error={accounts.error} /> : null}
      {accounts.data ? <DataTable columns={columns} data={accounts.data} empty="Nobody yet." /> : <Loading />}
      <Confirm
        open={removing !== null}
        title={`Delete ${removing?.name ?? ''}?`}
        confirm="Delete"
        onConfirm={() => removing && remove.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      >
        <p>They leave every office and their computers stop reporting. Offices stay.</p>
      </Confirm>
    </Section>
  );
}

export default function Admin() {
  const me = useMe();
  if (me.error) return <Failure error={me.error} />;
  if (me.isPending) return <Loading />;
  if (!me.data) return <SignedOut />;
  if (!me.data.account.admin) return <NotAllowed what="This page is for the server's admins." />;
  return (
    <div class="sections">
      <h1>The whole building</h1>
      <Overview />
      <Offices />
      <Accounts myId={me.data.account.id} />
    </div>
  );
}
