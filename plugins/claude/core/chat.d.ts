/**
 * Every UI (the Claude Code mod, the OpenCode TUI plugin, `npx agents-coworkers chat`)
 * hands this client its own way to make a request and to wait, so the same rules hold everywhere.
 *
 * It is a separate path from the reporter, which sends status and nothing
 * else: a message leaves this machine only because a person typed it. (An
 * agent that may write in the office does it through the server's MCP address, never here.)
 */
/** One line of the team chat, as the server hands it out. */
export type ChatMessage = {
    id: number;
    personId: number;
    name: string;
    /** The sender's shirt colour on the display, `#rrggbb`. */
    color: string;
    text: string;
    /** Server time, ms since the epoch. */
    at: number;
    /**
     * Set when the line is something done to a colleague (`!tomato Ada`); `text`
     * then reads on from the sender's name: "threw a tomato at Ada".
     */
    action?: string;
    /** Whom it was done to. */
    targetId?: number;
    /** A notice about a request, or a reply in its thread, from the "Office" (person 0) or a colleague. */
    request?: {
        id: number;
        kind: string;
        hint?: string;
    };
};
export type RequestPerson = {
    id: number;
    name: string;
};
/**
 * A request this person may see, as the poll hands it out; closed ones stay for a day. Only fields of
 * the protocol's `RequestView`, so that the web page can hand one of those to the rules in requests.ts.
 */
export type OfficeRequest = {
    id: number;
    /** help, review, question or poll. */
    kind: string;
    /** open, returned, taken, solved, cancelled or expired. */
    state: string;
    from: RequestPerson;
    /** `agent` when their agent made it for them. */
    source?: string;
    /** That agent gets to read the replies. */
    agentReads?: boolean;
    /** null: asked of everyone. */
    to: RequestPerson | null;
    takenBy: RequestPerson | null;
    /** Whom `to` named instead when they passed it back. */
    suggested?: RequestPerson | null;
    text: string;
    choices: string[] | null;
    /** When `to` opened it. */
    seenAt?: number | null;
    /** When whoever took it gets to it; server time. */
    startsAt: number | null;
    closedBy: RequestPerson | null;
    thanked: boolean;
    replies: {
        by: RequestPerson;
        text: string | null;
        choice: number | null;
    }[];
};
/** What can be done to a request, as the server takes it. */
export type RequestOp = {
    op: 'take';
    inMinutes?: number;
} | {
    op: 'pass';
    note?: string;
} | {
    op: 'reply';
    text?: string;
    choice?: number;
} | {
    op: 'redirect';
    to: number | null;
} | {
    op: 'done' | 'cancel' | 'thanks' | 'stuck';
};
/** `to`: null for everyone. `choices` only for a poll. */
export type NewRequest = {
    kind: string;
    text: string;
    to: number | null;
    choices?: string[];
};
export type Done = {
    ok: true;
} | {
    ok: false;
    problem: string;
};
/**
 * `off`: no server URL or token is set. `denied`: the server refused the token.
 * `offline`: the server did not answer; the client keeps trying.
 * `closed`: the chat is switched off in the office, or the person is in no office.
 */
export type ChatStatus = 'off' | 'connecting' | 'online' | 'offline' | 'denied' | 'closed';
export type ChatMe = {
    id: number;
    name: string;
};
export type ChatRequestInit = {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
};
export type ChatRequest = (url: string, init: ChatRequestInit) => Promise<{
    status: number;
    text: string;
}>;
export type ChatState = {
    status: ChatStatus;
    me: ChatMe | null;
    messages: ChatMessage[];
    requests: OfficeRequest[];
};
export type Chat = {
    readonly state: ChatState;
    start(firstMs?: number): void;
    stop(): void;
    send(typed: string): Promise<{
        ok: true;
        message: ChatMessage | null;
    } | {
        ok: false;
        problem: string | null;
    }>;
    personalLink(): Promise<{
        url: string;
        seconds: number;
    } | {
        problem: string;
    }>;
    /** Does something to a request, and keeps what the server says it is now. */
    act(id: number, op: RequestOp): Promise<Done>;
    ask(what: NewRequest): Promise<Done>;
    /** Everyone else in the office; empty when the server cannot say. */
    colleagues(): Promise<RequestPerson[]>;
};
/** As many messages as the server remembers. */
export declare const KEEP = 50;
export declare const MAX_TEXT = 280;
/** A command (`!help @maria …`) may carry a request, which is longer than a chat line. */
export declare const MAX_COMMAND = 540;
export declare const WAIT_S = 20;
export declare const RETRY_MAX_MS = 60000;
export declare const CLOSED_RETRY_MS: number;
export declare function isMessage(value: unknown): value is ChatMessage;
/** What the server said, read defensively: an older or newer server may differ. */
export declare function toRequest(value: unknown): OfficeRequest | null;
export declare function merge(list: readonly ChatMessage[], more: readonly ChatMessage[]): ChatMessage[];
export declare function refusal(body: string): {
    code: string;
    message: string | null;
};
export declare function cleanLine(typed: string): string;
export declare function fetchRequest(url: string, { method, headers, body, timeoutMs }?: ChatRequestInit): Promise<{
    status: number;
    text: string;
}>;
export declare const timerAfter: (ms: number, fn: () => void) => void;
/** `url` has no trailing slash ('' when not set up). */
export declare function createChat({ url, token, request, after, onChange, setupHint, }: {
    url: string;
    token: string;
    request: ChatRequest;
    after: (ms: number, fn: () => void) => void;
    onChange?: (change: {
        fresh: ChatMessage[];
        history: boolean;
    }) => void | Promise<void>;
    setupHint?: string;
}): Chat;
