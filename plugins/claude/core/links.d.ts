/**
 * The links an office server hands out: the server and its pages make them here, and every client
 * reads them here, so both sides agree on what one looks like. No Node APIs, like office.ts.
 */
/** As routes, for the server and the pages. */
export declare const LINK_ROUTES: {
    readonly connect: '/connect/:code';
    readonly signIn: '/signin/:code';
    readonly join: '/:slug/join/:code';
};
export declare const connectPath: (code: string) => string;
export declare const signInPath: (code: string) => string;
/** INVITE_CODE may be anything its admin typed; the other codes are the server's own. */
export declare const joinPath: (slug: string, code: string) => string;
/** What a one-time code is made of. Anything else in its place was cut short, or put there by somebody else. */
export declare const isCode: (code: string) => boolean;
export type OfficeLink = 
/** `code` is null when what stands in its place is not a whole code. */
{
    kind: 'connect' | 'signin';
    server: string;
    code: string | null;
} | {
    kind: 'join';
    server: string;
}
/** Any other address: the server's own, or a page on it. */
 | {
    kind: 'address';
    server: string;
};
/** What a pasted link is; null when it is no web address. The server may be under a path. */
export declare function readLink(text: string): OfficeLink | null;
