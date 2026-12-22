import { SHIRT_COLORS } from '@agents-coworkers/protocol';
import { signal } from '@preact/signals';
import type { ButtonHTMLAttributes, ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'danger' | 'quiet' };

export function Button({ kind, class: extra, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} class={[kind, extra].filter(Boolean).join(' ') || undefined} {...rest} />;
}

export function Field(props: {
  label: string;
  hint?: ComponentChildren;
  error?: string | null;
  children: ComponentChildren;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child passed in
    <label class={`field${props.error ? ' wrong' : ''}`}>
      <span>{props.label}</span>
      {props.children}
      {props.error ? (
        <small style={{ color: 'var(--danger)' }}>{props.error}</small>
      ) : props.hint ? (
        <small>{props.hint}</small>
      ) : null}
    </label>
  );
}

export function Problems({ items }: { items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <ul class="problems">
      {items.map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ul>
  );
}

export function Swatch({ color }: { color: string }) {
  return <span class="swatch" style={{ background: color }} />;
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <fieldset class="swatches" aria-label="Shirt colour">
      {SHIRT_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={c}
          aria-pressed={c === value}
          style={{ background: c }}
          onClick={() => onChange(c)}
        />
      ))}
    </fieldset>
  );
}

export function Card({
  title,
  children,
  actions,
}: {
  title?: string;
  children: ComponentChildren;
  actions?: ComponentChildren;
}) {
  return (
    <section class="card stack">
      {title || actions ? (
        <div class="spread">
          {title ? <h2 style={{ margin: 0 }}>{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** One part of a page that has several; `id` is what a menu links to. */
export function Section({
  id,
  title,
  children,
  actions,
}: {
  id?: string;
  title: string;
  children: ComponentChildren;
  actions?: ComponentChildren;
}) {
  const self = useRef<HTMLElement>(null);
  // The browser looks for a link's #section before the page has drawn it.
  useEffect(() => {
    if (id && location.hash === `#${id}`) self.current?.scrollIntoView();
  }, []);
  return (
    <section class="section stack" id={id} ref={self}>
      <div class="spread">
        <h2>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export const copy = (text: string) =>
  // Over plain http, other than on this computer, a page has no clipboard.
  void (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(
    () => toast('Copied'),
    () => toast('Could not copy it: select the text instead'),
  );

export function CopyText({ text }: { text: string }) {
  return (
    <div class="copy">
      <code>{text}</code>
      <Button onClick={() => copy(text)}>Copy</Button>
    </div>
  );
}

const toasts = signal<{ id: number; text: string }[]>([]);
let toastId = 0;

export function toast(text: string, forMs = 2600): void {
  const id = ++toastId;
  toasts.value = [...toasts.value, { id, text }].slice(-3);
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }, forMs);
}

export function Toasts() {
  return (
    <div class="toasts" aria-live="polite">
      {toasts.value.map((t) => (
        <div class="toast" key={t.id}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Confirm(props: {
  open: boolean;
  title: string;
  children?: ComponentChildren;
  confirm: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);
  return (
    <dialog ref={ref} onClose={props.onClose}>
      <div class="stack">
        <h2>{props.title}</h2>
        {props.children}
        <div class="row" style={{ justifyContent: 'flex-end' }}>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button
            kind="primary"
            onClick={() => {
              props.onConfirm();
              props.onClose();
            }}
          >
            {props.confirm}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

export const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
