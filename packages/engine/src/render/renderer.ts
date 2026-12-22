import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { deskVars } from '../art/furniture';
import type { Colors } from '../art/layout';
import type { Art } from '../art/load';
import { type LogoFrame, logoOf } from '../art/logos';
import { type CharacterLook, makeLook } from '../art/look';
import type { Rig } from '../art/rig';
import { CharacterView, furnitureView, PictureView } from '../art/views';
import { CELL } from '../room/path';
import type { PlacedProp } from '../room/room';
import type { Sim } from '../sim/sim';
import { SPEECH_WIDTH } from '../sim/speech';
import type { Actor, Desk } from '../sim/types';
import {
  drawBall,
  drawBubble,
  drawCat,
  drawEscKey,
  drawLegs,
  drawPointer,
  drawSpeech,
  drawThrown,
  drawVacuum,
} from './draw/effects';
import { drawClock, drawFlyby, drawSky, drawSurfaces } from './draw/room';
import { labelFor, mixedTools, spread } from './labels';

/** Where a desk's helpers stand, relative to the seat. */
const HELPER_OFFSETS = [
  { x: -27, y: 14 },
  { x: 27, y: 14 },
  { x: -36, y: 9 },
  { x: 36, y: 9 },
];

export interface RenderOptions {
  art: Art;
  /** The body given to people who have not picked a look: "human", or "<pack>/<rig>". */
  rig: string;
  /** Pictures for the room's `image` props, by their `src` (see loadImages). */
  images: ReadonlyMap<string, Texture>;
  notices: boolean;
}

function makeText(text: string, size: number, resolution: number, outlined: boolean): Text {
  const t = new Text({
    text,
    style: {
      fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
      fontSize: size,
      fontWeight: '700',
      fill: outlined ? 0xffffff : 0x26222e,
      ...(outlined
        ? { stroke: { color: 0x1a1a22, width: 2, join: 'round' as const } }
        : { wordWrap: true, wordWrapWidth: SPEECH_WIDTH, lineHeight: size + 2 }),
    },
  });
  t.anchor.set(outlined ? 0.5 : 0, 0);
  t.resolution = resolution;
  return t;
}

interface ActorView {
  look: CharacterLook;
  lookKey: string;
  body: CharacterView;
  helpers: Container;
  legs: Graphics;
  /** One body for each place in HELPER_OFFSETS. */
  bodies: Sprite[];
  bubble: Container;
  bubbleBox: Graphics;
  thought: Sprite;
  bubbleKey: string;
  sayBox: Graphics;
  sayText: Text;
  sayKey: string;
  label: Text;
}

interface DeskView {
  desk: PictureView | null;
  sticker: Sprite | null;
  chair: PictureView | null;
  key: string;
}

/**
 * Keeps no state of its own beyond the drawing objects: every tick it reads the simulation and
 * redraws what changed. Nothing here decides anything.
 */
export class Renderer {
  readonly root = new Container();

  private sky = new Graphics();
  private flybyG = new Graphics();
  private layer = new Container();
  private catG = new Graphics();
  /** Things done to the agents: falling keys, hoses, the pointer. */
  private abuse = new Graphics();
  /** Moves every frame, not every tick. */
  private thrownG = new Graphics();
  private fx = new Graphics();
  private dark = new Graphics();
  private grid = new Graphics();
  private bubbles = new Container();
  /** Speech goes above the status icons, so a neighbour's icon never covers the words. */
  private speech = new Container();
  private labels = new Container();
  private notice: Text;
  private status: Text;

  private actors = new Map<Actor, ActorView>();
  private desks = new Map<Desk, DeskView>();
  private moving: { view: PictureView; colors: Colors }[] = [];
  private balls: { g: Graphics; table: PlacedProp }[] = [];
  private clocks: PlacedProp[];
  private rigs: ReadonlyMap<string, Rig>;
  private resolution = 1;
  private skyKey = '';

