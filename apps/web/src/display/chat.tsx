import { type ChatMessage, isActive, MAX_CHAT_TEXT, type OfficeView } from '@agents-coworkers/protocol';
import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { ApiError, api, explain } from '../api';
import { useKey } from '../keys';
import { Button, toast } from '../ui';
import { wake } from './overlay';
import { requests } from './requests';

const KEEP = 50;
const WAIT_S = 20;
/** A new message keeps the chat in view this long. */
const PEEK_MS = 9000;

const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** Messages arriving from the poll, the send, or an action, kept in order and without repeats. */
export const chatLog = {
  take: (_messages: readonly ChatMessage[], _quiet: boolean) => {},
};

/** The panel has buttons for what the end of a notice says to type. */
const withoutHint = ({ text, request }: ChatMessage) =>
  request?.hint && text.endsWith(request.hint) ? text.slice(0, -request.hint.length).trimEnd() : text;

export function Chat({ office, onRequest }: { office: OfficeView; onRequest: ((id: number) => void) | null }) {
  const shown = useSignal<ChatMessage[]>([]);
  const peek = useSignal(false);
  const typing = useSignal(false);
  const signedOut = useSignal(false);
  const text = useSignal('');
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const me = office.me!.id;

  useEffect(() => {
    let peekTimer = 0;
    chatLog.take = (messages, quiet) => {
      const known = new Set(shown.value.map((m) => m.id));
      const fresh = messages.filter((m) => !known.has(m.id));
      if (fresh.length === 0) return;
      shown.value = [...shown.value, ...fresh].sort((a, b) => a.id - b.id).slice(-KEEP);
      if (!quiet && fresh.some((m) => m.personId !== me)) {
        peek.value = true;
        clearTimeout(peekTimer);
        peekTimer = window.setTimeout(() => (peek.value = false), PEEK_MS);
      }
    };

    requests.value = [];
    let cursor: number | null = null;
    let stopped = false;
    const poll = async () => {
      let waitMs = 50;
      try {
        const body = await api.chat(office.slug, cursor, WAIT_S);
        if (stopped) return;
        requests.value = body.requests;
        chatLog.take(body.messages, cursor === null);
        for (const m of body.messages) cursor = Math.max(cursor ?? 0, m.id);
        cursor ??= 0;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          // Signed out somewhere else, or the sign-in ran out: stop asking.
          signedOut.value = true;
          requests.value = [];
          return;
        }
        waitMs = e instanceof ApiError && e.status === 404 ? 10 * 60_000 : 5000;
      }
      if (!stopped) setTimeout(() => void poll(), waitMs);
    };
    void poll();
    return () => {
      stopped = true;
    };
  }, []);

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown.value]);

  const focus = () => {
    wake();
    input.current?.focus();
  };
  useKey('enter', focus);
  useKey('c', focus);

  const send = async (e: Event) => {
    e.preventDefault();
    const said = text.value.replace(/\s+/g, ' ').trim();
    if (said === '') return;
    text.value = '';
    try {
      chatLog.take([await api.send(office.slug, { text: said })], true);
    } catch (err) {
      text.value = said;
      toast(`Not sent: ${explain(err)}`, 4500);
    }
  };

  return (
    <div class={`chat${peek.value ? ' peek' : ''}${typing.value ? ' typing' : ''}`}>
      <div class="log" ref={log}>
        {shown.value.length === 0 ? (
          <p class="muted">Nobody has said anything yet.</p>
        ) : (
          shown.value.map((m) => (
            // Something done to a colleague reads on from the name: "Ada threw a tomato at Bob".
            <p key={m.id} class={m.action ? 'did' : undefined}>
              <time>{clock(m.at)}</time> <b style={{ color: m.color }}>{m.name}</b>
              {m.action ? ` ${m.text}` : `: ${onRequest ? withoutHint(m) : m.text}`}
              {onRequest && requests.value.some((r) => r.id === m.request?.id && isActive(r.state)) ? (
                <Button kind="quiet" class="show" onClick={() => onRequest(m.request!.id)}>
                  Show
                </Button>
              ) : null}
            </p>
          ))
        )}
      </div>
      <form onSubmit={send}>
        <input
          ref={input}
          type="text"
          maxLength={MAX_CHAT_TEXT}
          autocomplete="off"
          disabled={signedOut.value}
          placeholder={
            signedOut.value ? 'Signed out. npx agents-coworkers open for a new link' : 'Say something to the office'
          }
          value={text.value}
          onInput={(e) => (text.value = e.currentTarget.value)}
          onFocus={() => (typing.value = true)}
          onBlur={() => (typing.value = false)}
        />
      </form>
    </div>
  );
}
