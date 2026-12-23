import { type IdleScore, idleTime, type ServerMessage } from '@agents-coworkers/protocol';
import { signal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';

const TOP = 5;

const board = signal<{ people: IdleScore[]; offset: number } | null>(null);

export function setBoard(msg: Extract<ServerMessage, { t: 'leaderboard' }> | null): void {
  board.value = msg && { people: msg.people, offset: msg.now - Date.now() };
}

/** 4:05, or 1:04:05 */
export function duration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const minutes = Math.floor(s / 60);
  return minutes < 60 ? `${minutes}:${two(s % 60)}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(s % 60)}`;
}

export function Leaderboard() {
  const now = useSignal(Date.now());
  useEffect(() => {
    const timer = setInterval(() => (now.value = Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (board.value === null) return null;
  const { people, offset } = board.value;
  const at = now.value + offset;
  const top = people
    .map((p) => ({ ...p, time: idleTime(p, at) }))
    .filter((p) => p.time >= 1000)
    .sort((a, b) => b.time - a.time)
    .slice(0, TOP);

  return (
    <aside class="leaderboard" aria-label="Leaderboard">
      <strong>Worst boss today</strong>
      <small class="muted">Agents left waiting for a prompt</small>
      {top.length === 0 ? (
        <p class="muted">Nobody. Give it a minute.</p>
      ) : (
        <ol>
          {top.map((p) => (
            <li key={p.personId} class={p.since === null ? '' : 'running'}>
              <b style={{ color: p.color }}>{p.name}</b>
              <span class="time">{duration(p.time)}</span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
