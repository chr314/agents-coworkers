import '../../display/display.css';
import type { Art } from '@agents-coworkers/engine';
import type { OfficeView } from '@agents-coworkers/protocol';
import { useQuery, useQueryClient } from '@tanstack/preact-query';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useRoute } from 'preact-iso';
import { ApiError, api } from '../../api';
import { setBoard } from '../../display/leaderboard';
import { rememberMoment } from '../../display/linked-moment';
import { loadSetting } from '../../display/load';
import { Overlay } from '../../display/overlay';
import { Stage } from '../../display/stage';
import { connect } from '../../display/stream';
import { keys, useArt } from '../queries';

export default function OfficePage() {
  const slug = useRoute().params.slug ?? '';
  const office = useQuery({ queryKey: keys.office(slug), queryFn: () => api.office(slug) });
  const art = useArt();

  useEffect(() => {
    if (!office.data) return;
    const before = document.title;
    document.title = office.data.name;
    return () => {
      document.title = before;
    };
  }, [office.data?.name]);

  const refused = office.error instanceof ApiError ? office.error.status : null;
  if (refused === 401 || refused === 403)
    return (
      <Stopped
        text={`This office is for its members. Sign in from your terminal: npx agents-coworkers open${rememberMoment(slug) ? '. The saved moment opens after that.' : ''}`}
      />
    );
  if (refused === 404) return <Stopped text="There is no office here." />;
  if (office.error && !office.data) return <Stopped text="The server did not answer." />;
  if (art.error) return <Stopped text="The office's furniture and characters did not load." />;
  if (!office.data || !art.data) return <div class="display" />;
  // New settings need a new room, lines and rig: a new key starts the office over rather than patching it.
  return <Live key={JSON.stringify(office.data.settings)} office={office.data} art={art.data} />;
}

function Stopped({ text }: { text: string }) {
  return (
    <div class="display stopped">
      <p class="stopped-note">{text}</p>
    </div>
  );
}

function Live({ office, art }: { office: OfficeView; art: Art }) {
  const client = useQueryClient();
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<{ stage: Stage; problems: string[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stage: Stage | null = null;
    let disconnect = () => {};
    let gone = false;
    void (async () => {
      const { setting, problems } = await loadSetting(office, art);
      if (gone) return;
      const made = await Stage.create(host.current!, setting);
      if (gone) return made.destroy();
      stage = made;
      for (const p of problems) console.warn(p);
      // From the browser console: office.debug('cat' | 'blackout' | 'flyby' | 'fart' | 'roast' | 'trip' |
      // 'strike' | 'esc' | 'drag' | 'tomato' | 'paper' | 'coffee' | 'grid')
      Object.assign(window, { office: made.world });
      setShown({ stage: made, problems });
      // Asked for again, the office answers with its new settings, or that it is closed to us.
      const reload = () => void client.invalidateQueries({ queryKey: keys.office(office.slug), exact: true });
      disconnect = connect(
        office.slug,
        (msg) => {
          if (msg.t === 'office') reload();
          else if (msg.t === 'leaderboard') setBoard(msg);
          else made.world.apply(msg);
        },
        (online) => made.world.setOnline(online),
        reload,
      );
    })().catch((e) => {
      console.error(e);
      if (!gone) setFailed(true);
    });
    return () => {
      gone = true;
      disconnect();
      setBoard(null);
      stage?.destroy();
      delete (window as { office?: unknown }).office;
    };
  }, []);

  if (failed) return <Stopped text="The office did not load." />;
  return (
    <div class="display" ref={frame}>
      <div class="stage" ref={host} />
      {shown && frame.current ? (
        <Overlay office={office} stage={shown.stage} problems={shown.problems} frame={frame.current} />
      ) : null}
    </div>
  );
}