  constructor(
    private sim: Sim,
    private opts: RenderOptions,
  ) {
    const room = sim.room;
    const { art } = opts;
    this.rigs = new Map([...art.rigs].map(([ref, r]) => [ref, r.rig]));
    const floor = new Graphics();
    drawSurfaces(floor, room);
    // Rugs lie under everything; what hangs on the wall comes next.
    const onWall = new Container();
    for (const layer of ['flat', 'wall'] as const) {
      for (const p of room.props) {
        if (p.layer !== layer) continue;
        const found = furnitureView(art, p, room.wallH);
        if (!found) continue;
        found.view.draw({}, found.colors, sim.frame);
        onWall.addChild(...found.view.parts);
        if (found.view.moving) this.moving.push(found);
      }
    }
    this.clocks = room.props.filter((p) => p.art?.drawn === 'clock');

    this.layer.sortableChildren = true;
    this.notice = makeText('', 9, 1, true);
    this.notice.position.set(room.w / 2, Math.round(room.h * 0.55));
    this.status = makeText('', 7, 1, true);
    this.status.position.set(room.w / 2, room.h - 14);
    this.dark.visible = false;
    this.grid.visible = false;
    this.catG.visible = false;
    this.layer.addChild(this.catG);
    this.root.addChild(
      floor,
      onWall,
      this.sky,
      this.flybyG,
      this.layer,
      this.abuse,
      this.thrownG,
      this.labels,
      this.fx,
      this.dark,
      this.bubbles,
      this.speech,
      this.notice,
      this.status,
      this.grid,
    );

    for (const desk of sim.desks) {
      const chair = art.chair && new PictureView(art.chair.layers, art.chair.sheet, desk.spot);
      chair?.draw({}, {}, 0);
      const view = art.desk && new PictureView(art.desk.layers, art.desk.sheet, desk.spot);
      for (const part of [...(chair?.parts ?? []), ...(view?.parts ?? [])]) this.layer.addChild(part);
      let sticker: Sprite | null = null;
      if (art.desk?.sticker) {
        const { x, y } = art.desk.sticker;
        sticker = new Sprite();
        sticker.position.set(desk.spot.x + x - 3, desk.spot.y + y - 3);
        sticker.zIndex = Math.max(...(view?.parts ?? []).map((p) => p.zIndex)) + 0.5;
        this.layer.addChild(sticker);
      }
      this.desks.set(desk, { desk: view, sticker, chair, key: '' });
    }

    for (const p of room.props) {
      if (p.layer !== 'floor') continue;
      const found = furnitureView(art, p, room.wallH);
      if (found) {
        found.view.draw({}, found.colors, sim.frame);
        for (const part of found.view.parts) this.layer.addChild(part);
        if (found.view.moving) this.moving.push(found);
      }
      if (p.kind === 'pingpong') {
        const g = new Graphics();
        g.zIndex = p.y + 16;
        g.visible = false;
        this.layer.addChild(g);
        this.balls.push({ g, table: p });
      }
      const texture = p.kind === 'image' && p.def.src ? this.opts.images.get(p.def.src) : undefined;
      if (texture) {
        const sprite = new Sprite(texture);
        sprite.position.set(p.x, p.y);
        sprite.zIndex = p.def.z ?? p.y + texture.height;
        this.layer.addChild(sprite);
      }
    }
    this.tick();
  }

  /** Text is drawn at screen resolution so it stays sharp when the room is scaled up. */
  setResolution(resolution: number): void {
    this.resolution = resolution;
    this.notice.resolution = resolution;
    this.status.resolution = resolution;
    for (const view of this.actors.values()) {
      view.label.resolution = resolution;
      view.sayText.resolution = resolution;
    }
  }

  tick(): void {
    const { sim } = this;
    this.refreshSky();
    this.abuse.clear();
    this.syncActors();
    const mixed = mixedTools([...this.actors.keys()].map((a) => a.view.tool));
    for (const [a, view] of this.actors) this.drawActor(a, view, mixed);
    this.spreadLabels();

    for (const [desk, view] of this.desks) {
      if (view.desk) view.desk.visible = desk.visible;
      if (view.chair) view.chair.visible = desk.visible;
      if (view.sticker) view.sticker.visible = desk.visible && desk.look.occupied;
      const s = desk.look;
      const key = `${s.occupied}|${s.agent}|${s.cups}|${s.cobweb}|${s.glow}|${s.chained}`;
      if (key !== view.key) {
        view.key = key;
        view.desk?.draw(deskVars(s), {}, sim.frame);
        if (view.sticker) {
          view.sticker.texture = logoOf(this.opts.art.logos, s.agent, s.glow === null ? 'sticker' : 'lit');
          view.sticker.tint = s.glow ?? 0xffffff;
        }
      }
    }

    if (sim.frame % 3 === 0) for (const { view, colors } of this.moving) view.draw({}, colors, sim.frame);
    // A rally needs two.
    for (const { g, table } of this.balls) {
      const players = [...sim.actors.values()].filter((a) => !a.moving && a.dest.prop === table);
      g.visible = players.length >= 2;
      if (g.visible) drawBall(g, table, sim.frame);
    }

    this.drawCat();
    const flyby = sim.flyby.current;
    if (flyby) drawFlyby(this.flybyG, sim.flyby.panes, flyby.kind, Math.round(flyby.x), sim.flyby.y, sim.frame);
    else this.flybyG.clear();
    this.drawDark();

    if (this.opts.notices) {
      this.status.text = sim.online ? '' : sim.everConnected ? 'connection lost, retrying…' : 'connecting…';
      this.notice.text = sim.online && sim.actors.size === 0 ? "Nobody's in yet" : '';
    }
  }

