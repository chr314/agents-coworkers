import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { serverState } from '../db/schema.ts';

export type StateKey =
  /** The id of a single-office server's office: an address can change hands, an id cannot. */
  | 'main_office'
  /** The id of the office DEMO=<address> made. */
  | 'demo_office'
  /** Hash of the INVITE_CODE applied last: an owner who switches it off is not overruled at the next start. */
  | 'invite_code';

/** What the server remembers about itself, instead of working it out again at each start. */
export class ServerState {
  constructor(private db: Db) {}

  get(key: StateKey): string | null {
    return this.db.select().from(serverState).where(eq(serverState.key, key)).get()?.value ?? null;
  }

  set(key: StateKey, value: string): void {
    this.db
      .insert(serverState)
      .values({ key, value })
      .onConflictDoUpdate({ target: serverState.key, set: { value } })
      .run();
  }
}
