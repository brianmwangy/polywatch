import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blendEstimates, freshnessOf, FRESHNESS } from '../src/lib/insights.ts';
import { shortlist } from '../src/lib/shortlist.ts';
import { newLedger, stepLedger, PAPER } from '../src/lib/paper.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const H = 3_600_000;
const est = (o = {}) => ({
  marketId: '1', eventSlug: 'e1', eventTitle: 'E', label: 'L', watchlist: 'releases', probability: 0.62, confidence: 'medium',
  rationale: 'r', keyRisk: '', evidence: [], priceAtRun: 0.58, endDate: new Date(NOW + 5 * 24 * H).toISOString(),
  analysedAt: new Date(NOW - 2 * H).toISOString(), ...o,
});

test('freshness: current, stale, invalidated, pending review', () => {
  assert.equal(freshnessOf(est(), 0.6, NOW).status, 'current');
  assert.equal(freshnessOf(est(), null, NOW).status, 'current');
  assert.equal(freshnessOf(est({ analysedAt: new Date(NOW - 15 * H).toISOString() }), 0.58, NOW).status, 'stale');
  assert.equal(freshnessOf(est({ analysedAt: undefined }), 0.58, NOW).status, 'stale');
  // The Grok case: analysed at 58c, now 21c.
  const g = freshnessOf(est(), 0.21, NOW);
  assert.equal(g.status, 'invalidated');
  assert.match(g.reason, /37 pts down/);
  assert.equal(freshnessOf(est(), 0.7, NOW).status, 'review'); // 12 pts
  const closing = est({ endDate: new Date(NOW + 10 * H).toISOString(), analysedAt: new Date(NOW - 8 * H).toISOString() });
  assert.equal(freshnessOf(closing, 0.58, NOW).status, 'review');
  assert.equal(freshnessOf({ ...closing, analysedAt: new Date(NOW - 2 * H).toISOString() }, 0.58, NOW).status, 'current');
  assert.equal(FRESHNESS.invalidateMove, 0.15);
});

test('blended estimates carry the analysis time of their newest run', () => {
  const runs = [
    { finishedAt: new Date(NOW - 14 * H).toISOString(), estimates: [est({ analysedAt: undefined, probability: 0.5 })] },
    { finishedAt: new Date(NOW - 2 * H).toISOString(), estimates: [est({ analysedAt: undefined, probability: 0.6 })] },
  ];
  const [b] = blendEstimates(runs, NOW);
  assert.equal(b.analysedAt, runs[1].finishedAt);
});

const mkt = (id, yes, o = {}) => ({
  id, question: `Q${id}`, slug: `m${id}`, label: `L${id}`, outcomes: [{ label: 'Yes', price: yes }, { label: 'No', price: 1 - yes }], yes,
  endDate: new Date(NOW + 5 * 24 * H).toISOString(), volume: 1e5, volume24hr: 1e4, liquidity: 2e4,
  change24h: 0, change7d: 0, bestBid: yes - 0.01, bestAsk: yes + 0.01, closed: false, ...o,
});

test('a pick needs a current read; an invalidated one is listed but not picked', () => {
  const ev = (id, m) => ({ id: `e${id}`, slug: `e${id}`, title: `E${id}`, watchlist: 'releases', markets: [m], endDate: m.endDate, closesAt: m.endDate, volume: 1e5, liquidity: 2e4 });
  const events = [ev('1', mkt('1', 0.7)), ev('2', mkt('2', 0.7))];
  const m = new Map([
    ['1', est({ marketId: '1', probability: 0.85, priceAtRun: 0.7 })],
    ['2', est({ marketId: '2', probability: 0.85, priceAtRun: 0.5 })], // price moved 20 pts since
  ]);
  const s = shortlist(events, m, NOW, 30);
  assert.deepEqual(s.picks.map(p => p.market.id), ['1']);
  const row = s.all.find(p => p.market.id === '2');
  assert.equal(row.tier, 'stale');
  assert.match(row.fresh.reason, /20 pts up/);
});

test('paper books skip estimates that are not current when freshOnly is set', () => {
  const L0 = newLedger(NOW, { ...PAPER, freshOnly: true });
  const markets = [mkt('1', 0.5), mkt('2', 0.5)];
  const ests = [est({ marketId: '1', probability: 0.75, priceAtRun: 0.5 }), est({ marketId: '2', probability: 0.75, priceAtRun: 0.3 })];
  const L1 = stepLedger(L0, { id: 'r1', estimates: ests }, markets, NOW);
  assert.deepEqual(L1.open.map(p => p.marketId), ['1']);
  assert.equal(L1.runs.at(-1).skipped['estimate not current'], 1);
});
