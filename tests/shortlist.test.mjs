import test from 'node:test';
import assert from 'node:assert/strict';
import { shortlist } from '../src/lib/shortlist.ts';
import { marketsFor } from '../src/lib/insights.ts';

const NOW = Date.parse('2026-12-19T12:00:00Z');
// Estimates as a fresh run would write them: analysed an hour ago at today's price (freshness is tested in freshness.test.mjs).
const freshFor = (events, ests) => {
  const yes = new Map(events.flatMap(e => e.markets.map(m => [m.id, m.yes])));
  return new Map([...ests].map(([id, e]) => [id, { ...e, analysedAt: new Date(NOW - 3_600_000).toISOString(), priceAtRun: yes.get(id) ?? e.priceAtRun }]));
};

const mkt = (id, yes, over = {}) => ({
  id, question: `Q${id}?`, slug: `q${id}`, label: `M${id}`,
  outcomes: [{ label: 'Yes', price: yes }, { label: 'No', price: 1 - yes }],
  yes, endDate: '2026-12-31T00:00:00Z', volume: 0, volume24hr: 1000, liquidity: 20000,
  change24h: 0, change7d: null, bestBid: null, bestAsk: null, closed: false, ...over,
});
const ev = (id, watchlist, markets) => ({ id, slug: `ev-${id}`, title: `Event ${id}`, description: '', resolutionSource: '', watchlist, markets, closesAt: '2026-12-31T00:00:00Z' });
const est = (marketId, probability, confidence = 'high') => ({
  marketId, eventSlug: '', eventTitle: '', label: '', watchlist: 'releases', probability, confidence,
  rationale: 'why', keyRisk: '', evidence: [], priceAtRun: 0.5, endDate: null,
});

test('only favourites in the band, liquid enough; No favourites use 1 - p', () => {
  const events = [
    ev('a', 'best-model', [mkt('1', 0.78), mkt('2', 0.14), mkt('3', 0.05)]), // 1 Yes@78 in band; 2 No@86 out; 3 No@95 out
    ev('b', 'releases', [mkt('4', 0.3)]), // No@70 in band
    ev('c', 'openai', [mkt('5', 0.7, { liquidity: 100 })]), // illiquid
  ];
  const ests = new Map([['4', est('4', 0.2)]]); // PolyWatch: No at 80% vs 70¢ → backed
  const s = shortlist(events, freshFor(events, ests), NOW, 30);
  assert.equal(s.candidates, 2);
  assert.deepEqual(s.picks.map(p => p.market.id), ['4', '1']); // backed first, then unread
  const p4 = s.picks[0];
  assert.equal(p4.side, 'No');
  assert.equal(p4.tier, 'backed');
  assert.ok(Math.abs(p4.pwChance - 0.8) < 1e-9);
  assert.ok(Math.abs(p4.edge - 0.1) < 1e-9);
  assert.equal(s.picks[1].tier, 'unread');
});

test('PolyWatch below the price drops the market and counts it; low confidence only agrees', () => {
  const events = [ev('a', 'releases', [mkt('1', 0.7)]), ev('b', 'spacex', [mkt('2', 0.65)]), ev('c', 'musk', [mkt('3', 0.62)])];
  const ests = new Map([['1', est('1', 0.6)], ['2', est('2', 0.9, 'low')], ['3', est('3', 0.64)]]);
  const s = shortlist(events, freshFor(events, ests), NOW, 30);
  assert.equal(s.against, 1);
  assert.deepEqual(s.picks.map(p => [p.market.id, p.tier]), [['2', 'agrees'], ['3', 'agrees']]);
  assert.deepEqual(s.all.map(p => p.tier), ['agrees', 'agrees', 'against']); // listed, never picked
});

test('one pick per event, two per watchlist, five at most', () => {
  const events = [
    ev('a', 'releases', [mkt('1', 0.7), mkt('2', 0.72)]),
    ev('b', 'releases', [mkt('3', 0.7)]),
    ev('c', 'releases', [mkt('4', 0.7)]),
    ...['d', 'e', 'f', 'g'].map((id, i) => ev(id, ['openai', 'musk', 'spacex', 'jensen'][i], [mkt(String(10 + i), 0.7)])),
  ];
  const s = shortlist(events, new Map(), NOW, 30);
  assert.equal(s.picks.length, 5);
  assert.equal(new Set(s.picks.map(p => p.event.id)).size, 5);
  assert.ok(s.picks.filter(p => p.event.watchlist === 'releases').length <= 2);
});

test('band markets go to the analyst first', () => {
  const events = [ev('a', 'releases', [mkt('1', 0.5, { liquidity: 1e6, volume24hr: 1e6 }), mkt('2', 0.75, { liquidity: 10 })])];
  assert.deepEqual(marketsFor(events, 'releases', NOW, 30, 1).map(p => p.market.id), ['2']);
});

test('a current pick keeps its seat inside a 3c buffer and every drop says why', () => {
  // Six unread favourites; without incumbents the top 5 by priority would be taken.
  const events = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) =>
    ev(id, ['releases', 'spacex', 'musk', 'openai', 'jensen', 'best-model'][i], [mkt(String(i + 1), 0.7, { liquidity: 20000 + i * 10000 })]),
  );
  const fresh = shortlist(events, new Map(), NOW, 30);
  assert.equal(fresh.picks.length, 5);
  const left = events.map(e => e.markets[0].id).find(id => !fresh.picks.some(p => p.market.id === id));
  // The left-out market was a pick before: it keeps its seat (same tier), one newcomer waits.
  const sticky = shortlist(events, new Map(), NOW, 30, { incumbents: [left] });
  assert.ok(sticky.picks.some(p => p.market.id === left));
  assert.deepEqual(sticky.dropped, []);

  // Drifts to 82c: outside 60-80, inside the buffer, so still a pick.
  events[0].markets[0] = mkt('1', 0.82);
  const drift = shortlist(events, new Map(), NOW, 30, { incumbents: ['1'] });
  assert.ok(drift.picks.some(p => p.market.id === '1'));
  // At 85c it leaves, with the reason.
  events[0].markets[0] = mkt('1', 0.85);
  const gone = shortlist(events, new Map(), NOW, 30, { incumbents: ['1'] });
  assert.ok(!gone.picks.some(p => p.market.id === '1'));
  assert.match(gone.dropped[0].reason, /favourite now Yes at 85/);
  // PolyWatch turning against it is named too.
  events[0].markets[0] = mkt('1', 0.7);
  const against = shortlist(events, freshFor(events, new Map([['1', est('1', 0.5)]])), NOW, 30, { incumbents: ['1'] });
  assert.match(against.dropped[0].reason, /PolyWatch now puts Yes at 50%, below its 70/);
});
