import { hex, shade } from '../../art/color';
import type { Rect } from '../../room/props';
import type { Room } from '../../room/room';
import type { FlybyKind } from '../../sim/types';
import { type G, R } from './base';

/**
 * The bare room: ceiling, back wall, skirting and floor. It carries on well
 * past the room itself, so a window of another shape shows more wall and
 * floor instead of empty bars.
 */
export function drawSurfaces(g: G, room: Room): void {
  const { w, h, wallH, bleed } = room;
  const { wall, floor } = room.def.surfaces;
  const left = -bleed.x;
  const wide = w + bleed.x * 2;
  const wallColor = hex(wall.color);
  const trim = hex(wall.trim);
  const skirting = hex(wall.skirting);

  R(g, left, -bleed.y, wide, bleed.y, trim);
  R(g, left, 0, wide, wallH, wallColor);
  if (wall.style === 'brick') {
    const mortar = hex(wall.alt);
    for (let y = 5; y < wallH - 5; y += 6) R(g, left, y, wide, 1, mortar);
    for (let row = 0; row * 6 + 5 < wallH - 5; row++) {
      const offset = row % 2 === 0 ? 0 : 8;
      for (let x = Math.floor(left / 16) * 16 + offset; x < w + bleed.x; x += 16) R(g, x, row * 6 + 6, 1, 5, mortar);
    }
  }
  R(g, left, 0, wide, 5, trim);
  R(g, left, wallH - 5, wide, 5, skirting);
  R(g, left, wallH - 5, wide, 1, shade(skirting, 0.18));

  const base = hex(floor.color);
  const alt = hex(floor.alt);
  R(g, left, wallH, wide, h - wallH + bleed.y, base);
  if (floor.style === 'tiles') {
    for (let ty = 0; ty * 16 + wallH < h + bleed.y; ty++) {
      for (let tx = left / 16; tx * 16 < w + bleed.x; tx++) {
        if (((tx + ty) & 1) === 0) R(g, tx * 16, wallH + ty * 16, 16, 16, alt);
      }
    }
  } else if (floor.style === 'planks') {
    for (let row = 0; row * 12 + wallH < h + bleed.y; row++) {
      const y = wallH + row * 12;
      R(g, left, y + 11, wide, 1, alt);
      const offset = (row * 28) % 64;
      for (let x = Math.floor(left / 64) * 64 + offset; x < w + bleed.x; x += 64) R(g, x, y, 1, 11, alt);
    }
  }
  R(g, left, wallH, wide, 3, 0x000000, 0.18);
}

/** Draws rectangles only where they fall inside one of the given panes. */
function clipper(g: G, panes: readonly Rect[], ox: number, oy: number) {
  return (rx: number, ry: number, w: number, h: number, color: number) => {
    for (const p of panes) {
      const x0 = Math.max(ox + rx, p.x);
      const x1 = Math.min(ox + rx + w, p.x + p.w);
      const y0 = Math.max(oy + ry, p.y);
      const y1 = Math.min(oy + ry + h, p.y + p.h);
      if (x1 > x0 && y1 > y0) R(g, x0, y0, x1 - x0, y1 - y0, color);
    }
  };
}

