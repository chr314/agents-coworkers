/**
 * The links an office server hands out: the server and its pages make them here, and every client
 * reads them here, so both sides agree on what one looks like. No Node APIs, like office.ts.
 */
/** As routes, for the server and the pages. */
export const LINK_ROUTES = {
    connect: '/connect/:code',
    signIn: '/signin/:code',
    join: '/:slug/join/:code',
};
export const connectPath = (code) => `/connect/${code}`;
export const signInPath = (code) => `/signin/${code}`;
/** INVITE_CODE may be anything its admin typed; the other codes are the server's own. */
export const joinPath = (slug, code) => `/${slug}/join/${encodeURIComponent(code)}`;
/** What a one-time code is made of. Anything else in its place was cut short, or put there by somebody else. */
export const isCode = (code) => /^[A-Za-z0-9_-]{8,128}$/.test(code);
/** What a pasted link is; null when it is no web address. The server may be under a path. */
export function readLink(text) {
    let url;
    try {
        url = new URL(text.trim());
    }
    catch {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:')
        return null;
    // The origin leaves out a name and password; a query or fragment is never part of our links.
    const path = url.pathname.replace(/\/+$/, '');
    const once = /^(.*)\/(connect|signin)(?:\/([^/]*))?$/.exec(path);
    if (once) {
        const code = once[3] ?? '';
        return {
            kind: once[2],
            server: `${url.origin}${once[1]}`,
            code: isCode(code) ? code : null,
        };
    }
    const join = /^(.*)\/[^/]+\/join\/[^/]+$/.exec(path);
    if (join)
        return { kind: 'join', server: `${url.origin}${join[1]}` };
    return { kind: 'address', server: `${url.origin}${path}` };
}
