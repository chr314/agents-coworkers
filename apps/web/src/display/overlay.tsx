import {
  CLI_PACKAGE,
  isActive,
  type OfficeView,
  parseScene,
  type SavedMoment,
  type SavedMomentMeta,
} from '@agents-coworkers/protocol';
import { signal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { api, explain } from '../api';
import { useKey } from '../keys';
import { Button, toast, when } from '../ui';
import { Chat } from './chat';
import { Leaderboard } from './leaderboard';
import { rememberMoment, takeMoment } from './linked-moment';
import { settingFor } from './load';
import { Menu } from './menu';
import { needsMe, Requests, requests, summary } from './requests';
import type { Stage } from './stage';

const HIDE_AFTER_MS = 3500;

/** The controls stay out of sight until the mouse moves: most of the time this page is a screen on a wall. */
export const awake = signal(false);
let hideTimer = 0;
export function wake(): void {
  awake.value = true;
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    awake.value = false;
  }, HIDE_AFTER_MS);
}

interface Props {
  office: OfficeView;
  stage: Stage;
  problems: string[];
  /** The page's frame, which shows the controls while it has the class `active`. */
  frame: HTMLElement;
}

export function Overlay({ office, stage, problems, frame }: Props) {
  const viewing = useSignal<SavedMoment | null>(null);
  const panel = useSignal<'moments' | 'requests' | null>(null);
  /** The request the panel was opened for. */
  const wanted = useSignal<number | null>(null);
  const saving = useSignal<{ scene: unknown } | null>(null);
  const member = office.viewer === 'owner' || office.viewer === 'member';
  const moments = office.settings.features.moments && office.viewer !== 'visitor';
  const chat = member && office.settings.features.chat;
  const asking = chat && office.settings.features.requests;

  useEffect(() => {
    for (const type of ['mousemove', 'mousedown', 'touchstart'] as const)
      window.addEventListener(type, wake, { passive: true });
    if (problems.length > 0) {
      const more = problems.length > 1 ? ` (and ${problems.length - 1} more, see the console)` : '';
      toast(`${problems[0]}${more}`, 9000);
    }
    if (moments) {
      const linked = takeMoment(office.slug);
      if (linked !== null) void open(linked);
    } else if (office.settings.features.moments && rememberMoment(office.slug)) {
      toast(`Saved moments are for this office's members. To see it: npx ${CLI_PACKAGE} open`, 9000);
    }
    return () => {
      for (const type of ['mousemove', 'mousedown', 'touchstart'] as const) window.removeEventListener(type, wake);
    };
  }, []);

  // Read while rendering, so a change to any of them renders again.
  const active = awake.value || panel.value !== null || saving.value !== null;
  const replaying = viewing.value !== null;
  useEffect(() => {
    frame.classList.toggle('active', active);
    frame.classList.toggle('replay', replaying);
  }, [active, replaying]);

  async function open(id: number): Promise<void> {
    try {
      const saved = await api.moment(office.slug, id);
      const scene = parseScene(saved.scene);
      if (!scene) throw new Error('not a scene');
      const found = await settingFor(office, stage.setting, scene.room.ref);
      if (typeof found === 'string') return toast(found, 5000);
      stage.show(scene, found);
      if (found.room.version !== scene.room.version)
        toast('Saved in an older layout of this room: things may have moved', 5000);
      viewing.value = saved;
    } catch {
      toast('Could not open that one');
    }
  }

  function goLive(): void {
    if (!viewing.value) return;
    stage.show(null);
    viewing.value = null;
  }

  function askCaption(): void {
    if (viewing.value || !moments) return;
    // The moment is taken now, not when the caption has been typed.
    saving.value = { scene: stage.world.capture() };
    panel.value = null;
  }

  const toggle = (which: 'moments' | 'requests') => {
    wanted.value = null;
    panel.value = panel.value === which ? null : which;
  };
  const showRequest = (id: number | null) => {
    wanted.value = id;
    panel.value = 'requests';
  };

  useKey('s', () => stage.screenshot());
  useKey('f', askCaption, moments);
  useKey('g', () => toggle('moments'), moments);
  useKey('r', () => toggle('requests'), asking);
  useKey('escape', goLive, viewing.value !== null);

  const waiting = asking ? requests.value.filter((r) => needsMe(r, office.me!.id)) : [];
  const openCount = asking ? requests.value.filter((r) => isActive(r.state)).length : 0;

  return (
    <>
      {viewing.value ? (
        <div class="viewing">
          ★ {viewing.value.caption || 'Untitled'} · {when(viewing.value.createdAt)}
          {viewing.value.by ? ` · saved by ${viewing.value.by}` : ''}
        </div>
      ) : office.settings.features.leaderboard ? (
        <Leaderboard />
      ) : null}
      {panel.value === 'moments' ? (
        <Moments
          slug={office.slug}
          current={viewing.value?.id ?? null}
          onOpen={(id) => void open(id)}
          onDeleted={(id) => viewing.value?.id === id && goLive()}
          onClose={() => (panel.value = null)}
        />
      ) : null}
      {asking && panel.value === 'requests' ? (
        <Requests office={office} wanted={wanted.value} onClose={() => (panel.value = null)} />
      ) : null}
      {waiting.length > 0 && panel.value === null ? (
        <Button class="waiting" onClick={() => showRequest(waiting[0]!.id)}>
          {waiting.length === 1 ? summary(waiting[0]!, office.me!.id) : `${waiting.length} requests need you`}
        </Button>
      ) : null}
      {saving.value ? (
        <SaveForm
          onSave={(caption) => {
            const scene = saving.value!.scene;
            saving.value = null;
            api.saveMoment(office.slug, caption ? { caption, scene } : { scene }).then(
              () => toast('★ Saved for everyone'),
              (e) => toast(`Could not save it: ${explain(e)}`),
            );
          }}
          onClose={() => (saving.value = null)}
        />
      ) : null}
      <div class="bar">
        {viewing.value ? (
          <Button class="live" title="Back to the live office (Esc)" onClick={goLive}>
            ● Back to live
          </Button>
        ) : null}
        <Button title="Download a screenshot (S)" onClick={() => stage.screenshot()}>
          Screenshot
        </Button>
        {asking ? (
          <Button
            title="Ask for help, a review, an answer or a vote, and answer others (R)"
            onClick={() => toggle('requests')}
          >
            Requests{openCount > 0 ? ` (${openCount})` : ''}
          </Button>
        ) : null}
        {moments ? (
          <>
            <Button title="Save this moment for everyone (F)" disabled={viewing.value !== null} onClick={askCaption}>
              ★ Save moment
            </Button>
            <Button title="Saved moments (G)" onClick={() => toggle('moments')}>
              Moments
            </Button>
          </>
        ) : null}
        {office.viewer === 'owner' || office.viewer === 'admin' ? (
          <a href={`/${office.slug}/settings`}>Settings</a>
        ) : null}
        {office.viewer === 'screen' ? null : (
          <>
            {office.me ? <a href="/settings">You</a> : null}
            {/* Not "/", which on a server with one office leads back here. */}
            <a href="/new">Home</a>
          </>
        )}
      </div>
      {chat ? <Chat office={office} onRequest={asking ? showRequest : null} /> : null}
      {chat && office.settings.features.actions ? <Menu office={office} stage={stage} /> : null}
    </>
  );
}

