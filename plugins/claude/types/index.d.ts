// Self-contained, as the plugin contract must be: these mirror core/chat.d.ts.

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
  /** Set when the line is something done to a colleague (`!tomato Ada`); `text` then reads on from the name. */
  action?: string;
  /** Whom it was done to. */
  targetId?: number;
  /** A notice about a request, or a reply in its thread. */
  request?: { id: number; kind: string; hint?: string };
};

export type RequestPerson = { id: number; name: string };

/** A request this person may see, as the poll hands it out. */
export type OfficeRequest = {
  id: number;
  kind: string;
  state: string;
  from: RequestPerson;
  source?: string;
  agentReads?: boolean;
  to: RequestPerson | null;
  takenBy: RequestPerson | null;
  suggested?: RequestPerson | null;
  text: string;
  choices: string[] | null;
  seenAt?: number | null;
  startsAt: number | null;
  closedBy: RequestPerson | null;
  thanked: boolean;
  replies: { by: RequestPerson; text: string | null; choice: number | null }[];
};

/** What the pane is in the middle of: a new request, or what an answer still needs. */
export type Doing =
  { what: 'new'; kind: string; to: number | null } | { what: 'text' | 'minutes' | 'person'; id: number };

export type ChatLink = {
  /**
   * `off`: no server URL or token is set. `denied`: the server refused the token.
   * `offline`: the server did not answer; the mod keeps trying.
   * `closed`: the chat is switched off in the office, or the person is in no office.
   */
  status: 'off' | 'connecting' | 'online' | 'offline' | 'denied' | 'closed';
  /** Who the server says this token belongs to. */
  me: { id: number; name: string } | null;
};

/** A link that signs a browser in as this person. It works once, for a short while. */
export type PersonalLink = {
  url: string;
};

declare module 'claude-code' {
  interface PluginState {
    'agents-coworkers': {
      messages: Shaped<ChatMessage[]>;
      link: ChatLink;
      /** Messages from other people that arrived while the pane was closed. */
      unread: number;
      /** Counts sent messages, so each one gets a fresh, empty field. */
      sent: number;
      /** Why the last message was not sent, shown under the field. */
      note: string | null;
      /** The personal link last asked for with `/office open`, while it still works. */
      door: PersonalLink | null;
      /** The open requests this person is part of, or that are open to everyone. */
      requests: Shaped<OfficeRequest[]>;
      doing: Doing | null;
      /** Who can be asked, as last looked up. */
      people: RequestPerson[];
    };
  }
}
