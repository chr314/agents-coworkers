import {
  askInstead,
  LATER_MIN,
  later,
  openRequests,
  REQUEST_KINDS,
  type RequestAction,
  requestActions,
  requestGroup,
  requestStatus,
} from '@agents-coworkers/core/requests';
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

const answered = (r: RequestView, me: number) => r.replies.some((x) => x.by.id === me);

/** It waits for something only this person can do. */
export function needsMe(r: RequestView, me: number): boolean {
  if (r.from.id === me) return r.state === 'returned';
  if (r.state === 'taken') return r.takenBy?.id === me && (r.startsAt ?? 0) <= Date.now();
  if (r.state !== 'open' || r.to?.id !== me) return false;
  return KINDS[r.kind].shape === 'claim' || !answered(r, me);
}

export function summary(r: RequestView, me: number): string {
  const { wants } = KINDS[r.kind];
  if (r.from.id === me) return `Your ${r.kind} request was passed back`;
  if (r.state === 'taken') return `You are on ${r.from.name}'s ${r.kind}`;
  return `${r.from.name} asks you for ${wants}`;
}

function status(r: RequestView, me: Person): string {
  const said = requestStatus(r, me);
  if (said !== '') return said[0]!.toUpperCase() + said.slice(1);
  return r.to === null ? 'Open to everyone' : `Waiting for ${r.to.id === me.id ? 'you' : r.to.name}`;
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
  const me = office.me!;
  const asking = useSignal(false);
  const people = useQuery({ queryKey: ['people', office.slug], queryFn: () => api.people(office.slug) });
  const others = (people.data ?? []).filter((p) => p.id !== me.id);
  useKey('escape', () => (asking.value ? (asking.value = false) : onClose()));

  const open = openRequests(requests.value, me);
  const forMe = open.filter((r) => requestGroup(r, me) === 'forMe');
  const mine = open.filter((r) => requestGroup(r, me) === 'mine');
  const rest = open.filter((r) => requestGroup(r, me) === 'office');

  // The asker is told once their colleague has it in front of them.
  const unseen = forMe.filter((r) => r.to?.id === me.id && r.seenAt === null).map((r) => r.id);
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
        {open.length === 0 && !asking.value ? <p class="muted">Nobody is asking for anything.</p> : null}
      </div>
    </aside>
  );
}

function Request(props: { slug: string; r: RequestView; me: Person; others: Person[]; wanted: boolean }) {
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

  const own = r.from.id === me.id;
  const actions = requestActions(r, me);
  const talk = r.replies.filter((x) => x.text !== null);

  return (
    <article class={`request${wanted ? ' current' : ''}`} ref={card}>
      <div class="spread">
        <strong>
          {r.source === 'agent' ? (own ? 'Your agent' : agentOf(r.from.name)) : own ? 'You' : r.from.name} ·{' '}
          {REQUEST_KINDS.find((k) => k.kind === r.kind)?.label}
        </strong>
        <small class="muted">{when(r.createdAt)}</small>
      </div>
      <p class="text">{r.text}</p>
      <small class="muted">{status(r, me)}</small>
      {r.agentReads ? <small class="muted">{own ? 'Your agent' : agentOf(r.from.name)} reads the replies</small> : null}

      {r.choices ? (
        <Choices r={r} me={me.id} busy={busy.value} vote={(choice) => void act({ op: 'reply', choice })} />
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
        {actions.map((a) => (
          <Action key={a.key} action={a} r={r} me={me} others={others} busy={busy.value} act={act} />
        ))}
      </div>

      {actions.some((a) => 'needs' in a && a.needs === 'text') ? (
        <form class="reply" onSubmit={send}>
          <input
            type="text"
            maxLength={MAX_REPLY_TEXT}
            autocomplete="off"
            aria-label="Reply"
            placeholder={own || KINDS[r.kind].shape === 'claim' ? 'Reply' : 'Your answer'}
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

/** One thing this person can do with it. Votes and replies are not here: they have places of their own. */
function Action(props: {
  action: RequestAction;
  r: RequestView;
  me: Person;
  others: Person[];
  busy: boolean;
  act: (op: RequestOp) => Promise<boolean>;
}) {
  const { action, r, me, others, busy, act } = props;
  if ('op' in action) {
    const { op } = action;
    if (op.op === 'reply') return null;
    // One's own is mostly here to be closed, unless it came back and needs somebody else.
    const main = action.main || (op.op === 'done' && r.from.id === me.id && r.state !== 'returned');
    return (
      <Button
        kind={main ? 'primary' : op.op === 'cancel' ? 'danger' : undefined}
        disabled={busy}
        onClick={() => void act(op)}
      >
        {action.label}
      </Button>
    );
  }
  if (action.needs === 'minutes')
    return (
      <Pick
        label={action.label}
        disabled={busy}
        options={LATER_MIN.map((m) => [String(m), `In ${later(m)}`])}
        onPick={(m) => void act({ op: 'take', inMinutes: Number(m) })}
      />
    );
  if (action.needs === 'person') {
    const { everyone, people } = askInstead(r, others);
    return (
      <Pick
        label={action.label}
        disabled={busy}
        options={[
          ...(everyone ? [['all', 'Everyone'] as [string, string]] : []),
          ...people.map((p): [string, string] => [
            String(p.id),
            p.id === r.suggested?.id ? `${p.name} (suggested)` : p.name,
          ]),
        ]}
        onPick={(to) => void act({ op: 'redirect', to: to === 'all' ? null : Number(to) })}
      />
    );
  }
  return null;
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
        {REQUEST_KINDS.map((k) => (
          <Button key={k.kind} aria-pressed={k.kind === kind.value} onClick={() => (kind.value = k.kind)}>
            {k.label}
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
        placeholder={
          // A poll's choices have fields of their own here, so its one-line example does not fit.
          poll ? 'What should people choose?' : REQUEST_KINDS.find((k) => k.kind === kind.value)?.placeholder
        }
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
