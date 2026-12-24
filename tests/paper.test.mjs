import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAPER, kellyStake, lessons, newLedger, paperStats, settlement, sidePrices, stepLedger } from '../src/lib/paper.ts';

const NOW = Date.parse('2026-12-25T06:00:00Z');
const DAY = 86_400_000;

const mkt = (id, yes, o = {}) => ({
  id, question: `Q${id}`, slug: `m${id}`, label: `L${id}`, outcomes: [], yes,
  endDate: new Date(NOW + 10 * DAY).toISOString(), volume: 1e5, volume24hr: 1e4, liquidity: 2e4,
  change24h: 0, change7d: 0, bestBid: yes - 0.01, bestAsk: yes + 0.01, closed: false, ...o,
});
const est = (marketId, probability, o = {}) => ({
  marketId, eventSlug: `e${marketId}`, eventTitle: `Event ${marketId}`, label: `L${marketId}`, watchlist: 'releases',
  probability, confidence: 'medium', rationale: 'because', keyRisk: '', evidence: [], priceAtRun: 0.5, endDate: null, ...o,
});

test('side prices: NO is priced off the YES book', () => {
  const m = mkt('1', 0.6);
  assert.deepEqual(sidePrices(m, 'yes'), { ask: 0.61, bid: 0.59, mid: 0.6 });
  const no = sidePrices(m, 'no');
  assert.equal(no.ask.toFixed(2), '0.41');
  assert.equal(no.bid.toFixed(2), '0.39');
});

test('settlement only when closed at the extremes', () => {
  assert.equal(settlement(mkt('1', 0.995, { closed: true }), 'yes'), 1);
  assert.equal(settlement(mkt('1', 0.995, { closed: true }), 'no'), 0);
  assert.equal(settlement(mkt('1', 0.5, { closed: true }), 'yes'), null);
  assert.equal(settlement(mkt('1', 0.995), 'yes'), null);
});

test('kelly stake is capped and zero without edge', () => {
  assert.equal(kellyStake(0.5, 0.6, 1000), 0);
  assert.equal(kellyStake(0.99, 0.5, 1000), 50); // cap 5%
  assert.equal(kellyStake(0.7, 0.6, 1000), 50); // quarter Kelly 62.5, capped
  assert.ok(Math.abs(kellyStake(0.65, 0.6, 1000) - 1000 * 0.25 * (0.05 / 0.4)) < 1e-9);
});

test('opens only qualifying candidates, best edge first, and never trades a run twice', () => {
  const L0 = newLedger(NOW);
  const markets = [mkt('1', 0.5), mkt('2', 0.5), mkt('3', 0.5), mkt('4', 0.5, { liquidity: 100 }), mkt('5', 0.2)];
  const ests = [
    est('1', 0.7), // yes edge 0.19
    est('2', 0.53), // too small
    est('3', 0.75, { confidence: 'low' }),
    est('4', 0.8), // thin
    est('5', 0.02), // no side: 0.98 - 0.81 = 0.17
  ];
  const L1 = stepLedger(L0, { id: 'r1', estimates: ests }, markets, NOW);
  assert.deepEqual(L1.open.map(p => `${p.marketId}:${p.side}`), ['1:yes', '5:no']);
  const log = L1.runs.at(-1);
  assert.equal(log.skipped['edge too small'], 1);
  assert.equal(log.skipped['low confidence or unstable'], 1);
  assert.equal(log.skipped['thin liquidity'], 1);
  assert.equal(L1.open[0].cost, 50);
  assert.equal(L1.cash, 1000 - L1.open.reduce((s, p) => s + p.cost, 0));
  const L2 = stepLedger(L1, { id: 'r1', estimates: ests }, markets, NOW + 3600_000);
  assert.equal(L2.open.length, 2);
  assert.equal(L2.runs.at(-1).opened.length, 0);
});

