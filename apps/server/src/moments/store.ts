import type { Scene } from '@agents-coworkers/protocol';
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { accounts, moments } from '../db/schema.ts';

export type MomentRow = typeof moments.$inferSelect;

export const MAX_MOMENTS = 300;
/** Of those, one person's; an office's screens count together as one. */
export const MAX_MOMENTS_EACH = 100;

export class Moments {
  constructor(private db: Db) {}

  list(officeId: string) {
    return this.db
      .select({
        id: moments.id,
        createdAt: moments.createdAt,
        caption: moments.caption,
        createdBy: moments.createdBy,
        by: accounts.name,
      })
      .from(moments)
      .leftJoin(accounts, eq(moments.createdBy, accounts.id))
      .where(eq(moments.officeId, officeId))
      .orderBy(desc(moments.id))
      .all();
  }

  get(officeId: string, id: number): MomentRow | null {
    return (
      this.db
        .select()
        .from(moments)
        .where(and(eq(moments.officeId, officeId), eq(moments.id, id)))
        .get() ?? null
    );
  }

  add(officeId: string, input: { caption: string; scene: Scene; createdBy: number | null }, now: number): MomentRow {
    return this.db
      .insert(moments)
      .values({ officeId, ...input, createdAt: now })
      .returning()
      .get();
  }

  /** The office's, or only those saved by one person (null: by its screens). */
  count(officeId: string, createdBy?: number | null): number {
    const by =
      createdBy === undefined
        ? undefined
        : createdBy === null
          ? isNull(moments.createdBy)
          : eq(moments.createdBy, createdBy);
    return (
      this.db
        .select({ n: count() })
        .from(moments)
        .where(and(eq(moments.officeId, officeId), by))
        .get()?.n ?? 0
    );
  }

  remove(officeId: string, id: number): boolean {
    return (
      this.db
        .delete(moments)
        .where(and(eq(moments.officeId, officeId), eq(moments.id, id)))
        .returning()
        .all().length > 0
    );
  }
}