export function drawSky(g: G, panes: readonly Rect[], date: Date): void {
  const hour = date.getHours() + date.getMinutes() / 60;
  const night = hour < 6 || hour >= 20.5;
  const dusk = !night && (hour < 7.5 || hour >= 18);
  const sky = night ? 0x1d2540 : dusk ? 0xf4a261 : 0x8ecae6;

  for (const pane of panes) {
    const { x, y, w, h } = pane;
    const C = clipper(g, [pane], x, y);
    R(g, x, y, w, h, sky);
    // The sun or moon sits towards the right; clouds and skyline repeat along a wide window.
    const sx = w - 24;
    if (night) {
      for (let ox = 0; ox < w; ox += 80) {
        for (const [dx, dy] of [
          [8, 6],
          [22, 14],
          [35, 5],
          [48, 18],
          [60, 9],
          [71, 22],
          [15, 25],
        ] as const) {
          C(ox + dx, dy, 1, 1, 0xffffff);
        }
      }
      C(sx + 3, 4, 5, 7, 0xfdf6c9);
      C(sx + 2, 5, 7, 5, 0xfdf6c9);
      C(sx + 4, 6, 2, 2, 0xe6dca8);
    } else {
      if (dusk) C(0, 20, w, h - 20, 0xe76f51);
      C(sx, dusk ? 16 : 5, 8, 8, dusk ? 0xffd166 : 0xfff3b0);
      const cloud = dusk ? 0xfbd1b7 : 0xffffff;
      for (let ox = 0; ox + 48 <= sx + 8 || ox === 0; ox += 80) {
        C(ox + 10, 8, 18, 4, cloud);
        C(ox + 14, 5, 10, 3, cloud);
        C(ox + 34, 18, 14, 3, cloud);
      }
    }
    const city = night ? 0x141a2e : dusk ? 0x7a4b4b : 0x6d9ab5;
    const lit = night ? 0xffd166 : city;
    for (let ox = 0; ox < w; ox += 80) {
      for (const [bx, bw, bh] of [
        [0, 12, 10],
        [12, 9, 16],
        [21, 14, 8],
        [35, 8, 13],
        [43, 16, 6],
        [59, 10, 15],
        [69, 11, 9],
      ] as const) {
        C(ox + bx, h - bh, bw, bh, city);
        for (let wy = 2; wy < bh - 2; wy += 3) {
          for (let wx = 2; wx < bw - 1; wx += 3) {
            if ((bx + wx * 7 + wy * 3) % 5 < 2) C(ox + bx + wx, h - bh + wy, 1, 1, lit);
          }
        }
      }
    }
    const parts = Math.max(1, Math.round(w / 40));
    for (let k = 1; k < parts; k++) R(g, x + Math.round((w * k) / parts) - 1, y, 2, h, 0xfbf8f0);
    R(g, x, y + Math.floor(h / 2), w, 1, 0xfbf8f0);
  }
}

/** Face centred on (cx, cy). */
export function drawClock(g: G, cx: number, cy: number, date: Date): void {
  const hour = date.getHours() + date.getMinutes() / 60;
  g.circle(cx, cy, 8).fill(0x3d4451);
  g.circle(cx, cy, 6.5).fill(0xfdfdf5);
  const hand = (turn: number, len: number, color: number) => {
    const a = turn * Math.PI * 2 - Math.PI / 2;
    g.moveTo(cx, cy)
      .lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len)
      .stroke({ width: 1, color });
  };
  hand((hour % 12) / 12, 3.5, 0x26222e);
  hand(date.getMinutes() / 60, 5.5, 0xe5383b);
}

/** Visible only through the windows. */
export function drawFlyby(g: G, panes: readonly Rect[], kind: FlybyKind, x: number, y: number, frame: number): void {
  g.clear();
  const C = clipper(g, panes, x, y);
  if (kind === 'plane') {
    C(0, 2, 12, 3, 0xf4f4f4);
    C(12, 3, 2, 2, 0xf4f4f4);
    C(4, 0, 3, 2, 0xd0d5db);
    C(4, 5, 3, 2, 0xd0d5db);
    C(0, 0, 2, 2, 0xe5383b);
    C(9, 3, 2, 1, 0x56ccf2);
    C(-10, 3, 9, 1, 0xffffff);
  } else if (kind === 'ufo') {
    C(3, 0, 6, 3, 0x9bf6ff);
    C(0, 3, 12, 3, 0xb5b5c0);
    C(1, 6, 10, 1, 0x7b848f);
    const lit = frame % 4 < 2;
    C(2, 4, 1, 1, lit ? 0xffd166 : 0xe5383b);
    C(6, 4, 1, 1, lit ? 0xe5383b : 0xffd166);
    C(9, 4, 1, 1, lit ? 0xffd166 : 0xe5383b);
    if (frame % 6 < 3) C(4, 7, 4, 6, 0xcaffbf);
  } else {
    const flap = frame % 4 < 2 ? -3 : -1;
    C(0, 2, 10, 6, 0xffafcc);
    C(9, 3, 4, 4, 0xffafcc);
    C(13, 4, 1, 2, 0xff8fab);
    C(11, 4, 1, 1, 0x26222e);
    C(10, 2, 1, 1, 0xff8fab);
    C(3, flap, 4, 3, 0xffffff);
    C(1, 8, 2, 2, 0xff8fab);
    C(7, 8, 2, 2, 0xff8fab);
    C(-2, 3, 2, 1, 0xff8fab);
  }
}
