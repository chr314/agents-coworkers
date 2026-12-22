import type { AgentTool } from '@agents-coworkers/protocol';

export const TOOL_NAMES: Record<AgentTool, string> = {
  claude: 'Claude',
  codex: 'Codex',
  opencode: 'OpenCode',
  gemini: 'Gemini',
  cursor: 'Cursor',
  other: '',
};

/**
 * Whether the room has sessions of more than one coding agent. Only then is
 * it worth saying which is which: in a room of one kind the tag is noise.
 */
export function mixedTools(tools: Iterable<AgentTool | null>): boolean {
  const seen = new Set<AgentTool>();
  for (const tool of tools) if (tool && TOOL_NAMES[tool]) seen.add(tool);
  return seen.size > 1;
}

export function labelFor(name: string, tool: AgentTool | null, mixed: boolean): string {
  const tag = mixed && tool ? TOOL_NAMES[tool] : '';
  return tag ? `${name} · ${tag}` : name;
}

/** A name under a character: `x` is its middle, `y` its top. */
export interface Tag {
  x: number;
  y: number;
  w: number;
  /** At their own desk: the others make room. */
  seated: boolean;
}

/** From one row of names to the next. */
const ROW = 8;
/** Names that only just touch step aside: a row further down there may be somebody's face. */
const ASIDE = 12;

/** Where each name goes so that none covers another. */
export function spread(tags: readonly Tag[]): { x: number; y: number }[] {
  const at = tags.map(({ x, y }) => ({ x, y }));
  const covered = (i: number, j: number) => (tags[i]!.w + tags[j]!.w) / 2 - Math.abs(at[i]!.x - at[j]!.x);
  const sameRow = (i: number, j: number) => Math.abs(at[i]!.y - at[j]!.y) < ROW;
  const order = tags.map((_, i) => i).sort((a, b) => tags[a]!.x - tags[b]!.x || a - b);
  const standing = order.filter((i) => !tags[i]!.seated);

  for (let round = 0; round < 6; round++) {
    for (let n = 1; n < standing.length; n++) {
      const [i, j] = [standing[n - 1]!, standing[n]!];
      const by = covered(i, j);
      if (!sameRow(i, j) || by <= 0 || by > ASIDE) continue;
      at[i]!.x -= by / 2;
      at[j]!.x += by / 2;
    }
  }

  const placed = order.filter((i) => tags[i]!.seated);
  for (const i of standing) {
    const over = placed.filter((j) => covered(i, j) > 1).sort((a, b) => at[a]!.y - at[b]!.y);
    for (const j of over) if (sameRow(i, j)) at[i]!.y = at[j]!.y + ROW;
    placed.push(i);
  }
  return at.map(({ x, y }) => ({ x: Math.round(x), y }));
}
