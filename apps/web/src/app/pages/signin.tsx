import { connectPath } from '@agents-coworkers/core/links';
import type { CodeInfo } from '@agents-coworkers/protocol';
import { useForm } from '@tanstack/preact-form';
import { useMutation, useQuery } from '@tanstack/preact-query';
import { useRoute } from 'preact-iso';
import { api, type NewPerson } from '../../api';
import { Button, ColorPicker, Field } from '../../ui';
import { CommandBox, connectLine } from '../components/command';
import { FULL_NAME_HINT, firstError, required, USERNAME_HINT } from '../components/form';
import { randomColor } from '../components/refs';
import { Beside, Stand } from '../components/stand';
import { Failure, isGone, Loading } from '../components/status';
import { useServer } from '../queries';

function useSignIn(code: string) {
  return useMutation({
    mutationFn: (you?: NewPerson) => api.signIn(code, you),
    // A full load: the display and the shell both start from the new cookie.
    onSuccess: ({ to }) => location.assign(to),
  });
}

function Expired() {
  return (
    <Beside pose="facepalm">
      <h1>This link has run out</h1>
      <p>Sign-in links work once, and only for a little while. Ask for a fresh one and open it straight away.</p>
      <p>
        <a href="/">Go home</a>
      </p>
    </Beside>
  );
}

function Go({ code, title, intro, label }: { code: string; title: string; intro: string; label: string }) {
  const signIn = useSignIn(code);
  return (
    <Beside pose="wave">
      <h1>{title}</h1>
      <p>{intro}</p>
      <Failure error={signIn.error} />
      <div>
        <Button kind="primary" disabled={signIn.isPending || signIn.isSuccess} onClick={() => signIn.mutate(undefined)}>
          {label}
        </Button>
      </div>
    </Beside>
  );
}

function Claim({ code, info }: { code: string; info: CodeInfo }) {
  const signIn = useSignIn(code);
  const form = useForm({
    defaultValues: { name: '', fullName: '', color: randomColor() },
    onSubmit: async ({ value }) => {
      await signIn
        .mutateAsync({ name: value.name.trim(), fullName: value.fullName.trim(), color: value.color })
        .catch(() => {});
    },
  });

  if (info.signedInAs) {
    return (
      <Go
        code={code}
        title="Become the admin of this server"
        intro={`You are signed in as ${info.signedInAs.name}. That account becomes the admin: it can make offices and change any of them.`}
        label={`Make ${info.signedInAs.name} the admin`}
      />
    );
  }

  return (
    <Beside
      stand={
        <form.Subscribe selector={(state) => state.values}>
          {(you) => <Stand name={you.fullName || you.name} color={you.color} />}
        </form.Subscribe>
      }
    >
      <h1>Become the admin of this server</h1>
      <p>Nobody runs this server yet. Pick a name and you do: you can make offices and change any of them.</p>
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
        <Failure error={signIn.error} />
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(busy) => (
            <div>
              <Button kind="primary" type="submit" disabled={busy || signIn.isSuccess}>
                Become the admin
              </Button>
            </div>
          )}
        </form.Subscribe>
      </form>
    </Beside>
  );
}

function Setup({ code }: { code: string }) {
  const server = useServer().data;
  if (!server) return <Loading />;
  return (
    <Beside pose="type">
      <h1>This link is for your terminal</h1>
      <p>It connects a computer's coding agents to the office. Run this where they work:</p>
      <CommandBox command={connectLine(server.connectCommand, `${location.origin}${connectPath(code)}`)} />
    </Beside>
  );
}

export default function SignIn() {
  const code = useRoute().params.code ?? '';
  const info = useQuery({ queryKey: ['code', code], queryFn: () => api.code(code), staleTime: Infinity });

  if (info.error) return isGone(info.error) ? <Expired /> : <Failure error={info.error} />;
  if (!info.data) return <Loading />;
  const { kind, office, signedInAs, account } = info.data;

  switch (kind) {
    case 'signin':
      return (
        <Go
          code={code}
          title={account ? `Sign in as ${account.name}` : 'Sign in'}
          intro={[
            signedInAs && signedInAs.id !== account?.id ? `This browser is signed in as ${signedInAs.name} now.` : '',
            `Go on only if you are ${account?.name ?? 'the one who asked for this link'} and your own terminal gave you this link: what you do in this browser is then done as ${account?.name ?? 'them'}.`,
          ]
            .join(' ')
            .trim()}
          label={account ? `Sign in as ${account.name}` : 'Sign in'}
        />
      );
    case 'screen':
      return (
        <Go
          code={code}
          title={office ? `Make this browser the screen for ${office.name}` : 'Make this browser a screen'}
          intro="A screen shows the office and nothing else: no chat, no settings. Use it for the TV on the wall. Owners can remove it any time."
          label={office ? `Show ${office.name} here` : 'Make it a screen'}
        />
      );
    case 'claim':
      return <Claim code={code} info={info.data} />;
    case 'setup':
      return <Setup code={code} />;
  }
}
