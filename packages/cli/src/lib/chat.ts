/**
 * The office chat in a terminal, for Codex above all, which has no place for a chat of its own.
 *
 *   chat               read along and type; /requests lists what people ask for, `1 done` answers
 *                      the first; /open for a browser link, /quit (or Ctrl+D) to leave
 *   chat <message>     send one line and stop, like /office <message>
 *   chat open          a browser link, like /office open
 */
import { createInterface } from 'node:readline';
import {
  type Chat,
  type ChatMe,
  type ChatMessage,
  createChat,
  fetchRequest,
  timerAfter,
} from '@agents-coworkers/core/chat';
import { clock, done, footer, lifetime, parseOffice, said, TEXT } from '@agents-coworkers/core/office';
import { type Context, color, type Settings } from './common.ts';
import { Numbered } from './numbered.ts';

const SETUP = 'run npx agents-coworkers connect first';

function paint(hex: string, text: string, tty: boolean): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!tty || !m) return text;
  const [r, g, b] = m.slice(1).map((h) => Number.parseInt(h, 16));
  return `\x1b[1;38;2;${r};${g};${b}m${text}\x1b[0m`;
}

export function chatLine(m: ChatMessage, tty = false, me: ChatMe | null = null): string {
  const line = m.action === undefined ? `: ${said(m)}` : ` ${done(m, me)}`;
  return `${tty ? color.dim(clock(m.at)) : clock(m.at)} ${paint(m.color, m.name, tty)}${line}`;
}

async function link(client: Chat, say: (text: string) => void): Promise<void> {
  const made = await client.personalLink();
  if ('problem' in made) return say(made.problem);
  say(made.url);
  say(`Works once, for ${lifetime(made.seconds)}, and signs that browser in as you.`);
}

export async function chat(
  ctx: Context,
  settings: Settings | null,
  words: string[],
  { tty = Boolean(process.stdout.isTTY && !ctx.input) }: { tty?: boolean } = {},
): Promise<void> {
  if (!settings) throw new Error(`Not connected: ${SETUP}.`);
  let onChange = () => {};
  const client = createChat({
    url: settings.url,
    token: settings.token,
    request: fetchRequest,
    after: timerAfter,
    setupHint: SETUP,
    onChange: () => onChange(),
  });

  const typed = words.join(' ').trim();
  if (typed !== '') {
    const asked = parseOffice(typed);
    if (asked.kind === 'open') {
      const made = await client.personalLink();
      if ('problem' in made) throw new Error(made.problem);
      ctx.out(made.url);
      return;
    }
    const result = await client.send(typed);
    if (!result.ok) throw new Error(result.problem ?? TEXT.nothingToSend);
    ctx.out(TEXT.sent);
    return;
  }

  const rl = createInterface({
    input: ctx.input ?? process.stdin,
    output: tty ? process.stdout : undefined,
    terminal: tty,
  });
  /** Prints above the line being typed, and puts the prompt back. */
  const say = (text: string) => {
    if (tty) process.stdout.write('\r\x1b[2K');
    ctx.out(text);
    if (tty) rl.prompt(true);
  };

  const numbered = new Numbered(client);
  const shown = new Set<string>();
  let lastStatus = '';
  onChange = () => {
    const { status, me, messages } = client.state;
    for (const m of messages) {
      if (shown.has(String(m.id))) continue;
      shown.add(String(m.id));
      say(chatLine(m, tty, me));
    }
    for (const line of numbered.news()) say(line);
    if (status === lastStatus || status === 'connecting') return;
    lastStatus = status;
    const note =
      status === 'online'
        ? `${TEXT.requests} ${TEXT.numbered} ${TEXT.actions} /open for a browser link, /quit to leave.`
        : '';
    const line = footer(status, me, null, SETUP);
    say(tty ? color.dim(line) : line);
    if (note) say(tty ? color.dim(note) : note);
  };

  const closed = new Promise<void>((resolve) => rl.on('close', resolve));
  /** Lines are handled one after another, once the history is in, and all of them before leaving. */
  let queue = new Promise<void>((resolve) => {
    const before = onChange;
    onChange = () => {
      before();
      resolve();
    };
  });
  rl.on('line', (input) => {
    queue = queue.then(async () => {
      const text = input.trim();
      if (text === '/quit' || text === '/exit') return rl.close();
      if (text === '/open') await link(client, say);
      else if (text === '/requests') for (const line of numbered.list()) say(line);
      else if (text !== '') {
        const result = (await numbered.run(text)) ?? (await client.send(text));
        if (!result.ok && result.problem) say(tty ? color.red(result.problem) : result.problem);
      }
      if (tty) rl.prompt();
    });
  });

  client.start(0);
  if (tty) {
    rl.setPrompt('> ');
    rl.prompt();
  }
  await closed;
  await queue;
  client.stop();
}
