/** Control characters, line separators, zero-width characters and direction overrides. */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** One line: what cannot be seen becomes a space, and white space collapses. May be empty. */
export const oneLine = (value: string): string => value.replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim();
