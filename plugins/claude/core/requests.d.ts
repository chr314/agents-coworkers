/**
 * Requests as every client offers them: what one says, and what this person can do with it now.
 * The server has the last word; this only decides what to show. No Node APIs, like office.ts.
 */
import type { ChatMe, NewRequest, OfficeRequest, RequestOp } from './chat.ts';
/** `needs`: something the person has to add first, then `requestOp` makes the op of it. */
export type RequestAction = {
    key: string;
    label: string;
    main?: true;
} & ({
    op: RequestOp;
} | {
    needs: 'text' | 'minutes' | 'person';
});
export declare const LATER_MIN: readonly [15, 30, 60, 120];
export declare const later: (minutes: number) => string;
export declare const REQUEST_KINDS: readonly [{
    readonly kind: 'help';
    readonly label: 'Help';
    readonly wants: 'a hand';
    readonly placeholder: 'What are you stuck on?';
}, {
    readonly kind: 'review';
    readonly label: 'Review';
    readonly wants: 'a review';
    readonly placeholder: 'What should they look at?';
}, {
    readonly kind: 'question';
    readonly label: 'Question';
    readonly wants: 'an answer';
    readonly placeholder: 'What do you want to know?';
}, {
    readonly kind: 'poll';
    readonly label: 'Poll';
    readonly wants: 'votes';
    readonly placeholder: 'Lunch at? | 12:30 | 13:00';
}];
declare const GROUPS: readonly ['forMe', 'mine', 'office'];
/** Whether it waits for this person, is their own, or is just going on in the office. */
export declare function requestGroup(r: OfficeRequest, me: ChatMe): (typeof GROUPS)[number];
/** What waits for this person first, then what they asked, then the rest of the office's. */
export declare function openRequests<R extends OfficeRequest>(list: readonly R[], me: ChatMe | null): R[];
/** Whom the asker can put it to instead: anyone but whoever it is waiting for now. */
export declare function askInstead<P extends {
    id: number;
}>(r: OfficeRequest, colleagues: readonly P[]): {
    everyone: boolean;
    people: P[];
};
export declare function requestTitle(r: OfficeRequest, me: ChatMe | null): string;
/** Where it stands, or '' while it simply waits. */
export declare function requestStatus(r: OfficeRequest, me: ChatMe | null, now?: number): string;
export declare function requestActions(r: OfficeRequest, me: ChatMe | null): RequestAction[];
/** A new request from one line; a poll's choices follow its question: `Lunch at? | 12:30 | 13:00`. */
export declare function newRequest(kind: string, to: number | null, line: string): NewRequest | {
    problem: string;
};
export {};
