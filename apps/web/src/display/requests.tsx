import {
  agentOf,
  isActive,
  KINDS,
  MAX_CHOICE_TEXT,
  MAX_CHOICES,
  MAX_REPLY_TEXT,
  MAX_REQUEST_TEXT,
  type OfficeView,
  type Person,
  type RequestKind,
  type RequestOp,
  type RequestView,
} from '@agents-coworkers/protocol';
import { signal, useSignal } from '@preact/signals';
import { useQuery } from '@tanstack/preact-query';
import { useEffect, useRef } from 'preact/hooks';
import { api, explain } from '../api';
import { useKey } from '../keys';
import { Button, toast, when } from '../ui';

/** What this person may see, as the chat's poll last brought it. */
export const requests = signal<RequestView[]>([]);

const keep = (r: RequestView) => {
  requests.value = requests.value.some((x) => x.id === r.id)
    ? requests.value.map((x) => (x.id === r.id ? r : x))
    : [...requests.value, r];
};

const KIND_LABELS: Record<RequestKind, { tab: string; placeholder: string }> = {
  help: { tab: 'Help', placeholder: 'What are you stuck on?' },
  review: { tab: 'Review', placeholder: 'What should they look at?' },
  question: { tab: 'Question', placeholder: 'What do you want to know?' },
  poll: { tab: 'Poll', placeholder: 'What should people choose?' },
};

const LATER_MIN = [15, 30, 60, 120];

const answered = (r: RequestView, me: number) => r.replies.some((x) => x.by.id === me);

/** It waits for something only this person can do. */
export function needsMe(r: RequestView, me: number): boolean {
  if (r.from.id === me) return r.state === 'returned';
  if (r.state === 'taken') return r.takenBy?.id === me && (r.startsAt ?? 0) <= Date.now();
  if (r.state !== 'open' || r.to?.id !== me) return false;
  return KINDS[r.kind].shape === 'claim' || !answered(r, me);
}

/** Someone else says it is solved: the asker may thank them, or say it is not. */
const toConfirm = (r: RequestView, me: number) =>
  r.from.id === me && r.state === 'solved' && !r.thanked && r.takenBy !== null;

export function summary(r: RequestView, me: number): string {
  const { wants } = KINDS[r.kind];
  if (r.from.id === me) return `Your ${r.kind} request was passed back`;
  if (r.state === 'taken') return `You are on ${r.from.name}'s ${r.kind}`;
  return `${r.from.name} asks you for ${wants}`;
}

function status(r: RequestView, me: number): string {
  const taker = r.takenBy?.id === me ? 'You' : r.takenBy?.name;
  const to = r.to?.id === me ? 'you' : r.to?.name;
  switch (r.state) {
    case 'open':
      if (r.to === null) return 'Open to everyone';
      return `Waiting for ${to}${r.seenAt !== null && r.from.id === me ? ', who has seen it' : ''}`;
    case 'returned':
      return r.suggested ? `${to} can't. They suggest ${r.suggested.name}` : `${to} can't right now`;
    case 'taken':
      return (r.startsAt ?? 0) > Date.now()
        ? `${taker} will start around ${when(r.startsAt!)}`
        : `${taker} ${taker === 'You' ? 'are' : 'is'} on it`;
    default:
      return taker ? `Solved with ${taker === 'You' ? 'you' : taker}` : 'Closed';
  }
}

export function Requests({
  office,
  wanted,
  onClose,
}: {
  office: OfficeView;
  wanted: number | null;
  onClose: () => void;
}) {
  const me = office.me!.id;
  const asking = useSignal(false);
  const people = useQuery({ queryKey: ['people', office.slug], queryFn: () => api.people(office.slug) });
  const others = (people.data ?? []).filter((p) => p.id !== me);
  useKey('escape', () => (asking.value ? (asking.value = false) : onClose()));

  const active = requests.value.filter((r) => isActive(r.state));
  const mine = requests.value.filter((r) => r.from.id === me && (isActive(r.state) || toConfirm(r, me)));
  const forMe = active.filter((r) => r.from.id !== me && (r.to?.id === me || r.takenBy?.id === me));
  const rest = active.filter((r) => r.from.id !== me && !forMe.includes(r));

  // The asker is told once their colleague has it in front of them.
  const unseen = forMe.filter((r) => r.to?.id === me && r.seenAt === null).map((r) => r.id);
  useEffect(() => {
    for (const id of unseen) api.request(office.slug, id, { op: 'seen' }).then(keep, () => {});
  }, [unseen.join()]);

  const group = (title: string, list: RequestView[]) =>
    list.length > 0 ? (
      <section>
        <h3>{title}</h3>
        {list.map((r) => (
          <Request key={r.id} slug={office.slug} r={r} me={me} others={others} wanted={r.id === wanted} />
        ))}
      </section>
    ) : null;

  return (
    <aside class="requests" aria-label="Requests">
      <header class="spread">
        <strong>Requests</strong>
        <Button kind="quiet" title="Close" onClick={onClose}>
          ✕
        </Button>
      </header>
      <div class="rows">
        {asking.value ? (
          <Ask slug={office.slug} others={others} onClose={() => (asking.value = false)} />
        ) : (
          <Button kind="primary" onClick={() => (asking.value = true)}>
            Ask for something
          </Button>
        )}
        {people.error ? <p class="muted">Could not load who is in the office.</p> : null}
        {group('For you', forMe)}
        {group('You asked', mine)}
        {group('In the office', rest)}
        {forMe.length + mine.length + rest.length === 0 && !asking.value ? (
          <p class="muted">Nobody is asking for anything.</p>
        ) : null}
      </div>
    </aside>
  );
}

