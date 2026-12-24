import {
  FEATURES,
  type Feature,
  GAGS,
  type Gag,
  isSlug,
  type OfficeManage,
  type OfficeSettings,
  type PackSummary,
  type RoomInfo,
} from '@agents-coworkers/protocol';
import { useForm, useStore } from '@tanstack/preact-form';
import { useMutation, useQueryClient } from '@tanstack/preact-query';
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { api } from '../../api';
import { Button, Field, Section, toast } from '../../ui';
import { firstError, required } from '../components/form';
import { LiveOffice } from '../components/live-office';
import { lineChoices, rigChoices, roomChoices } from '../components/refs';
import { RoomPicker } from '../components/room-picker';
import { Failure } from '../components/status';
import { keys } from '../queries';

const FEATURE_TEXT: Record<Feature, [string, string]> = {
  chat: ['Team chat', 'A chat for the office, on the web page and in Claude Code, OpenCode and the terminal.'],
  actions: ['Actions', 'Members can throw things at agents, call the cat and the like from the office page.'],
  moments: ['Moments', 'Members can save what the office looked like, to show it again later.'],
  requests: [
    'Requests',
    'Members ask the office, or one colleague, for help, a review, an answer or a vote, on the office page or from the chat. The display shows who asks and who helps, never what about. Needs the chat.',
  ],
  agents: [
    "Agents' messages",
    'Coding agents may write in the chat and make requests, for the members who switched that on on their computer. It is signed as their agent, and no agent can read the chat. Needs the chat.',
  ],
  reading: [
    'Agents read replies',
    "A member's agent may read the replies to the requests it made, if that member switched it on too. What people answer then goes to the AI provider of that member. Each such request says so. Needs requests and agents' messages.",
  ],
  leaderboard: [
    'Leaderboard',
    'Worst boss of the day: whose agents have waited longest for a prompt, live on the office page. Times are only in memory and cleared at midnight. Taking your agents off the office takes you off it too.',
  ],
};

const GAG_TEXT: Record<Gag, [string, string]> = {
  chatter: ['Chatter', 'People talk to each other in speech bubbles.'],
  cat: ['The cat', 'The office cat wanders in, sits on somebody’s keyboard, and leaves.'],
  flyby: ['Fly-bys', 'Now and then something crosses the sky outside. Needs a window.'],
  blackout: ['Blackouts', 'The lights go out for a few seconds. Only eyes remain.'],
  strike: ['Strikes', 'Idle agents now and then down tools and picket the corridor.'],
  slapstick: [
    'Slapstick',
    'Tripping on the way back to the desk, being carried by the pointer, rude gestures, and worse.',
  ],
};

/** The office as it would be with what is picked now, saved or not. */
function Preview({ slug, settings }: { slug: string; settings: OfficeSettings }) {
  const [shown, setShown] = useState(settings);
  const wanted = JSON.stringify(settings);
  useEffect(() => {
    // Not for every step of a slider on its way, and not without any lines to say.
    if (settings.lines.length === 0) return;
    const timer = setTimeout(() => setShown(settings), 250);
    return () => clearTimeout(timer);
  }, [wanted]);
  return (
    <figure class="preview-office">
      <div>
        <LiveOffice office={{ slug, settings: shown }} talk />
      </div>
      <figcaption class="muted">A preview with a pretend team. Your own sees the change when you save.</figcaption>
    </figure>
  );
}

/** A pack's room without its chatter is half the joke: offers the other half, as rude as it is now. */
function SameVoice(props: {
  packs: PackSummary[];
  room: string;
  field: { state: { value: string[] }; handleChange: (lines: string[]) => void };
}) {
  const { packs, room, field } = props;
  const pack = packs.find((p) => p.id === room.split('/')[0]);
  const spoken = field.state.value;
  if (!pack || pack.lines.length === 0 || spoken.some((ref) => ref.startsWith(`${pack.id}/`))) return null;
  const kinds = new Set(spoken.map((ref) => ref.split('/')[1]));
  const same = pack.lines.filter((l) => kinds.has(l.id));
  const lines = (same.length > 0 ? same : pack.lines.slice(0, 1)).map((l) => `${pack.id}/${l.id}`);
  return (
    <div class="same-voice">
      <span>{pack.id === 'default' ? 'This room has its own chatter.' : `${pack.name} has its own chatter too.`}</span>
      <Button onClick={() => field.handleChange(lines)}>Talk like that</Button>
    </div>
  );
}

