import { type ServerMessage, STREAM_CLOSED_TO_YOU } from '@agents-coworkers/protocol';

/** The server pings every 25 s; this long without anything means the connection is dead. */
const SILENCE_MS = 70_000;

/** The browser's cookies sign it in. */
export function connect(
  slug: string,
  onMessage: (msg: ServerMessage) => void,
  onStatus: (online: boolean) => void,
  /** Whoever is signed in here may not see the office any more. */
  onRefused: () => void,
): () => void {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${scheme}://${location.host}/api/offices/${encodeURIComponent(slug)}/stream`;
  let delay = 1000;
  let closed = false;
  let current: WebSocket | null = null;
  let retry = 0;

  const open = () => {
    const ws = new WebSocket(url);
    current = ws;
    let watchdog = 0;
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = window.setTimeout(() => ws.close(), SILENCE_MS);
    };
    ws.onopen = () => {
      delay = 1000;
      onStatus(true);
      arm();
    };
    ws.onmessage = (event) => {
      arm();
      try {
        onMessage(JSON.parse(String(event.data)) as ServerMessage);
      } catch {
        // Not ours to understand; the next message will be.
      }
    };
    ws.onclose = (event) => {
      clearTimeout(watchdog);
      if (closed) return;
      onStatus(false);
      if (event.code === STREAM_CLOSED_TO_YOU) onRefused();
      retry = window.setTimeout(open, delay);
      delay = Math.min(delay * 2, 15_000);
    };
    ws.onerror = () => ws.close();
  };
  open();

  return () => {
    closed = true;
    clearTimeout(retry);
    current?.close();
  };
}
