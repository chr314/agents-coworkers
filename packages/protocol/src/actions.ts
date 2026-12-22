// Things a person can do to a character, a colleague's or their own. Like the chat, they happen only because
// somebody chose to, never because of what an agent is doing.

export const OFFICE_ACTIONS = ['tomato', 'paper', 'coffee', 'cat'] as const;
export type OfficeAction = (typeof OFFICE_ACTIONS)[number];

/** What a name is compared by: capitals and accents do not tell two people apart. */
export function foldName(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ς/g, 'σ').trim();
}

/** Reads `!tomato Ada` or `!tomato @ada`; `who` is empty when no name was given. */
export function parseOfficeAction(text: string): { action: OfficeAction; who: string } | null {
  const m = /^!([a-z]+)(?:\s+@?(.*))?$/i.exec(text);
  if (!m) return null;
  const action = OFFICE_ACTIONS.find((a) => a === m[1]!.toLowerCase());
  return action ? { action, who: (m[2] ?? '').trim() } : null;
}

export function officeActionText(action: OfficeAction, target: string): string {
  switch (action) {
    case 'tomato':
      return `threw a tomato at ${target}`;
    case 'paper':
      return `threw a ball of paper at ${target}`;
    case 'coffee':
      return `brought ${target} a coffee`;
    case 'cat':
      return `sent the cat to ${target}`;
  }
}

/** A username is what colleagues type after an @, so it is one word that ends in a letter or a number. */
const USERNAME = /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}._-]*[\p{L}\p{M}\p{N}])?$/u;
export const MAX_USERNAME = 40;
export const USERNAME_RULE = 'one word, of letters, numbers, - _ or .';
export const isUsername = (name: string): boolean => USERNAME.test(name) && [...name].length <= MAX_USERNAME;

/** "@Ada," and "ada:" are Ada. */
const typedName = (who: string) => foldName(who.replace(/[\s,:;.!?]+$/, ''));

type Named = { id: number; name: string };
type Found<T> = { ok: true; person: T } | { ok: false; error: string };

const notYourself = <T extends Named>(person: T, selfId?: number): Found<T> =>
  person.id === selfId ? { ok: false, error: 'That is you. Pick somebody else.' } : { ok: true, person };

/** For what only one person should read: the colleague with exactly that name. */
export function nameColleague<T extends Named>(people: readonly T[], who: string, selfId: number): Found<T> {
  const want = typedName(who);
  const person = people.find((p) => foldName(p.name) === want);
  if (person) return notYourself(person, selfId);
  const near = want === '' ? [] : people.filter((p) => foldName(p.name).startsWith(want));
  const hint = near.length > 0 ? ` Did you mean ${near.map((p) => `@${p.name}`).join(' or ')}?` : '';
  return { ok: false, error: `Nobody here is called ${who}.${hint}` };
}

/**
 * For the rest, a name may be cut short: the one colleague whose name is, or starts with, what was typed.
 * Without `selfId` it may be the asker too.
 */
export function findColleague<T extends Named>(people: readonly T[], who: string, selfId?: number): Found<T> {
  const want = typedName(who);
  if (want === '') return { ok: false, error: 'Say who: for example !tomato Ada.' };
  const exact = people.filter((p) => foldName(p.name) === want);
  const found = exact.length > 0 ? exact : people.filter((p) => foldName(p.name).startsWith(want));
  if (found.length === 0) return { ok: false, error: `Nobody here is called ${who}.` };
  if (found.length > 1) return { ok: false, error: `${found.map((p) => p.name).join(' or ')}? Type more of the name.` };
  return notYourself(found[0]!, selfId);
}
