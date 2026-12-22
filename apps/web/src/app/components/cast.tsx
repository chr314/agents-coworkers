import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { useArt } from '../queries';

export type CastPose =
  | 'stand'
  | 'type'
  | 'read'
  | 'search'
  | 'think'
  | 'point'
  | 'raise'
  | 'wave'
  | 'sleep'
  | 'facepalm'
  | 'cheer'
  | 'draw'
  | 'drink'
  | 'squeeze';

/** The spots in here (see `Spot`) each get a moving character. */
export function Cast({ children, class: extra = '' }: { children: ComponentChildren; class?: string }) {
  const art = useArt().data;
  const host = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!art) return;
    let gone = false;
    let stop = () => {};
    void import('../live/cast')
      .then((m) => m.drawCast(host.current!, layer.current!, art))
      .then((done) => {
        if (gone) done();
        else stop = done;
      })
      .catch((e) => console.warn(e));
    return () => {
      gone = true;
      stop();
    };
  }, [art]);
  return (
    <div class={`cast ${extra}`} ref={host}>
      {children}
      <div class="cast-layer" ref={layer} aria-hidden="true" />
    </div>
  );
}

export function Spot(props: {
  pose: CastPose;
  color: string;
  /** Decides the face and hair. */
  who: string;
  wearing?: 'shades' | 'party' | 'dunce';
  class?: string;
}) {
  return (
    <div
      class={`spot ${props.class ?? ''}`}
      data-pose={props.pose}
      data-color={props.color}
      data-who={props.who}
      data-wearing={props.wearing}
      aria-hidden="true"
    />
  );
}
