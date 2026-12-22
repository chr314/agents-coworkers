import type { PoseInput } from '@agents-coworkers/engine';
import type { LookChoice } from '@agents-coworkers/protocol';
import { useEffect, useRef } from 'preact/hooks';
import { useArt } from '../queries';

const POSES = ['wave', 'stand', 'walk', 'type', 'cheer', 'think'] as const;
export type PreviewPose = (typeof POSES)[number] | 'facepalm' | 'search';

const FRAME_MS = 110;
const POSE_MS = 2600;
const SCALE = 8;
const WIDTH = 34 * SCALE;
const HEIGHT = 40 * SCALE;

/** Shows itself off in one pose after another, or keeps to `pose`. */
export function CharacterPreview({
  look,
  color,
  pose,
}: {
  look: LookChoice | null;
  color: string;
  pose?: PreviewPose;
}) {
  const art = useArt();
  const host = useRef<HTMLDivElement>(null);
  const wanted = useRef({ look, color, pose });
  wanted.current = { look, color, pose };

  useEffect(() => {
    const loaded = art.data;
    if (!loaded || !host.current) return;
    let live = true;
    let stop = () => {};
    const start = async () => {
      // Only once there is something to draw: the pages this is on work without it.
      const [{ CharacterView, makeLook }, { Application }] = await Promise.all([
        import('@agents-coworkers/engine'),
        import('../../pixi'),
      ]);
      const app = new Application();
      await app.init({ width: WIDTH, height: HEIGHT, backgroundAlpha: 0, antialias: false, roundPixels: true });
      if (!live) return app.destroy(true);
      stop = () => app.destroy(true, { children: true });
      host.current?.appendChild(app.canvas);
      const view = new CharacterView(loaded);
      view.root.scale.set(SCALE);
      view.root.position.set(WIDTH / 2, HEIGHT - SCALE);
      app.stage.addChild(view.root);
      const rigs = new Map([...loaded.rigs].map(([ref, r]) => [ref, r.rig]));
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      let ms = 0;
      app.ticker.add((t) => {
        if (!still) ms += t.deltaMS;
        const { look: choice, color: shirt, pose: only } = wanted.current;
        const doing: PoseInput = {
          pose: only ?? POSES[Math.floor(ms / POSE_MS) % POSES.length]!,
          facing: 'down',
          seated: false,
          fast: false,
          frame: Math.floor(ms / FRAME_MS),
          shades: false,
          flushed: false,
          party: false,
          dunce: false,
        };
        view.draw(makeLook('preview', shirt, choice, 'human', rigs), doing);
      });
    };
    start().catch((e) => console.warn(e));
    return () => {
      live = false;
      stop();
    };
  }, [art.data]);

  return <div class="preview" ref={host} aria-hidden="true" />;
}
