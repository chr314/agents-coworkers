import { isUsername, OFFICE_VOICE, REQUEST_KINDS, USERNAME_RULE } from '@agents-coworkers/protocol';
import type { Ctx } from '../context.ts';
import { fail } from '../lib/errors.ts';
import { cleanLine, sameName } from '../lib/text.ts';

/** The server's own lines in the chat are by the first; the rest are words of the commands. */
const RESERVED = [OFFICE_VOICE.name, 'everyone', 'anyone', 'all', ...REQUEST_KINDS];
const isReserved = (name: string) => RESERVED.some((word) => sameName(word, name));

/** The one place a username is accepted: nobody else's on the whole server, so that `!help @ada` means one person. */
export function newUsername(ctx: Ctx, typed: string, field: string, selfId: number | null): string {
  const name = cleanLine(typed, 200) ?? '';
  if (!isUsername(name)) fail(400, 'invalid', 'Pick another username', [`${field}: ${USERNAME_RULE}`]);
  if (isReserved(name))
    fail(400, 'invalid', 'Pick another username', [`${field}: that word means something in the chat`]);
  if (ctx.accounts.list().some((a) => a.id !== selfId && sameName(a.name, name)))
    fail(409, 'name_taken', 'Somebody on this server has that username', [`${field}: pick another`]);
  return name;
}

/** The name shown in the office, or null for none. It is free text, but not somebody else's username. */
export function newFullName(ctx: Ctx, typed: string | null, field: string, selfId: number | null): string | null {
  const name = cleanLine(typed ?? '', 40);
  if (name === null) return null;
  if (sameName(name, OFFICE_VOICE.name) || ctx.accounts.list().some((a) => a.id !== selfId && sameName(a.name, name)))
    fail(409, 'name_taken', 'That is somebody else’s username', [`${field}: pick another`]);
  return name;
}
