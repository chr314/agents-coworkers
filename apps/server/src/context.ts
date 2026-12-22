import type { AccountRow, Accounts } from './auth/store.ts';
import type { Config } from './config.ts';
import type { Db } from './db/client.ts';
import type { ServerState } from './lib/state.ts';
import type { Moments } from './moments/store.ts';
import type { Offices } from './offices/store.ts';
import type { Streams } from './realtime/streams.ts';
import type { Requests } from './requests/store.ts';
import type { Packs } from './rooms/packs.ts';
import type { Rooms } from './rooms/store.ts';
import type { Demo } from './sessions/demo.ts';
import type { Live } from './sessions/runtime.ts';

export interface Ctx {
  config: Config;
  db: Db;
  accounts: Accounts;
  offices: Offices;
  moments: Moments;
  requests: Requests;
  rooms: Rooms;
  state: ServerState;
  packs: Packs;
  live: Live;
  streams: Streams;
  /** Only with DEMO. */
  demo: Demo | null;
  now: () => number;
  log: (line: string) => void;
}

export interface Who {
  account: AccountRow | null;
  /** The computer behind this request: its token, or the one that signed this browser in. */
  tokenId: number | null;
  via: 'token' | 'cookie' | null;
}

export type Env = { Variables: { who: Who } };
