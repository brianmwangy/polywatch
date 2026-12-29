import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADVISOR_PAPER, DEFAULT_SETTINGS, bookStats, principalUsd, rankCandidates, riskOf, suggest } from '../src/lib/advisor.ts';
import { newLedger, stepLedger } from '../src/lib/paper.ts';

const S = { principal: 65_000, currency: 'KES', kesPerUsd: 130 };
const NOW = Date.parse('2026-12-29T09:00:00Z');
// Estimates as a fresh run would write them: analysed an hour ago at today's price (freshness is tested in freshness.test.mjs).
const freshFor = (events, ests) => {
  const yes = new Map(events.flatMap(e => e.markets.map(m => [m.id, m.yes])));
  return new Map([...ests].map(([id, e]) => [id, { ...e, analysedAt: new Date(NOW - 3_600_000).toISOString(), priceAtRun: yes.get(id) ?? e.priceAtRun }]));
};

const DAY = 86_400_000;

const mkt = (id, yes, o = {}) => ({
  id, question: `Q${id}`, slug: `m${id}`, label: `L${id}`, outcomes: [], yes,
  endDate: new Date(NOW + 7 * DAY).toISOString(), volume: 1e5, volume24hr: 1e4, liquidity: 2e4,
  change24h: 0, change7d: 0, bestBid: yes - 0.01, bestAsk: yes + 0.01, closed: false, ...o,
});
const ev = (id, markets, watchlist = 'releases') => ({ id: `e${id}`, slug: `ev${id}`, title: `Event ${id}`, watchlist, markets, endDate: null, volume: 0, liquidity: 0 });
const est = (marketId, probability, o = {}) => ({
  marketId, eventSlug: `ev${marketId}`, eventTitle: `Event ${marketId}`, label: `L${marketId}`, watchlist: 'releases',
  probability, confidence: 'medium', rationale: 'because', keyRisk: 'risk', evidence: [], priceAtRun: 0.5, endDate: null, ...o,
});

test('principal in dollars and risk levels', () => {
  assert.equal(DEFAULT_SETTINGS.principal, 0);
  assert.ok(Math.abs(principalUsd(S) - 500) < 1e-9);
  assert.equal(riskOf(0.1), 'low');
  assert.equal(riskOf(0.25), 'medium');
  assert.equal(riskOf(0.4), 'high');
});

test('rankCandidates keeps only band markets with edge and says why others fail', () => {
  const events = [
    ev('1', [mkt('1', 0.7)]), // ask .71+slip, PW .82: candidate
    ev('2', [mkt('2', 0.7)]), // PW below price
    ev('3', [mkt('3', 0.5)]), // out of band: not listed at all
    ev('4', [mkt('4', 0.7, { liquidity: 500 })]), // thin
    ev('5', [mkt('5', 0.7, { bestBid: 0.6, bestAsk: 0.72 })]), // wide spread
    ev('6', [mkt('6', 0.3)]), // NO side at ~.71: candidate on NO
    ev('7', [mkt('7', 0.7)]), // not read
    ev('8', [mkt('8', 0.7)]), // low confidence
  ];
  const m = new Map([
    ['1', est('1', 0.82)], ['2', est('2', 0.6)], ['3', est('3', 0.9)], ['4', est('4', 0.85)],
    ['5', est('5', 0.85)], ['6', est('6', 0.12)], ['8', est('8', 0.9, { confidence: 'low' })],
  ]);
  const { candidates, rejected } = rankCandidates(events, freshFor(events, m), NOW);
  assert.deepEqual(candidates.map(c => `${c.marketId}:${c.side}`).sort(), ['1:yes', '6:no']);
  const why = Object.fromEntries(rejected.map(r => [r.marketId, r.why]));
  assert.match(why['2'], /below the price/);
  assert.equal(why['3'], undefined);
  assert.equal(why['4'], 'thin market');
  assert.equal(why['5'], 'wide bid/ask spread');
  assert.match(why['7'], /not read/);
  assert.match(why['8'], /low confidence/);
  const c = candidates.find(x => x.marketId === '1');
  assert.ok(c.price >= 0.6 && c.price <= 0.84);
  assert.ok(Math.abs(c.winReturn - (1 / c.price - 1)) < 1e-9);
  assert.ok(c.expectedReturn > 0);
});

