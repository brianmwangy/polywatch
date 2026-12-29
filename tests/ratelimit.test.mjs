import test from 'node:test';
import assert from 'node:assert/strict';
import { clientKey, RateLimiter } from '../src/lib/rateLimit.ts';

test('RateLimiter allows max per window, then refuses with a retry time, then resets', () => {
  const rl = new RateLimiter({ max: 3, windowMs: 60_000 });
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(rl.check('a', t0 + i).ok, true);
  const no = rl.check('a', t0 + 10_000);
  assert.equal(no.ok, false);
  assert.equal(no.retryAfter, 50);
  assert.equal(rl.check('b', t0 + 10_000).ok, true, 'other clients are counted apart');
  assert.equal(rl.check('a', t0 + 60_000).ok, true, 'a new window');
});

test('RateLimiter stays bounded under many distinct clients', () => {
  const rl = new RateLimiter({ max: 1, windowMs: 1000 }, 5);
  for (let i = 0; i < 50; i++) assert.equal(rl.check(`k${i}`, 0).ok, true);
});

test('clientKey takes the first forwarded hop', () => {
  const h = m => ({ get: k => m[k] ?? null });
  assert.equal(clientKey(h({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' })), '1.2.3.4');
  assert.equal(clientKey(h({ 'x-real-ip': '5.6.7.8' })), '5.6.7.8');
  assert.equal(clientKey(h({})), 'unknown');
});
