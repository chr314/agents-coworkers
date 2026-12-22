/** `#rrggbb` as a number; anything else gives the fallback. */
export function hex(color: string, fallback = 0x2f80ed): number {
  const n = /^#[0-9a-f]{6}$/i.test(color) ? Number.parseInt(color.slice(1), 16) : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
}

/** f > 0 lightens, f < 0 darkens, by up to 1. */
export function shade(color: number, f: number): number {
  const to = f > 0 ? 255 : 0;
  const k = Math.abs(f);
  const mix = (c: number) => Math.round(c + (to - c) * k);
  return (mix((color >> 16) & 255) << 16) | (mix((color >> 8) & 255) << 8) | mix(color & 255);
}
