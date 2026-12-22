import { type Art, LineBook, Room, World } from '@agents-coworkers/engine';
import { GAGS, type RoomDef } from '@agents-coworkers/protocol';
import { Graphics, type Texture } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { Application } from '../../pixi';
import { anchorOf, boxOf, type Item, itemAt, type SizeOf } from './model';

const QUIET = Object.fromEntries(GAGS.map((g) => [g, false])) as Record<(typeof GAGS)[number], boolean>;
const SELECTED = 0xd97757;
const SPOT_COLOR = 0x4fc3f7;
const DESK_COLOR = 0xffd166;

export interface CanvasHooks {
  pick(item: Item | null): void;
  /** (x, y) is the item's new anchor, in room pixels. */
  drag(item: Item, x: number, y: number, first: boolean): void;
}

/** Desks and spots get outlines: the office draws them only when somebody uses them. */
export class RoomCanvas {
  private app = new Application();
  private viewport!: Viewport;
  private world: World | null = null;
  private marks = new Graphics();
  private def: RoomDef | null = null;
  private room: Room | null = null;
  private selected: Item | null = null;
  private grabbed: { item: Item; dx: number; dy: number; moved: boolean } | null = null;

  constructor(
    private host: HTMLElement,
    private art: Art,
    private images: ReadonlyMap<string, Texture>,
    private hooks: CanvasHooks,
  ) {}

  async start(): Promise<void> {
    await this.app.init({
      background: 0x14141c,
      resizeTo: this.host,
      antialias: false,
      roundPixels: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    this.host.appendChild(this.app.canvas);
    this.viewport = new Viewport({ events: this.app.renderer.events, ticker: this.app.ticker });
    this.viewport.drag({ mouseButtons: 'middle-right' }).wheel().clampZoom({ minScale: 0.5, maxScale: 12 });
    this.viewport.on('pointerdown', (e) => {
      if (e.button !== 0 || !this.def) return;
      const at = this.viewport.toWorld(e.global);
      const item = itemAt(this.def, at.x, at.y, this.sizeOf);
      this.hooks.pick(item);
      const anchor = item && anchorOf(this.def, item);
      this.grabbed = item && anchor ? { item, dx: anchor.x - at.x, dy: anchor.y - at.y, moved: false } : null;
    });
    this.viewport.on('pointermove', (e) => {
      if (!this.grabbed) return;
      const at = this.viewport.toWorld(e.global);
      this.hooks.drag(this.grabbed.item, at.x + this.grabbed.dx, at.y + this.grabbed.dy, !this.grabbed.moved);
      this.grabbed.moved = true;
    });
    const drop = () => {
      this.grabbed = null;
    };
    this.viewport.on('pointerup', drop);
    this.viewport.on('pointerupoutside', drop);
    this.app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.app.stage.addChild(this.viewport);
    this.app.ticker.add((t) => this.world?.update(t.deltaMS));
    this.app.renderer.on('resize', () => this.viewport.resize(this.app.screen.width, this.app.screen.height));
  }

  readonly sizeOf: SizeOf = (prop) => {
    const placed = this.room?.props.find((p) => p.def === prop);
    if (placed && placed.w > 0 && placed.h > 0) return { w: placed.w, h: placed.h };
    const texture = prop.src ? this.images.get(prop.src) : undefined;
    return { w: prop.w ?? texture?.width ?? 24, h: prop.h ?? texture?.height ?? 24 };
  };

  /** A new size fits the room to the window again. */
  show(def: RoomDef, selected: Item | null): string[] {
    const resized = !this.def || this.def.size.w !== def.size.w || this.def.size.h !== def.size.h;
    this.def = def;
    this.selected = selected;
    this.room = new Room(def, this.art.catalogue);
    if (this.world) {
      this.viewport.removeChild(this.world.root);
      this.world.destroy();
    }
    this.world = World.live({
      art: this.art,
      room: this.room,
      roomRef: `@${def.id}`,
      lines: new LineBook([]),
      gags: QUIET,
      pace: 1,
      rig: 'human',
      images: this.images,
      notices: false,
    });
    this.world.setResolution(this.viewport.scale.x * (window.devicePixelRatio || 1));
    this.viewport.addChildAt(this.world.root, 0);
    if (!this.marks.parent) this.viewport.addChild(this.marks);
    if (resized) {
      this.viewport.resize(this.app.screen.width, this.app.screen.height, def.size.w, def.size.h);
      this.viewport.fit(true, def.size.w * 1.05, def.size.h * 1.05);
      this.viewport.moveCenter(def.size.w / 2, def.size.h / 2);
    }
    this.mark();
    return this.room.problems;
  }

  setImages(images: ReadonlyMap<string, Texture>): void {
    this.images = images;
  }

  private mark(): void {
    const g = this.marks.clear();
    const def = this.def;
    if (!def) return;
    const line = 1 / Math.max(1, this.viewport.scale.x);
    g.rect(0, 0, def.size.w, def.size.h).stroke({ color: 0xffffff, alpha: 0.25, width: line });
    def.desks.forEach((d, i) => {
      const b = boxOf(def, { type: 'desk', index: i }, this.sizeOf)!;
      g.rect(b.x, b.y, b.w, b.h).stroke({ color: DESK_COLOR, alpha: d.spare ? 0.4 : 0.8, width: line });
    });
    for (const s of def.spots) g.circle(s.x, s.y, 3).fill({ color: SPOT_COLOR, alpha: 0.8 });
    for (const r of def.blocked) g.rect(r.x, r.y, r.w, r.h).fill({ color: 0xe5383b, alpha: 0.15 });
    if (this.selected) {
      const b = boxOf(def, this.selected, this.sizeOf);
      if (b) g.rect(b.x - 1, b.y - 1, b.w + 2, b.h + 2).stroke({ color: SELECTED, width: line * 2 });
    }
  }

  destroy(): void {
    this.world?.destroy();
    // Before the app: the viewport unhooks itself from the app's ticker, which the app destroys first.
    this.viewport.destroy({ children: true });
    this.app.destroy(true, { children: true });
  }
}
