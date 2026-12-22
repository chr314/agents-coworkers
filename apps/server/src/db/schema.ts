import { type AnySQLiteColumn, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Every secret (agent token, browser session, one-time code, invite code) is stored only as its
// sha256 hash.

export const accounts = sqliteTable('accounts', {
  id: integer().primaryKey({ autoIncrement: true }),
  /** The username. Unique by a comparison SQLite does not have, so auth/names.ts sees to it. */
  name: text().notNull(),
  fullName: text(),
  color: text().notNull(),
  look: text({ mode: 'json' }),
  admin: integer({ mode: 'boolean' }).notNull().default(false),
  homeOfficeId: text().references((): AnySQLiteColumn => offices.id, { onDelete: 'set null' }),
  createdAt: integer().notNull(),
});

export const offices = sqliteTable('offices', {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  settings: text({ mode: 'json' }).notNull(),
  inviteHash: text(),
  createdBy: integer().references((): AnySQLiteColumn => accounts.id, { onDelete: 'set null' }),
  createdAt: integer().notNull(),
  lastActiveAt: integer().notNull(),
});

export const memberships = sqliteTable(
  'memberships',
  {
    accountId: integer()
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    officeId: text()
      .notNull()
      .references(() => offices.id, { onDelete: 'cascade' }),
    role: text({ enum: ['owner', 'member'] }).notNull(),
    showAgents: integer({ mode: 'boolean' }).notNull().default(true),
    joinedAt: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.officeId] }), index('memberships_office').on(t.officeId)],
);

export const tokens = sqliteTable(
  'tokens',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    accountId: integer()
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    hash: text().notNull().unique(),
    /** Of a second token, for the MCP address only, while this computer's agents may write in the office. */
    mcpHash: text().unique(),
    mcpReads: integer({ mode: 'boolean' }).notNull().default(false),
    label: text().notNull(),
    createdAt: integer().notNull(),
    lastUsedAt: integer(),
    /** The token that, itself or through a browser it signed in, made the link this one came from. */
    viaTokenId: integer().references((): AnySQLiteColumn => tokens.id, { onDelete: 'set null' }),
  },
  (t) => [index('tokens_account').on(t.accountId)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    hash: text().primaryKey(),
    id: text().notNull().unique(),
    kind: text({ enum: ['account', 'screen'] }).notNull(),
    accountId: integer().references(() => accounts.id, { onDelete: 'cascade' }),
    officeId: text().references(() => offices.id, { onDelete: 'cascade' }),
    label: text(),
    /** The token that made the sign-in link: revoking that computer ends this too. */
    tokenId: integer().references(() => tokens.id, { onDelete: 'cascade' }),
    madeBy: integer().references(() => accounts.id, { onDelete: 'set null' }),
    createdAt: integer().notNull(),
    expiresAt: integer().notNull(),
    lastSeenAt: integer().notNull(),
  },
  (t) => [index('sessions_account').on(t.accountId), index('sessions_office').on(t.officeId)],
);

/** One-time codes in links: connect a machine, sign a browser in, sign a screen in, claim the server. */
export const codes = sqliteTable(
  'codes',
  {
    hash: text().primaryKey(),
    kind: text({ enum: ['setup', 'signin', 'screen', 'claim'] }).notNull(),
    /** Whom it signs in or connects. */
    accountId: integer().references(() => accounts.id, { onDelete: 'cascade' }),
    officeId: text().references(() => offices.id, { onDelete: 'cascade' }),
    label: text(),
    tokenId: integer().references(() => tokens.id, { onDelete: 'cascade' }),
    madeBy: integer().references(() => accounts.id, { onDelete: 'cascade' }),
    createdAt: integer().notNull(),
    expiresAt: integer().notNull(),
  },
  (t) => [index('codes_expires').on(t.expiresAt)],
);

export const moments = sqliteTable(
  'moments',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    officeId: text()
      .notNull()
      .references(() => offices.id, { onDelete: 'cascade' }),
    caption: text().notNull(),
    scene: text({ mode: 'json' }).notNull(),
    createdBy: integer().references(() => accounts.id, { onDelete: 'set null' }),
    createdAt: integer().notNull(),
  },
  (t) => [index('moments_office').on(t.officeId)],
);

export const rooms = sqliteTable(
  'rooms',
  {
    id: text().primaryKey(),
    officeId: text()
      .notNull()
      .references(() => offices.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    version: integer().notNull(),
    def: text({ mode: 'json' }).notNull(),
    createdAt: integer().notNull(),
    updatedAt: integer().notNull(),
  },
  (t) => [index('rooms_office').on(t.officeId)],
);

export const assets = sqliteTable(
  'assets',
  {
    officeId: text()
      .notNull()
      .references(() => offices.id, { onDelete: 'cascade' }),
    hash: text().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    bytes: integer().notNull(),
    createdAt: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.officeId, t.hash] })],
);

/**
 * What people ask the office, or one colleague, for. The text and the thread are kept only while a
 * request is open and for a day after it closes; then the row goes, replies and all.
 */
export const requests = sqliteTable(
  'requests',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    officeId: text()
      .notNull()
      .references(() => offices.id, { onDelete: 'cascade' }),
    kind: text({ enum: ['help', 'review', 'question', 'poll'] }).notNull(),
    state: text({ enum: ['open', 'returned', 'taken', 'solved', 'cancelled', 'expired'] }).notNull(),
    visibility: text({ enum: ['private', 'office'] }).notNull(),
    source: text({ enum: ['person', 'agent'] }).notNull(),
    agentReads: integer({ mode: 'boolean' }).notNull().default(false),
    askedBy: integer()
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    /** null: anyone in the office. */
    askedOf: integer().references(() => accounts.id, { onDelete: 'set null' }),
    takenBy: integer().references(() => accounts.id, { onDelete: 'set null' }),
    suggested: integer().references(() => accounts.id, { onDelete: 'set null' }),
    /** Everyone a private request has been put to: they may keep reading it after passing it on. */
    sharedWith: text({ mode: 'json' }).$type<number[]>().notNull(),
    text: text().notNull(),
    choices: text({ mode: 'json' }).$type<string[]>(),
    createdAt: integer().notNull(),
    /** When it was put to `askedOf`: at the start, or when redirected. */
    askedAt: integer().notNull(),
    deliveredAt: integer(),
    seenAt: integer(),
    takenAt: integer(),
    startsAt: integer(),
    expiresAt: integer().notNull(),
    closedAt: integer(),
    closedBy: integer(),
    /** When the asker was told nobody had answered, and when the taker was reminded to go. */
    nudgedAt: integer(),
    remindedAt: integer(),
    thanked: integer({ mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('requests_office_state').on(t.officeId, t.state), index('requests_closed').on(t.closedAt)],
);

export const requestReplies = sqliteTable(
  'request_replies',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    requestId: integer()
      .notNull()
      .references(() => requests.id, { onDelete: 'cascade' }),
    accountId: integer()
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    text: text(),
    byAgent: integer({ mode: 'boolean' }).notNull().default(false),
    choice: integer(),
    at: integer().notNull(),
  },
  (t) => [index('request_replies_request').on(t.requestId)],
);

/** What the server has to remember about itself between starts; see `lib/state.ts`. */
export const serverState = sqliteTable('server_state', {
  key: text().primaryKey(),
  value: text().notNull(),
});

/** Addresses offices have given up: old links and screens still lead there, so nobody else gets them soon. */
export const releasedSlugs = sqliteTable('released_slugs', {
  slug: text().primaryKey(),
  officeId: text().notNull(),
  releasedAt: integer().notNull(),
});
