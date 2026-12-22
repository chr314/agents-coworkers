import type { Layer } from '@agents-coworkers/protocol';
import { Container, Sprite, Texture } from 'pixi.js';
import type { PlacedProp } from '../room/room';
import { boxOf, colorsOf } from './furniture';
import { type Box, type Colors, len, NO_BOX, type Placed, place, type Vars } from './layout';
import type { Art, Sheet } from './load';
import type { CharacterLook } from './look';
import type { PoseInput } from './rig';

/** Reused from one tick to the next. */
class Sprites {
  readonly root = new Container();
  private pool: Sprite[] = [];

  show(placed: readonly Placed[], sheet: Sheet): void {
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i]!;
      let s = this.pool[i];
      if (!s) {
        s = new Sprite();
        this.pool.push(s);
        this.root.addChild(s);
      }
      s.visible = true;
      s.texture = sheet.textures[p.f] ?? Texture.EMPTY;
      s.position.set(p.x, p.y);
      if (p.w === null && p.h === null) s.scale.set(1);
      else s.setSize(p.w ?? s.texture.width, p.h ?? s.texture.height);
      s.tint = p.tint ?? 0xffffff;
    }
    for (let i = placed.length; i < this.pool.length; i++) this.pool[i]!.visible = false;
  }
}

/** A character's body, feet at (0,0). Position, turn and squash it through `root`. */
export class CharacterView {
  readonly root: Container;
  private sprites = new Sprites();
  private placed: Placed[] = [];

  constructor(private art: Art) {
    this.root = this.sprites.root;
  }

  draw(look: CharacterLook, p: PoseInput): void {
    const r = this.art.rigs.get(look.rig) ?? this.art.rigs.values().next().value;
    this.placed.length = 0;
    if (r) place(r.rig.pieces(p), NO_BOX, r.rig.vars(look, p), look.colors, p.frame, this.placed);
    if (r) this.sprites.show(this.placed, r.sheet);
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}

/**
 * Something drawn from layers of pieces at a point: furniture, or a desk or chair at its seat. Each
 * layer is its own container, sorted at the depth line `z` below the point.
 */
export class PictureView {
  readonly parts: Container[];
  /** Whether anything in it moves, so it needs drawing again as time goes by. */
  readonly moving: boolean;
  private sprites: Sprites[];
  private placed: Placed[] = [];

  constructor(
    private layers: readonly Layer[],
    private sheet: Sheet,
    at: { x: number; y: number },
    private box: Box = NO_BOX,
  ) {
    this.sprites = layers.map(() => new Sprites());
    this.parts = this.sprites.map((s, i) => {
      s.root.position.set(at.x, at.y);
      s.root.zIndex = at.y + len(layers[i]!.z, box.h);
      return s.root;
    });
    this.moving = layers.some((l) => l.pieces.some((p) => p.anim));
  }

  draw(vars: Vars, colors: Colors, tick: number): void {
    this.layers.forEach((layer, i) => {
      this.placed.length = 0;
      place(layer.pieces, this.box, vars, colors, tick, this.placed);
      this.sprites[i]!.show(this.placed, this.sheet);
    });
  }

  set visible(on: boolean) {
    for (const part of this.parts) part.visible = on;
  }

  destroy(): void {
    for (const part of this.parts) part.destroy({ children: true });
  }
}

/** Null for a kind drawn in code or a picture prop. */
export function furnitureView(art: Art, prop: PlacedProp, wallH: number): { view: PictureView; colors: Colors } | null {
  const found = art.furniture.get(prop.kind);
  if (!found || found.kind.drawn) return null;
  const { kind, sheet } = found;
  const layers = kind.layers ?? (kind.art ? [{ z: 0, pieces: kind.art }] : []);
  return { view: new PictureView(layers, sheet, prop, boxOf(prop, wallH)), colors: colorsOf(kind, prop.def.color) };
}
