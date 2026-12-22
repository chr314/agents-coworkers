import { expect, test } from 'bun:test';
import { parseRequestCommand, RequestCreate, RequestOp } from './requests.ts';
import { check } from './schema.ts';

test('request commands are read from a chat line', () => {
  expect(parseRequestCommand('!help @maria the build is red')).toEqual({
    cmd: 'create',
    kind: 'help',
    to: 'maria',
    text: 'the build is red',
    choices: null,
  });
  expect(parseRequestCommand('!ask where is the VPN config?')).toMatchObject({ kind: 'question', to: null });
  expect(parseRequestCommand('!poll Lunch? | 12 |  | 1 ')).toMatchObject({
    kind: 'poll',
    text: 'Lunch?',
    choices: ['12', '1'],
  });
  expect(parseRequestCommand('!take Nikos review')).toEqual({ cmd: 'take', who: 'Nikos', kind: 'review', minutes: 0 });
  expect(parseRequestCommand('!later nikos 20')).toEqual({ cmd: 'take', who: 'nikos', kind: null, minutes: 20 });
  expect(parseRequestCommand('!pass nikos ask Maria')).toEqual({
    cmd: 'pass',
    who: 'nikos',
    kind: null,
    note: 'ask Maria',
    whole: 'ask Maria',
  });
  expect(parseRequestCommand('!pass nikos review after lunch')).toMatchObject({
    kind: 'review',
    note: 'after lunch',
    whole: 'review after lunch',
  });
  expect(parseRequestCommand('!vote ada 2')).toEqual({ cmd: 'vote', who: 'ada', choice: 1 });
  expect(parseRequestCommand('!re nikos try this')).toEqual({
    cmd: 'reply',
    at: false,
    first: 'nikos',
    rest: 'try this',
    all: 'nikos try this',
  });
  expect(parseRequestCommand('!done')).toEqual({ cmd: 'done', who: null, kind: null });
  expect(parseRequestCommand('!redirect everyone')).toEqual({ cmd: 'redirect', to: null, kind: null });
  expect(parseRequestCommand('!redirect @maria')).toEqual({ cmd: 'redirect', to: 'maria', kind: null });
  expect(parseRequestCommand('!thx')).toEqual({ cmd: 'thanks' });
  expect(parseRequestCommand('!requests')).toEqual({ cmd: 'list' });
});

test('a command missing its part gets its usage; anything else is not a request command', () => {
  for (const line of [
    '!help',
    '!help @maria',
    '!poll lunch? | 12',
    '!later nikos',
    '!later nikos 999',
    '!vote ada',
    '!take',
  ])
    expect(parseRequestCommand(line)?.cmd).toBe('usage');
  for (const line of ['!tomato ada', 'help me', '! help', 'hello !help']) expect(parseRequestCommand(line)).toBeNull();
});

test('request bodies are checked', () => {
  expect(check(RequestCreate, { kind: 'help', text: 'x', to: 3 })).toBe(true);
  expect(check(RequestCreate, { kind: 'chore', text: 'x' })).toBe(false);
  expect(check(RequestCreate, { kind: 'help', text: '' })).toBe(false);
  expect(check(RequestOp, { op: 'take', inMinutes: 20 })).toBe(true);
  expect(check(RequestOp, { op: 'take', inMinutes: 600 })).toBe(false);
  expect(check(RequestOp, { op: 'redirect', to: null })).toBe(true);
  expect(check(RequestOp, { op: 'nope' })).toBe(false);
});
