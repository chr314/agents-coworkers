import { Database } from 'bun:sqlite';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import * as schema from './schema.ts';

export type Db = ReturnType<typeof openDb>;

export const DB_FILE = 'office.sqlite';

const MIGRATIONS = process.env.MIGRATIONS_DIR ?? fileURLToPath(new URL('../../drizzle', import.meta.url));

function ownerOnly(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch (error) {
    console.warn(`${path} may be readable by others on this machine: ${(error as Error).message}`);
  }
}

export function openDb(dataDir: string) {
  let sqlite: Database;
  if (dataDir === ':memory:') {
    sqlite = new Database(':memory:');
  } else {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const file = join(dataDir, DB_FILE);
    sqlite = new Database(file, { create: true });
    // The folder may have been there before, open to others; SQLite makes -wal and -shm like the file itself.
    for (const path of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(path)) ownerOnly(path);
    sqlite.run('PRAGMA journal_mode = WAL');
    sqlite.run('PRAGMA busy_timeout = 5000');
  }
  const db = drizzle({ client: sqlite, schema, casing: 'snake_case' });
  // Migrations rebuild tables. With foreign keys on, dropping a table to rebuild it deletes every
  // row that points at it, and the pragma does nothing inside the migration's transaction.
  sqlite.run('PRAGMA foreign_keys = OFF');
  migrate(db, { migrationsFolder: MIGRATIONS });
  const broken = sqlite.query('PRAGMA foreign_key_check').all();
  if (broken.length > 0) throw new Error(`The database has ${broken.length} rows pointing at nothing after migrating`);
  sqlite.run('PRAGMA foreign_keys = ON');
  return db;
}
