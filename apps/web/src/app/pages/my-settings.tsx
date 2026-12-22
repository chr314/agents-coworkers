import type { Link, Me, Membership, TokenInfo } from '@agents-coworkers/protocol';
import { useForm } from '@tanstack/preact-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/preact-query';
import { useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api, explain } from '../../api';
import { Button, ColorPicker, Confirm, Field, Section, toast, when } from '../../ui';
import { CommandBox, connectLine, expiresIn } from '../components/command';
import { FULL_NAME_HINT, firstError, required, USERNAME_HINT } from '../components/form';
import { LookPicker } from '../components/look-picker';
import { Beside, Stand } from '../components/stand';
import { Failure, Loading, SignedOut } from '../components/status';
import { keys, useMe, useServer } from '../queries';

function Profile({ me }: { me: Me }) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: api.updateMe,
    onSuccess: (next) => {
      client.setQueryData(keys.me, next);
      toast('Saved');
    },
  });
  const form = useForm({
    defaultValues: {
      name: me.account.name,
      fullName: me.account.fullName ?? '',
      color: me.account.color,
      look: me.account.look,
    },
    onSubmit: async ({ value, formApi }) => {
      await save
        .mutateAsync({ name: value.name.trim(), fullName: value.fullName.trim(), color: value.color, look: value.look })
        .then(
          () => formApi.reset(value),
          () => {},
        );
    },
  });

  return (
    <Beside
      stand={
        <form.Subscribe selector={(state) => state.values}>
          {(you) => <Stand name={you.fullName || you.name} color={you.color} look={you.look} />}
        </form.Subscribe>
      }
    >
      <h1>You, at work</h1>
      <form
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Field name="name" validators={{ onSubmit: required('You need a username') }}>
          {(field) => (
            <Field label="Username" hint={USERNAME_HINT} error={firstError(field.state.meta.errors)}>
              <input
                value={field.state.value}
                maxLength={40}
                onInput={(e) => field.handleChange(e.currentTarget.value)}
                onBlur={field.handleBlur}
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="fullName">
          {(field) => (
            <Field label="Name (optional)" hint={FULL_NAME_HINT}>
              <input
                value={field.state.value}
                maxLength={40}
                onInput={(e) => field.handleChange(e.currentTarget.value)}
                onBlur={field.handleBlur}
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="color">
          {(field) => (
            <Field label="Shirt">
              <ColorPicker value={field.state.value} onChange={field.handleChange} />
            </Field>
          )}
        </form.Field>
        <form.Field name="look">
          {(field) => <LookPicker value={field.state.value} onChange={field.handleChange} />}
        </form.Field>
        <Failure error={save.error} />
        <form.Subscribe selector={(s) => [s.isSubmitting, s.isDirty] as const}>
          {([busy, dirty]) => (
            <div>
              <Button kind="primary" type="submit" disabled={busy || !dirty}>
                Save
              </Button>
            </div>
          )}
        </form.Subscribe>
      </form>
    </Beside>
  );
}

function Offices({ me }: { me: Me }) {
  const client = useQueryClient();
  const [leaving, setLeaving] = useState<Membership | null>(null);
  const onError = (e: unknown) => toast(explain(e));
  const setMe = (next: Me) => client.setQueryData(keys.me, next);
  const home = useMutation({ mutationFn: (slug: string) => api.updateMe({ home: slug }), onSuccess: setMe, onError });
  const agents = useMutation({
    mutationFn: ({ slug, on }: { slug: string; on: boolean }) => api.setShowAgents(slug, on),
    onSuccess: setMe,
    onError,
  });
  const leave = useMutation({
    mutationFn: api.leave,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.me }),
    onError,
  });

  if (me.memberships.length === 0) {
    return (
      <Section title="Offices">
        <p class="muted">You are not in any office yet. Ask for an invite link, or make one from the home page.</p>
      </Section>
    );
  }

  return (
    <Section title="Offices">
      {me.memberships.length > 1 ? (
        <Field
          label="Home office"
          hint="Your chat, /office open and anything your agent writes go here. Your characters show in every office you switch on below."
        >
          <select
            value={me.home?.slug ?? ''}
            disabled={home.isPending}
            onChange={(e) => home.mutate(e.currentTarget.value)}
          >
            {me.memberships.map((m) => (
              <option key={m.office.id} value={m.office.slug}>
                {m.office.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <div class="table-wrap">
        <table class="grid">
          <thead>
            <tr>
              <th>Office</th>
              <th>Role</th>
              <th>Show my agents</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {me.memberships.map((m) => (
              <tr key={m.office.id}>
                <td>
                  <a href={`/${m.office.slug}`}>{m.office.name}</a>
                </td>
                <td>{m.role === 'owner' ? <a href={`/${m.office.slug}/settings`}>Owner</a> : 'Member'}</td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Show my agents in ${m.office.name}`}
                    checked={m.showAgents}
                    onChange={(e) => agents.mutate({ slug: m.office.slug, on: e.currentTarget.checked })}
                  />
                </td>
                <td>
                  <Button kind="quiet" onClick={() => setLeaving(m)}>
                    Leave
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Confirm
        open={leaving !== null}
        title={`Leave ${leaving?.office.name ?? ''}?`}
        confirm="Leave"
        onConfirm={() => leaving && leave.mutate(leaving.office.slug)}
        onClose={() => setLeaving(null)}
      >
        <p>Your agents stop showing up there. You need a new invite link to come back.</p>
      </Confirm>
    </Section>
  );
}

/** The computers that were connected with a link this one, or one of those, made. */
function connectedThrough(tokens: readonly TokenInfo[], id: number): TokenInfo[] {
  const direct = tokens.filter((t) => t.via === id && t.id !== id);
  return direct.flatMap((t) => [t, ...connectedThrough(tokens, t.id)]);
}

function Computers() {
  const client = useQueryClient();
  const server = useServer().data;
  const tokens = useQuery({ queryKey: keys.tokens, queryFn: api.tokens });
  const [link, setLink] = useState<Link | null>(null);
  const [revoking, setRevoking] = useState<TokenInfo | null>(null);
  const [through, setThrough] = useState(false);
  const others = revoking ? connectedThrough(tokens.data ?? [], revoking.id) : [];
  const newLink = useMutation({ mutationFn: api.setupLink, onSuccess: setLink, onError: (e) => toast(explain(e)) });
  const revoke = useMutation({
    mutationFn: ({ id, through }: { id: number; through: boolean }) => api.deleteToken(id, through),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.tokens }),
    onError: (e) => toast(explain(e)),
  });

  return (
    <Section id="computers" title="Computers">
      <p class="muted">Each computer you connected has its own key. Revoke one and that computer stops reporting.</p>
      {tokens.error ? <Failure error={tokens.error} /> : null}
      {tokens.data ? (
        tokens.data.length === 0 ? (
          <p class="muted">No computer is connected yet.</p>
        ) : (
          <div class="table-wrap">
            <table class="grid">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Connected</th>
                  <th>Last heard from</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tokens.data.map((t) => (
                  <tr key={t.id}>
                    <td>{t.label}</td>
                    <td>{when(t.createdAt)}</td>
                    <td>{t.lastUsedAt ? when(t.lastUsedAt) : 'never'}</td>
                    <td>
                      <Button
                        kind="quiet"
                        disabled={revoke.isPending}
                        onClick={() => {
                          setThrough(false);
                          setRevoking(t);
                        }}
                      >
                        Revoke
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <Loading />
      )}
      <Confirm
        open={revoking !== null}
        title={`Revoke ${revoking?.label ?? ''}?`}
        confirm="Revoke"
        onConfirm={() => revoking && revoke.mutate({ id: revoking.id, through: through && others.length > 0 })}
        onClose={() => setRevoking(null)}
      >
        <p>It stops reporting, and the browsers it signed in are signed out.</p>
        {others.length > 0 ? (
          <>
            <p>These were connected with a link it made. If it was lost or stolen, look for one you do not know:</p>
            <ul>
              {others.map((t) => (
                <li key={t.id}>
                  {t.label}, connected {when(t.createdAt)}
                </li>
              ))}
            </ul>
            <label class="row">
              <input type="checkbox" checked={through} onChange={(e) => setThrough(e.currentTarget.checked)} />
              Revoke these too
            </label>
          </>
        ) : null}
      </Confirm>
      <h3>Connect another computer</h3>
      {link && server ? (
        <CommandBox command={connectLine(server.connectCommand, link.url)}>
          <p>Run it on the other computer. The link {expiresIn(link.expiresIn)} and works once.</p>
        </CommandBox>
      ) : (
        <div>
          <Button disabled={newLink.isPending} onClick={() => newLink.mutate()}>
            Make a connect link
          </Button>
        </div>
      )}
    </Section>
  );
}

function Browsers() {
  const client = useQueryClient();
  const { route } = useLocation();
  const [asking, setAsking] = useState(false);
  const [computers, setComputers] = useState(false);
  const out = useMutation({
    mutationFn: api.signOutEverywhere,
    onSuccess: () => {
      client.setQueryData(keys.me, null);
      route('/');
    },
    onError: (e) => toast(explain(e)),
  });
  return (
    <Section title="Browsers">
      <p class="muted">
        Signs out every browser signed in as you, this one too, and cancels the links you have not used yet.
      </p>
      <div>
        <Button onClick={() => setAsking(true)} disabled={out.isPending}>
          Sign out everywhere
        </Button>
      </div>
      <Confirm
        open={asking}
        title="Sign out everywhere?"
        confirm="Sign out"
        onConfirm={() => out.mutate(computers)}
        onClose={() => setAsking(false)}
      >
        <p>
          A connected computer can sign a browser in as you again. If one was lost or stolen, disconnect them all, then
          connect the ones you still have.
        </p>
        <label class="row">
          <input type="checkbox" checked={computers} onChange={(e) => setComputers(e.currentTarget.checked)} />
          Disconnect my computers too
        </label>
      </Confirm>
    </Section>
  );
}

function DeleteAccount() {
  const client = useQueryClient();
  const { route } = useLocation();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: api.deleteMe,
    onSuccess: () => {
      client.setQueryData(keys.me, null);
      route('/');
    },
    onError: (e) => toast(explain(e)),
  });
  return (
    <Section title="Delete your account">
      <p class="muted">
        You leave every office, and every computer you connected stops reporting. This cannot be undone.
      </p>
      <div>
        <Button kind="danger" onClick={() => setAsking(true)}>
          Delete my account
        </Button>
      </div>
      <Confirm
        open={asking}
        title="Delete your account?"
        confirm="Delete it"
        onConfirm={() => remove.mutate()}
        onClose={() => setAsking(false)}
      >
        <p>If you are the only owner of an office that has other people in it, make one of them an owner first.</p>
      </Confirm>
    </Section>
  );
}

export default function MySettings() {
  const me = useMe();
  if (me.error) return <Failure error={me.error} />;
  if (me.isPending) return <Loading />;
  if (!me.data) return <SignedOut />;
  return (
    <>
      <Profile me={me.data} />
      <div class="sections">
        <Computers />
        <Offices me={me.data} />
        <Browsers />
        <DeleteAccount />
      </div>
    </>
  );
}
