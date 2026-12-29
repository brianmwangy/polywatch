// Refinements Step 4 (0.18.0): news after the analysis overturns a read, and
// overturned reads go first at the next run. All in code, no AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flaggedMarkets, newsTrigger, REREAD, withTriggers } from '../src/lib/triggers.ts';
import { freshnessOf, marketsFor } from '../src/lib/insights.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const H = 3_600_000;
const mkt = (id, label, yes = 0.7) => ({
  id, question: label, slug: id, label, outcomes: [{ label: 'Yes', price: yes }, { label: 'No', price: 1 - yes }], yes, endDate: '2027-01-20T00:00:00Z', volume: 0, volume24hr: 0, liquidity: 20_000,
  change24h: null, change7d: null, bestBid: null, bestAsk: null, closed: false,
});
const ev = (title, markets, watchlist = 'releases') => ({ id: title, slug: title, title, description: '', resolutionSource: '', watchlist, markets, closesAt: '' });
const est = (marketId, probability, analysedAgoH = 3, priceAtRun = 0.7) => ({
  marketId, eventSlug: 'e', eventTitle: 'e', label: 'l', watchlist: 'releases', probability, confidence: 'medium', rationale: '', keyRisk: '', evidence: [],
  priceAtRun, endDate: '2027-01-20T00:00:00Z', analysedAt: new Date(NOW - analysedAgoH * H).toISOString(), runs: 1,
});
let n = 0;
const item = (title, hoursAgo, over = {}) => ({
  id: String(n++), title, url: `https://x.test/${n}`, source: 's', sourceId: 's', publishedAt: new Date(NOW - hoursAgo * H).toISOString(), watchlists: [], flags: [], ...over,
});

const grok = mkt('g', 'January 31', 0.7);
const grokEv = ev('Grok 5 released by...?', [grok]);

test('official news after the analysis invalidates the read; the same news before it does not', () => {
  const news = [item('xAI launches Grok 5', 1, { tier: 'official', flags: ['official', 'release'] })];
  const t = newsTrigger(est('g', 0.4), grokEv, grok, news, NOW);
  assert.equal(t?.status, 'invalidated');
  assert.equal(t?.kind, 'official');
  assert.equal(t?.title, 'xAI launches Grok 5');
  assert.equal(newsTrigger(est('g', 0.4, 0.5), grokEv, grok, news, NOW), null, 'analysed after the news');
});

test('a hard leak after the analysis invalidates; an UNCONFIRMED claim does not', () => {
  const hard = [item('Grok 5 model ID spotted in xAI console build', 1, { tier: 'tracker', flags: ['leak', 'leak-strong'] })];
  assert.equal(newsTrigger(est('g', 0.4), grokEv, grok, hard, NOW)?.kind, 'hard-leak');
  const claim = [item('Grok 5 model ID spotted in xAI console build', 1, { tier: 'general', flags: ['leak', 'leak-claim'] })];
  assert.notEqual(newsTrigger(est('g', 0.4), grokEv, grok, claim, NOW)?.kind, 'hard-leak');
});

test('strong news against the estimate asks for review; news that agrees does not', () => {
  const delay = [item('Grok 5 delayed to March, xAI says', 1)];
  const t = newsTrigger(est('g', 0.8), grokEv, grok, delay, NOW);
  assert.equal(t?.status, 'review');
  assert.equal(t?.kind, 'against');
  assert.equal(newsTrigger(est('g', 0.2), grokEv, grok, delay, NOW), null, 'the estimate already says No');
});

test('crypto talk and other versions never trigger (Step 3 context checks apply)', () => {
  const news = [item('$GROK price prediction: token could rally after Grok 5 launch', 1), item('xAI launches Grok 4.8', 1, { tier: 'official', flags: ['official', 'release'] })];
  assert.equal(newsTrigger(est('g', 0.4), grokEv, grok, news, NOW), null);
});

test('freshnessOf: a trigger takes the read out of use, with its reason and headline', () => {
  const [e] = withTriggers([est('g', 0.4)], [grokEv], [item('xAI launches Grok 5', 1, { tier: 'official', flags: ['official', 'release'] })], NOW);
  const f = freshnessOf(e, 0.7, NOW);
  assert.equal(f.status, 'invalidated');
  assert.equal(f.reason, 'official news after the analysis');
  assert.equal(f.trigger?.title, 'xAI launches Grok 5');
  // No news: the trigger is cleared and the read is current again.
  const [clear] = withTriggers([e], [grokEv], [], NOW);
  assert.equal(clear.trigger, undefined);
  assert.equal(freshnessOf(clear, 0.7, NOW).status, 'current');
});

test('flaggedMarkets: moved, closing or news-triggered reads, not ones that are merely old', () => {
  const moved = mkt('m', 'Moved', 0.5);
  const quiet = mkt('q', 'Quiet', 0.7);
  const events = [ev('Gemini 4 released by...?', [moved, quiet])];
  const flagged = flaggedMarkets([est('m', 0.7, 20, 0.7), est('q', 0.7, 20, 0.7)], events, NOW);
  assert.deepEqual([...flagged], ['m'], 'a 20-point move is flagged even on a 20h-old read; an old quiet read is not');
});

test('marketsFor puts flagged markets first', () => {
  const a = mkt('a', 'A', 0.7);
  const b = mkt('b', 'B', 0.3);
  const events = [ev('Gemini 4 released by...?', [a, b])];
  assert.equal(marketsFor(events, 'releases', NOW, 30)[0].market.id, 'a', 'the band first by default');
  assert.equal(marketsFor(events, 'releases', NOW, 30, undefined, new Set(['b']))[0].market.id, 'b');
});

test('the paid single-market re-read stays off', () => {
  assert.equal(REREAD.enabled, false);
});
