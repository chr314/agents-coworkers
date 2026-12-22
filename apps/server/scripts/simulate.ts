/**
 * Fills the office with fake agents, for working on the display without real
 * sessions. They pretend to be Claude Code, Codex and OpenCode by turns.
 *
 *   bun run simulate --token acw_... [--token acw_...] [--sessions 6] [--url http://localhost:3000] [--speed 1]
 *
 * Each fake session loops through realistic turns: thinking, tool calls,
 * failures, permission prompts, subagents, compactions, long grinds.
 */
import type { EventName, IngestEvent } from '@agents-coworkers/protocol';
import { pretendSessions } from '../src/sessions/pretend.ts';

const args = process.argv.slice(2);
function flag(name: string): string[] {
  const out: string[] = [];
  args.forEach((a, i) => {
    if (a === `--${name}` && args[i + 1]) out.push(args[i + 1]!);
  });
  return out;
}

const url = (flag('url')[0] ?? 'http://localhost:3000').replace(/\/+$/, '');
const tokens = flag('token').flatMap((t) => t.split(','));
const sessions = Number(flag('sessions')[0] ?? 6);
const speed = Number(flag('speed')[0] ?? 1);

if (tokens.length === 0) {
  console.error('usage: simulate --token <token> [--token <token>] [--sessions 6] [--url ...] [--speed 1]');
  process.exit(1);
}

async function send(token: string, sid: string, ev: EventName, extra: Partial<IngestEvent> = {}) {
  const body: IngestEvent = { v: 1, sid, ev, ts: Date.now(), ...extra };
  try {
    const res = await fetch(`${url}/api/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) console.error(`${ev} -> ${res.status} ${await res.text()}`);
  } catch (err) {
    console.error(`${ev} -> ${(err as Error).message}`);
  }
}

console.log(`simulating ${sessions} sessions across ${tokens.length} user(s) against ${url}`);
for (let i = 0; i < sessions; i++) {
  const token = tokens[i % tokens.length]!;
  void pretendSessions({ send: (sid, ev, extra) => send(token, sid, ev, extra), speed });
}
