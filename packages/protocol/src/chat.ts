import { OFFICE_ACTIONS } from './actions.ts';
import { REQUEST_KINDS, type RequestView } from './requests.ts';
import { Color, type Static, Strict, Type } from './schema.ts';
import { oneLine } from './text.ts';

// The chat is a separate path from the reporter: a message exists only because a person typed it,
// or had their agent send it (over MCP). It is never read by, or sent to, anyone's coding agent.

export const MAX_CHAT_TEXT = 280;
export const CHAT_HISTORY = 50;
/** Kept under common proxy idle timeouts. */
export const MAX_CHAT_WAIT_S = 25;

export const ChatMessage = Type.Object(
  {
    id: Type.Integer({ minimum: 1 }),
    personId: Type.Integer(),
    name: Type.String(),
    color: Color,
    text: Type.String(),
    at: Type.Integer({ minimum: 0 }),
    action: Type.Optional(Type.Enum(OFFICE_ACTIONS)),
    targetId: Type.Optional(Type.Integer()),
    /** A line about a request: its notice, or a reply in its thread. Never shown on the display. */
    request: Type.Optional(
      Type.Object(
        {
          id: Type.Integer({ minimum: 1 }),
          kind: Type.Enum(REQUEST_KINDS),
          /** The end of `text` that says what to type next: a client with buttons leaves it out. */
          hint: Type.Optional(Type.String()),
        },
        Strict,
      ),
    ),
  },
  Strict,
);
export type ChatMessage = Static<typeof ChatMessage>;

export interface ChatPoll {
  me: { id: number; name: string };
  messages: ChatMessage[];
  /** The requests this person may see that are open, or closed less than a day ago. */
  requests: RequestView[];
}

export const ChatSend = Type.Union([
  Type.Object({ text: Type.String({ minLength: 1, maxLength: 2000 }) }, Strict),
  Type.Object(
    {
      action: Type.Enum(OFFICE_ACTIONS),
      targetId: Type.Integer(),
      /** The character that was picked, for somebody with several; any of theirs when unset. */
      agentId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
    },
    Strict,
  ),
]);
export type ChatSend = Static<typeof ChatSend>;

/** Control characters and line breaks become spaces, white space collapses, and it is cut at the limit. */
export function cleanChatText(value: unknown, max = MAX_CHAT_TEXT): string | null {
  if (typeof value !== 'string') return null;
  const text = oneLine(value);
  if (text.length === 0) return null;
  return [...text].slice(0, max).join('');
}
