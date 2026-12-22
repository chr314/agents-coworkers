import {
  DEFAULT_SETTINGS,
  isSlug,
  type Member,
  type OfficeRef,
  OfficeSettings,
  problems,
  type Role,
  slugify,
} from '@agents-coworkers/protocol';
import { and, asc, count, eq, lt, sql } from 'drizzle-orm';
import type { AccountRow } from '../auth/store.ts';
import type { Db } from '../db/client.ts';
import { accounts, memberships, offices, releasedSlugs } from '../db/schema.ts';
import { newId } from '../lib/secrets.ts';

export type OfficeRow = typeof offices.$inferSelect;
export type MembershipRow = typeof memberships.$inferSelect;

const TOUCH_EVERY_MS = 60_000;

export const toRef = (o: OfficeRow): OfficeRef => ({ id: o.id, slug: o.slug, name: o.name });

/** Settings with a field missing, or edited by hand, fall back field by field to the defaults. */
export function settingsOf(office: OfficeRow): OfficeSettings {
  const stored = office.settings as Partial<OfficeSettings> | null;
  const merged = {
    ...DEFAULT_SETTINGS,
    ...stored,
    features: { ...DEFAULT_SETTINGS.features, ...stored?.features },
    gags: { ...DEFAULT_SETTINGS.gags, ...stored?.gags },
  };
  return problems(OfficeSettings, merged).length === 0 ? merged : structuredClone(DEFAULT_SETTINGS);
}

export class Offices {
  private touched = new Map<string, number>();

  constructor(private db: Db) {}

  byId(id: string): OfficeRow | null {
    return this.db.select().from(offices).where(eq(offices.id, id)).get() ?? null;
  }

  bySlug(slug: string): OfficeRow | null {
    return this.db.select().from(offices).where(eq(offices.slug, slug)).get() ?? null;
  }

  list(): OfficeRow[] {
    return this.db.select().from(offices).orderBy(asc(offices.createdAt)).all();
  }

  count(): number {
    return this.db.select({ n: count() }).from(offices).get()?.n ?? 0;
  }

  /** `reuse`: also an address another office gave up a while ago, which old links still lead to. */
  slugFree(slug: string, { except, reuse = false }: { except?: string; reuse?: boolean } = {}): boolean {
    if (!isSlug(slug)) return false;
    const found = this.bySlug(slug);
    if (found && found.id !== except) return false;
    const before = this.db.select().from(releasedSlugs).where(eq(releasedSlugs.slug, slug)).get();
    return reuse || !before || before.officeId === except;
  }

  suggestSlug(name: string, free = (slug: string) => this.slugFree(slug)): string {
    const base = slugify(name);
    if (base && free(base)) return base;
    for (let i = 2; base && i < 50; i++) {
      const next = `${base.slice(0, 28)}-${i}`;
      if (free(next)) return next;
    }
    let slug = newId(8);
    while (!free(slug)) slug = newId(8);
    return slug;
  }

  /** Remembers who had an address, so that nobody else gets it soon. */
  releaseSlug(office: Pick<OfficeRow, 'id' | 'slug'>, now: number): void {
    const released = { officeId: office.id, releasedAt: now };
    this.db
      .insert(releasedSlugs)
      .values({ slug: office.slug, ...released })
      .onConflictDoUpdate({ target: releasedSlugs.slug, set: released })
      .run();
  }

  forgetSlugs(before: number): void {
    this.db.delete(releasedSlugs).where(lt(releasedSlugs.releasedAt, before)).run();
  }

  create(
    input: { slug: string; name: string; settings?: OfficeSettings; createdBy?: number | null; id?: string },
    now: number,
  ): OfficeRow {
    return this.db
      .insert(offices)
      .values({
        id: input.id ?? newId(),
        slug: input.slug,
        name: input.name,
        settings: input.settings ?? DEFAULT_SETTINGS,
        createdBy: input.createdBy ?? null,
        createdAt: now,
        lastActiveAt: now,
      })
      .returning()
      .get();
  }

