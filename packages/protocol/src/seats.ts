import type { DeskDef } from './room.ts';

/** Desks one behind the other are a column; columns are counted left to right. */
export function deskColumns(desks: readonly Pick<DeskDef, 'x'>[]): { columns: number; of: number[] } {
  const xs = [...new Set(desks.map((d) => d.x))].sort((a, b) => a - b);
  return { columns: Math.max(1, xs.length), of: desks.map((d) => xs.indexOf(d.x)) };
}

/**
 * The seat for a new session, given those taken: an index into the room's desks, or past their end
 * for a standing place. Each person has a column of desks, so their agents sit together; extra
 * sessions spill over, then stand. The server hands seats out, so every display has the same ones.
 */
export function chooseSeat(desks: readonly DeskDef[], personId: number, taken: ReadonlySet<number>): number {
  const { columns, of } = deskColumns(desks);
  const own = (((personId - 1) % columns) + columns) % columns;
  const free = desks.map((_, i) => i).filter((i) => !taken.has(i));
  // Their own column first, then a desk that is already standing there, then one brought in for them.
  const desk = free.find((i) => of[i] === own) ?? free.find((i) => desks[i]!.spare !== true) ?? free[0];
  if (desk !== undefined) return desk;
  let standing = desks.length;
  while (taken.has(standing)) standing++;
  return standing;
}
