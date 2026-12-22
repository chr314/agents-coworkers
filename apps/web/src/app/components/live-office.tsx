import { useEffect, useRef } from 'preact/hooks';
import type { Dressed, PretendOffice } from '../live/office';
import { useArt } from '../queries';

/** The office with a pretend team, behind whatever is in front of it. A new `office` replaces the old one once it is drawn. */
export function LiveOffice(props: {
  office: Dressed;
  min?: number;
  /** Somebody new, who walks in. */
  visitor?: { name: string; color: string };
  /** Have somebody say something straight away. */
  talk?: boolean;
}) {
  const { office, min, visitor, talk } = props;
  const art = useArt().data;
  const host = useRef<HTMLDivElement>(null);
  const shown = useRef<PretendOffice | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    if (!art) return;
    let gone = false;
    void import('../live/office')
      .then((m) => m.PretendOffice.open(host.current!, art, office, { min }))
      .then((made) => {
        if (gone) return made.destroy();
        shown.current?.destroy();
        shown.current = made;
        const you = latest.current.visitor;
        if (you) made.welcome(you.name, you.color);
        if (talk) made.complain();
      })
      // Without WebGL the page works the same, with a plain wall behind it.
      .catch((e) => console.warn(e));
    return () => {
      gone = true;
    };
  }, [art, JSON.stringify(office)]);

  useEffect(
    () => () => {
      shown.current?.destroy();
      shown.current = null;
    },
    [],
  );

  useEffect(() => {
    if (visitor) shown.current?.welcome(visitor.name, visitor.color);
  }, [visitor?.name, visitor?.color]);

  return <div class="live-office" ref={host} aria-hidden="true" />;
}
