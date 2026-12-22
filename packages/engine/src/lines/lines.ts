import { TRIGGERS, type Trigger } from '@agents-coworkers/protocol';

// The lines are data: a lines file lists what may be said for each trigger. See docs/rooms.md for
// the triggers and the {me} and {other} placeholders. Nothing here depends on what an agent is working on: lines are picked from the
// coarse status alone.

export { TRIGGERS, type Trigger };

export interface LinePack {
  id: string;
  name: string;
  lines: Partial<Record<Trigger, string[]>>;
}

const MAX_LINE = 200;
const MAX_LINES_PER_TRIGGER = 200;
/** Filled in: a line may name somebody many times over, and a balloon stays up for as long as it is. */
const MAX_SAID = 240;

/** Lines that are wrong are left out and named in `problems`; the rest of the pack is still used. */
export function parseLinePack(value: unknown, fallbackId = 'pack'): { pack: LinePack; problems: string[] } {
  const problems: string[] = [];
  const pack: LinePack = { id: fallbackId, name: fallbackId, lines: {} };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { pack, problems: ['a line pack must be an object: { "lines": { ... } }'] };
  }
  const bag = value as Record<string, unknown>;
  pack.name = typeof bag.name === 'string' && bag.name.length <= 40 ? bag.name : pack.id;
  const lines = bag.lines;
  if (typeof lines !== 'object' || lines === null || Array.isArray(lines)) {
    return { pack, problems: ['"lines" must be an object of trigger: ["text", ...]'] };
  }
  for (const [key, list] of Object.entries(lines)) {
    const trigger = TRIGGERS.find((t) => t === key);
    if (!trigger) {
      problems.push(`"${key}" is not a trigger`);
      continue;
    }
    if (!Array.isArray(list)) {
      problems.push(`"${key}" must be a list of texts`);
      continue;
    }
    const good: string[] = [];
    list.slice(0, MAX_LINES_PER_TRIGGER).forEach((entry, i) => {
      if (typeof entry === 'string' && entry.length > 0 && entry.length <= MAX_LINE) {
        good.push(entry);
      } else {
        problems.push(`${key}[${i}] must be a text of 1 to ${MAX_LINE} characters`);
      }
    });
    if (good.length > 0) pack.lines[trigger] = good;
  }
  return { pack, problems };
}

const ABOUT_SOMEBODY = '{other}';

/** In one pass, and by a function: a name is text, never a placeholder or a `$&` of its own. */
export function fillLine(text: string, me: string, other: string): string {
  const out = text.replace(/\{(me|other)\}/g, (_, who) => (who === 'me' ? me : other));
  const line = out.charAt(0).toUpperCase() + out.slice(1);
  const chars = [...line];
  return chars.length > MAX_SAID ? `${chars.slice(0, MAX_SAID - 1).join('')}…` : line;
}

export class LineBook {
  private byTrigger = new Map<Trigger, string[]>();

  constructor(packs: readonly LinePack[]) {
    for (const pack of packs) {
      for (const trigger of TRIGGERS) {
        const lines = pack.lines[trigger];
        if (!lines) continue;
        const all = this.byTrigger.get(trigger);
        if (all) all.push(...lines);
        else this.byTrigger.set(trigger, [...lines]);
      }
    }
  }

  pick(trigger: Trigger, me: string, other: string | null, random: () => number = Math.random): string | null {
    const line = this.choose(trigger, other !== null, random);
    return line === null ? null : fillLine(line, me, other ?? '');
  }

  /** A line as the pack has it. Lines about somebody else are skipped when nobody else is here. */
  choose(trigger: Trigger, company: boolean, random: () => number = Math.random): string | null {
    const all = this.byTrigger.get(trigger) ?? [];
    const pool = all.filter((text) => company || !text.includes(ABOUT_SOMEBODY));
    if (pool.length === 0) return null;
    return pool[Math.floor(random() * pool.length)]!;
  }
}
