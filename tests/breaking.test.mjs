import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBreaking, categoryOf, countByCategory, isNoise, momentum, moveRead, topOf } from '../src/lib/breaking.ts';
import { marketsFor } from '../src/lib/insights.ts';

const NOW = Date.parse('2026-12-24T06:00:00Z');
const DAY = 86_400_000;
const gm = (id, yes, o = {}) => ({
  id, question: `Q${id}?`, slug: `m${id}`, outcomes: '["Yes","No"]', outcomePrices: JSON.stringify([String(yes), String(1 - yes)]),
  endDate: new Date(NOW + 10 * DAY).toISOString(), volume24hr: 20_000, liquidityNum: 5000, oneDayPriceChange: 0.2, oneHourPriceChange: 0.01, oneWeekPriceChange: 0.2, ...o,
});
const ev = (id, title, tags, markets) => ({ id, slug: `e${id}`, title, tags: tags.map((s, i) => ({ id: String(i), slug: s, label: s })), markets });

test('categories follow tags, most specific first', () => {
  assert.equal(categoryOf(['politics', 'ai']), 'tech');
  assert.equal(categoryOf(['geopolitics', 'politics']), 'world');
  assert.equal(categoryOf(['soccer']), 'sports');
  assert.equal(categoryOf(['zzz']), 'other');
});

test('noise: up/down, temperatures, single games, exact scores', () => {
  assert.ok(isNoise(['up-or-down'], 'Bitcoin Up or Down - 1AM'));
  assert.ok(isNoise(['weather'], 'Highest temperature in Seoul'));
  assert.ok(isNoise(['sports', 'games'], 'Patriots vs. Jets'));
  assert.ok(isNoise(['soccer'], 'Fulham vs Arsenal - Exact Score'));
  assert.ok(!isNoise(['ai', 'recurring'], 'B300 average rental price in December?'));
});

test('momentum labels', () => {
  assert.equal(momentum(0.99, 0.1, 0.3, 0.3), 'settling');
  assert.equal(momentum(0.5, -0.1, 0.2, 0.2), 'reversing');
  assert.equal(momentum(0.5, 0.1, 0.2, 0.2), 'accelerating');
  assert.equal(momentum(0.5, 0, 0.2, 0.21), 'new move');
  assert.equal(momentum(0.5, 0, 0.2, -0.1), 'new move');
  assert.equal(momentum(0.5, 0, 0.2, 0.5), 'trend');
});

test('builds one mover per event, filtered and ranked by the size of the move', () => {
  const raw = [
    ev('1', 'Will X happen?', ['movies'], [gm('a', 0.6, { oneDayPriceChange: 0.15 }), gm('b', 0.3, { oneDayPriceChange: -0.25 })]),
    ev('7', 'Election winner?', ['politics'], [gm('h', 0.5, { oneDayPriceChange: 0.4 })]),
    ev('8', 'Big game futures?', ['nba'], [gm('i', 0.5, { oneDayPriceChange: 0.4 })]),
    ev('2', 'Thin market?', ['ai'], [gm('c', 0.5, { volume24hr: 100 })]),
    ev('3', 'Tiny move?', ['ai'], [gm('d', 0.5, { oneDayPriceChange: 0.01 })]),
    ev('4', 'Far away?', ['ai'], [gm('e', 0.5, { endDate: new Date(NOW + 60 * DAY).toISOString() })]),
    ev('5', 'Bitcoin above 50k on Dec 25?', ['crypto', 'recurring'], [gm('f', 0.5, { endDate: new Date(NOW + DAY).toISOString() })]),
    ev('6', 'GPT rental price in December?', ['ai', 'recurring'], [gm('g', 0.2, { oneDayPriceChange: -0.3 })]),
    ev('1', 'Will X happen?', ['movies'], [gm('a', 0.6)]), // duplicate event
  ];
  const items = buildBreaking(raw, { now: NOW, days: 30 });
  assert.deepEqual(items.map(i => i.market.id), ['g', 'b']);
  assert.equal(items[0].rank, 1);
  assert.equal(items[0].category, 'tech');
  assert.equal(items[1].movedInEvent, 2);
  assert.ok(Math.abs(items[1].priceBefore - 0.55) < 1e-9);
  const cul = topOf(items, 'culture');
  assert.equal(cul[0].rank, 1);
  assert.equal(cul[0].category, 'culture');
  // Other topics only when asked for.
  assert.equal(buildBreaking(raw, { now: NOW, days: 30, categories: ['politics'] })[0].market.id, 'h');
  assert.equal(countByCategory(items).tech, 1);
});

test('move read: leak beats news; stale headlines do not count', () => {
  const h = (hoursAgo, flags = []) => ({ publishedAt: new Date(NOW - hoursAgo * 3_600_000).toISOString(), flags });
  assert.equal(moveRead([h(2), h(3, ['leak-strong'])], NOW), 'leak');
  assert.equal(moveRead([h(10)], NOW), 'news');
  assert.equal(moveRead([h(48)], NOW), 'no news');
  assert.equal(moveRead([], NOW), 'no news');
});

test('analysts read big movers right after the Top-picks band', () => {
  const mk = (id, yes, change24h, volume24hr = 20_000) => ({ id, question: id, slug: id, label: id, outcomes: [{ label: 'Yes', price: yes }, { label: 'No', price: 1 - yes }], yes, endDate: new Date(NOW + 5 * DAY).toISOString(), volume: 1e5, volume24hr, liquidity: 1e4, change24h, change7d: 0, bestBid: null, bestAsk: null, closed: false });
  const e = (id, m) => ({ id, slug: id, title: id, description: '', resolutionSource: '', image: null, watchlist: 'releases', tags: [], volume: 1e5, volume24hr: m.volume24hr, liquidity: 1e4, closesAt: m.endDate, binary: true, markets: [m] });
  const events = [e('calm', mk('calm', 0.1, 0)), e('jump', mk('jump', 0.1, 0.2)), e('band', mk('band', 0.7, 0))];
  assert.deepEqual(marketsFor(events, 'releases', NOW, 30).map(x => x.market.id).slice(0, 2), ['band', 'jump']);
});
