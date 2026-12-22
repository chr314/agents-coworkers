import { useLayoutEffect, useRef } from 'preact/hooks';

// One keyboard handler for the whole page. Shortcuts never fire while typing in a field, and Esc
// goes to whatever was opened last: a dialog closes before the panel under it.

type Handler = (event: KeyboardEvent) => void;

const keys = new Map<string, Handler[]>();
const escapes: Handler[] = [];

const typing = (target: EventTarget | null) =>
  target instanceof HTMLInputElement ||
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLElement && target.isContentEditable);

let listening = false;
function listen(): void {
  if (listening) return;
  listening = true;
  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      const top = escapes.at(-1);
      if (top) {
        event.preventDefault();
        top(event);
      } else if (typing(event.target)) (event.target as HTMLElement).blur();
      return;
    }
    if (typing(event.target)) return;
    const handler = keys.get(event.key.toLowerCase())?.at(-1);
    if (!handler) return;
    event.preventDefault();
    handler(event);
  });
}

export function onKey(key: string, handler: Handler): () => void {
  listen();
  const list = key === 'escape' ? escapes : (keys.get(key) ?? keys.set(key, []).get(key)!);
  list.push(handler);
  return () => {
    const i = list.lastIndexOf(handler);
    if (i >= 0) list.splice(i, 1);
  };
}

export function useKey(key: string, handler: Handler, enabled = true): void {
  const latest = useRef(handler);
  latest.current = handler;
  // Bound as the DOM changes, not after paint: a key pressed in between would reach the wrong handler.
  useLayoutEffect(() => (enabled ? onKey(key, (e) => latest.current(e)) : undefined), [key, enabled]);
}
