import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './client.ts';

let dir = '';
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('a new database is made once, keeps its rows, and lets go of what is deleted', () => {
  dir = mkdtempSync(join(tmpdir(), 'acw-db-'));
  const first = openDb(dir).$client;
  first.run(`INSERT INTO accounts (id, name, color, created_at) VALUES (1, 'Ada', '#e4572e', 1)`);
  first.run(
    `INSERT INTO offices (id, slug, name, settings, created_by, created_at, last_active_at) VALUES ('o1', 'red', 'Red', '{}', 1, 1, 1), ('o2', 'blue', 'Blue', '{}', 1, 1, 1)`,
  );
  first.run(`UPDATE accounts SET home_office_id = 'o1'`);
  first.run(`INSERT INTO memberships (account_id, office_id, role, joined_at) VALUES (1, 'o1', 'owner', 1)`);
  first.close();

  const db = openDb(dir).$client;
  expect(db.query('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
  db.run(`DELETE FROM offices WHERE id = 'o1'`);
  expect(db.query('SELECT name, home_office_id FROM accounts').all()).toEqual([{ name: 'Ada', home_office_id: null }]);
  expect(db.query('SELECT * FROM memberships').all()).toEqual([]);
  db.run('DELETE FROM accounts');
  expect(db.query('SELECT id, created_by FROM offices').all()).toEqual([{ id: 'o2', created_by: null }]);
  db.close();
});
