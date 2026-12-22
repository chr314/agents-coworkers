import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AssetInfo, RoomDef, RoomInfo } from '@agents-coworkers/protocol';
import { and, asc, count, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { assets, rooms } from '../db/schema.ts';
import { newId } from '../lib/secrets.ts';

export type RoomRow = typeof rooms.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;

export const roomInfo = (r: RoomRow): RoomInfo => ({
  id: r.id,
  ref: `@${r.id}`,
  name: r.name,
  version: r.version,
  updatedAt: r.updatedAt,
});

export class Rooms {
  readonly assetDir: string;

  constructor(
    private db: Db,
    dataDir: string,
  ) {
    this.assetDir =
      dataDir === ':memory:'
        ? join(process.env.TMPDIR ?? '/tmp', `acw-assets-${process.pid}`)
        : join(dataDir, 'assets');
  }

  list(officeId: string): RoomRow[] {
    return this.db.select().from(rooms).where(eq(rooms.officeId, officeId)).orderBy(asc(rooms.createdAt)).all();
  }

  count(officeId: string): number {
    return this.db.select({ n: count() }).from(rooms).where(eq(rooms.officeId, officeId)).get()?.n ?? 0;
  }

  get(officeId: string, id: string): RoomRow | null {
    return (
      this.db
        .select()
        .from(rooms)
        .where(and(eq(rooms.officeId, officeId), eq(rooms.id, id)))
        .get() ?? null
    );
  }

  create(officeId: string, def: RoomDef, now: number): RoomRow {
    const id = newId();
    return this.db
      .insert(rooms)
      .values({
        id,
        officeId,
        name: def.name,
        version: 1,
        def: { ...def, id, version: 1 },
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
  }

  /** Each save is a new version, so a saved moment can tell the room changed under it. */
  save(row: RoomRow, def: RoomDef, now: number): RoomRow {
    const version = row.version + 1;
    return this.db
      .update(rooms)
      .set({ name: def.name, version, def: { ...def, id: row.id, version }, updatedAt: now })
      .where(eq(rooms.id, row.id))
      .returning()
      .get()!;
  }

  remove(officeId: string, id: string): boolean {
    return (
      this.db
        .delete(rooms)
        .where(and(eq(rooms.officeId, officeId), eq(rooms.id, id)))
        .returning()
        .all().length > 0
    );
  }

  assets(officeId: string): AssetRow[] {
    return this.db.select().from(assets).where(eq(assets.officeId, officeId)).orderBy(asc(assets.createdAt)).all();
  }

  asset(officeId: string, hash: string): AssetRow | null {
    return (
      this.db
        .select()
        .from(assets)
        .where(and(eq(assets.officeId, officeId), eq(assets.hash, hash)))
        .get() ?? null
    );
  }

  assetCount(officeId: string): number {
    return this.db.select({ n: count() }).from(assets).where(eq(assets.officeId, officeId)).get()?.n ?? 0;
  }

  assetPath(hash: string): string {
    return join(this.assetDir, `${hash}.png`);
  }

  /** Files are stored once by content, however many offices upload the same picture. */
  addAsset(
    officeId: string,
    hash: string,
    png: Uint8Array,
    size: { width: number; height: number },
    now: number,
  ): AssetRow {
    // The row first: a file without one would never be counted, or deleted.
    return this.db.transaction(() => {
      const row = this.db
        .insert(assets)
        .values({ officeId, hash, width: size.width, height: size.height, bytes: png.byteLength, createdAt: now })
        .onConflictDoUpdate({ target: [assets.officeId, assets.hash], set: { createdAt: now } })
        .returning()
        .get();
      const path = this.assetPath(hash);
      if (!existsSync(path)) {
        mkdirSync(this.assetDir, { recursive: true, mode: 0o700 });
        writeFileSync(path, png, { mode: 0o600 });
      }
      return row;
    });
  }

  /** Deletes pictures no office has any more, such as those a crash left behind. */
  sweepFiles(): number {
    if (!existsSync(this.assetDir)) return 0;
    const kept = new Set(
      this.db
        .select({ hash: assets.hash })
        .from(assets)
        .all()
        .map((a) => `${a.hash}.png`),
    );
    const orphans = readdirSync(this.assetDir).filter((f) => /^[a-f0-9]{64}\.png$/.test(f) && !kept.has(f));
    for (const file of orphans) rmSync(join(this.assetDir, file), { force: true });
    return orphans.length;
  }

  removeAsset(officeId: string, hash: string): boolean {
    const gone =
      this.db
        .delete(assets)
        .where(and(eq(assets.officeId, officeId), eq(assets.hash, hash)))
        .returning()
        .all().length > 0;
    if (gone) this.dropUnused(hash);
    return gone;
  }

  /** After an office is deleted its rows are gone; its files go unless another office has them. */
  dropUnused(hash: string): void {
    const used = this.db.select({ hash: assets.hash }).from(assets).where(eq(assets.hash, hash)).limit(1).get();
    if (!used) rmSync(this.assetPath(hash), { force: true });
  }
}

export const assetInfo = (a: AssetRow, url: string): AssetInfo => ({
  hash: a.hash,
  width: a.width,
  height: a.height,
  bytes: a.bytes,
  url,
});
