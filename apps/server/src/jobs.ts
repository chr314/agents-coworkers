import { deleteAccount } from './auth/service.ts';
import type { Ctx } from './context.ts';
import { demoOffice } from './offices/main.ts';
import { removeOffice } from './offices/service.ts';
import type { OfficeRow } from './offices/store.ts';
import { tickRequests } from './requests/service.ts';

const SWEEP_MS = 15_000;
const TIDY_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
/** An open server's office that was made and never used does not hold its place for the full OFFICE_IDLE_DAYS. */
const NEVER_USED_DAYS = 7;
/** An account in no office that nobody signs in to. */
const UNUSED_ACCOUNT_DAYS = 14;
/** How long nobody else gets an address an office gave up. */
const SLUG_KEPT_DAYS = 365;

export function removeIdleOffices(ctx: Ctx): number {
  const { config, offices, live, now, log } = ctx;
  if (config.offices !== 'open' || config.officeIdleMs <= 0) return 0;
  const demo = demoOffice(ctx);
  let removed = 0;
  const remove = (office: OfficeRow, why: string) => {
    if (office.id === demo?.id || live.occupied(office.id)) return;
    removeOffice(ctx, office);
    removed += 1;
    log(`office ${office.slug}: removed, ${why}`);
  };
  for (const office of offices.idle(now() - config.officeIdleMs))
    remove(office, `nothing had happened in it for ${Math.round(config.officeIdleMs / DAY_MS)} days`);
  for (const office of offices.neverUsed(now() - NEVER_USED_DAYS * DAY_MS))
    remove(office, `it was made ${NEVER_USED_DAYS} days ago and never used`);
  return removed;
}

export function removeUnusedAccounts(ctx: Ctx): number {
  const unused = ctx.accounts.unused(ctx.now() - UNUSED_ACCOUNT_DAYS * DAY_MS);
  for (const id of unused) deleteAccount(ctx, id, (office) => `They own ${office.name}`);
  if (unused.length > 0)
    ctx.log(`${unused.length} accounts in no office, unused for ${UNUSED_ACCOUNT_DAYS} days: removed`);
  return unused.length;
}

export function tidy(ctx: Ctx): void {
  ctx.accounts.purgeExpired(ctx.now());
  removeIdleOffices(ctx);
  removeUnusedAccounts(ctx);
  ctx.offices.forgetSlugs(ctx.now() - SLUG_KEPT_DAYS * DAY_MS);
  ctx.rooms.sweepFiles();
}

export function startJobs(ctx: Ctx): () => void {
  const sweep = setInterval(() => {
    ctx.live.sweep(ctx.now());
    tickRequests(ctx);
  }, SWEEP_MS);
  const tidying = setInterval(() => tidy(ctx), TIDY_MS);
  ctx.accounts.purgeExpired(ctx.now());
  return () => {
    clearInterval(sweep);
    clearInterval(tidying);
  };
}
