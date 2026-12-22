/**
 * Adapters change only what they say they will, keep a copy of any file of the
 * person's they edit, and can be run twice.
 */
import { claude } from './claude.ts';
import { codex } from './codex.ts';
import type { Agent } from './common.ts';
import { opencode } from './opencode.ts';

export { type Agent, MARK } from './common.ts';
export { claude, codex, opencode };
export const AGENTS: readonly Agent[] = [claude, codex, opencode];