function Request(props: { slug: string; r: RequestView; me: number; others: Person[]; wanted: boolean }) {
  const { slug, r, me, others, wanted } = props;
  const busy = useSignal(false);
  const reply = useSignal('');
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (wanted) card.current?.scrollIntoView({ block: 'nearest' });
  }, [wanted]);

  const act = async (op: RequestOp): Promise<boolean> => {
    if (busy.value) return false;
    busy.value = true;
    try {
      keep(await api.request(slug, r.id, op));
      return true;
    } catch (e) {
      toast(explain(e), 5000);
      return false;
    } finally {
      busy.value = false;
    }
  };
  const send = async (e: Event) => {
    e.preventDefault();
    const text = reply.value.trim();
    if (text !== '' && (await act({ op: 'reply', text }))) reply.value = '';
  };

  const own = r.from.id === me;
  const claim = KINDS[r.kind].shape === 'claim';
  const mineToTake = !own && claim && r.state === 'open' && (r.to === null || r.to.id === me);
  const holding = !own && r.state === 'taken' && r.takenBy?.id === me;
  const askedByName = mineToTake && r.to !== null;
  const talk = r.replies.filter((x) => x.text !== null);
  const button = (label: string, op: RequestOp, kind?: 'primary' | 'danger') => (
    <Button kind={kind} disabled={busy.value} onClick={() => void act(op)}>
      {label}
    </Button>
  );

  return (
    <article class={`request${wanted ? ' current' : ''}`} ref={card}>
      <div class="spread">
        <strong>
          {r.source === 'agent' ? (own ? 'Your agent' : agentOf(r.from.name)) : own ? 'You' : r.from.name} ·{' '}
          {KIND_LABELS[r.kind].tab}
        </strong>
        <small class="muted">{when(r.createdAt)}</small>
      </div>
      <p class="text">{r.text}</p>
      <small class="muted">{status(r, me)}</small>
      {r.agentReads ? <small class="muted">{own ? 'Your agent' : agentOf(r.from.name)} reads the replies</small> : null}

      {r.choices ? (
        <Choices r={r} me={me} busy={busy.value} vote={(choice) => void act({ op: 'reply', choice })} />
      ) : null}
      {talk.length > 0 ? (
        <div class="thread">
          {talk.map((x) => (
            <p key={x.id}>
              <b style={{ color: x.by.color }}>{x.byAgent ? agentOf(x.by.name) : x.by.name}</b>: {x.text}
            </p>
          ))}
        </div>
      ) : null}

      <div class="row">
        {mineToTake ? button("I'm on it", { op: 'take' }, 'primary') : null}
        {askedByName || holding ? button('Done', { op: 'done' }, holding ? 'primary' : undefined) : null}
        {askedByName || holding ? button("I can't", { op: 'pass' }) : null}
        {mineToTake ? (
          <Pick
            label="Later…"
            disabled={busy.value}
            options={LATER_MIN.map((m) => [
              String(m),
              m < 60 ? `In ${m} min` : m === 60 ? 'In an hour' : `In ${m / 60} hours`,
            ])}
            onPick={(m) => void act({ op: 'take', inMinutes: Number(m) })}
          />
        ) : null}

        {own && isActive(r.state) ? (
          <>
            {button(claim ? 'Solved' : 'Close it', { op: 'done' }, r.state === 'returned' ? undefined : 'primary')}
            {r.kind === 'poll' ? null : (
              <Pick
                label="Ask someone else…"
                disabled={busy.value}
                options={[
                  ...(r.to === null && r.state === 'open' ? [] : [['all', 'Everyone'] as [string, string]]),
                  ...others
                    .filter((p) => p.id !== r.to?.id)
                    .map((p): [string, string] => [
                      String(p.id),
                      p.id === r.suggested?.id ? `${p.name} (suggested)` : p.name,
                    ]),
                ]}
                onPick={(to) => void act({ op: 'redirect', to: to === 'all' ? null : Number(to) })}
              />
            )}
            {button('Cancel it', { op: 'cancel' }, 'danger')}
          </>
        ) : null}
        {toConfirm(r, me) ? (
          <>
            {button(`Thank ${r.takenBy!.name}`, { op: 'thanks' }, 'primary')}
            {r.closedBy?.id === r.takenBy!.id ? button('Still stuck', { op: 'stuck' }) : null}
          </>
        ) : null}
      </div>

      {isActive(r.state) && r.kind !== 'poll' ? (
        <form class="reply" onSubmit={send}>
          <input
            type="text"
            maxLength={MAX_REPLY_TEXT}
            autocomplete="off"
            aria-label="Reply"
            placeholder={own || claim ? 'Reply' : 'Your answer'}
            value={reply.value}
            onInput={(e) => (reply.value = e.currentTarget.value)}
          />
          <Button type="submit" disabled={busy.value || reply.value.trim() === ''}>
            Send
          </Button>
        </form>
      ) : null}
    </article>
  );
}

