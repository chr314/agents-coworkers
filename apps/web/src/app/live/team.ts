import type { AgentView, Category } from '@agents-coworkers/protocol';

// The team in the offices nobody works in: the front page's, and the preview in an office's settings.

type Doing = [state: AgentView['state'], activity: Category | null];

const PEOPLE: { name: string; color: string; tool: NonNullable<AgentView['tool']>; doing: Doing }[] = [
  { name: 'Ada', color: '#e4572e', tool: 'claude', doing: ['working', 'edit'] },
  { name: 'Bob', color: '#17bebb', tool: 'codex', doing: ['blocked', null] },
  { name: 'Chen', color: '#ffc914', tool: 'opencode', doing: ['thinking', null] },
  { name: 'Dana', color: '#9b5de5', tool: 'claude', doing: ['working', 'subagent'] },
  { name: 'Eli', color: '#76b041', tool: 'claude', doing: ['idle', null] },
  { name: 'Fay', color: '#f15bb5', tool: 'codex', doing: ['working', 'read'] },
];

const NEXT: Doing[] = [
  ['working', 'edit'],
  ['working', 'shell'],
  ['working', 'read'],
  ['working', 'search'],
  ['working', 'web'],
  ['working', 'plan'],
  ['working', 'subagent'],
  ['thinking', null],
  ['blocked', null],
  ['compacting', null],
  ['idle', null],
];

/** Who always has a hand up, and so something to say about it. */
export const WAITING_PERSON = -2;

export const pretendTeam = (now: number): AgentView[] =>
  PEOPLE.map(({ name, color, tool, doing: [state, activity] }, i) => ({
    id: `pretend-${i}`,
    personId: -1 - i,
    name,
    color,
    look: null,
    tool,
    mode: name === 'Dana' ? 'yolo' : 'default',
    state,
    activity,
    since: now - 20_000 - i * 17_000,
    joinedAt: now - 1_000_000 + i,
    turnStartedAt: state === 'idle' ? null : now - 60_000,
    toolCount: 6,
    failStreak: 0,
    subagents: activity === 'subagent' ? 3 : 0,
  }));

export function nextFor(agent: AgentView, now: number, random: () => number = Math.random): AgentView {
  const [state, activity] = NEXT[Math.floor(random() * NEXT.length)]!;
  return {
    ...agent,
    state,
    activity,
    since: now,
    turnStartedAt: state === 'idle' ? null : (agent.turnStartedAt ?? now),
    toolCount: agent.toolCount + 1,
    subagents: activity === 'subagent' ? 3 : 0,
  };
}
