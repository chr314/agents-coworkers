import type { Gag, Scene, ServerMessage } from '@agents-coworkers/protocol';
import type { Container, Texture } from 'pixi.js';
import type { Art } from './art';
import type { LineBook } from './lines/lines';
import { Renderer } from './render/renderer';
import type { Room } from './room/room';
import { capture, replay } from './sim/capture';
import { type DebugEvent, Sim } from './sim/sim';

export interface Setting {
  art: Art;
  /** Built with `art.catalogue`. */
  room: Room;
  roomRef: string;
  lines: LineBook;
  gags: Record<Gag, boolean>;
  pace: number;
  /** See `SimOptions`. */
  seed?: string;
  rig: string;
  /** Pictures for the room's `image` props, by file name. */
  images: ReadonlyMap<string, Texture>;
  /** Off where nothing is connected, as in the room editor: no "connecting…" or "Nobody's in yet". */
  notices?: boolean;
}

/** The character under the pointer, and whose it is. */
export interface PersonHit {
  agentId: string;
  personId: number;
  name: string;
}

/** One office on screen: a simulation and the renderer that draws it. All the page deals with. */
export class World {
  private view: Renderer;
  private gridShown = false;

  private constructor(
    readonly sim: Sim,
    setting: Setting,
  ) {
    this.view = new Renderer(sim, {
      art: setting.art,
      rig: setting.rig,
      images: setting.images,
      notices: setting.notices ?? true,
    });
  }

  static live(setting: Setting): World {
    return new World(new Sim(setting), setting);
  }

  /** `setting.room` must be the room it was taken in. */
  static replay(scene: Scene, setting: Setting): World {
    return new World(replay(scene, setting), setting);
  }

  get root(): Container {
    return this.view.root;
  }

  get room(): Room {
    return this.sim.room;
  }

  setResolution(resolution: number): void {
    this.view.setResolution(resolution);
  }

  setOnline(online: boolean): void {
    this.sim.setOnline(online);
  }

  apply(msg: ServerMessage): void {
    this.sim.apply(msg);
  }

  update(dtMs: number): void {
    if (this.sim.update(dtMs) > 0) this.view.tick();
    this.view.frame();
  }

  capture(): Scene {
    return capture(this.sim);
  }

  /** The one in front, when several overlap. */
  personAt(x: number, y: number): PersonHit | null {
    let found: PersonHit | null = null;
    let front = Number.NEGATIVE_INFINITY;
    for (const a of this.sim.present()) {
      const { px, py, tall } = a.draw;
      if (Math.abs(x - px) > 9 || y > py + 3 || y < py - tall - 4 || py <= front) continue;
      front = py;
      found = { agentId: a.view.id, personId: a.view.personId, name: a.view.name };
    }
    return found;
  }

  /** An office event now, from the browser console: office.debug('cat'); 'grid' shows where people can walk. */
  debug(event: DebugEvent | 'grid'): void {
    if (event === 'grid') {
      this.gridShown = !this.gridShown;
      this.view.showGrid(this.gridShown);
    } else {
      this.sim.debug(event);
    }
  }

  destroy(): void {
    this.view.destroy();
  }
}
