import { type PersonHit, type Setting, World } from '@agents-coworkers/engine';
import type { Scene } from '@agents-coworkers/protocol';
import { Application } from '../pixi';

export class Stage {
  readonly world: World;
  private replay: World | null = null;

  private constructor(
    readonly app: Application,
    readonly setting: Setting,
  ) {
    this.world = World.live(setting);
    app.stage.addChild(this.world.root);
    this.layout();
    app.renderer.on('resize', () => this.layout());
    app.ticker.add((ticker) => {
      // The live office carries on behind a saved moment.
      this.world.update(ticker.deltaMS);
      this.replay?.update(ticker.deltaMS);
    });
  }

  static async create(host: HTMLElement, setting: Setting): Promise<Stage> {
    const app = new Application();
    await app.init({
      background: 0x14141c,
      resizeTo: host,
      antialias: false,
      roundPixels: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    host.append(app.canvas);
    return new Stage(app, setting);
  }

  /** The art's textures are shared with the other pages and stay loaded. */
  destroy(): void {
    this.show(null);
    this.world.destroy();
    this.app.destroy(true, { children: true });
  }

  get shown(): World {
    return this.replay ?? this.world;
  }

  get replaying(): boolean {
    return this.replay !== null;
  }

  /** Wall and floor are drawn well past the room, so what is left over is more room, not empty bars. */
  layout(): void {
    const { width, height } = this.app.screen;
    for (const w of this.replay ? [this.world, this.replay] : [this.world]) {
      const scale = Math.min(width / w.room.w, height / w.room.h);
      w.root.scale.set(scale);
      w.root.position.set(Math.round((width - w.room.w * scale) / 2), 0);
      w.setResolution(scale * (window.devicePixelRatio || 1));
    }
  }

  show(scene: Scene | null, setting?: Setting): void {
    if (this.replay) {
      this.app.stage.removeChild(this.replay.root);
      this.replay.destroy();
      this.replay = null;
    }
    if (scene && setting) {
      this.replay = World.replay(scene, setting);
      this.app.stage.addChild(this.replay.root);
    }
    this.world.root.visible = this.replay === null;
    this.layout();
  }

  /** Only the live office can be clicked. */
  personAt(clientX: number, clientY: number): PersonHit | null {
    if (this.replay) return null;
    const { root } = this.world;
    const scale = root.scale.x;
    return this.world.personAt((clientX - root.x) / scale, (clientY - root.y) / scale);
  }

  screenshot(): void {
    const shown = this.shown;
    const dpr = this.app.renderer.resolution;
    const out = document.createElement('canvas');
    out.width = Math.round(shown.room.w * shown.root.scale.x * dpr);
    out.height = Math.round(shown.room.h * shown.root.scale.y * dpr);
    const ctx = out.getContext('2d');
    if (!ctx) return;
    // Draw and copy in one go, before the browser clears the frame.
    this.app.renderer.render(this.app.stage);
    const x = Math.round(shown.root.x * dpr);
    const y = Math.round(shown.root.y * dpr);
    ctx.drawImage(this.app.canvas as HTMLCanvasElement, x, y, out.width, out.height, 0, 0, out.width, out.height);
    out.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `office-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    }, 'image/png');
  }
}