test('respects the per-event limit and the exposure cap', () => {
  const rules = { ...PAPER, maxExposurePct: 0.08 };
  const L0 = newLedger(NOW, rules);
  const markets = ['1', '2', '3'].map(id => mkt(id, 0.5));
  const ests = ['1', '2', '3'].map(id => est(id, 0.9, { eventSlug: 'same' }));
  const L1 = stepLedger(L0, { id: 'r1', estimates: ests }, markets, NOW);
  assert.equal(L1.open.length, 2); // 50 + 30 (exposure cap 80)
  assert.equal(L1.open[1].cost, 30);
  assert.equal(L1.runs.at(-1).skipped['event limit'], 1);
});

test('settles winners and losers, cuts a broken thesis, takes profit', () => {
  const L0 = newLedger(NOW);
  const markets = ['1', '2', '3', '4'].map(id => mkt(id, 0.5));
  const L1 = stepLedger(L0, { id: 'r1', estimates: ['1', '2', '3', '4'].map(id => est(id, 0.7)) }, markets, NOW);
  assert.equal(L1.open.length, 4);
  const later = [mkt('1', 1, { closed: true }), mkt('2', 0, { closed: true }), mkt('3', 0.5), mkt('4', 0.985, { bestBid: 0.98, bestAsk: 0.99 })];
  const L2 = stepLedger(L1, { id: 'r2', estimates: [est('3', 0.4), est('4', 0.99)] }, later, NOW + DAY);
  const why = Object.fromEntries(L2.closed.map(t => [t.marketId, t.reason]));
  assert.deepEqual(why, { 1: 'won', 2: 'lost', 3: 'thesis broke', 4: 'take profit' });
  const won = L2.closed.find(t => t.marketId === '1');
  assert.equal(won.pnl, +(won.shares - won.cost).toFixed(2));
  assert.equal(L2.closed.find(t => t.marketId === '2').pnl, -won.cost);
  assert.equal(L2.open.length, 0);
  const s = paperStats(L2);
  assert.equal(s.closed, 4);
  assert.ok(s.brier !== null);
});

test('keeps an unpriced position, out of the value, and freezes at the end', () => {
  const L0 = newLedger(NOW);
  const L1 = stepLedger(L0, { id: 'r1', estimates: [est('1', 0.7)] }, [mkt('1', 0.5)], NOW);
  const L2 = stepLedger(L1, { id: 'r2', estimates: [] }, [], NOW + DAY);
  assert.equal(L2.open.length, 1);
  assert.equal(L2.runs.at(-1).unpriced, 1);
  const end = Date.parse(PAPER.end) + 1000;
  const L3 = stepLedger(L2, { id: 'r3', estimates: [est('2', 0.9)] }, [mkt('1', 0.6), mkt('2', 0.5)], end);
  assert.equal(L3.open.length, 0);
  assert.equal(L3.closed[0].reason, 'end of trial');
  assert.ok(L3.finished);
});

test('lessons draft names the numbers and suggests nothing on thin data', () => {
  const L1 = stepLedger(newLedger(NOW), { id: 'r1', estimates: [est('1', 0.7)] }, [mkt('1', 0.5)], NOW);
  const md = lessons(L1, NOW);
  assert.match(md, /Day 2 of 31/);
  assert.match(md, /Too few closed trades/);
  assert.match(md, /keep the rules fixed/);
});

test('lessons draft proposes refinements from losing buckets', () => {
  let L = newLedger(NOW);
  const ids = ['1', '2', '3', '4'];
  L = stepLedger(L, { id: 'r1', estimates: ids.map(id => est(id, 0.6)) }, ids.map(id => mkt(id, 0.5)), NOW);
  L = stepLedger(L, { id: 'r2', estimates: [] }, ids.map(id => mkt(id, 0, { closed: true })), NOW + DAY);
  const md = lessons(L, NOW + DAY);
  assert.match(md, /Worst watchlist so far: releases/);
  assert.match(md, /Small edges are losing/);
  assert.match(md, /Biggest losses/);
});
