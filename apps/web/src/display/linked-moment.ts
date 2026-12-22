/**
 * The moment in this page's address (`?moment=5`). Somebody who still has to sign in does so with a
 * link that opens another page, so it is remembered for a while and opened after that.
 */
const KEY = 'agents-coworkers.moment';
const KEEP_MS = 15 * 60_000;

function inAddress(): number | null {
  const id = Number(new URLSearchParams(location.search).get('moment'));
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Whether the address names a moment, which is then kept for after the sign-in. */
export function rememberMoment(slug: string): boolean {
  const id = inAddress();
  if (id === null) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ slug, id, at: Date.now() }));
  } catch {
    // no storage in this browser: the link has to be opened again
  }
  return true;
}

/** The moment to open now, once. */
export function takeMoment(slug: string): number | null {
  let kept: { slug?: unknown; id?: unknown; at?: unknown } | null = null;
  try {
    kept = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (kept?.slug === slug) localStorage.removeItem(KEY);
  } catch {
    // nothing kept
  }
  const linked = inAddress();
  if (linked !== null) return linked;
  const fresh = typeof kept?.at === 'number' && Date.now() - kept.at < KEEP_MS;
  return fresh && kept?.slug === slug && typeof kept.id === 'number' ? kept.id : null;
}
