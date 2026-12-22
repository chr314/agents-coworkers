import type { Ctx } from '../context.ts';
import type { OfficeRow } from '../offices/store.ts';

// Everything that takes access away. What was made with a token (browser sign-ins, unused links)
// goes with it in the database, by foreign key; the calls here also end what is open right now.

/** Ends a computer's token; `connectedThrough` also those of the computers connected through it. */
export function revokeComputer(ctx: Ctx, accountId: number, tokenId: number, connectedThrough: boolean): boolean {
  const all = ctx.accounts.tokens(accountId);
  if (!all.some((t) => t.id === tokenId)) return false;
  const gone = new Set([tokenId]);
  // A token is always newer than the one it came from, and the list is in the order they were made.
  if (connectedThrough) for (const t of all) if (t.via !== null && gone.has(t.via)) gone.add(t.id);
  ctx.db.transaction(() => {
    for (const id of gone) ctx.accounts.removeToken(accountId, id);
  });
  closeOpen(ctx, accountId);
  return true;
}

/** Every browser and every unused link of the account; `computers` its agent tokens as well. */
export function signOutEverywhere(ctx: Ctx, accountId: number, computers: boolean): void {
  ctx.db.transaction(() => {
    ctx.accounts.closeSessions(accountId);
    ctx.accounts.dropCodesOf(accountId);
    if (computers) for (const { id } of ctx.accounts.tokens(accountId)) ctx.accounts.removeToken(accountId, id);
  });
  closeOpen(ctx, accountId);
}

/** Somebody is no longer an owner of the office: the screen links they made and nobody used go too. */
export function endOwnership(ctx: Ctx, office: OfficeRow, accountId: number): void {
  ctx.accounts.dropScreenCodes(office.id, accountId);
}

/** Streams and held chat polls were let in before; they are checked again now. */
export function closeOpen(ctx: Ctx, accountId: number): void {
  ctx.streams.recheck();
  ctx.live.releasePolls(accountId);
}