function Choices(props: { r: RequestView; me: number; busy: boolean; vote: (choice: number) => void }) {
  const { r, me, busy, vote } = props;
  return (
    <div class="choices">
      {r.choices!.map((choice, i) => {
        const votes = r.replies.filter((x) => x.choice === i);
        return (
          <Button
            key={`${i} ${choice}`}
            aria-pressed={votes.some((v) => v.by.id === me)}
            title={votes.map((v) => v.by.name).join(', ')}
            disabled={busy || !isActive(r.state)}
            onClick={() => vote(i)}
          >
            <span>{choice}</span>
            <span>{votes.length}</span>
          </Button>
        );
      })}
    </div>
  );
}

/** A button that opens a list: picking from it acts at once. */
function Pick(props: {
  label: string;
  options: [value: string, label: string][];
  disabled: boolean;
  onPick: (value: string) => void;
}) {
  if (props.options.length === 0) return null;
  return (
    <select
      aria-label={props.label}
      value=""
      disabled={props.disabled}
      onChange={(e) => {
        const { value } = e.currentTarget;
        e.currentTarget.value = '';
        if (value !== '') props.onPick(value);
      }}
    >
      <option value="">{props.label}</option>
      {props.options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

function Ask({ slug, others, onClose }: { slug: string; others: Person[]; onClose: () => void }) {
  const kind = useSignal<RequestKind>('help');
  const to = useSignal('');
  const text = useSignal('');
  const choices = useSignal(['', '']);
  const busy = useSignal(false);
  const problem = useSignal<string | null>(null);
  const poll = kind.value === 'poll';
  const filled = choices.value.map((c) => c.trim()).filter((c) => c !== '');
  const ready = text.value.trim() !== '' && (!poll || filled.length >= 2);
  const colleague = poll ? undefined : others.find((p) => String(p.id) === to.value);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!ready || busy.value) return;
    busy.value = true;
    problem.value = null;
    try {
      keep(
        await api.ask(slug, {
          kind: kind.value,
          text: text.value.trim(),
          to: colleague?.id ?? null,
          ...(poll ? { choices: filled } : {}),
        }),
      );
      onClose();
    } catch (err) {
      problem.value = explain(err);
    } finally {
      busy.value = false;
    }
  };

  return (
    <form class="ask" onSubmit={submit}>
      <div class="row">
        {(Object.keys(KIND_LABELS) as RequestKind[]).map((k) => (
          <Button key={k} aria-pressed={k === kind.value} onClick={() => (kind.value = k)}>
            {KIND_LABELS[k].tab}
          </Button>
        ))}
      </div>
      {poll ? null : (
        <select aria-label="Who to ask" value={to.value} onChange={(e) => (to.value = e.currentTarget.value)}>
          <option value="">Everyone in the office</option>
          {others.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.name}
            </option>
          ))}
        </select>
      )}
      <textarea
        rows={3}
        maxLength={MAX_REQUEST_TEXT}
        aria-label="What you need"
        placeholder={KIND_LABELS[kind.value].placeholder}
        value={text.value}
        onInput={(e) => (text.value = e.currentTarget.value)}
        ref={(el) => {
          if (el && !el.dataset.focused) {
            el.dataset.focused = '1';
            el.focus();
          }
        }}
      />
      {poll
        ? choices.value.map((c, i) => (
            <input
              key={i}
              type="text"
              maxLength={MAX_CHOICE_TEXT}
              aria-label={`Choice ${i + 1}`}
              placeholder={`Choice ${i + 1}`}
              value={c}
              onInput={(e) => {
                const { value } = e.currentTarget;
                choices.value = choices.value.map((x, k) => (k === i ? value : x));
              }}
            />
          ))
        : null}
      {poll && choices.value.length < MAX_CHOICES ? (
        <Button kind="quiet" onClick={() => (choices.value = [...choices.value, ''])}>
          Add a choice
        </Button>
      ) : null}
      <small class="muted">
        {colleague ? `Only ${colleague.name} will see this.` : 'Everyone in the office will see this.'}
      </small>
      {problem.value ? <small class="wrong">{problem.value}</small> : null}
      <div class="row">
        <Button type="submit" kind="primary" disabled={!ready || busy.value}>
          Ask {colleague?.name ?? 'everyone'}
        </Button>
        <Button onClick={onClose}>Never mind</Button>
      </div>
    </form>
  );
}