export function Settings({
  office,
  packs,
  rooms,
  isMain,
}: {
  office: OfficeManage;
  packs: PackSummary[];
  rooms: RoomInfo[];
  isMain: boolean;
}) {
  const client = useQueryClient();
  const { route } = useLocation();
  const save = useMutation({
    mutationFn: (body: Parameters<typeof api.updateOffice>[1]) => api.updateOffice(office.slug, body),
    onSuccess: async (ref) => {
      toast('Saved');
      await client.invalidateQueries({ queryKey: keys.me });
      if (ref.slug !== office.slug) {
        client.removeQueries({ queryKey: keys.office(office.slug) });
        route(`/${ref.slug}/settings`, true);
      } else {
        await client.invalidateQueries({ queryKey: keys.office(office.slug) });
      }
    },
  });
  const form = useForm({
    defaultValues: { name: office.name, slug: office.slug, settings: office.settings },
    onSubmit: async ({ value, formApi }) => {
      await save
        .mutateAsync({
          name: value.name.trim(),
          ...(value.slug !== office.slug ? { slug: value.slug } : {}),
          settings: value.settings,
        })
        .then(
          () => formApi.reset(value),
          () => {},
        );
    },
  });

  const settings = useStore(form.store, (state) => state.values.settings);
  const versions = new Map(rooms.map((r) => [r.ref, r.version]));
  const roomList = roomChoices(packs, rooms).map((r) => ({ ...r, version: versions.get(r.ref) }));
  const lineList = lineChoices(packs);
  const rigList = rigChoices(packs);

  return (
    <form
      class="settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <Preview slug={office.slug} settings={settings} />

      <Section id="look" title="Room">
        <form.Field name="settings.room">
          {(field) => (
            <RoomPicker office={office} rooms={roomList} value={field.state.value} onChange={field.handleChange} />
          )}
        </form.Field>
        <form.Field name="settings.lines">
          {(field) => <SameVoice packs={packs} room={settings.room} field={field} />}
        </form.Field>
        <p>
          <a href={`/${office.slug}/room`}>Build or change your own rooms</a>
        </p>
        <form.Field name="settings.rig">
          {(field) => (
            <Field label="Characters" hint="Who people are drawn as, unless they picked their own look.">
              <select value={field.state.value} onChange={(e) => field.handleChange(e.currentTarget.value)}>
                {rigList.map((r) => (
                  <option key={r.ref} value={r.ref}>
                    {r.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </form.Field>
      </Section>

      <Section id="chatter" title="Chatter">
        <div class="pairs">
          <form.Field
            name="settings.lines"
            validators={{
              onChange: ({ value }) =>
                value.length === 0 ? 'Pick at least one' : value.length > 16 ? 'Sixteen at most' : undefined,
            }}
          >
            {(field) => (
              <fieldset class="stack">
                <legend>What they say</legend>
                <small>
                  Tick as many as you like, up to sixteen. They get mixed: for a clean office, tick only clean ones.
                </small>
                {lineList.map((pack) => (
                  <fieldset key={pack.id} class="voice">
                    <legend>{pack.name}</legend>
                    {pack.about ? <small>{pack.about}</small> : null}
                    {pack.sets.map((l) => (
                      <label key={l.ref} class="row">
                        <input
                          type="checkbox"
                          checked={field.state.value.includes(l.ref)}
                          onChange={(e) =>
                            field.handleChange(
                              e.currentTarget.checked
                                ? [...field.state.value, l.ref]
                                : field.state.value.filter((v) => v !== l.ref),
                            )
                          }
                        />
                        <span>{l.label}</span>
                      </label>
                    ))}
                  </fieldset>
                ))}
                {firstError(field.state.meta.errors) ? (
                  <small class="error">{firstError(field.state.meta.errors)}</small>
                ) : null}
              </fieldset>
            )}
          </form.Field>
          <form.Field name="settings.pace">
            {(field) => (
              <Field label={`How often (×${field.state.value})`} hint="1 is the usual; lower is quieter.">
                <input
                  type="range"
                  min={0.25}
                  max={4}
                  step={0.25}
                  value={field.state.value}
                  onInput={(e) => field.handleChange(Number(e.currentTarget.value))}
                />
              </Field>
            )}
          </form.Field>
        </div>
      </Section>

      <Section id="general" title="General">
        <form.Field name="name" validators={{ onSubmit: required('Give it a name') }}>
          {(field) => (
            <Field label="Name" error={firstError(field.state.meta.errors)}>
              <input
                value={field.state.value}
                maxLength={60}
                onInput={(e) => field.handleChange(e.currentTarget.value)}
                onBlur={field.handleBlur}
              />
            </Field>
          )}
        </form.Field>
        <form.Field
          name="slug"
          validators={{
            onChange: ({ value }) =>
              isSlug(value) ? undefined : 'Lowercase letters, digits and dashes, 2 to 32, and not a word the site uses',
          }}
        >
          {(field) => (
            <Field
              label="Address"
              error={firstError(field.state.meta.errors)}
              hint={
                isMain
                  ? `${location.host}/${office.slug}, set by OFFICE_SLUG on the server`
                  : field.state.value !== office.slug
                    ? `The office moves to ${location.host}/${field.state.value}. Old links, screens' bookmarks and invite links stop working.`
                    : `${location.host}/${office.slug}`
              }
            >
              <input
                value={field.state.value}
                readOnly={isMain}
                maxLength={32}
                onInput={(e) => field.handleChange(e.currentTarget.value.toLowerCase())}
                onBlur={field.handleBlur}
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="settings.visibility">
          {(field) => (
            <Field label="Who can watch">
              <select
                value={field.state.value}
                onChange={(e) => field.handleChange(e.currentTarget.value as 'members' | 'public')}
              >
                <option value="members">Members and screens</option>
                <option value="public">Anyone with the address</option>
              </select>
            </Field>
          )}
        </form.Field>
      </Section>

      <Section id="features" title="Features">
        <div class="pairs">
          {FEATURES.map((f) => (
            <form.Field key={f} name={`settings.features.${f}` as const}>
              {(field) => (
                <label class="toggle">
                  <input
                    type="checkbox"
                    checked={field.state.value}
                    onChange={(e) => field.handleChange(e.currentTarget.checked)}
                  />
                  <span>
                    <strong>{FEATURE_TEXT[f][0]}</strong>
                    <small class="muted">{FEATURE_TEXT[f][1]}</small>
                  </span>
                </label>
              )}
            </form.Field>
          ))}
        </div>
      </Section>

      <Section id="gags" title="Gags">
        <div class="pairs">
          {GAGS.map((g) => (
            <form.Field key={g} name={`settings.gags.${g}` as const}>
              {(field) => (
                <label class="toggle">
                  <input
                    type="checkbox"
                    checked={field.state.value}
                    onChange={(e) => field.handleChange(e.currentTarget.checked)}
                  />
                  <span>
                    <strong>{GAG_TEXT[g][0]}</strong>
                    <small class="muted">{GAG_TEXT[g][1]}</small>
                  </span>
                </label>
              )}
            </form.Field>
          ))}
        </div>
      </Section>

      <div class="save-bar">
        <Failure error={save.error} />
        <form.Subscribe selector={(s) => [s.isSubmitting, s.isDirty, s.canSubmit] as const}>
          {([busy, dirty, ok]) => (
            <Button kind="primary" type="submit" disabled={busy || !dirty || !ok}>
              {busy ? 'Saving…' : 'Save changes'}
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}