  /** Whoever is walking keeps their name at their feet: it would only jump about. */
  private spreadLabels(): void {
    const still = [...this.actors].filter(([a]) => !a.moving && !a.draw.fallen && !a.draw.carried);
    const places = spread(
      still.map(([a, { label }]) => ({ x: label.x, y: label.y, w: label.width, seated: a.draw.pose.seated })),
    );
    still.forEach(([, { label }], i) => {
      label.position.set(places[i]!.x, places[i]!.y);
    });
  }

  private syncActors(): void {
    for (const [a, view] of this.actors) {
      if (this.sim.actors.get(a.view.id) === a) continue;
      view.body.destroy();
      for (const node of [view.helpers, view.bubble]) node.destroy({ children: true });
      for (const node of [view.sayBox, view.sayText, view.label]) node.destroy();
      this.actors.delete(a);
    }
    for (const a of this.sim.actors.values()) {
      if (this.actors.has(a)) continue;
      const view: ActorView = {
        look: this.lookOf(a),
        lookKey: '',
        body: new CharacterView(this.opts.art),
        helpers: new Container(),
        legs: new Graphics(),
        bodies: HELPER_OFFSETS.map(() => new Sprite()),
        bubble: new Container(),
        bubbleBox: new Graphics(),
        thought: new Sprite(),
        bubbleKey: '',
        sayBox: new Graphics(),
        sayText: makeText('', 7, this.resolution, false),
        sayKey: '',
        label: makeText(a.view.name, 7, this.resolution, true),
      };
      view.helpers.addChild(view.legs, ...view.bodies);
      view.bubble.addChild(view.bubbleBox, view.thought);
      view.thought.position.set(-3, -13);
      view.bubble.visible = false;
      view.sayBox.visible = false;
      view.sayText.visible = false;
      this.layer.addChild(view.helpers, view.body.root);
      this.labels.addChild(view.label);
      this.bubbles.addChild(view.bubble);
      this.speech.addChild(view.sayBox, view.sayText);
      this.actors.set(a, view);
    }
  }

  private drawActor(a: Actor, view: ActorView, mixed: boolean): void {
    const d = a.draw;
    const { px, py } = d;

    // Renamed or recoloured without a restart; and which agent it is, once the room has more than one kind.
    const label = labelFor(a.view.name, a.view.tool, mixed);
    if (view.label.text !== label) view.label.text = label;
    const lookKey = `${a.view.color}|${JSON.stringify(a.view.look)}`;
    if (lookKey !== view.lookKey) {
      view.lookKey = lookKey;
      view.look = this.lookOf(a);
    }

    view.body.draw(view.look, d.pose);
    const body = view.body.root;
    body.rotation = d.fallen ? Math.PI / 2 : 0;
    body.position.set(d.fallen ? px - 10 : px, d.fallen ? py - 4 : py);
    body.zIndex = py;
    body.scale.set(1, d.squashed ? 0.8 : 1);
    if (d.carried) {
      body.position.set(px, py - 9);
      body.zIndex = 999;
      this.abuse.rect(px - 4, py - 1, 8, 2).fill({ color: 0x000000, alpha: 0.2 });
      drawPointer(this.abuse, px + 2, py - 33);
    }
    if (d.esc !== null) {
      drawEscKey(this.abuse, px, py - Math.round(d.tall * 0.8) - Math.round((1 - d.esc) * 80));
    }
    if (d.splat) {
      const top = py - d.tall;
      this.abuse
        .rect(px - 3, top + 4, 7, 3)
        .rect(px - 2, top + 3, 5, 5)
        .fill(0xd62828);
      this.abuse
        .rect(px - 2, top + 8, 1, 2)
        .rect(px + 2, top + 8, 1, 1)
        .fill(0xb81d24);
      this.abuse
        .rect(px - 1, top + 4, 1, 1)
        .rect(px + 1, top + 6, 1, 1)
        .fill(0xf7d08a);
    }
    if (d.drained) drawVacuum(this.abuse, px, py - d.tall - 1, a.frame);

    view.label.position.set(px, py + d.labelY);

    const { logos } = this.opts.art;
    view.legs.clear();
    view.bodies.forEach((helper, i) => {
      helper.visible = i < d.helpers;
      if (!helper.visible) return;
      const x = a.home.x + HELPER_OFFSETS[i]!.x;
      const y = a.home.y + HELPER_OFFSETS[i]!.y;
      const frame = a.frame + i * 2;
      drawLegs(view.legs, x, y, view.look.shirt);
      helper.texture = logoOf(logos, a.view.tool, frame % 8 < 4 ? 'helper-0' : 'helper-1');
      helper.position.set(x - 3, y - (frame % 6 < 3 ? 10 : 11));
    });
    view.helpers.zIndex = a.home.y + 14;

    view.sayBox.visible = d.talking;
    view.sayText.visible = d.talking;
    if (d.talking) {
      if (view.sayText.text !== a.sayText) view.sayText.text = a.sayText;
      const w = Math.ceil(view.sayText.width) + 6;
      const h = Math.max(11, Math.ceil(view.sayText.height) + 2);
      const boxX = Math.max(2, Math.min(this.sim.room.w - w - 2, px - Math.floor(w / 2)));
      const key = `${a.sayText}|${boxX - px}|${a.sayLift}`;
      if (key !== view.sayKey) {
        view.sayKey = key;
        drawSpeech(view.sayBox, boxX - px, w, h, a.sayLift);
      }
      view.sayBox.position.set(px, py - d.headTop);
      view.sayText.position.set(boxX + 3, py - d.headTop - h - 2 - a.sayLift);
    }

    const key = d.icon ? `${d.icon}|${d.urgent}|${a.view.tool}` : '';
    if (key !== view.bubbleKey) {
      view.bubbleKey = key;
      view.bubble.visible = d.icon !== null;
      if (d.icon) drawBubble(view.bubbleBox, d.icon, d.urgent);
      view.thought.visible = d.icon?.startsWith('dots') ?? false;
      if (d.icon && view.thought.visible) {
        view.thought.texture = logoOf(logos, a.view.tool, d.icon.replace('dots', 'think-') as LogoFrame);
      }
    }
    view.bubble.position.set(px, py - d.headTop);
  }

