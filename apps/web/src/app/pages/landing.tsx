import { DEFAULT_SETTINGS, isSlug, type Me, type OfficeRef, slugify } from '@agents-coworkers/protocol';
import { useForm, useStore } from '@tanstack/preact-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/preact-query';
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api } from '../../api';
import { Button, ColorPicker, CopyText, Field } from '../../ui';
import { AgentPrompt } from '../components/agent-prompt';
import { Cast, type CastPose, Spot } from '../components/cast';
import { FULL_NAME_HINT, firstError, required } from '../components/form';
import { LiveOffice } from '../components/live-office';
import { OfficeWindow } from '../components/office-window';
import { randomColor } from '../components/refs';
import { Beside, Stand } from '../components/stand';
import { Failure, Loading } from '../components/status';
import { Features, Integrations } from '../components/tour';
import { keys, useMe, useServer } from '../queries';
import { REPOSITORY } from '../shell';

/** The office on the front page is no real one: what a new office starts with, and nobody's address. */
const EXAMPLE = { slug: '', settings: DEFAULT_SETTINGS };

interface Visitor {
  name: string;
  color: string;
}

function NewOffice({ signedIn, onVisitor }: { signedIn: boolean; onVisitor?: (you: Visitor) => void }) {
  const { route } = useLocation();
  const client = useQueryClient();
  const create = useMutation({
    mutationFn: api.createOffice,
    onSuccess: async (office) => {
      await client.invalidateQueries({ queryKey: keys.me });
      route(`/${office.slug}/settings`);
    },
  });
  const form = useForm({
    defaultValues: { name: '', slug: '', you: '', fullName: '', color: randomColor() },
    onSubmit: async ({ value }) => {
      const slug = value.slug.trim();
      await create
        .mutateAsync({
          name: value.name.trim(),
          ...(slug ? { slug } : {}),
          ...(signedIn ? {} : { you: { name: value.you.trim(), fullName: value.fullName.trim(), color: value.color } }),
        })
        .catch(() => {});
    },
  });

  // The one in the picture has the name and shirt being typed here.
  const you = useStore(form.store, (s) => s.values);
  const shown = (you.fullName || you.you).trim();
  useEffect(() => onVisitor?.({ name: shown, color: you.color }), [shown, you.color]);

  return (
    <form
      class="stack new-office"
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h2>Make an office</h2>
      <form.Field name="name" validators={{ onSubmit: required('Give it a name') }}>
        {(field) => (
          <Field
            label="Office name"
            error={firstError(field.state.meta.errors)}
            hint={`${location.host}/${you.slug || slugify(you.name) || 'backend-basement'}`}
          >
            <input
              value={field.state.value}
              maxLength={60}
              placeholder="The Backend Basement"
              onInput={(e) => field.handleChange(e.currentTarget.value)}
              onBlur={field.handleBlur}
            />
          </Field>
        )}
      </form.Field>
      {signedIn ? null : (
        <>
          <form.Field name="you" validators={{ onSubmit: required('Pick a username') }}>
            {(field) => (
              <Field label="Your username" error={firstError(field.state.meta.errors)}>
                <input
                  value={field.state.value}
                  maxLength={40}
                  placeholder="ada"
                  autocomplete="username"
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
        </>
      )}
      <details>
        <summary>{signedIn ? 'Change the address' : 'Change the address or add your name'}</summary>
        <div class="stack">
          <form.Field
            name="slug"
            validators={{
              onChange: ({ value }) =>
                value === '' || isSlug(value)
                  ? undefined
                  : 'Lowercase letters, digits and dashes, 2 to 32, and not a word the site uses',
            }}
          >
            {(field) => (
              <Field label="Address" error={firstError(field.state.meta.errors)}>
                <input
                  value={field.state.value}
                  maxLength={32}
                  placeholder={slugify(you.name) || 'backend-basement'}
                  onInput={(e) => field.handleChange(e.currentTarget.value.toLowerCase())}
                  onBlur={field.handleBlur}
                />
              </Field>
            )}
          </form.Field>
          {signedIn ? null : (
            <form.Field name="fullName">
              {(field) => (
                <Field label="Your name" hint={FULL_NAME_HINT}>
                  <input
                    value={field.state.value}
                    maxLength={40}
                    onInput={(e) => field.handleChange(e.currentTarget.value)}
                    onBlur={field.handleBlur}
                  />
                </Field>
              )}
            </form.Field>
          )}
        </div>
      </details>
      <Failure error={create.error} />
      <form.Subscribe selector={(s) => s.isSubmitting}>
        {(busy) => (
          <Button kind="primary" type="submit" disabled={busy}>
            {busy ? 'Making it…' : 'Make the office'}
          </Button>
        )}
      </form.Subscribe>
    </form>
  );
}

const MOODS: {
  pose: CastPose;
  color: string;
  who: string;
  wearing?: 'shades' | 'party' | 'dunce';
  is: string;
  says: string;
}[] = [
  { pose: 'think', color: '#ffc914', who: 'Chen', is: 'Hand on chin', says: 'Thinking about your prompt.' },
  {
    pose: 'raise',
    color: '#17bebb',
    who: 'Bob',
    is: 'Hand up',
    says: 'Needs your permission. After two minutes it starts complaining about you.',
  },
  {
    pose: 'facepalm',
    color: '#e4572e',
    who: 'Ada',
    wearing: 'dunce',
    is: 'Dunce cap',
    says: 'Three failures in a row. It stays on until something works.',
  },
  {
    pose: 'point',
    color: '#9b5de5',
    who: 'Dana',
    wearing: 'shades',
    is: 'Sunglasses',
    says: 'Running with no permission checks at all.',
  },
  { pose: 'sleep', color: '#76b041', who: 'Eli', is: 'Asleep', says: 'Eight minutes without work.' },
  { pose: 'cheer', color: '#f15bb5', who: 'Fay', is: 'Arms up', says: 'A long turn finally finished.' },
];

const EVENT = `{ "v": 1, "sid": "9f2c61d07ab3e845", "ev": "tool_start",
  "cat": "shell", "tool": "claude", "ts": 1797888000000 }`;

function Front({ demo }: { demo: OfficeRef | null }) {
  const [visitor, setVisitor] = useState<Visitor>({ name: '', color: '#d97757' });
  return (
    <div class="bleed front">
      <section class="hero">
        <LiveOffice office={EXAMPLE} min={1.8} visitor={visitor} />
        <div class="panel hero-words">
          <h1>Your coding agents have an office. They hate it there.</h1>
          <p>
            Every Claude Code, Codex and OpenCode session your team runs gets a desk, and everyone can see who is busy.
          </p>
          {demo ? (
            <a class="button" href={`/${demo.slug}`}>
              Watch a busy one
            </a>
          ) : null}
        </div>
        <div class="panel hero-form">
          <NewOffice signedIn={false} onVisitor={setVisitor} />
        </div>
      </section>

      <Cast class="floor moods">
        <h2>You can tell how it’s going from across the room</h2>
        <ul>
          {MOODS.map(({ is, says, ...spot }) => (
            <li key={is}>
              <Spot {...spot} />
              <h3>{is}</h3>
              <p>{says}</p>
            </li>
          ))}
        </ul>
      </Cast>

      <Features />
      <Integrations />

      <section class="front-low">
        <div>
          <h2>Three steps to a full office</h2>
          <ol>
            <li>
              <strong>Make the office</strong>
              <p>Pick a name and a shirt. You own it.</p>
            </li>
            <li>
              <strong>Send your team the invite link</strong>
              <p>Each person picks a username and a shirt too.</p>
            </li>
            <li>
              <strong>Everyone pastes one command</strong>
              <p>It finds Claude Code, Codex and OpenCode on their computer and connects them.</p>
            </li>
          </ol>
        </div>
        <div>
          <h2>It knows they’re busy, not what with</h2>
          <p>
            This is a whole status event. Prompts, code, file names, commands and project names are never in it, and the
            server refuses any event with an extra field. <a href="/docs/privacy">What is sent, and what is kept</a>
          </p>
          <pre>{EVENT}</pre>
        </div>
      </section>
      <section class="front-host">
        <h2>Or keep the whole office at home</h2>
        <p>
          It is open source, and one small container. Nothing goes to anybody else’s server, this one included. You need
          Docker and Node.
        </p>
        <AgentPrompt />
        <div class="hosts">
          <div class="host">
            <h3>Just you and your agents</h3>
            <p>An office on your own computer that nobody else can reach.</p>
            <ol>
              <li>
                Start it, and open the link it prints
                <CopyText text="npx agents-coworkers init && cd ~/agents-coworkers && docker compose up -d && docker compose logs -f office" />
              </li>
              <li>On its You page, press “Make a connect link”, then copy and run the command it shows</li>
              <li>Start Claude Code, Codex or OpenCode. It walks in.</li>
            </ol>
          </div>
          <div class="host">
            <h3>You and your team</h3>
            <p>The same container on a server of yours, with an address everybody can reach.</p>
            <ol>
              <li>Run it with Docker, Podman or on Coolify, behind https</li>
              <li>Send your team the invite link</li>
              <li>Pair the screen on the wall</li>
            </ol>
            <a href="/docs/running">How to run a server</a>
          </div>
        </div>
      </section>
      <footer class="front-foot">
        <span>Open source. Runs on your own server.</span>
        <nav aria-label="Project">
          <a href={REPOSITORY}>GitHub</a>
          <a href={`${REPOSITORY}/issues`}>Report a problem</a>
          <a href={`${REPOSITORY}/blob/main/LICENSE`}>Licence</a>
        </nav>
      </footer>
    </div>
  );
}

function You({ me }: { me: Me }) {
  const { account } = me;
  const tokens = useQuery({ queryKey: keys.tokens, queryFn: api.tokens }).data;
  return (
    <aside class="you">
      <Stand look={account.look} color={account.color} name={account.fullName ?? account.name} />
      {tokens?.length === 0 ? (
        <>
          <p>None of your computers is connected yet, so your agents are not in any office.</p>
          <a class="button primary" href="/settings#computers">
            Connect this computer
          </a>
        </>
      ) : null}
      {tokens && tokens.length > 0 ? (
        <p>
          {tokens.length === 1 ? 'One computer' : `${tokens.length} computers`} connected.{' '}
          <a href="/settings#computers">Connect another</a>
        </p>
      ) : null}
      <a href="/settings">Change your look</a>
    </aside>
  );
}

/** Each open window is a drawing and a connection of its own, and a browser has only so many of both. */
const MOST_WINDOWS = 6;

function Home({ me, canMake }: { me: Me; canMake: boolean }) {
  const { account, memberships } = me;
  if (memberships.length === 0)
    return (
      <Beside
        stand={<Stand look={account.look} color={account.color} name={account.fullName ?? account.name} pose="think" />}
      >
        <h1>No office yet</h1>
        <p>
          {canMake ? 'Make one, or ask a colleague for their invite link.' : 'Ask a colleague for their invite link.'}
        </p>
        {canMake ? <NewOffice signedIn /> : null}
      </Beside>
    );
  const windows = memberships.slice(0, MOST_WINDOWS);
  const rest = memberships.slice(MOST_WINDOWS);
  return (
    <div class="home">
      <h1>{memberships.length === 1 ? 'Your office' : 'Your offices'}</h1>
      <div class="home-main">
        <ul class="windows">
          {windows.map((m) => (
            <OfficeWindow key={m.office.id} membership={m} me={account.id} admin={account.admin} />
          ))}
          {rest.map((m) => (
            <li key={m.office.id} class="window">
              <div class="window-sill">
                <h2>{m.office.name}</h2>
                <a class="button primary" href={`/${m.office.slug}`}>
                  Open
                </a>
              </div>
            </li>
          ))}
        </ul>
        {canMake ? (
          <details class="another">
            <summary>Make another office</summary>
            <NewOffice signedIn />
          </details>
        ) : null}
      </div>
      <You me={me} />
    </div>
  );
}

export default function Landing() {
  const server = useServer();
  const me = useMe();
  if (server.error) return <Failure error={server.error} />;
  if (!server.data || me.isPending) return <Loading />;

  const account = me.data ?? null;
  const open = server.data.mode === 'open';
  const main = server.data.main;
  if (open && !account) return <Front demo={server.data.demo} />;

  if (account) return <Home me={account} canMake={open || account.account.admin} />;
  return (
    <div class="sections">
      {main ? (
        <>
          <h1>{main.name}</h1>
          <p>
            This server has one office. <a href={`/${main.slug}`}>Go to {main.name}</a>
          </p>
        </>
      ) : null}
    </div>
  );
}
