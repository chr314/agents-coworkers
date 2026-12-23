/** No Node APIs, so the Claude Code mod and the OpenCode TUI can load it too. */
import type { ChatMe, ChatMessage, ChatStatus } from './chat.ts';
export declare const COMMAND = "office";
export declare const OPEN_WORD = "open";
export declare function parseOffice(args: string | null | undefined): {
    kind: 'show';
} | {
    kind: 'open';
} | {
    kind: 'say';
    text: string;
};
export declare const TEXT: {
    readonly title: 'Office chat';
    readonly description: 'Open the office chat, send a message to it (/office <message>), or get a link to the office in a browser (/office open)';
    readonly argumentHint: '[message | open]';
    readonly empty: 'Nobody has said anything yet.';
    readonly placeholder: 'Say something to the office';
    readonly closed: 'Chat is switched off in this office.';
    readonly denied: 'The server refused your token. Ask for a new one.';
    readonly offline: 'The office server is not answering. Trying again…';
    readonly connecting: 'Connecting…';
    readonly actions: 'Or do something to a colleague: !tomato, !paper, !coffee or !cat, then a name.';
    readonly requests: 'Need something? !help, !review or !ask [@name] <what>, or !poll <question> | <a> | <b>.';
    readonly numbered: 'Answer one by its number: 1 done. /requests lists them.';
    readonly requestsTitle: 'Requests';
    readonly ask: 'Ask for something';
    readonly openHint: "/office open gives a link to watch the office in a browser, signed in as you.";
    readonly sent: 'Sent to the office.';
    readonly nothingToSend: 'Nothing to send.';
    readonly linkNote: '(works once, for a short while)';
    readonly linkLabel: 'Open the office as you';
    readonly online: (name: string | undefined, agent: string | null) => string;
    readonly unread: (n: number) => string;
};
/** What a line says, without the commands a notice ends with: every chat has its own way to answer. */
export declare function said(m: ChatMessage): string;
export declare function sentence(m: ChatMessage): string;
/** What an action's line says to this person: "threw a tomato at you" when it was at them. */
export declare function done(m: ChatMessage, me: ChatMe | null): string;
/**
 * What to pop up for new messages: something done to this person first, else the newest line. What
 * colleagues do to each other is left to the chat. A `poke` is shown even while the chat is open.
 */
export declare function news(fresh: readonly ChatMessage[], me: ChatMe | null): {
    text: string;
    poke: boolean;
} | null;
export declare function clock(at: number): string;
export declare function short(line: string, max: number): string;
export declare function lifetime(seconds: number): string;
export declare function footer(status: ChatStatus, me: ChatMe | null, agent: string | null, setupHint: string): string;
/**
 * Most likely first. For UIs that cannot ask Node (the Claude Code mod), so
 * they find the same file as the reporter.
 */
export declare function configFileCandidates({ configDir, xdgConfigHome, appData, home, }: {
    configDir?: string | undefined;
    xdgConfigHome?: string | undefined;
    appData?: string | undefined;
    home?: string | undefined;
}): string[];
export declare function settingsFromFile(text: string): {
    url: string;
    token: string;
} | null;