function SaveForm({ onSave, onClose }: { onSave: (caption: string) => void; onClose: () => void }) {
  const caption = useSignal('');
  useKey('escape', onClose);
  return (
    <form
      class="save"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(caption.value.trim());
      }}
    >
      <input
        type="text"
        maxLength={80}
        placeholder="Caption (optional)"
        value={caption.value}
        onInput={(e) => (caption.value = e.currentTarget.value)}
        ref={(el) => el?.focus()}
      />
      <Button type="submit" kind="primary">
        Save
      </Button>
      <Button onClick={onClose}>Cancel</Button>
    </form>
  );
}

function Moments(props: {
  slug: string;
  current: number | null;
  onOpen: (id: number) => void;
  onDeleted: (id: number) => void;
  onClose: () => void;
}) {
  const items = useSignal<SavedMomentMeta[] | null | 'failed'>(null);
  const load = () =>
    api.moments(props.slug).then(
      (list) => (items.value = list),
      () => (items.value = 'failed'),
    );
  useEffect(() => void load(), []);
  useKey('escape', props.onClose);

  const link = (id: number) => {
    const url = new URL(location.href);
    url.searchParams.set('moment', String(id));
    return url.toString();
  };
  const remove = async (meta: SavedMomentMeta) => {
    if (!window.confirm(`Delete "${meta.caption || 'Untitled'}" for everyone?`)) return;
    try {
      await api.deleteMoment(props.slug, meta.id);
      props.onDeleted(meta.id);
      void load();
    } catch (e) {
      toast(`Could not delete it: ${explain(e)}`);
    }
  };

  const list = items.value;
  return (
    <aside class="moments">
      <header class="spread">
        <strong>Saved moments</strong>
        <Button kind="quiet" title="Close" onClick={props.onClose}>
          ✕
        </Button>
      </header>
      <div class="rows">
        {list === null ? null : list === 'failed' ? (
          <p class="muted">Could not load the saved moments.</p>
        ) : list.length === 0 ? (
          <p class="muted">Nothing saved yet. Press ★ when something is worth keeping.</p>
        ) : (
          list.map((m) => (
            <div class={`moment${m.id === props.current ? ' current' : ''}`} key={m.id}>
              <Button class="title" onClick={() => props.onOpen(m.id)}>
                <span>{m.caption || 'Untitled'}</span>
                <small>
                  {when(m.createdAt)}
                  {m.by ? ` · ${m.by}` : ''}
                </small>
              </Button>
              <Button
                title="Copy link"
                onClick={() =>
                  void navigator.clipboard?.writeText(link(m.id)).then(
                    () => toast('Link copied'),
                    () => toast('Could not copy the link'),
                  )
                }
              >
                Link
              </Button>
              {m.mayDelete ? (
                <Button kind="danger" title="Delete for everyone" onClick={() => void remove(m)}>
                  ✕
                </Button>
              ) : null}
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
