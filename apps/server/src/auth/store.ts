import {
  type Account,
  type CodeKind,
  type LookChoice,
  type Person,
  parseLook,
  SHIRT_COLORS,
  type TokenInfo,
} from '@agents-coworkers/protocol';
import { and, asc, count, desc, eq, isNotNull, lt, notExists, notInArray, type SQL, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { accounts, codes, memberships, sessions, tokens } from '../db/schema.ts';
import { hash, newId, newMcpToken, newSecret, newToken } from '../lib/secrets.ts';

export type AccountRow = typeof accounts.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type CodeRow = typeof codes.$inferSelect;

/** What a request came in with, and what the links it makes are tied to. */
export interface Signed {
  account: AccountRow;
  /** The computer's token: used directly, or the one that signed this browser in. */
  tokenId: number | null;
}

/** Unused links kept, the newest of each kind: for one account, and for an office's screens. */
const CODES_KEPT = 5;
const SCREEN_CODES_KEPT = 20;

/** Writing "last used" on every request would be a write per status event. */
const TOUCH_EVERY_MS = 60_000;

const CODE_ID = sql<string>`substr(${codes.hash}, 1, 16)`;

export const toPerson = (a: AccountRow): Person => ({ id: a.id, name: a.name, color: a.color });
export const lookOf = (a: AccountRow): LookChoice | null => parseLook(a.look);
/** As the office shows them: by the name they gave, if any. */
export const toLivePerson = (a: AccountRow) => ({ ...toPerson(a), name: a.fullName ?? a.name, look: lookOf(a) });
export const toAccount = (a: AccountRow): Account => ({
  ...toPerson(a),
  fullName: a.fullName,
  look: lookOf(a),
  admin: a.admin,
});

export class Accounts {
  constructor(private db: Db) {}

  get(id: number): AccountRow | null {
    return this.db.select().from(accounts).where(eq(accounts.id, id)).get() ?? null;
  }

  list(): AccountRow[] {
    return this.db.select().from(accounts).orderBy(accounts.id).all();
  }

  count(): number {
    return this.db.select({ n: count() }).from(accounts).get()?.n ?? 0;
  }

  hasAdmin(): boolean {
    return (
      this.db.select({ id: accounts.id }).from(accounts).where(eq(accounts.admin, true)).limit(1).get() !== undefined
    );
  }

  create(
    input: { name: string; fullName?: string | null; color?: string; look?: LookChoice | null; admin?: boolean },
    now: number,
  ): AccountRow {
    return this.db
      .insert(accounts)
      .values({
        name: input.name,
        fullName: input.fullName ?? null,
        color: input.color?.toLowerCase() ?? this.leastUsedColor(),
        look: input.look ?? null,
        admin: input.admin ?? false,
        createdAt: now,
      })
      .returning()
      .get();
  }

  update(
    id: number,
    patch: Partial<Pick<AccountRow, 'name' | 'fullName' | 'color' | 'look' | 'admin' | 'homeOfficeId'>>,
  ): AccountRow | null {
    if (Object.keys(patch).length === 0) return this.get(id);
    return this.db.update(accounts).set(patch).where(eq(accounts.id, id)).returning().get() ?? null;
  }

  remove(id: number): boolean {
    return this.db.delete(accounts).where(eq(accounts.id, id)).returning().all().length > 0;
  }

  /** Shirt colours go round, so a new person rarely looks like somebody who came just before. */
  private leastUsedColor(): string {
    const used = new Map<string, number>(SHIRT_COLORS.map((c) => [c, 0]));
    const newest = this.db.select({ color: accounts.color }).from(accounts).orderBy(desc(accounts.id)).limit(60);
    for (const { color } of newest.all()) {
      if (used.has(color)) used.set(color, used.get(color)! + 1);
    }
    return [...used].sort((a, b) => a[1] - b[1])[0]![0];
  }

  createToken(accountId: number, label: string, viaTokenId: number | null, now: number): string {
    const token = newToken();
    this.db
      .insert(tokens)
      .values({ accountId, hash: hash(token), label, viaTokenId, createdAt: now })
      .run();
    return token;
  }

  byToken(token: string, now: number): Signed | null {
    return token.startsWith('acw_') ? this.computerWith(eq(tokens.hash, hash(token)), now) : null;
  }

  byMcpToken(token: string, now: number): (Signed & { reads: boolean }) | null {
    return token.startsWith('acwm_') ? this.computerWith(eq(tokens.mcpHash, hash(token)), now) : null;
  }

  /** Replaces the one the computer had. */
  createMcpToken(tokenId: number, reads: boolean): string {
    const token = newMcpToken();
    this.db
      .update(tokens)
      .set({ mcpHash: hash(token), mcpReads: reads })
      .where(eq(tokens.id, tokenId))
      .run();
    return token;
  }

  /** False when the computer has no such token. */
  setMcpReads(tokenId: number, reads: boolean): boolean {
    const which = and(eq(tokens.id, tokenId), isNotNull(tokens.mcpHash));
    return this.db.update(tokens).set({ mcpReads: reads }).where(which).returning({ id: tokens.id }).all().length > 0;
  }

  removeMcpToken(tokenId: number): void {
    this.db.update(tokens).set({ mcpHash: null, mcpReads: false }).where(eq(tokens.id, tokenId)).run();
  }

  private computerWith(which: SQL, now: number): (Signed & { reads: boolean }) | null {
    const row = this.db
      .select({ account: accounts, id: tokens.id, lastUsedAt: tokens.lastUsedAt, reads: tokens.mcpReads })
      .from(tokens)
      .innerJoin(accounts, eq(tokens.accountId, accounts.id))
      .where(which)
      .get();
    if (!row) return null;
    if (row.lastUsedAt === null || now - row.lastUsedAt >= TOUCH_EVERY_MS) {
      this.db.update(tokens).set({ lastUsedAt: now }).where(eq(tokens.id, row.id)).run();
    }
    return { account: row.account, tokenId: row.id, reads: row.reads };
  }

  tokens(accountId: number): TokenInfo[] {
    return this.db
      .select({
        id: tokens.id,
        label: tokens.label,
        createdAt: tokens.createdAt,
        lastUsedAt: tokens.lastUsedAt,
        via: tokens.viaTokenId,
      })
      .from(tokens)
      .where(eq(tokens.accountId, accountId))
      .orderBy(tokens.id)
      .all();
  }

  removeToken(accountId: number, id: number): boolean {
    return (
      this.db
        .delete(tokens)
        .where(and(eq(tokens.accountId, accountId), eq(tokens.id, id)))
        .returning()
        .all().length > 0
    );
  }

  openSession(
    input:
      | { kind: 'account'; accountId: number; tokenId: number | null }
      | { kind: 'screen'; officeId: string; label: string; madeBy: number | null },
    ttlMs: number,
    now: number,
  ): string {
    const secret = newSecret();
    this.db
      .insert(sessions)
      .values({
        hash: hash(secret),
        id: newId(),
        kind: input.kind,
        accountId: input.kind === 'account' ? input.accountId : null,
        officeId: input.kind === 'screen' ? input.officeId : null,
        label: input.kind === 'screen' ? input.label : null,
        tokenId: input.kind === 'account' ? input.tokenId : null,
        madeBy: input.kind === 'screen' ? input.madeBy : null,
        createdAt: now,
        expiresAt: now + ttlMs,
        lastSeenAt: now,
      })
      .run();
    return secret;
  }

  session(secret: string, kind: SessionRow['kind'], now: number): SessionRow | null {
    const row = this.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.hash, hash(secret)), eq(sessions.kind, kind)))
      .get();
    if (!row || row.expiresAt <= now) return null;
    if (now - row.lastSeenAt >= TOUCH_EVERY_MS) {
      this.db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.hash, row.hash)).run();
    }
    return row;
  }

  closeSession(secret: string): void {
    this.db
      .delete(sessions)
      .where(eq(sessions.hash, hash(secret)))
      .run();
  }

  screens(
    officeId: string,
    now: number,
  ): (Pick<SessionRow, 'id' | 'label' | 'createdAt' | 'lastSeenAt'> & {
    by: string | null;
  })[] {
    return this.db
      .select({
        id: sessions.id,
        label: sessions.label,
        createdAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
        by: accounts.name,
      })
      .from(sessions)
      .leftJoin(accounts, eq(sessions.madeBy, accounts.id))
      .where(and(eq(sessions.kind, 'screen'), eq(sessions.officeId, officeId), sql`${sessions.expiresAt} > ${now}`))
      .orderBy(sessions.createdAt)
      .all();
  }

  removeScreen(officeId: string, id: string): boolean {
    return (
      this.db
        .delete(sessions)
        .where(and(eq(sessions.kind, 'screen'), eq(sessions.officeId, officeId), eq(sessions.id, id)))
        .returning()
        .all().length > 0
    );
  }

  closeSessions(accountId: number): void {
    this.db.delete(sessions).where(eq(sessions.accountId, accountId)).run();
  }

  createCode(
    kind: CodeKind,
    input: { accountId?: number; officeId?: string; label?: string; madeBy?: number; tokenId?: number | null },
    ttlS: number,
    now: number,
  ): string {
    const code = newSecret();
    this.db
      .insert(codes)
      .values({
        hash: hash(code),
        kind,
        accountId: input.accountId ?? null,
        officeId: input.officeId ?? null,
        label: input.label ?? null,
        madeBy: input.madeBy ?? null,
        tokenId: input.tokenId ?? null,
        createdAt: now,
        expiresAt: now + ttlS * 1000,
      })
      .run();
    const whose = input.officeId
      ? eq(codes.officeId, input.officeId)
      : input.accountId
        ? eq(codes.accountId, input.accountId)
        : null;
    if (whose) this.keepNewest(and(eq(codes.kind, kind), whose), input.officeId ? SCREEN_CODES_KEPT : CODES_KEPT);
    return code;
  }

  private keepNewest(which: ReturnType<typeof and>, keep: number): void {
    const newest = this.db
      .select({ hash: codes.hash })
      .from(codes)
      .where(which)
      .orderBy(desc(codes.createdAt), desc(sql`rowid`))
      .limit(keep);
    this.db
      .delete(codes)
      .where(and(which, notInArray(codes.hash, newest)))
      .run();
  }

  peekCode(code: string, now: number): CodeRow | null {
    const row = this.db
      .select()
      .from(codes)
      .where(eq(codes.hash, hash(code)))
      .get();
    return row && row.expiresAt > now ? row : null;
  }

  /** A code works once: it is gone whether or not it was still good. */
  takeCode(code: string, now: number): CodeRow | null {
    const row = this.db
      .delete(codes)
      .where(eq(codes.hash, hash(code)))
      .returning()
      .get();
    return row && row.expiresAt > now ? row : null;
  }

  dropCodes(kind: CodeKind): void {
    this.db.delete(codes).where(eq(codes.kind, kind)).run();
  }

  dropCodesOf(accountId: number): void {
    this.db.delete(codes).where(eq(codes.accountId, accountId)).run();
  }

  /** The unused screen links somebody made, in one office or in all. */
  dropScreenCodes(officeId: string | null, madeBy: number): void {
    const where = officeId === null ? undefined : eq(codes.officeId, officeId);
    this.db
      .delete(codes)
      .where(and(eq(codes.kind, 'screen'), eq(codes.madeBy, madeBy), where))
      .run();
  }

  /** Screen links not opened yet. They go by the start of their hash, which gives nothing of the code away. */
  screenCodes(officeId: string, now: number) {
    return this.db
      .select({
        id: CODE_ID,
        label: codes.label,
        createdAt: codes.createdAt,
        expiresAt: codes.expiresAt,
        by: accounts.name,
      })
      .from(codes)
      .leftJoin(accounts, eq(codes.madeBy, accounts.id))
      .where(and(eq(codes.kind, 'screen'), eq(codes.officeId, officeId), sql`${codes.expiresAt} > ${now}`))
      .orderBy(asc(codes.createdAt))
      .all();
  }

  removeScreenCode(officeId: string, id: string): boolean {
    return (
      this.db
        .delete(codes)
        .where(and(eq(codes.kind, 'screen'), eq(codes.officeId, officeId), eq(CODE_ID, id)))
        .returning()
        .all().length > 0
    );
  }

  /** Accounts in no office that nothing has signed in as since `before`; admins stay. */
  unused(before: number): number[] {
    const seen = (table: typeof tokens | typeof sessions, at: ReturnType<typeof sql>) =>
      this.db
        .select({ one: sql`1` })
        .from(table)
        .where(and(eq(table.accountId, accounts.id), at));
    return this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.admin, false),
          lt(accounts.createdAt, before),
          notExists(this.db.select({ one: sql`1` }).from(memberships).where(eq(memberships.accountId, accounts.id))),
          notExists(seen(tokens, sql`coalesce(${tokens.lastUsedAt}, ${tokens.createdAt}) >= ${before}`)),
          notExists(seen(sessions, sql`${sessions.lastSeenAt} >= ${before}`)),
        ),
      )
      .all()
      .map((a) => a.id);
  }

  purgeExpired(now: number): void {
    this.db.delete(codes).where(lt(codes.expiresAt, now)).run();
    this.db.delete(sessions).where(lt(sessions.expiresAt, now)).run();
  }

  officeCounts(): Map<number, number> {
    const rows = this.db
      .select({ accountId: memberships.accountId, n: count() })
      .from(memberships)
      .groupBy(memberships.accountId)
      .all();
    return new Map(rows.map((r) => [r.accountId, r.n]));
  }
}
