import {
  type AgentTool,
  CATEGORIES,
  type Category,
  type EventName,
  type IngestEvent,
  type Mode,
} from '@agents-coworkers/protocol';

// Realistic pretend turns (thinking, tool calls, failures, permission prompts, subagents,
// compactions) from all three agents, for `bun run simulate` over HTTP and DEMO=1 in process.

export type Send = (sid: string, ev: EventName, extra?: Partial<IngestEvent>) => Promise<void> | void;

export interface PretendOptions {
  send: Send;
  speed?: number;
  tools?: readonly AgentTool[];
  signal?: AbortSignal;
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const chance = (p: number) => Math.random() < p;
const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;
const TOOL_CATS: Category[] = CATEGORIES.filter((c) => c !== 'subagent' && c !== 'plan');

function newSid(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(8))).toString('hex');
}

export async function pretendSessions({
  send: post,
  speed = 1,
  tools = ['claude', 'codex', 'opencode'],
  signal,
}: PretendOptions): Promise<void> {
  const sleep = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(new Error('stopped'));
      const timer = setTimeout(resolve, ms / speed);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new Error('stopped'));
        },
        { once: true },
      );
    });

  async function turn(send: (ev: EventName, extra?: Partial<IngestEvent>) => Promise<void>, mode: Mode) {
    await send('prompt', { mode });
    await sleep(rand(1500, 5000));

    // Most turns are short; a few are a real grind.
    const steps = chance(0.2) ? Math.floor(rand(20, 45)) : Math.floor(rand(2, 9));
    for (let i = 0; i < steps; i++) {
      if (chance(0.08)) {
        const n = Math.floor(rand(1, 5));
        await send('tool_start', { cat: 'subagent' });
        for (let k = 0; k < n; k++) await send('subagent_start');
        for (let k = 0; k < n * 3; k++) {
          await send('tool_start', { cat: pick(TOOL_CATS), sub: true });
          await sleep(rand(400, 1500));
          await send('tool_end', { sub: true });
        }
        for (let k = 0; k < n; k++) await send('subagent_stop');
        await send('tool_end');
        continue;
      }

      await send('tool_start', { cat: pick(TOOL_CATS) });
      if (mode === 'default' && chance(0.1)) {
        await sleep(300);
        await send('permission_wait');
        await sleep(rand(3000, 25_000));
      } else {
        await sleep(rand(500, 4500));
      }

      if (chance(0.15)) {
        const fails = Math.floor(rand(1, 5));
        await send('tool_fail');
        for (let f = 1; f < fails; f++) {
          await sleep(rand(600, 1500));
          await send('tool_start', { cat: 'shell' });
          await sleep(rand(500, 1500));
          await send('tool_fail');
        }
        await sleep(rand(600, 1500));
        await send('tool_start', { cat: 'shell' });
        await sleep(rand(500, 1500));
      }
      await send('tool_end');
      await sleep(rand(800, 3500));

      if (chance(0.03)) {
        await send('compact_start');
        await sleep(rand(4000, 8000));
        await send('compact_end');
      }
      if (chance(0.02)) return send('interrupt');
      if (chance(0.01)) return send('stop_fail');
    }
    await send('stop');
  }

  try {
    for (;;) {
      const sid = newSid();
      const tool = pick(tools);
      const send = async (ev: EventName, extra: Partial<IngestEvent> = {}) => {
        await post(sid, ev, { tool, ...extra });
      };
      const mode: Mode = pick(['default', 'default', 'auto', 'auto', 'plan', 'yolo']);
      await sleep(rand(0, 8000));
      await send('session_start', { mode });
      await sleep(rand(1000, 4000));

      const turns = Math.floor(rand(3, 9));
      for (let i = 0; i < turns; i++) {
        await turn(send, mode);
        const pause = rand(4000, 40_000);
        await sleep(pause);
        if (pause > 30_000) await send('idle_wait');
        await sleep(rand(0, 6000));
      }
      await send('session_end');
      await sleep(rand(3000, 15_000));
    }
  } catch {
    // `sleep` rejects when the session is stopped.
  }
}
