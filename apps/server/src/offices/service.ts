import type { NewPerson, OfficeSettings, Role, Static } from '@agents-coworkers/protocol';
import { endOwnership } from '../auth/revoke.ts';
import { newAccount } from '../auth/service.ts';
import type { AccountRow } from '../auth/store.ts';
import type { Ctx } from '../context.ts';
import { fail, notFound } from '../lib/errors.ts';
import { hash, newSecret } from '../lib/secrets.ts';
import { cleanLine } from '../lib/text.ts';
import { isMain, reservedForServer } from './main.ts';
import { leavesNoOwner } from './owners.ts';
import type { OfficeRow } from './store.ts';

const officeName = (name: string) =>
  cleanLine(name, 60) ?? fail(400, 'invalid', 'Name the office', ['name: needs a letter or two']);

/** Server admins may take an address over from an office that is gone, or the server's own. */
function mayHave(ctx: Ctx, slug: string, by: AccountRow | null, except?: string): boolean {
  const admin = by?.admin ?? false;
  return ctx.offices.slugFree(slug, { except, reuse: admin }) && (admin || !reservedForServer(ctx, slug));
}

export function createOffice(
  ctx: Ctx,
  input: { name: string; slug?: string; owner: AccountRow | null; you?: Static<typeof NewPerson> },
): { office: OfficeRow; account: AccountRow; created: boolean } {
  const { offices, now } = ctx;
  const name = officeName(input.name);
  if (input.slug !== undefined && !mayHave(ctx, input.slug, input.owner))
    fail(409, 'slug_taken', 'That address is taken');
  if (!input.owner && !input.you) fail(400, 'invalid', 'Pick a name for yourself', ['you: needed when not signed in']);
  const made = ctx.db.transaction(() => {
    const account = input.owner ?? newAccount(ctx, input.you!);
    const office = offices.create(
      {
        slug: input.slug ?? offices.suggestSlug(name, (s) => mayHave(ctx, s, input.owner)),
        name,
        createdBy: account.id,
      },
      now(),
    );
    offices.join(account.id, office.id, 'owner', now());
    return { office, account, created: !input.owner };
  });
  if (ctx.config.demo === true) ctx.demo?.open(made.office.id);
  return made;
}

export function updateOffice(
  ctx: Ctx,
  office: OfficeRow,
  by: AccountRow | null,
  body: { name?: string; slug?: string; settings?: OfficeSettings },
): OfficeRow {
  const { offices, live, now } = ctx;
  const patch: Partial<OfficeRow> = {};
  if (body.name !== undefined) patch.name = officeName(body.name);
  if (body.slug !== undefined && body.slug !== office.slug) {
    if (isMain(ctx, office)) fail(409, 'main_office', 'This office lives at the address set by OFFICE_SLUG');
    if (!mayHave(ctx, body.slug, by, office.id)) fail(409, 'slug_taken', 'That address is taken');
    patch.slug = body.slug;
  }
  if (body.settings !== undefined) {
    checkSettings(ctx, office, body.settings);
    patch.settings = body.settings;
  }
  const updated = ctx.db.transaction(() => {
    if (patch.slug !== undefined) offices.releaseSlug(office, now());
    return offices.update(office.id, patch, now())!;
  });
  ctx.streams.recheck(office.id);
  live.changed(office.id, now());
  return updated;
}

function checkSettings(ctx: Ctx, office: OfficeRow, settings: OfficeSettings): void {
  const problems: string[] = [];
  const room = settings.room;
  if (room.startsWith('@') ? !ctx.rooms.get(office.id, room.slice(1)) : !ctx.packs.hasRoom(room)) {
    problems.push(`settings.room: there is no room "${room}"`);
  }
  for (const lines of settings.lines)
    if (!ctx.packs.hasLines(lines)) problems.push(`settings.lines: there are no lines "${lines}"`);
  if (!ctx.packs.hasRig(settings.rig)) problems.push(`settings.rig: there are no characters "${settings.rig}"`);
  if (problems.length > 0) fail(400, 'invalid', 'Some of that is not right', problems);
}

export function removeOffice(ctx: Ctx, office: OfficeRow): void {
  if (isMain(ctx, office)) {
    fail(409, 'main_office', 'This server has one office: it can be renamed and changed, not deleted');
  }
  const hashes = ctx.rooms.assets(office.id).map((a) => a.hash);
  ctx.db.transaction(() => {
    ctx.offices.releaseSlug(office, ctx.now());
    ctx.offices.remove(office.id);
  });
  ctx.demo?.close(office.id);
  ctx.streams.recheck(office.id);
  ctx.live.close(office.id, ctx.now());
  // Files only once the rows that name them are gone.
  for (const h of hashes) ctx.rooms.dropUnused(h);
}

/** A new invite link's code; only its hash is kept, so the old link stops working. */
export function newInvite(ctx: Ctx, office: OfficeRow): string {
  const code = newSecret();
  ctx.offices.update(office.id, { inviteHash: hash(code) }, ctx.now());
  return code;
}

/** Joins `account`, or a new account made from `you`, to an office whose invite was checked. */
export function joinOffice(
  ctx: Ctx,
  office: OfficeRow,
  account: AccountRow | null,
  you: Static<typeof NewPerson> | undefined,
): { account: AccountRow; created: boolean } {
  const { config, offices, now } = ctx;
  const member = account !== null && offices.membership(account.id, office.id) !== null;
  if (!member && offices.memberCount(office.id) >= config.maxMembers) fail(409, 'full', 'This office is full');
  if (!account && !you) return fail(400, 'invalid', 'Pick a name first', ['you: needed when not signed in']);
  return ctx.db.transaction(() => {
    const joiner = account ?? newAccount(ctx, you!);
    if (!member) offices.join(joiner.id, office.id, 'member', now());
    offices.touch(office.id, now());
    return { account: joiner, created: account === null };
  });
}

export function leaveOffice(ctx: Ctx, office: OfficeRow, accountId: number): void {
  if (!ctx.offices.membership(accountId, office.id)) notFound('Nobody here is that person');
  if (leavesNoOwner(ctx, office.id, accountId, true)) fail(409, 'last_owner', 'Make somebody else an owner first');
  ctx.db.transaction(() => {
    ctx.offices.leave(accountId, office.id);
    endOwnership(ctx, office, accountId);
  });
  ctx.streams.recheck(office.id);
  ctx.live.dropPerson(office.id, accountId, ctx.now());
}

/** Taken out by an owner. The invite link goes too: they have it, and could walk straight back in. */
export function removeMember(ctx: Ctx, office: OfficeRow, accountId: number): void {
  leaveOffice(ctx, office, accountId);
  ctx.offices.update(office.id, { inviteHash: null }, ctx.now());
}

export function setRole(ctx: Ctx, office: OfficeRow, accountId: number, role: Role): void {
  if (!ctx.offices.membership(accountId, office.id)) notFound('Nobody here is that person');
  if (role === 'member' && leavesNoOwner(ctx, office.id, accountId, false))
    fail(409, 'last_owner', 'An office needs an owner');
  ctx.offices.setMembership(accountId, office.id, { role });
  if (role === 'member') endOwnership(ctx, office, accountId);
}
