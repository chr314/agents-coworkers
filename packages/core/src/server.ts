/**
 * What every client keeps to when it talks to an office server. The address came in a link somebody
 * sent, so the server may be anybody's: what it answers is shown in terminals and opened in
 * browsers. No Node APIs, like office.ts.
 */
import { readLink, signInPath } from './links.ts';

/** Control characters (a terminal obeys them), line separators, zero-width characters and direction overrides. */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

export const cleanText = (text: string): string => text.replace(INVISIBLE, ' ');

/** The JSON a server answered with, every string in it safe to print. */
export const readAnswer = (text: string): unknown =>
  JSON.parse(text, (_, value) => (typeof value === 'string' ? cleanText(value) : value));

/**
 * A redirect is an answer, never followed: the token would not go along, but the request would, to
 * whatever address the server names, such as one inside this person's own network.
 */
export const NO_REDIRECT = { redirect: 'manual' } as const;
export const isRedirect = (status: number): boolean => status >= 300 && status < 400;

/** The sign-in link on the server this person connected to: only its code is taken from the answer. */
export function signInLink(server: string, answered: unknown): string | null {
  const link = typeof answered === 'string' ? readLink(answered) : null;
  if (link?.kind !== 'signin' || link.code === null || readLink(server) === null) return null;
  return `${server}${signInPath(link.code)}`;
}

/** Whether what is sent there, the token first of all, can be read on the way. */
export function isPlainHttp(server: string): boolean {
  let url: URL;
  try {
    url = new URL(server);
  } catch {
    return false;
  }
  const local = /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(url.hostname);
  return url.protocol === 'http:' && !local;
}
