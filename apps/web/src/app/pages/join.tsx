import { CLI_PACKAGE, type Joined, type JoinInfo, type LookChoice } from '@agents-coworkers/protocol';
import { useForm } from '@tanstack/preact-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/preact-query';
import { useState } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import { api, type NewPerson } from '../../api';
import { Button, ColorPicker, Field } from '../../ui';
import { CommandBox, connectLine, expiresIn, pluginLine } from '../components/command';
import { FULL_NAME_HINT, firstError, required, USERNAME_HINT } from '../components/form';
import { LookPicker } from '../components/look-picker';
import { randomColor } from '../components/refs';
import { Beside, Stand } from '../components/stand';
import { Failure, isGone, Loading } from '../components/status';
import { keys, useMe, useServer } from '../queries';

function Done({ joined }: { joined: Joined }) {
  const server = useServer().data;
  const you = useMe().data?.account;
  if (!server) return <Loading />;
  const { office, setup } = joined;
  return (
    <Beside stand={<Stand look={you?.look} color={you?.color} pose="cheer" />}>
      <h1>You are in {office.name}</h1>
      <p>Now connect the computer where your coding agents work. Run this there:</p>
      <CommandBox command={connectLine(server.connectCommand, setup.url)}>
        <p>
          The link {expiresIn(setup.expiresIn)} and works once. It sets up Claude Code, Codex and OpenCode to report
          what state each session is in; never your code, prompts or project names.
        </p>
      </CommandBox>
      {server.pluginSource ? (
        <details>
          <summary>Install the Claude Code plugin by hand</summary>
          <CommandBox command={pluginLine(server.pluginSource)}>
            <p>Then run the connect command above, so the plugin knows where to report.</p>
          </CommandBox>
        </details>
      ) : null}
      <h2>Then watch</h2>
      <p>
        New sessions get a desk. <a href={`/${office.slug}`}>Open the office</a>: this browser is signed in as you, so
        you can chat from there. On another computer, <code>npx {CLI_PACKAGE} open</code> signs that browser in.
      </p>
      <p class="muted">
        <a href="/docs/using">Life in the office</a> says what the characters are up to and how to ask for help.
      </p>
    </Beside>
  );
}

function Ask({
  slug,
  code,
  info,
  onJoined,
}: {
  slug: string;
  code: string;
  info: JoinInfo;
  onJoined: (j: Joined) => void;
}) {
  const client = useQueryClient();
  const join = useMutation({
    mutationFn: (you?: NewPerson) => api.join(slug, code, you),
    onSuccess: async (joined) => {
      // Waited for: the next page shows them as they now look.
      await client.invalidateQueries({ queryKey: keys.me });
      onJoined(joined);
    },
  });
  const form = useForm({
    defaultValues: { name: '', fullName: '', color: randomColor(), look: null as LookChoice | null },
    onSubmit: async ({ value }) => {
      await join
        .mutateAsync({ name: value.name.trim(), fullName: value.fullName.trim(), color: value.color, look: value.look })
        .catch(() => {});
    },
  });

  if (info.signedInAs) {
    return (
      <Beside pose="wave">
        <h1>Join {info.office.name}</h1>
        <p>You join as {info.signedInAs.name}, with the name and look you already have.</p>
        <Failure error={join.error} />
        <div>
          <Button kind="primary" disabled={join.isPending} onClick={() => join.mutate(undefined)}>
            Join {info.office.name}
          </Button>
        </div>
      </Beside>
    );
  }

  return (
    <Beside
      stand={
        <form.Subscribe selector={(state) => state.values}>
          {(you) => <Stand name={you.fullName || you.name} color={you.color} look={you.look} />}
        </form.Subscribe>
      }
    >
      <h1>Join {info.office.name}</h1>
      <p>Pick how you show up. Your agents sit at desks in your shirt colour.</p>
      <form
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Field name="name" validators={{ onSubmit: required('Pick a username') }}>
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
            <Field label="Your shirt">
              <ColorPicker value={field.state.value} onChange={field.handleChange} />
            </Field>
          )}
        </form.Field>
        <form.Field name="look">
          {(field) => <LookPicker value={field.state.value} onChange={field.handleChange} />}
        </form.Field>
        <Failure error={join.error} />
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(busy) => (
            <div>
              <Button kind="primary" type="submit" disabled={busy}>
                Join
              </Button>
            </div>
          )}
        </form.Subscribe>
      </form>
    </Beside>
  );
}

export default function Join() {
  const { slug = '', code = '' } = useRoute().params;
  const info = useQuery({
    queryKey: ['join', slug, code],
    queryFn: () => api.joinInfo(slug, code),
    staleTime: Infinity,
  });
  const [joined, setJoined] = useState<Joined | null>(null);

  if (joined) return <Done joined={joined} />;
  if (info.error) {
    return isGone(info.error) ? (
      <Beside pose="facepalm">
        <h1>This invite does not work</h1>
        <p>
          It was replaced by a newer one, or invites to this office are switched off. Ask whoever sent it for a new
          link.
        </p>
      </Beside>
    ) : (
      <Failure error={info.error} />
    );
  }
  if (!info.data) return <Loading />;
  if (info.data.member) {
    return (
      <Beside pose="wave">
        <h1>You are already in {info.data.office.name}</h1>
        <p>
          <a href={`/${info.data.office.slug}`}>Open the office</a>, or connect another computer from your{' '}
          <a href="/settings">settings</a>.
        </p>
      </Beside>
    );
  }
  return <Ask slug={slug} code={code} info={info.data} onJoined={setJoined} />;
}
