import type { Graphics } from 'pixi.js';

export type G = Graphics;

export function R(g: G, x: number, y: number, w: number, h: number, color: number, alpha = 1): void {
  g.rect(x, y, w, h).fill({ color, alpha });
}

export const INK = 0x26222e;

export function pixels(g: G, rows: readonly string[], x: number, y: number, colors: Record<string, number>): void {
  rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      const color = colors[row[rx]!];
      if (color !== undefined) R(g, x + rx, y + ry, 1, 1, color);
    }
  });
}
