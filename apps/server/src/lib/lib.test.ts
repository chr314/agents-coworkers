import { expect, test } from 'bun:test';
import { addressKey } from './address.ts';
import { RateLimiter } from './ratelimit.ts';

test('an IPv6 network counts as one address, and an IPv4 address is the same however it is written', () => {
  expect(addressKey('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
  expect(addressKey('2001:db8:1:2::ffff')).toBe('2001:db8:1:2::/64');
  expect(addressKey('[2001:db8:1:2::1]:4433')).toBe('2001:db8:1:2::/64');
  expect(addressKey('2001:db8:1:3::1')).not.toBe(addressKey('2001:db8:1:2::1'));
  for (const same of ['203.0.113.9', '::ffff:203.0.113.9', '::ffff:cb00:7109'])
    expect(addressKey(same)).toBe('203.0.113.9');
  expect(addressKey('::1')).toBe('0:0:0:0::/64');
  expect(addressKey('x'.repeat(500))).toHaveLength(64);
});

test('a limit counts per key and window, and a limit of 0 allows none', () => {
  const two = new RateLimiter(2, 1000);
  expect([two.allow('a', 0), two.allow('a', 1), two.allow('a', 2), two.allow('b', 2)]).toEqual([
    true,
    true,
    false,
    true,
  ]);
  expect(two.allow('a', 1000)).toBe(true);
  expect(new RateLimiter(0).allow('a', 0)).toBe(false);
});

test('a limit on failures asks without counting', () => {
  const failures = new RateLimiter(1, 1000);
  expect(failures.spent('a', 0)).toBe(false);
  expect(failures.spent('a', 0)).toBe(false);
  failures.hit('a', 0);
  expect(failures.spent('a', 1)).toBe(true);
  expect(failures.spent('a', 1000)).toBe(false);
});

test('however many keys come, only so many are kept, the newest ones', () => {
  const limiter = new RateLimiter(1, 1000, 3);
  for (let i = 0; i < 10; i++) limiter.allow(`k${i}`, i);
  expect(limiter.size).toBe(3);
  expect(limiter.allow('k9', 10)).toBe(false);
  limiter.allow('later', 5000);
  expect(limiter.size).toBe(1);
});
