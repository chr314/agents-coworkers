import { foldName, oneLine } from '@agents-coworkers/protocol';

/** One line without control or direction-override characters, or null when nothing is left or it is too long. */
export function cleanLine(value: string, max: number): string | null {
  const line = oneLine(value.normalize('NFC'));
  if (line.length === 0 || [...line].length > max) return null;
  return line;
}

/** The same to somebody typing it: capitals and accents do not tell two names apart. */
export const sameName = (a: string, b: string): boolean => foldName(a) === foldName(b);