  private lookOf(a: Actor): CharacterLook {
    return makeLook(a.view.id, a.view.color, a.view.look, this.opts.rig, this.rigs);
  }

  private drawCat(): void {
    const cat = this.sim.cat.cat;
    this.catG.visible = cat !== null;
    if (!cat) return;
    const sitting = cat.phase === 'sit';
    drawCat(this.catG, cat.color, cat.frame, sitting, cat.dir);
    this.catG.position.set(Math.round(cat.x), Math.round(cat.y));
    this.catG.zIndex = sitting ? cat.desk.spot.y + 17 : Math.round(cat.y);
  }

  private drawDark(): void {
    const { blackout, room } = this.sim;
    this.dark.visible = blackout.dark;
    if (!blackout.dark) return;
    this.dark.clear();
    this.dark
      .rect(-room.bleed.x, -room.bleed.y, room.w + room.bleed.x * 2, room.h + room.bleed.y * 2)
      .fill({ color: 0x05050a, alpha: 0.9 });
    for (const e of blackout.eyes)
      this.dark
        .rect(e.x - 3, e.y, 1, 2)
        .rect(e.x + 2, e.y, 1, 2)
        .fill(0xffffff);
  }

  private refreshSky(): void {
    const d = this.sim.date();
    const key = `${d.getHours()}:${d.getMinutes()}`;
    if (key === this.skyKey) return;
    this.skyKey = key;
    this.sky.clear();
    drawSky(this.sky, this.sim.flyby.panes, d);
    for (const c of this.clocks) drawClock(this.sky, c.x, c.y, d);
  }

  frame(): void {
    this.fx.clear();
    for (const p of this.sim.particles) {
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      if (p.kind === 'z')
        this.fx
          .rect(x, y, 3, 1)
          .rect(x + 1, y + 1, 1, 1)
          .rect(x, y + 2, 3, 1)
          .fill(p.color);
      else this.fx.rect(x, y, 1, 1).fill(p.color);
    }
    this.thrownG.clear();
    for (const t of this.sim.throws.flying) drawThrown(this.thrownG, t.kind, t.x, t.y, t.step);
  }

  /** Shows where people cannot walk, and every place they can be sent to. For room authors. */
  showGrid(on: boolean): void {
    const { room } = this.sim;
    this.grid.visible = on;
    this.grid.clear();
    if (!on) return;
    for (let y = 0; y <= room.h; y += CELL) {
      for (let x = 0; x <= room.w; x += CELL) {
        if (y > room.wallH && !room.walkable({ x, y }))
          this.grid.rect(x, y, 1, 1).fill({ color: 0xe5383b, alpha: 0.7 });
      }
    }
    for (const s of room.spots) this.grid.rect(s.x - 1, s.y - 1, 3, 3).fill(s.role === 'seat' ? 0x2f80ed : 0xf2c94c);
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
