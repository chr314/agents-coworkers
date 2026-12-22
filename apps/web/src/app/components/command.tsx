import type { ComponentChildren } from 'preact';
import { CopyText } from '../../ui';

export function CommandBox({ command, children }: { command: string; children?: ComponentChildren }) {
  return (
    <div class="command stack">
      <CopyText text={command} />
      {children ? <div class="muted">{children}</div> : null}
    </div>
  );
}

export function expiresIn(seconds: number): string {
  if (seconds <= 0) return 'does not expire';
  if (seconds >= 2 * 86400) return `works for ${Math.round(seconds / 86400)} days`;
  if (seconds >= 2 * 3600) return `works for ${Math.round(seconds / 3600)} hours`;
  if (seconds >= 120) return `works for ${Math.round(seconds / 60)} minutes`;
  return `works for ${seconds} seconds`;
}

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/** People paste this into a shell: an address holding anything a shell could act on goes in quotes. */
export const connectLine = (connectCommand: string, url: string) =>
  `${connectCommand} connect ${/^[A-Za-z0-9._~:/-]+$/.test(url) ? url : quote(url)}`;

/** For people who install the Claude Code plugin themselves instead of running connect. */
export const pluginLine = (source: string) => `claude plugin install agents-coworkers --marketplace ${quote(source)}`;
