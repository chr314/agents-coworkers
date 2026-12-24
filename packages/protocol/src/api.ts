import { LookChoice } from './look.ts';
import { OfficeName, OfficeSettings, Slug } from './office.ts';
import { RoomDef } from './room.ts';
import { Color, Nullable, type Static, Strict, Type } from './schema.ts';

/** The npm package that connects a person's coding agents; the join page pins this version. */
export const CLI_PACKAGE = 'agents-coworkers';
export const CLI_VERSION = '0.2.0';

export const SETUP_CODE_S = 30 * 60;
export const SIGNIN_CODE_S = 120;
export const SCREEN_CODE_S = 24 * 3600;
export const CLAIM_CODE_S = 7 * 24 * 3600;

export type Role = 'owner' | 'member';
export type CodeKind = 'setup' | 'signin' | 'screen' | 'claim';

export interface ApiError {
  error: { code: string; message: string; problems?: string[] };
}

export interface Person {
  id: number;
  /** The username: one word, nobody else's on the server. The chat, requests and lists use it. */
  name: string;
  color: string;
}

export interface Account extends Person {
  /** What the office shows over their characters and in balloons instead of the username; null when they gave none. */
  fullName: string | null;
  look: LookChoice | null;
  admin: boolean;
}

export interface OfficeRef {
  id: string;
  slug: string;
  name: string;
}

export interface Membership {
  office: OfficeRef;
  role: Role;
  showAgents: boolean;
}

/** `GET /api/me`, with a browser cookie or an agent token. */
export interface Me {
  account: Account;
  memberships: Membership[];
  /** Where the plugin's chat and `open` go; the office joined first unless changed. */
  home: OfficeRef | null;
}

export type Viewer = 'owner' | 'member' | 'admin' | 'screen' | 'visitor';

/** `GET /api/offices/:slug`: what the display and the office pages start from. */
export interface OfficeView extends OfficeRef {
  settings: OfficeSettings;
  viewer: Viewer;
  me: Person | null;
}

export interface Member extends Person {
  fullName: string | null;
  role: Role;
  joinedAt: number;
}

export interface ScreenInfo {
  id: string;
  label: string;
  createdAt: number;
  lastSeenAt: number;
  /** Who paired it; null when that is not known or their account is gone. */
  by: string | null;
}

/** A link for a screen that nobody has opened yet. */
export interface ScreenLink {
  id: string;
  label: string;
  createdAt: number;
  expiresAt: number;
  by: string | null;
}

/** `GET /api/offices/:slug/manage`, for owners and admins. */
export interface OfficeManage extends OfficeView {
  members: Member[];
  invite: boolean;
  screens: ScreenInfo[];
  screenLinks: ScreenLink[];
  maxMembers: number;
}

export interface Link {
  url: string;
  expiresIn: number;
}

/** `GET /api/codes/:code`: what a link is for, without using it up. */
export interface CodeInfo {
  kind: CodeKind;
  office: OfficeRef | null;
  signedInAs: Person | null;
  /** For a sign-in link: the account it signs the browser in to. */
  account: Person | null;
}

export interface SignedIn {
  to: string;
}

export interface JoinInfo {
  office: OfficeRef;
  signedInAs: Person | null;
  member: boolean;
}

export interface Joined {
  office: OfficeRef;
  setup: Link;
}

/** What a setup code is exchanged for, once: the token is shown nowhere else. */
export interface SetupGrant {
  token: string;
  account: Person;
  home: OfficeRef | null;
  offices: (OfficeRef & { url: string })[];
}

export interface RoomInfo {
  id: string;
  ref: string;
  name: string;
  version: number;
  updatedAt: number;
}

export interface AssetInfo {
  hash: string;
  width: number;
  height: number;
  bytes: number;
  url: string;
}

export interface AdminOverview {
  mode: 'single' | 'open';
  offices: number;
  accounts: number;
  sessions: number;
  version: string;
}

export interface AdminOffice extends OfficeRef {
  members: number;
  createdAt: number;
  lastActiveAt: number;
}

export interface AdminAccount extends Person {
  admin: boolean;
  offices: number;
  createdAt: number;
}

const PersonName = Type.String({ minLength: 1, maxLength: 40 });
const FullName = Nullable(Type.String({ maxLength: 40 }));

export const NewPerson = Type.Object(
  {
    name: PersonName,
    fullName: Type.Optional(FullName),
    color: Type.Optional(Color),
    look: Type.Optional(Nullable(LookChoice)),
  },
  Strict,
);

export const CreateOffice = Type.Object(
  { name: OfficeName, slug: Type.Optional(Slug), you: Type.Optional(NewPerson) },
  Strict,
);
export type CreateOffice = Static<typeof CreateOffice>;

export const UpdateOffice = Type.Object(
  { name: Type.Optional(OfficeName), slug: Type.Optional(Slug), settings: Type.Optional(OfficeSettings) },
  Strict,
);
export type UpdateOffice = Static<typeof UpdateOffice>;

export const UpdateMe = Type.Object(
  {
    name: Type.Optional(PersonName),
    fullName: Type.Optional(FullName),
    color: Type.Optional(Color),
    look: Type.Optional(Nullable(LookChoice)),
    home: Type.Optional(Type.String({ maxLength: 40 })),
  },
  Strict,
);
export type UpdateMe = Static<typeof UpdateMe>;

export const UpdateMembership = Type.Object({ showAgents: Type.Boolean() }, Strict);
export const UpdateMember = Type.Object({ role: Type.Enum(['owner', 'member']) }, Strict);
export const CreateScreen = Type.Object({ label: Type.String({ minLength: 1, maxLength: 40 }) }, Strict);
export const SignIn = Type.Object(
  { code: Type.String({ minLength: 8, maxLength: 80 }), you: Type.Optional(NewPerson) },
  Strict,
);
export const Setup = Type.Object(
  { code: Type.String({ minLength: 8, maxLength: 80 }), label: Type.Optional(Type.String({ maxLength: 40 })) },
  Strict,
);
export const Join = Type.Object({ you: Type.Optional(NewPerson) }, Strict);
export const SaveRoom = Type.Object({ room: RoomDef }, Strict);
export type SaveRoom = Static<typeof SaveRoom>;
/** `computers`: also ends every agent token of the account. */
export const SignOutEverywhere = Type.Object({ computers: Type.Optional(Type.Boolean()) }, Strict);
export const UpdateAccount = Type.Object({ admin: Type.Boolean() }, Strict);

export interface TokenInfo {
  id: number;
  label: string;
  createdAt: number;
  lastUsedAt: number | null;
  /** The computer whose token, or whose browser sign-in, made the link this one was connected with. */
  via: number | null;
}

/**
 * `POST` and `PATCH /api/me/mcp-token`. `reads`: the agents may read the replies to requests they
 * made, if the office's owners allow it.
 */
export const McpAccess = Type.Object({ reads: Type.Optional(Type.Boolean()) }, Strict);

/** `POST /api/me/mcp-token` */
export interface McpGrant {
  token: string;
}

/** `GET /api/server`: what every page needs before anything else. */
export interface ServerInfo {
  mode: 'single' | 'open';
  version: string;
  /** The office of a single-office server. */
  main: OfficeRef | null;
  /** A public office with a pretend team in it, to look at before making one. */
  demo: OfficeRef | null;
  /** Nobody is admin yet: the claim link printed at startup is waiting. */
  unclaimed: boolean;
  /** What a new member runs to connect their tools, before the setup link. */
  connectCommand: string;
  pluginSource: string;
}
