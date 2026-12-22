import { type Art, CharacterView, makeLook, type PoseInput } from '@agents-coworkers/engine';
import { Application } from '../../pixi';
import { stillLife } from './office';

const FRAME_MS = 110;
/** A character with its bubble-free head and feet, in its own pixels. */
const TALL = 34;

/**
 * Draws a character on every `[data-pose]` element in `host`, all in one canvas over it: a browser
 * gives a page only a handful of canvases like these. What each element shows is read from its
 * data attributes on every frame, so changing them is all it takes.
 */
export async function drawCast(host: HTMLElement, layer: HTMLElement, art: Art): Promise<() => void> {
  const app = new Application();
  await app.init({
    backgroundAlpha: 0,
    resizeTo: host,
    antialias: false,
    roundPixels: true,
    autoDensity: true,
    autoStart: false,
    resolution: window.devicePixelRatio || 1,
  });
  layer.append(app.canvas);
  const rigs = new Map([...art.rigs].map(([ref, r]) => [ref, r.rig]));
  const views = new Map<HTMLElement, CharacterView>();
  const still = stillLife();
  let ms = 0;

  const draw = () => {
    const places = [...host.querySelectorAll<HTMLElement>('[data-pose]')];
    for (const [el, view] of views) {
      if (places.includes(el)) continue;
      view.root.destroy({ children: true });
      views.delete(el);
    }
    const origin = host.getBoundingClientRect();
    places.forEach((el, i) => {
      let view = views.get(el);
      if (!view) {
        view = new CharacterView(art);
        views.set(el, view);
        app.stage.addChild(view.root);
      }
      const box = el.getBoundingClientRect();
      view.root.visible = box.width > 0;
      view.root.scale.set(Math.max(2, Math.floor(box.height / TALL)));
      view.root.position.set(Math.round(box.left - origin.left + box.width / 2), Math.round(box.bottom - origin.top));
      const { pose, color = '#888888', who = `cast-${i}`, wearing = '' } = el.dataset;
      view.draw(makeLook(who, color, null, 'human', rigs), {
        pose: pose as PoseInput['pose'],
        facing: 'down',
        seated: false,
        fast: false,
        frame: Math.floor(ms / FRAME_MS) + i * 7,
        shades: wearing === 'shades',
        flushed: false,
        party: wearing === 'party',
        dunce: wearing === 'dunce',
      });
    });
  };

  draw();
  app.render();
  app.ticker.maxFPS = 1000 / FRAME_MS;
  app.ticker.add((t) => {
    if (!still) ms += t.deltaMS;
    draw();
  });
  const watcher = new IntersectionObserver(([seen]) => {
    if (seen?.isIntersecting) app.start();
    else app.stop();
  });
  watcher.observe(host);
  return () => {
    watcher.disconnect();
    app.destroy(true, { children: true });
  };
}
