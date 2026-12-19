import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, resolution, scoreTrack, summarize, estimatedIds } from '../src/lib/track.ts';

const mkt = (id, yes, closed = false) => ({
  id, question: '', slug: '', label: '', outcomes: [], yes, endDate: null, volume: 0, volume24hr: 0,
  liquidity: 0, change24h: null, change7d: null, bestBid: null, bestAsk: null, closed,
});
const est = (marketId, probability, priceAtRun, confidence = 'high', watchlist = 'releases') => ({
  marketId, eventSlug: `ev-${marketId}`, eventTitle: `E${marketId}`, label: `M${marketId}`, watchlist,
  probability, confidence, rationale: '', keyRisk: '', evidence: [], priceAtRun, endDate: null,
});
const run = (startedAt, model, estimates) => ({
  id: startedAt, startedAt, finishedAt: startedAt, trigger: 'manual', model, estimates, analysts: [], brief: null,
  usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, webSearches: 0, estCostUsd: 0 }, complete: true, problems: [],
});

test('resolution needs closed and a settled price', () => {
  assert.equal(resolution(mkt('1', 1, true)), 1);
  assert.equal(resolution(mkt('1', 0.004, true)), 0);
  assert.equal(resolution(mkt('1', 0.6, true)), null); // closed, not settled
  assert.equal(resolution(mkt('1', 1, false)), null); // open
  assert.equal(resolution(undefined), null);
});

test('final call is scored against the market price at that run; first lean is kept', () => {
  const runs = [
    run('2026-12-20T05:00:00Z', 'claude-opus-5-5', [est('1', 0.7, 0.5)]), // LEAN YES at 50c
    run('2026-12-20T17:00:00Z', 'claude-opus-5-5', [est('1', 0.9, 0.8)]), // final call
  ];
  const [r] = buildRows(runs, [mkt('1', 1, true)]);
  assert.equal(r.calls, 2);
  assert.equal(r.probability, 0.9);
  assert.equal(r.outcome, 1);
  assert.ok(Math.abs(r.brier - 0.01) < 1e-9);
  assert.ok(Math.abs(r.marketBrier - 0.04) < 1e-9);
  assert.equal(r.lean.side, 'Yes');
  assert.equal(r.lean.entry, 0.5);
  assert.equal(r.lean.result, 'win');
  assert.equal(r.lean.value, 2);
});

test('summary: skill vs market, hit rate, calibration, lean ROI, open leans marked or left out', () => {
  const runs = [run('2026-12-20T05:00:00Z', 'm', [
    est('1', 0.8, 0.6), // resolves yes: win at 60c
    est('2', 0.3, 0.5), // LEAN NO at 50c, resolves yes: loss
    est('3', 0.5, 0.52, 'low'), // pass, resolves no
    est('4', 0.7, 0.4), // open, live 0.5 → marked 1.25
    est('5', 0.2, 0.5), // open, no live price → unpriced
  ])];
  const markets = [mkt('1', 1, true), mkt('2', 1, true), mkt('3', 0, true), mkt('4', 0.5)];
  const s = summarize(buildRows(runs, markets));
  assert.equal(s.markets, 5);
  assert.equal(s.resolved, 3);
  assert.equal(s.pending, 2);
  assert.ok(Math.abs(s.brier - (0.04 + 0.49 + 0.25) / 3) < 1e-9);
  assert.ok(Math.abs(s.marketBrier - (0.16 + 0.25 + 0.2704) / 3) < 1e-9);
  assert.ok(s.skill < 0); // this sample trails the market
  assert.ok(Math.abs(s.hitRate - 1 / 3) < 1e-9); // 0.5 is a miss
  assert.equal(s.buckets[8].n, 1);
  assert.equal(s.buckets[8].freq, 1);
  assert.equal(s.leans.n, 4);
  assert.equal(s.leans.resolved, 2);
  assert.equal(s.leans.wins, 1);
  assert.ok(Math.abs(s.leans.returned - 1 / 0.6) < 1e-9);
  assert.ok(Math.abs(s.leans.roi - (1 / 0.6 / 2 - 1)) < 1e-9);
  assert.equal(s.leans.open, 2);
  assert.equal(s.leans.openPriced, 1);
  assert.ok(Math.abs(s.leans.openValue - 0.5 / 0.4) < 1e-9);
});

test('per-engine scores use each engine its own final call', () => {
  const runs = [
    run('2026-12-20T05:00:00Z', 'ollama/qwen3:8b', [est('1', 0.2, 0.5, 'medium', 'openai')]),
    run('2026-12-20T17:00:00Z', 'claude-opus-5-5', [est('1', 0.9, 0.5, 'medium', 'openai')]),
  ];
  const t = scoreTrack(runs, [mkt('1', 1, true)]);
  assert.ok(Math.abs(t.byModel['ollama/qwen3:8b'].brier - 0.64) < 1e-9);
  assert.ok(Math.abs(t.byModel['claude-opus-5-5'].brier - 0.01) < 1e-9);
  assert.equal(t.overall.markets, 1);
  assert.equal(t.byWatchlist.openai.resolved, 1);
  assert.deepEqual(estimatedIds(runs), ['1']);
});

test('empty history gives nulls, not zeros', () => {
  const s = summarize([]);
  assert.equal(s.brier, null);
  assert.equal(s.skill, null);
  assert.equal(s.leans.roi, null);
});
