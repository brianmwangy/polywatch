import assert from 'node:assert/strict';
import test from 'node:test';

import { buildEvents, inWindow, normalizeMarket, sortEvents } from '../src/lib/polymarket.ts';
import { classify } from '../src/lib/watchlists.ts';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const inDays = d => new Date(NOW + d * 86_400_000).toISOString();

const market = (over = {}) => ({
  id: '1',
  question: 'Will X happen?',
  slug: 'will-x',
  outcomes: '["Yes", "No"]',
  outcomePrices: '["0.62", "0.38"]',
  endDate: inDays(5),
  active: true,
  acceptingOrders: true,
  oneDayPriceChange: 0.04,
  ...over,
});

const event = (over = {}) => ({
  id: 'e1',
  slug: 'ev',
  title: 'Will X happen?',
  tags: [{ id: '439' }],
  volume24hr: 100,
  markets: [market()],
  ...over,
});

test('normalizeMarket reads Gamma string fields and finds the Yes price', () => {
  const m = normalizeMarket(market({ outcomePrices: '["0.2", "0.8"]', outcomes: '["No", "Yes"]' }));
  assert.equal(m.yes, 0.8);
  assert.deepEqual(m.outcomes.map(o => o.label), ['No', 'Yes']);
  assert.equal(m.change24h, 0.04);
});

test('normalizeMarket drops a market whose prices do not parse', () => {
  assert.equal(normalizeMarket(market({ outcomePrices: 'oops' })), null);
  assert.equal(normalizeMarket(market({ outcomePrices: '["0.5"]' })), null);
});

test('inWindow keeps only open markets closing inside the window', () => {
  const w = 30 * 86_400_000;
  assert.equal(inWindow(normalizeMarket(market({ endDate: inDays(29) })), NOW, w), true);
  assert.equal(inWindow(normalizeMarket(market({ endDate: inDays(31) })), NOW, w), false);
  assert.equal(inWindow(normalizeMarket(market({ endDate: inDays(-1) })), NOW, w), false);
  assert.equal(inWindow(normalizeMarket(market({ closed: true })), NOW, w), false);
});

test('buildEvents de-duplicates, trims to the window and drops empty events', () => {
  const raw = [
    event({ id: 'a', markets: [market({ id: '1' }), market({ id: '2', endDate: inDays(60) })] }),
    event({ id: 'a' }),
    event({ id: 'b', markets: [market({ id: '3', endDate: inDays(90) })] }),
    event({ id: 'c', markets: [market({ id: '4', acceptingOrders: false })] }),
  ];
  const out = buildEvents(raw, NOW, 30);
  assert.deepEqual(out.map(e => e.id), ['a']);
  assert.deepEqual(out[0].markets.map(m => m.id), ['1']);
  assert.equal(out[0].binary, true);
  assert.equal(out[0].closesAt, inDays(5));
});

test('classify puts releases and leaderboards ahead of company tags', () => {
  assert.equal(classify('Next Claude Opus (5.6+) released by...?', ['553', '439']), 'releases');
  assert.equal(classify('Grok 5 released by...?', ['101866']), 'releases');
  assert.equal(classify('Which company has best AI model end of December?', ['439']), 'best-model');
  assert.equal(classify('Which company has the best Code Arena WebDev AI model end of December?', []), 'best-model');
  assert.equal(classify('OpenAI IPO by...?', ['537']), 'openai');
  assert.equal(classify('U.S. enacts AI safety bill by...', ['537']), 'other');
  assert.equal(classify('#1 AI lab by OpenRouter market share week of December 14?', ['537']), 'best-model');
  assert.equal(classify('Jensen Huang divorce by...?', ['106565']), 'jensen');
  assert.equal(classify('SpaceX Starship Flight Test 16?', ['63']), 'spacex');
  assert.equal(classify('Something on Tesla stock', ['728']), 'musk');
  assert.equal(classify('Will P vs BQP be solved by...?', ['439']), 'other');
});

test('tweet-count markets are dropped; unclaimed narrow-tag events too; AI-section ones stay', () => {
  const out = buildEvents(
    [
      event({ id: 'elon', title: 'Elon Musk # tweets December 19 - 26?', tags: [{ id: '282' }] }),
      event({ id: 'policy', title: 'U.S. enacts AI safety bill by...', tags: [{ id: '537' }] }),
      event({ id: 'pardon', title: 'Who will Trump pardon before 2027?', tags: [{ id: '106565' }] }),
      event({ id: 'tesla', title: 'Tesla Roadster delivered by...?', tags: [{ id: '728' }] }),
      event({ id: 'pvsnp', title: 'P vs NP proven by...?', tags: [{ id: '439' }] }),
    ],
    NOW,
    30,
  );
  assert.deepEqual(out.map(e => [e.id, e.watchlist]), [['tesla', 'musk'], ['pvsnp', 'other']]);
});

test('sortEvents orders by volume, close and move', () => {
  const evs = buildEvents(
    [
      event({ id: 'a', volume24hr: 5, markets: [market({ id: '1', endDate: inDays(9), oneDayPriceChange: 0.01 })] }),
      event({ id: 'b', volume24hr: 9, markets: [market({ id: '2', endDate: inDays(2), oneDayPriceChange: -0.2 })] }),
    ],
    NOW,
    30,
  );
  assert.deepEqual(sortEvents(evs, 'volume').map(e => e.id), ['b', 'a']);
  assert.deepEqual(sortEvents(evs, 'closing').map(e => e.id), ['b', 'a']);
  assert.deepEqual(sortEvents(evs, 'mover').map(e => e.id), ['b', 'a']);
});
