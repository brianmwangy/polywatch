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
  assert.deepEqual(s.picks.map(p => p.market.id), ['4']); // only evidence-backed; the unread one is listed, not picked
  const p4 = s.picks[0];
  assert.equal(p4.side, 'No');
  assert.equal(p4.tier, 'backed');
  assert.ok(Math.abs(p4.pwChance - 0.8) < 1e-9);
  assert.ok(Math.abs(p4.edge - 0.1) < 1e-9);
  assert.equal(s.all.find(p => p.market.id === '1').tier, 'insufficient');
});

test('classes: contradictory, insufficient, watch, backed; zero picks is a valid answer', () => {
  const events = [ev('a', 'releases', [mkt('1', 0.7)]), ev('b', 'spacex', [mkt('2', 0.65)]), ev('c', 'musk', [mkt('3', 0.62)])];
  const ests = new Map([['1', est('1', 0.6)], ['2', est('2', 0.9, 'low')], ['3', est('3', 0.64)]]);
  const s = shortlist(events, freshFor(events, ests), NOW, 30);
  assert.equal(s.against, 1);
  assert.deepEqual(s.picks, []);
  const tier = id => s.all.find(p => p.market.id === id);
  assert.equal(tier('1').tier, 'contradictory');
  assert.match(tier('1').reason, /below its 70/);
  assert.equal(tier('2').tier, 'insufficient');
  assert.equal(tier('3').tier, 'watch');
  // Stale reads are their own class.
  const old = new Map([['3', { ...est('3', 0.9), analysedAt: new Date(NOW - 20 * 3_600_000).toISOString(), priceAtRun: 0.62 }]]);
  assert.equal(shortlist(events, old, NOW, 30).all.find(p => p.market.id === '3').tier, 'stale');
});

test('an estimate that contradicts a related market is not a pick', () => {
  // "by" ladder: later date less likely than an earlier one.
  const ladder = { ...ev('a', 'releases', [mkt('1', 0.7, { label: 'December 31', endDate: '2026-12-31T00:00:00Z' }), mkt('2', 0.75, { label: 'January 15', endDate: '2027-01-15T00:00:00Z' })]), title: 'Model released by...?' };
  const s = shortlist([ladder], freshFor([ladder], new Map([['1', est('1', 0.9)], ['2', est('2', 0.8)]])), NOW, 30);
  assert.deepEqual(s.picks, []);
  assert.ok(s.all.every(p => p.tier === 'contradictory'));
  assert.match(s.all[0].reason, /less than the earlier/);
});

test('one pick per event, two per watchlist, five at most', () => {
  const events = [
    ev('a', 'releases', [mkt('1', 0.7), mkt('2', 0.72)]),
    ev('b', 'releases', [mkt('3', 0.7)]),
    ev('c', 'releases', [mkt('4', 0.7)]),
    ...['d', 'e', 'f', 'g'].map((id, i) => ev(id, ['openai', 'musk', 'spacex', 'jensen'][i], [mkt(String(10 + i), 0.7)])),
  ];
  const all = new Map(events.flatMap(e => e.markets.map(m => [m.id, est(m.id, 0.85)])));
  const s = shortlist(events, freshFor(events, all), NOW, 30);
  assert.equal(s.picks.length, 5);
  assert.equal(new Set(s.picks.map(p => p.event.id)).size, 5);
  assert.ok(s.picks.filter(p => p.event.watchlist === 'releases').length <= 2);
});

test('band markets go to the analyst first', () => {
  const events = [ev('a', 'releases', [mkt('1', 0.5, { liquidity: 1e6, volume24hr: 1e6 }), mkt('2', 0.75, { liquidity: 10 })])];
  assert.deepEqual(marketsFor(events, 'releases', NOW, 30, 1).map(p => p.market.id), ['2']);
});

test('a current pick keeps its seat inside a 3c buffer and every drop says why', () => {
  // Six evidence-backed favourites of equal strength; without incumbents the top 5 would be taken.
  const events = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) =>
    ev(id, ['releases', 'spacex', 'musk', 'openai', 'jensen', 'best-model'][i], [mkt(String(i + 1), 0.7, { liquidity: 20000 + i * 10000 })]),
  );
  const backedAll = () => freshFor(events, new Map(events.map(e => [e.markets[0].id, est(e.markets[0].id, 0.85)])));
  const fresh = shortlist(events, backedAll(), NOW, 30);
  assert.equal(fresh.picks.length, 5);
  const left = events.map(e => e.markets[0].id).find(id => !fresh.picks.some(p => p.market.id === id));
  // The left-out market was a pick before: it keeps its seat (same tier), one newcomer waits.
  const sticky = shortlist(events, backedAll(), NOW, 30, { incumbents: [left] });
  assert.ok(sticky.picks.some(p => p.market.id === left));
  assert.deepEqual(sticky.dropped, []);

  // Drifts to 82c: outside 60-80, inside the buffer, so still a pick.
  events[0].markets[0] = mkt('1', 0.82);
  const drift = shortlist(events, backedAll(), NOW, 30, { incumbents: ['1'] });
  assert.ok(drift.picks.some(p => p.market.id === '1'));
  // At 85c it leaves, with the reason.
  events[0].markets[0] = mkt('1', 0.85);
  const gone = shortlist(events, backedAll(), NOW, 30, { incumbents: ['1'] });
  assert.ok(!gone.picks.some(p => p.market.id === '1'));
  assert.match(gone.dropped[0].reason, /favourite now Yes at 85/);
  // PolyWatch turning against it is named too.
  events[0].markets[0] = mkt('1', 0.7);
  const against = shortlist(events, freshFor(events, new Map([['1', est('1', 0.5)]])), NOW, 30, { incumbents: ['1'] });
  assert.match(against.dropped[0].reason, /now contradictory: PolyWatch puts Yes at 50%, below its 70/);
});
