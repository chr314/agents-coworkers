import { type Art, loadRoom, World } from '@agents-coworkers/engine';
import type { AgentView, OfficeView } from '@agents-coworkers/protocol';
import { loadSetting, sourceOf } from '../../display/load';
import { connect } from '../../display/stream';
import { Application } from '../../pixi';
import { nextFor, pretendTeam, WAITING_PERSON } from './team';

export type Dressed = Pick<OfficeView, 'slug' | 'settings'>;

export const stillLife = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fills the width, and never gets smaller than `min`: what does not fit is cut off at the sides and the bottom. */
function cover(world: World, app: Application, min: number): void {
  const { width } = app.screen;
  const scale = Math.max(min, width / world.room.w);
  world.root.scale.set(scale);
  world.root.position.set(Math.round((width - world.room.w * scale) / 2), 0);
  world.setResolution(scale * app.renderer.resolution);
}

async function canvasIn(host: HTMLElement): Promise<Application> {
  const app = new Application();
  await app.init({
    background: 0x14141c,
    resizeTo: host,
    antialias: false,
    roundPixels: true,
    autoDensity: true,
    autoStart: false,
    resolution: window.devicePixelRatio || 1,
  });
  host.append(app.canvas);
  return app;
}

/** An office as it is right now, with the people who are really in it, to look at and not to touch. */
export async function openWindow(
  host: HTMLElement,
  art: Art,
  office: Dressed,
  on: {
    /** Everybody in the office; null while there is no connection to it. */
    agents: (agents: AgentView[] | null) => void;
    /** Its settings changed, or it is closed to us. */
    changed: () => void;
  },
): Promise<() => void> {
  const { setting } = await loadSetting(office, art);
  const app = await canvasIn(host);
  const world = World.live({ ...setting, notices: false });
  app.stage.addChild(world.root);
  cover(world, app, 0);
  app.renderer.on('resize', () => cover(world, app, 0));
  app.ticker.add((t) => world.update(t.deltaMS));
  const watcher = new IntersectionObserver(([seen]) => {
    if (seen?.isIntersecting) app.start();
    else app.stop();
  });
  watcher.observe(host);

  const agents = new Map<string, AgentView>();
  let first = true;
  const disconnect = connect(
    office.slug,
    (msg) => {
      if (msg.t === 'office') return on.changed();
      world.apply(msg);
      if (msg.t === 'snapshot') {
        agents.clear();
        for (const a of msg.agents) agents.set(a.id, a);
        // Whoever was in already is at their desk, not on the way in.
        if (first) for (let i = 0; i < 40; i++) world.update(100);
        first = false;
      } else if (msg.t === 'agent') agents.set(msg.agent.id, msg.agent);
      else if (msg.t === 'gone') agents.delete(msg.id);
      else return;
      on.agents([...agents.values()]);
    },
    (online) => {
      world.setOnline(online);
      if (!online) on.agents(null);
    },
    on.changed,
  );
  return () => {
    disconnect();
    watcher.disconnect();
    world.destroy();
    app.destroy(true, { children: true });
  };
}

/** The real office with a pretend team in it. */
export class PretendOffice {
  private team: AgentView[] = [];
  private visitor: AgentView | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private watcher: IntersectionObserver;
  private still = stillLife();

  private constructor(
    private app: Application,
    private world: World,
    host: HTMLElement,
    min: number,
  ) {
    app.stage.addChild(world.root);
    cover(world, app, min);
    app.renderer.on('resize', () => {
      cover(world, app, min);
      if (this.still) app.render();
    });
    const now = Date.now();
    this.team = pretendTeam(now);
    world.setOnline(true);
    world.apply({ t: 'snapshot', now, agents: this.team });
    this.settle();
    app.ticker.add((t) => world.update(t.deltaMS));
    this.watcher = new IntersectionObserver(([seen]) => {
      if (seen?.isIntersecting && !this.still) app.start();
      else app.stop();
    });
    this.watcher.observe(host);
    if (!this.still) this.timer = setInterval(() => this.step(), 2600);
  }

  static async open(
    host: HTMLElement,
    art: Art,
    office: Dressed,
    { min = 1 }: { min?: number } = {},
  ): Promise<PretendOffice> {
    const { setting } = await loadSetting(office, art);
    const app = await canvasIn(host);
    const world = World.live({ ...setting, notices: false });
    return new PretendOffice(app, world, host, min);
  }

  /** Lets everybody get to where they are going, unseen. */
  private settle(): void {
    for (let i = 0; i < 40; i++) this.world.update(100);
    this.app.render();
  }

  private step(): void {
    if (document.hidden || !this.app.ticker.started) return;
    const i = Math.floor(Math.random() * this.team.length);
    const before = this.team[i]!;
    if (before.personId === WAITING_PERSON) return;
    const now = Date.now();
    const agent = nextFor(before, now);
    if (agent.state === 'idle' && before.state === 'working')
      this.world.apply({ t: 'moment', now, id: agent.id, moment: 'celebrate' });
    this.world.apply({ t: 'agent', now, agent });
    this.team = this.team.with(i, agent);
  }

  /** The visitor walks in as soon as they have a name. */
  welcome(name: string, color: string): void {
    if (!name) return;
    const now = Date.now();
    this.visitor = {
      ...(this.visitor ?? {
        ...pretendTeam(now)[0]!,
        id: 'visitor',
        personId: -99,
        joinedAt: now,
        since: now,
        state: 'idle',
        activity: null,
        turnStartedAt: null,
      }),
      name,
      color,
    };
    this.world.apply({ t: 'agent', now, agent: this.visitor });
    if (this.still) this.settle();
  }

  /** The one with a hand up says what they think of waiting, in this office's own words. */
  complain(): void {
    const { sim } = this.world;
    const waiting = sim.actorOf(WAITING_PERSON);
    if (waiting) sim.speech.say(waiting, 'blocked');
    if (this.still) this.settle();
  }

  /** The art's textures are shared with the other pages and stay loaded. */
  destroy(): void {
    clearInterval(this.timer);
    this.watcher.disconnect();
    this.world.destroy();
    this.app.destroy(true, { children: true });
  }
}

/** A small picture of each room, empty, by its ref. Rooms that do not load have none. */
export async function drawRooms(art: Art, office: Dressed, refs: readonly string[]): Promise<Record<string, string>> {
  const app = new Application();
  await app.init({ width: 480, height: 270, antialias: false, roundPixels: true, autoStart: false });
  const pictures: Record<string, string> = {};
  try {
    for (const ref of refs) {
      if (!('def' in (await loadRoom(ref, sourceOf(office))))) continue;
      const { setting } = await loadSetting({ ...office, settings: { ...office.settings, room: ref } }, art);
      const world = World.live({ ...setting, notices: false });
      world.setOnline(true);
      world.update(100);
      app.stage.addChild(world.root);
      cover(world, app, 0);
      app.render();
      pictures[ref] = (app.canvas as HTMLCanvasElement).toDataURL();
      app.stage.removeChild(world.root);
      world.destroy();
    }
  } finally {
    app.destroy(true);
  }
  return pictures;
}
