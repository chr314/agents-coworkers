import { CLAIM_CODE_S, type Me, type NewPerson, type Static } from '@agents-coworkers/protocol';
import type { Ctx } from '../context.ts';
import { fail } from '../lib/errors.ts';
import { mainOffice } from '../offices/main.ts';
import { ownerlessWithout } from '../offices/owners.ts';
import { type OfficeRow, toRef } from '../offices/store.ts';
import { newFullName, newUsername } from './names.ts';
import { type AccountRow, toAccount } from './store.ts';

export function homeOf(ctx: Ctx, account: AccountRow): OfficeRow | null {
  const offices = ctx.offices.of(account.id);
  return offices.find((o) => o.office.id === account.homeOfficeId)?.office ?? offices[0]?.office ?? null;
}

export function meOf(ctx: Ctx, account: AccountRow): Me {
  const home = homeOf(ctx, account);
  return {
    account: toAccount(account),
    memberships: ctx.offices.of(account.id).map(({ office, membership }) => ({
      office: toRef(office),
      role: membership.role,
      showAgents: membership.showAgents,
    })),
    home: home ? toRef(home) : null,
  };
}

export function newAccount(ctx: Ctx, you: Static<typeof NewPerson>, admin = false): AccountRow {
  const name = newUsername(ctx, you.name, 'you.name', null);
  const fullName = newFullName(ctx, you.fullName ?? null, 'you.fullName', null);
  return ctx.accounts.create({ name, fullName, color: you.color, look: you.look ?? null, admin }, ctx.now());
}

export function claimCode(ctx: Ctx): string | null {
  ctx.accounts.dropCodes('claim');
  if (ctx.accounts.hasAdmin()) return null;
  return ctx.accounts.createCode('claim', {}, CLAIM_CODE_S, ctx.now());
}

export function claim(ctx: Ctx, current: AccountRow | null, you: Static<typeof NewPerson> | undefined): AccountRow {
  const { accounts, offices, now } = ctx;
  return ctx.db.transaction(() => {
    let account: AccountRow;
    if (current) account = accounts.update(current.id, { admin: true })!;
    else if (you) account = newAccount(ctx, you, true);
    else return fail(400, 'invalid', 'Pick a name first', ['you: needed when not signed in']);
    const main = mainOffice(ctx);
    if (main) offices.join(account.id, main.id, 'owner', now());
    accounts.dropCodes('claim');
    return account;
  });
}

export function deleteAccount(ctx: Ctx, accountId: number, stranded: (office: OfficeRow) => string): void {
  const office = ownerlessWithout(ctx, accountId);
  if (office) fail(409, 'last_owner', stranded(office));
  ctx.accounts.remove(accountId);
  ctx.streams.recheck();
  ctx.live.dropPerson(null, accountId, ctx.now());
}
