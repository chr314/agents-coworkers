import { timingSafeEqual } from 'node:crypto';

export function hash(secret: string | Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(secret).digest('hex');
}

function randomHex(bytes: number): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('hex');
}

/** An agent token; the prefix lets people and secret scanners recognise one. */
export const newToken = () => `acw_${randomHex(24)}`;
/** Opens the MCP address and nothing else. */
export const newMcpToken = () => `acwm_${randomHex(24)}`;
export const newSecret = () => randomHex(18);

const ID_LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';

/** Ids that end up in addresses: short and without letters that look alike. */
export function newId(length = 12): string {
  return [...crypto.getRandomValues(new Uint8Array(length))].map((b) => ID_LETTERS[b % ID_LETTERS.length]).join('');
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
