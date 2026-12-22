import type {
  AdminAccount,
  AdminOffice,
  AdminOverview,
  ApiError as ApiErrorBody,
  AssetInfo,
  ChatMessage,
  ChatPoll,
  ChatSend,
  CodeInfo,
  CreateOffice,
  Joined,
  JoinInfo,
  Link,
  LookChoice,
  Me,
  Member,
  MomentInput,
  OfficeManage,
  OfficeRef,
  OfficeView,
  PackSummary,
  Person,
  RequestCreate,
  RequestOp,
  RequestView,
  RoomDef,
  RoomInfo,
  SavedMoment,
  SavedMomentMeta,
  Scene,
  ServerInfo,
  SignedIn,
  Static,
  TokenInfo,
  UpdateMe,
  UpdateOffice,
} from '@agents-coworkers/protocol';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly problems: string[] = [],
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, contentType = 'application/json'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': contentType },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'offline', 'The server did not answer');
  }
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const err = (json as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'error',
      err?.message ?? `The server answered ${res.status}`,
      err?.problems,
    );
  }
  return json as T;
}

const get = <T>(path: string) => request<T>('GET', path);
const post = <T>(path: string, body: unknown = {}) => request<T>('POST', path, body);
const patch = <T>(path: string, body: unknown) => request<T>('PATCH', path, body);
const put = <T>(path: string, body: unknown) => request<T>('PUT', path, body);
const del = (path: string) => request<void>('DELETE', path);

const office = (slug: string) => `/offices/${encodeURIComponent(slug)}`;

export interface NewPerson {
  name: string;
  fullName?: string;
  color?: string;
  look?: LookChoice | null;
}

export const api = {
  server: () => get<ServerInfo>('/server'),
  packs: () => get<PackSummary[]>('/packs'),

  me: () => get<Me>('/me'),
  updateMe: (body: UpdateMe) => patch<Me>('/me', body),
  deleteMe: () => del('/me'),
  setShowAgents: (slug: string, showAgents: boolean) => patch<Me>(`/me/offices/${slug}`, { showAgents }),
  leave: (slug: string) => del(`/me/offices/${slug}`),
  tokens: () => get<TokenInfo[]>('/me/tokens'),
  deleteToken: (id: number, through: boolean) => del(`/me/tokens/${id}${through ? '?through=1' : ''}`),
  setupLink: () => post<Link>('/me/setup-link'),

  code: (code: string) => get<CodeInfo>(`/codes/${encodeURIComponent(code)}`),
  signIn: (code: string, you?: NewPerson) => post<SignedIn>('/signin', you ? { code, you } : { code }),
  signOut: () => post<void>('/signout'),
  signOutEverywhere: (computers: boolean) => post<void>('/me/signout-everywhere', { computers }),

  createOffice: (body: CreateOffice) => post<OfficeRef>('/offices', body),
  office: (slug: string) => get<OfficeView>(office(slug)),
  manage: (slug: string) => get<OfficeManage>(`${office(slug)}/manage`),
  updateOffice: (slug: string, body: UpdateOffice) => patch<OfficeRef>(office(slug), body),
  deleteOffice: (slug: string) => del(office(slug)),
  newInvite: (slug: string) => post<Link>(`${office(slug)}/invite`),
  stopInvites: (slug: string) => del(`${office(slug)}/invite`),
  setRole: (slug: string, id: number, role: 'owner' | 'member') =>
    patch<Member[]>(`${office(slug)}/members/${id}`, { role }),
  removeMember: (slug: string, id: number) => request<Member[]>('DELETE', `${office(slug)}/members/${id}`),
  newScreen: (slug: string, label: string) => post<Link>(`${office(slug)}/screens`, { label }),
  removeScreen: (slug: string, id: string) => del(`${office(slug)}/screens/${id}`),
  cancelScreenLink: (slug: string, id: string) => del(`${office(slug)}/screen-links/${id}`),
  joinInfo: (slug: string, code: string) => get<JoinInfo>(`${office(slug)}/join/${encodeURIComponent(code)}`),
  join: (slug: string, code: string, you?: NewPerson) =>
    post<Joined>(`${office(slug)}/join/${encodeURIComponent(code)}`, you ? { you } : {}),

  chat: (slug: string, after: number | null, waitS = 0) =>
    get<ChatPoll>(`${office(slug)}/chat${after === null ? '' : `?after=${after}&wait=${waitS}`}`),
  send: (slug: string, body: ChatSend) => post<ChatMessage>(`${office(slug)}/chat`, body),

  people: (slug: string) => get<Person[]>(`${office(slug)}/people`),
  ask: (slug: string, body: RequestCreate) => post<RequestView>(`${office(slug)}/requests`, body),
  request: (slug: string, id: number, body: RequestOp) => post<RequestView>(`${office(slug)}/requests/${id}`, body),

  moments: (slug: string) => get<SavedMomentMeta[]>(`${office(slug)}/moments`),
  moment: (slug: string, id: number) => get<SavedMoment>(`${office(slug)}/moments/${id}`),
  saveMoment: (slug: string, body: Static<typeof MomentInput>) =>
    post<SavedMomentMeta>(`${office(slug)}/moments`, body),
  deleteMoment: (slug: string, id: number) => del(`${office(slug)}/moments/${id}`),

  rooms: (slug: string) => get<RoomInfo[]>(`${office(slug)}/rooms`),
  room: (slug: string, id: string) => get<RoomDef>(`${office(slug)}/rooms/${id}`),
  createRoom: (slug: string, room: RoomDef) => post<RoomInfo>(`${office(slug)}/rooms`, { room }),
  saveRoom: (slug: string, id: string, room: RoomDef) => put<RoomInfo>(`${office(slug)}/rooms/${id}`, { room }),
  deleteRoom: (slug: string, id: string) => del(`${office(slug)}/rooms/${id}`),
  assets: (slug: string) => get<AssetInfo[]>(`${office(slug)}/assets`),
  upload: (slug: string, png: Blob) => request<AssetInfo>('POST', `${office(slug)}/assets`, png, 'image/png'),
  deleteAsset: (slug: string, hash: string) => del(`${office(slug)}/assets/${hash}`),

  admin: () => get<AdminOverview>('/admin'),
  adminOffices: () => get<AdminOffice[]>('/admin/offices'),
  adminAccounts: () => get<AdminAccount[]>('/admin/accounts'),
  setAdmin: (id: number, admin: boolean) => patch<void>(`/admin/accounts/${id}`, { admin }),
  deleteAccount: (id: number) => del(`/admin/accounts/${id}`),
  adminDeleteOffice: (slug: string) => del(`/admin/offices/${slug}`),
};

export type { Scene };

export function explain(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong';
  return error.problems.length > 0 ? `${error.message}: ${error.problems.join('; ')}` : error.message;
}