  update(
    id: string,
    patch: Partial<Pick<OfficeRow, 'slug' | 'name' | 'settings' | 'inviteHash'>>,
    now: number,
  ): OfficeRow | null {
    return (
      this.db
        .update(offices)
        .set({ ...patch, lastActiveAt: now })
        .where(eq(offices.id, id))
        .returning()
        .get() ?? null
    );
  }

  remove(id: string): boolean {
    this.touched.delete(id);
    return this.db.delete(offices).where(eq(offices.id, id)).returning().all().length > 0;
  }

  touch(id: string, now: number): void {
    const last = this.touched.get(id);
    if (last !== undefined && now - last < TOUCH_EVERY_MS) return;
    this.touched.set(id, now);
    this.db.update(offices).set({ lastActiveAt: now }).where(eq(offices.id, id)).run();
  }

  idle(before: number): OfficeRow[] {
    return this.db.select().from(offices).where(lt(offices.lastActiveAt, before)).all();
  }

  /** Made before `before`, and nothing happened in them once they were an hour old. */
  neverUsed(before: number): OfficeRow[] {
    return this.db
      .select()
      .from(offices)
      .where(and(lt(offices.createdAt, before), sql`${offices.lastActiveAt} - ${offices.createdAt} < 3600000`))
      .all()
      .filter((o) => this.memberCount(o.id) <= 1);
  }

  membership(accountId: number, officeId: string): MembershipRow | null {
    return (
      this.db
        .select()
        .from(memberships)
        .where(and(eq(memberships.accountId, accountId), eq(memberships.officeId, officeId)))
        .get() ?? null
    );
  }

  join(accountId: number, officeId: string, role: Role, now: number): MembershipRow {
    return this.db
      .insert(memberships)
      .values({ accountId, officeId, role, joinedAt: now })
      .onConflictDoUpdate({ target: [memberships.accountId, memberships.officeId], set: { role } })
      .returning()
      .get();
  }

  leave(accountId: number, officeId: string): boolean {
    return (
      this.db
        .delete(memberships)
        .where(and(eq(memberships.accountId, accountId), eq(memberships.officeId, officeId)))
        .returning()
        .all().length > 0
    );
  }

  setMembership(accountId: number, officeId: string, patch: Partial<Pick<MembershipRow, 'role' | 'showAgents'>>): void {
    this.db
      .update(memberships)
      .set(patch)
      .where(and(eq(memberships.accountId, accountId), eq(memberships.officeId, officeId)))
      .run();
  }

  /** In the order they were joined. */
  of(accountId: number): { office: OfficeRow; membership: MembershipRow }[] {
    return this.db
      .select({ office: offices, membership: memberships })
      .from(memberships)
      .innerJoin(offices, eq(memberships.officeId, offices.id))
      .where(eq(memberships.accountId, accountId))
      .orderBy(asc(memberships.joinedAt))
      .all();
  }

  members(officeId: string): { account: AccountRow; membership: MembershipRow }[] {
    return this.db
      .select({ account: accounts, membership: memberships })
      .from(memberships)
      .innerJoin(accounts, eq(memberships.accountId, accounts.id))
      .where(eq(memberships.officeId, officeId))
      .orderBy(asc(memberships.joinedAt))
      .all();
  }

  memberList(officeId: string): Member[] {
    return this.members(officeId).map(({ account, membership }) => ({
      id: account.id,
      name: account.name,
      fullName: account.fullName,
      color: account.color,
      role: membership.role,
      joinedAt: membership.joinedAt,
    }));
  }

  memberCount(officeId: string): number {
    return this.db.select({ n: count() }).from(memberships).where(eq(memberships.officeId, officeId)).get()?.n ?? 0;
  }

  memberCounts(): Map<string, number> {
    const rows = this.db
      .select({ officeId: memberships.officeId, n: count() })
      .from(memberships)
      .groupBy(memberships.officeId)
      .all();
    return new Map(rows.map((r) => [r.officeId, r.n]));
  }

  ownerCount(officeId: string): number {
    return (
      this.db
        .select({ n: count() })
        .from(memberships)
        .where(and(eq(memberships.officeId, officeId), eq(memberships.role, 'owner')))
        .get()?.n ?? 0
    );
  }
}
