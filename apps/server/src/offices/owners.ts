import type { Ctx } from '../context.ts';
import type { OfficeRow } from './store.ts';

/**
 * Whether taking `accountId` out of the owners (leaving, or becoming a member) would leave the
 * office with people in it and nobody to run it.
 */
export function leavesNoOwner({ offices }: Ctx, officeId: string, accountId: number, leaving: boolean): boolean {
  if (offices.membership(accountId, officeId)?.role !== 'owner' || offices.ownerCount(officeId) > 1) return false;
  return offices.memberCount(officeId) - (leaving ? 1 : 0) > 0;
}

export function ownerlessWithout(ctx: Ctx, accountId: number): OfficeRow | null {
  return ctx.offices.of(accountId).find(({ office }) => leavesNoOwner(ctx, office.id, accountId, true))?.office ?? null;
}
