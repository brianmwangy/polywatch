// 0.21.0: drawer charts: revision history, order-book depth, 1h moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bookDepth } from '../src/lib/book.ts';
import { revisionsFor } from '../src/lib/revisions.ts';
import { normalizeMarket } from '../src/lib/polymarket.ts';

// Shape of clob.polymarket.com/book: string prices and sizes, bids worst-first, asks worst-first.
const BOOK = {
  market: '0xabc', asset_id: '123',
  bids: [{ price: '0.01', size: '5000' }, { price: '0.60', size: '1000' }, { price: '0.64', size: '500' }],
  asks: [{ price: '0.99', size: '9000' }, { price: '0.70', size: '400' }, { price: '0.66', size: '300' }],
};

test('book depth: best bid / ask, spread, and dollars within 5¢ of the mid only', () => {
  const d = bookDepth(BOOK);
  assert.equal(d.bestBid, 0.64);
  assert.equal(d.bestAsk, 0.66);
  assert.equal(d.spread, 0.02);
  assert.equal(d.mid, 0.65);
  assert.equal(d.bidDepth, Math.round(0.64 * 500 + 0.6 * 1000), '1¢ bids are far from the mid');
  assert.equal(d.askDepth, Math.round(0.66 * 300 + 0.7 * 400));
  assert.deepEqual(d.levels, { bids: 3, asks: 3 });
});

test('book depth: an empty or broken book is all nulls, never a fake price', () => {
  const d = bookDepth({ bids: [], asks: 'x' });
  assert.equal(d.bestBid, null);
  assert.equal(d.spread, null);
  assert.equal(d.bidDepth, 0);
  assert.equal(bookDepth(null).mid, null);
});

const est = (id, p, extra = {}) => ({ marketId: id, eventSlug: 'e', eventTitle: 'e', label: 'l', watchlist: 'releases', probability: p, confidence: 'medium', rationale: 'r', keyRisk: 'k', evidence: [], priceAtRun: 0.5, endDate: null, ...extra });

test('revisions: one per run that read the market, oldest first, with the change and the checks', () => {
  const runs = [
    { id: 'b', finishedAt: '2026-12-29T05:00:00Z', estimates: [est('m', 0.6, { validation: { ok: false, at: '', failed: [{ check: 'evidence', why: 'no source' }], unchecked: [] } })] },
    { id: 'a', finishedAt: '2026-12-28T17:00:00Z', estimates: [est('m', 0.5), est('other', 0.2)] },
    { id: 'c', finishedAt: '2026-12-29T17:00:00Z', estimates: [est('other', 0.3)] },
  ];
  const r = revisionsFor(runs, 'm');
  assert.deepEqual(r.map(x => x.runId), ['a', 'b']);
  assert.equal(r[0].change, null);
  assert.ok(Math.abs(r[1].change - 0.1) < 1e-9);
  assert.equal(r[0].valid, null, 'before the validator');
  assert.equal(r[1].valid, false);
  assert.match(r[1].failed, /evidence: no source/);
});

test('markets keep their 1h move from Gamma', () => {
  const m = normalizeMarket({ id: '1', question: 'q', slug: 's', outcomes: '["Yes","No"]', outcomePrices: '["0.6","0.4"]', oneHourPriceChange: -0.12 });
  assert.equal(m.change1h, -0.12);
});
