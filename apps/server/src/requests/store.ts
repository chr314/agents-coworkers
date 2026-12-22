import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { requestReplies, requests } from '../db/schema.ts';

export type RequestRow = typeof requests.$inferSelect;
export type NewRequest = typeof requests.$inferInsert;
export type ReplyRow = typeof requestReplies.$inferSelect;

const ACTIVE = ['open', 'returned', 'taken'] as const;

export class Requests {
  constructor(private db: Db) {}

  get(officeId: string, id: number): RequestRow | null {
    return (
      this.db
        .select()
        .from(requests)
        .where(and(eq(requests.officeId, officeId), eq(requests.id, id)))
        .get() ?? null
    );
  }

  add(row: NewRequest): RequestRow {
    return this.db.insert(requests).values(row).returning().get();
  }

  update(id: number, patch: Partial<NewRequest>): RequestRow {
    return this.db.update(requests).set(patch).where(eq(requests.id, id)).returning().get()!;
  }

  /** Open ones, and closed ones not yet deleted, oldest first. */
  ofOffice(officeId: string): RequestRow[] {
    return this.db.select().from(requests).where(eq(requests.officeId, officeId)).orderBy(asc(requests.id)).all();
  }

  /** The newest closed ones this person asked, took, or was asked; oldest first. */
  closedWith(officeId: string, personId: number, limit: number): RequestRow[] {
    return this.db
      .select()
      .from(requests)
      .where(
        and(
          eq(requests.officeId, officeId),
          isNotNull(requests.closedAt),
          or(
            eq(requests.askedBy, personId),
            eq(requests.takenBy, personId),
            sql`exists (select 1 from json_each(${requests.sharedWith}) where value = ${personId})`,
          ),
        ),
      )
      .orderBy(desc(requests.closedAt), desc(requests.id))
      .limit(limit)
      .all()
      .sort((a, b) => a.id - b.id);
  }

  trimClosed(officeId: string, askedBy: number, keep: number): void {
    const theirs = and(eq(requests.officeId, officeId), eq(requests.askedBy, askedBy), isNotNull(requests.closedAt));
    const newest = this.db
      .select({ id: requests.id })
      .from(requests)
      .where(theirs)
      .orderBy(desc(requests.closedAt), desc(requests.id))
      .limit(keep);
    this.db
      .delete(requests)
      .where(and(theirs, notInArray(requests.id, newest)))
      .run();
  }

  active(officeId: string): RequestRow[] {
    return this.db
      .select()
      .from(requests)
      .where(and(eq(requests.officeId, officeId), inArray(requests.state, ACTIVE)))
      .orderBy(asc(requests.id))
      .all();
  }

  /** Requests waiting on this person: put to them and not passed back, or taken by them. `from`: one asker's only. */
  waitingOn(officeId: string, personId: number, from?: number): number {
    return (
      this.db
        .select({ n: count() })
        .from(requests)
        .where(
          and(
            eq(requests.officeId, officeId),
            or(
              and(eq(requests.askedOf, personId), eq(requests.state, 'open')),
              and(eq(requests.takenBy, personId), eq(requests.state, 'taken')),
            ),
            from === undefined ? undefined : eq(requests.askedBy, from),
          ),
        )
        .get()?.n ?? 0
    );
  }

  /** Marks what was put to this person as on their screen. */
  deliver(officeId: string, personId: number, now: number): void {
    this.db
      .update(requests)
      .set({ deliveredAt: now })
      .where(
        and(
          eq(requests.officeId, officeId),
          eq(requests.askedOf, personId),
          isNull(requests.deliveredAt),
          inArray(requests.state, ACTIVE),
        ),
      )
      .run();
  }

  /** Every office's requests that have something due: to expire, to remind about, to nudge about. */
  due(now: number, nudgeBefore: number): RequestRow[] {
    return this.db
      .select()
      .from(requests)
      .where(
        and(
          inArray(requests.state, ACTIVE),
          or(
            lte(requests.expiresAt, now),
            and(eq(requests.state, 'taken'), isNull(requests.remindedAt), lte(requests.startsAt, now)),
            and(
              eq(requests.state, 'open'),
              isNotNull(requests.askedOf),
              isNull(requests.nudgedAt),
              lte(requests.askedAt, nudgeBefore),
            ),
          ),
        ),
      )
      .all();
  }

  /** Deletes requests closed before `before`, their threads with them. Returns how many. */
  purge(before: number): number {
    return this.db.delete(requests).where(lte(requests.closedAt, before)).returning({ id: requests.id }).all().length;
  }

  replies(requestIds: readonly number[]): ReplyRow[] {
    if (requestIds.length === 0) return [];
    return this.db
      .select()
      .from(requestReplies)
      .where(inArray(requestReplies.requestId, [...requestIds]))
      .orderBy(asc(requestReplies.id))
      .all();
  }

  /** Of each thread the newest `latest` replies, and every vote; by request, oldest first. */
  threads(requestIds: readonly number[], latest: number): Map<number, ReplyRow[]> {
    const threads = new Map<number, ReplyRow[]>();
    if (requestIds.length === 0) return threads;
    const place = sql<number>`row_number() over (partition by ${requestReplies.requestId}, ${requestReplies.choice} is null order by ${requestReplies.id} desc)`;
    const ranked = this.db
      .select({ id: requestReplies.id, choice: requestReplies.choice, place: place.as('place') })
      .from(requestReplies)
      .where(inArray(requestReplies.requestId, [...requestIds]))
      .as('ranked');
    const wanted = this.db
      .select({ id: ranked.id })
      .from(ranked)
      .where(or(isNotNull(ranked.choice), lte(ranked.place, latest)));
    const rows = this.db
      .select()
      .from(requestReplies)
      .where(inArray(requestReplies.id, wanted))
      .orderBy(asc(requestReplies.id))
      .all();
    for (const row of rows) {
      const thread = threads.get(row.requestId);
      if (thread) thread.push(row);
      else threads.set(row.requestId, [row]);
    }
    return threads;
  }

  replyCount(requestId: number): number {
    return (
      this.db.select({ n: count() }).from(requestReplies).where(eq(requestReplies.requestId, requestId)).get()?.n ?? 0
    );
  }

  addReply(row: typeof requestReplies.$inferInsert): ReplyRow {
    return this.db.insert(requestReplies).values(row).returning().get();
  }

  /** A person has one vote in a poll: a new one replaces theirs. */
  vote(requestId: number, accountId: number, choice: number, now: number): ReplyRow {
    return this.db.transaction(() => {
      this.db
        .delete(requestReplies)
        .where(
          and(
            eq(requestReplies.requestId, requestId),
            eq(requestReplies.accountId, accountId),
            isNotNull(requestReplies.choice),
          ),
        )
        .run();
      return this.addReply({ requestId, accountId, text: null, choice, at: now });
    });
  }
}