test('suggest sizes on the principal, caps at 10%, one per event, one best-model bet, skips held', () => {
  const events = [
    ev('1', [mkt('1', 0.7), mkt('9', 0.7)]),
    ev('2', [mkt('2', 0.65)], 'best-model'),
    ev('3', [mkt('3', 0.65)], 'best-model'),
    ev('4', [mkt('4', 0.7)]),
    ev('5', [mkt('5', 0.7)]),
  ];
  const m = new Map(['1', '9', '2', '3', '4', '5'].map(id => [id, est(id, 0.95, { confidence: 'high' })]));
  const { candidates } = rankCandidates(events, freshFor(events, m), NOW);
  const s = S;
  const { picks } = suggest(candidates, [], s);
  assert.equal(picks.length, 3);
  assert.equal(new Set(picks.map(p => p.eventSlug)).size, 3);
  assert.ok(picks.filter(p => p.watchlist === 'best-model').length <= 1);
  for (const p of picks) assert.ok(p.stakeUsd <= principalUsd(s) * 0.1 + 1e-9);
  assert.ok(Math.abs(picks[0].stakeLocal - picks[0].stakeUsd * 130) < 1e-6);

  // Already holding a best-model bet and event 1: neither comes back.
  const held = [{ marketId: 'x', eventSlug: 'ev1', watchlist: 'best-model', cost: 50 }];
  const again = suggest(candidates, held, s).picks;
  assert.ok(again.every(p => p.eventSlug !== 'ev1' && p.watchlist !== 'best-model'));

  // The deployable half is used up: picks are listed with no stake.
  const full = suggest(candidates, [{ marketId: 'y', eventSlug: 'evz', cost: 250 }], s);
  assert.equal(full.deployable, 0);
  assert.ok(full.picks.every(p => p.stakeUsd === 0 && p.note));
});

test('bookStats: worst case, cash and warnings for an oversized position', () => {
  const s = S;
  const position = { id: 'p', marketId: '1', eventSlug: 'ev1', title: 'Best model · OpenAI', outcome: 'Yes', entryPrice: 0.835, shares: 100 / 0.835, openedAt: '2026-12-28T00:00:00Z' };
  const rows = [{ position, cost: 100, price: 0.837, value: 100.24, pnl: 0.24, pnlPct: 0.0024, closed: false, status: 'open', realized: false }];
  const b = bookStats(rows, new Map([['1', est('1', 0.84, { endDate: new Date(NOW + 2 * DAY).toISOString() })]]), s, NOW);
  assert.ok(Math.abs(b.cash - (principalUsd(s) - 100)) < 1e-9);
  assert.equal(b.worstCase, b.cash);
  assert.ok(Math.abs(b.anyLossChance - 0.16) < 1e-9);
  assert.ok(b.largestPct > 0.1);
  assert.ok(b.notes.some(n => n.level === 'warn' && /cap is 10%/.test(n.text)));
  assert.ok(b.notes.some(n => /thesis holds/.test(n.text)));
  assert.ok(b.notes.some(n => /within 3 days/.test(n.text)));
  const sell = bookStats(rows, new Map([['1', est('1', 0.7)]]), s, NOW);
  assert.ok(sell.notes.some(n => /Consider selling/.test(n.text)));
});

test('advisor paper book: band side only, max 3 open, spread and event limits', () => {
  const L0 = newLedger(NOW, ADVISOR_PAPER);
  const markets = [mkt('1', 0.7), mkt('2', 0.7), mkt('3', 0.7), mkt('4', 0.7), mkt('5', 0.7, { bestBid: 0.6, bestAsk: 0.75 }), mkt('6', 0.5)];
  const ests = ['1', '2', '3', '4', '5'].map(id => est(id, 0.9)).concat(est('6', 0.95));
  const yesOf = new Map(markets.map(x => [x.id, x.yes]));
  const L1 = stepLedger(L0, { id: 'r1', estimates: ests.map(e => ({ ...e, analysedAt: new Date(NOW - 3_600_000).toISOString(), priceAtRun: yesOf.get(e.marketId) })) }, markets, NOW);
  assert.equal(L1.open.length, 3);
  assert.ok(L1.open.every(p => p.entry >= 0.6 && p.entry <= 0.84));
  const sk = L1.runs.at(-1).skipped;
  assert.ok(sk['position limit'] >= 1);
  assert.ok(sk['price out of range'] >= 1);
  assert.ok(L1.open.every(p => p.cost <= ADVISOR_PAPER.bankroll * 0.1 + 1e-9));
});
