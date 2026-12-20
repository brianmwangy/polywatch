import assert from 'node:assert/strict';
import test from 'node:test';

import { eventPriority, favourite, rankAll, rankMarket } from '../src/lib/rank.ts';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const inDays = d => new Date(NOW + d * 86_400_000).toISOString();

const mkt = (id, yes, over = {}) => ({
  id,
  question: `Q${id}?`,
  slug: `q${id}`,
  label: `M${id}`,
  outcomes: [
    { label: 'Yes', price: yes },
    { label: 'No', price: 1 - yes },
  ],
  yes,
  endDate: inDays(10),
  volume: 0,
  volume24hr: 1_000,
  liquidity: 10_000,
  change24h: 0,
  change7d: null,
  bestBid: null,
  bestAsk: null,
  closed: false,
  ...over,
});
const ev = (watchlist, markets) => ({ id: `e-${markets[0].id}`, watchlist, markets, title: 'E', slug: 'e' });

test('favourite, surety and payoff follow the price', () => {
  const r = rankMarket(ev('other', [mkt('1', 0.2)]), mkt('1', 0.2), NOW, 30);
  assert.deepEqual(favourite(mkt('1', 0.2)), { label: 'No', price: 0.8 });
  assert.ok(Math.abs(r.surety - 0.6) < 1e-9);
  assert.ok(Math.abs(r.payoff - 0.25) < 1e-9);
  assert.equal(rankMarket(ev('other', [mkt('2', 0.5)]), mkt('2', 0.5), NOW, 30).surety, 0);
});

test('priority rewards liquidity, activity, an early close, a checkable fact and a move', () => {
  const base = mkt('1', 0.5);
  const low = rankMarket(ev('other', [base]), base, NOW, 30).priority;
  const better = [
    mkt('2', 0.5, { liquidity: 500_000 }),
    mkt('3', 0.5, { volume24hr: 100_000 }),
    mkt('4', 0.5, { endDate: inDays(1) }),
    mkt('6', 0.5, { change24h: -0.12 }),
  ];
  for (const m of better) assert.ok(rankMarket(ev('other', [m]), m, NOW, 30).priority > low, m.id);
  assert.ok(rankMarket(ev('best-model', [base]), base, NOW, 30).priority > low);
  const max = mkt('7', 0.5, { liquidity: 1e6, volume24hr: 1e6, endDate: inDays(0), change24h: 0.5 });
  assert.equal(rankMarket(ev('releases', [max]), max, NOW, 30).priority, 100);
});

test('rankAll sorts by each key and applies the filters', () => {
  const events = [
    ev('other', [mkt('a', 0.9, { liquidity: 50_000 })]),
    ev('best-model', [mkt('b', 0.55, { liquidity: 2_000 })]),
    ev('releases', [mkt('c', 0.99, { liquidity: 80_000 })]),
    ev('openai', [mkt('d', 0.3, { liquidity: 500 })]),
  ];
  const ids = (key, opts = {}) => rankAll(events, NOW, 30, { key, ...opts }).map(r => r.market.id);
  assert.deepEqual(ids('probability'), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ids('surety'), ['c', 'a', 'd', 'b']);
  // Payoff only counts favourites at 60% or more: d's favourite is No at 70%.
  assert.deepEqual(ids('payoff'), ['d', 'a', 'c']);
  assert.deepEqual(ids('probability', { minLiquidity: 1_000 }), ['c', 'a', 'b']);
  assert.deepEqual(ids('probability', { maxSurety: 0.94 }), ['a', 'b', 'd']);
  assert.equal(eventPriority(events[2], NOW, 30), rankMarket(events[2], events[2].markets[0], NOW, 30).priority);
});

test('rankAll: asc reverses the order, closes defaults to soonest first', async () => {
  const { rankAll, DEFAULT_DIR } = await import('../src/lib/rank.ts');
  const m = (id, yes, end) => ({ id, question: '', slug: '', label: id, outcomes: [{ label: 'Yes', price: yes }, { label: 'No', price: 1 - yes }], yes, endDate: end, volume: 0, volume24hr: 0, liquidity: 1000, change24h: 0, change7d: null, bestBid: null, bestAsk: null, closed: false });
  const e = { id: 'e', slug: 'e', title: 'E', description: '', resolutionSource: '', watchlist: 'releases', markets: [m('a', 0.2, '2027-01-10T00:00:00Z'), m('b', 0.7, '2026-12-25T00:00:00Z')], closesAt: '' };
  const now = Date.parse('2026-12-20T00:00:00Z');
  assert.deepEqual(rankAll([e], now, 30, { key: 'probability' }).map(r => r.market.id), ['b', 'a']);
  assert.deepEqual(rankAll([e], now, 30, { key: 'probability', dir: 'asc' }).map(r => r.market.id), ['a', 'b']);
  assert.equal(DEFAULT_DIR.closes, 'asc');
  assert.deepEqual(rankAll([e], now, 30, { key: 'closes', dir: 'asc' }).map(r => r.market.id), ['b', 'a']);
});
