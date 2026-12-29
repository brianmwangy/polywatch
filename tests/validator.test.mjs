// Refinements Step 6 (0.20.0): the forecast validator, official settlement,
// the shown-forecast log and the report card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { passedChecks, validateRun, validationNote } from '../src/lib/validator.ts';
import { chain, GENESIS, jsonlLines, shownEntries, verifyChain } from '../src/lib/forecastLog.ts';
import { entryAt, scorecard, stat } from '../src/lib/scorecard.ts';
import { resolution, settlementLabel } from '../src/lib/track.ts';
import { normalizeMarket } from '../src/lib/polymarket.ts';
import { readSubmission, analystPrompt } from '../src/lib/insights.ts';
import { tierOfUrl } from '../src/lib/sources.ts';
import { shortlist } from '../src/lib/shortlist.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const H = 3_600_000;
const sha = s => createHash('sha256').update(s).digest('hex');
const mkt = (id, label, yes = 0.7, over = {}) => ({
  id, question: label, slug: id, label, outcomes: [{ label: 'Yes', price: yes }, { label: 'No', price: 1 - yes }], yes, endDate: '2027-01-20T00:00:00Z', volume: 0, volume24hr: 0, liquidity: 20_000,
  change24h: null, change7d: null, bestBid: null, bestAsk: null, closed: false, ...over,
});
const ev = (title, markets, watchlist = 'releases', over = {}) => ({ id: title, slug: title, title, description: '', resolutionSource: '', watchlist, markets, closesAt: '', ...over });
const est = (marketId, probability, over = {}) => ({
  marketId, eventSlug: 'e', eventTitle: 'e', label: 'l', watchlist: 'releases', probability, confidence: 'medium', rationale: 'Reason.', keyRisk: 'A delay past the date.', evidence: [],
  priceAtRun: 0.7, endDate: '2027-01-20T00:00:00Z', ...over,
});
const g = mkt('g', 'January 31', 0.7);
const grokEv = ev('Grok 5 released by...?', [g]);
const run = (estimates, live = new Map([['g', 0.7]]), events = [grokEv]) => validateRun(estimates, events, { live, now: NOW, data: null });

test('a plain medium read near the price passes every check', () => {
  const [v] = run([est('g', 0.72)]);
  assert.equal(v.validation.ok, true, validationNote(v.validation));
  assert.deepEqual(v.validation.unchecked, []);
  assert.equal(passedChecks(v), true);
});

test('fresh: a 15-pt move during the run fails; no live price is unchecked, not passed', () => {
  assert.equal(run([est('g', 0.72)], new Map([['g', 0.5]]))[0].validation.failed[0].check, 'fresh');
  const [u] = run([est('g', 0.72)], new Map());
  assert.equal(u.validation.ok, true);
  assert.deepEqual(u.validation.unchecked, ['fresh']);
});

test('evidence: high confidence needs an official, data or reporting source', () => {
  const weak = run([est('g', 0.72, { confidence: 'high', evidence: [{ title: 'Grok 5 soon', url: 'https://reddit.com/r/x', pointsTo: 'yes', tier: 'general' }] })])[0];
  assert.equal(weak.validation.ok, false);
  assert.match(validationNote(weak.validation), /high confidence/);
  const ok = run([est('g', 0.72, { confidence: 'high', evidence: [{ title: 'xAI launches Grok 5', url: 'https://x.ai/news', pointsTo: 'yes', tier: 'official' }] })])[0];
  assert.equal(ok.validation.ok, true);
});

test('evidence: 10+ pts from the price needs non-general evidence pointing that way', () => {
  const none = run([est('g', 0.9)])[0];
  assert.match(validationNote(none.validation), /20 pts from the price/);
  const wrongWay = run([est('g', 0.9, { evidence: [{ title: 'Grok 5 delayed', url: 'https://reuters.com/a', pointsTo: 'no', tier: 'reporting' }] })])[0];
  assert.equal(wrongWay.validation.ok, false);
  const backed = run([est('g', 0.9, { evidence: [{ title: 'Grok 5 model ID spotted in xAI console', url: 'https://testingcatalog.com/a', pointsTo: 'yes', tier: 'tracker' }] })])[0];
  assert.equal(backed.validation.ok, true, validationNote(backed.validation));
  assert.equal(run([est('g', 0.9, { confidence: 'low' })])[0].validation.ok, true, 'a low-confidence read is never acted on, so it is not held to this');
});

test('source: cited evidence about crypto or another version fails', () => {
  const crypto = run([est('g', 0.75, { evidence: [{ title: '$GROK price prediction after Grok 5 hype', url: 'https://coin.test/a', pointsTo: 'yes', tier: 'general' }] })])[0];
  assert.equal(crypto.validation.failed[0].check, 'source');
  const version = run([est('g', 0.75, { evidence: [{ title: 'xAI launches Grok 4.8', url: 'https://x.ai/b', pointsTo: 'yes', tier: 'official' }] })])[0];
  assert.match(validationNote(version.validation), /another model version/);
});

test('source: a high-confidence best-model read with the Arena feed down fails', () => {
  const m = mkt('b', 'Google', 0.7);
  const e = ev('Which company has the best AI model end of January?', [m], 'best-model', { description: 'Resolves by the LMArena text leaderboard with style control off.' });
  const [v] = validateRun([est('b', 0.72, { confidence: 'high', watchlist: 'best-model' })], [e], { live: new Map([['b', 0.7]]), now: NOW, data: null });
  assert.equal(v.validation.ok, false);
  assert.ok(v.validation.failed.some(f => f.check === 'source'));
});

test('uncertainty: no key risk fails', () => {
  assert.equal(run([est('g', 0.72, { keyRisk: '' })])[0].validation.failed[0].check, 'uncertainty');
});

test('consistent: a "by" ladder that falls fails', () => {
  const a = mkt('a', 'January 15', 0.5);
  const b = mkt('b', 'January 31', 0.6);
  const ladder = ev('Grok 5 released by...?', [a, b]);
  const out = validateRun([est('a', 0.8, { priceAtRun: 0.5 }), est('b', 0.6, { priceAtRun: 0.6 })], [ladder], { live: new Map([['a', 0.5], ['b', 0.6]]), now: NOW });
  assert.ok(out.some(x => x.validation.failed.some(f => f.check === 'consistent')));
});

test('a failed estimate is never a Top pick; one from before the validator is not blocked', () => {
  const m = mkt('p', 'January 31', 0.7);
  const e = ev('Gemini 4 released by...?', [m]);
  const base = est('p', 0.8, { analysedAt: new Date(NOW - H).toISOString(), runs: 1, confidence: 'medium' });
  const failed = { ...base, validation: { ok: false, at: '', failed: [{ check: 'evidence', why: 'x' }], unchecked: [] } };
  assert.equal(shortlist([e], new Map([['p', base]]), NOW, 30).picks.length, 1);
  const s = shortlist([e], new Map([['p', failed]]), NOW, 30);
  assert.equal(s.picks.length, 0);
  assert.match(s.all.find(r => r.market.id === 'p').reason, /failed PolyWatch's checks/);
});

test('cited evidence keeps a tier: from the headline, else by the link', () => {
  assert.equal(tierOfUrl('https://www.reuters.com/tech/x'), 'reporting');
  assert.equal(tierOfUrl('https://github.com/openai/openai-python/commit/1'), 'data');
  assert.equal(tierOfUrl('https://openai.com/index/x'), 'official');
  assert.equal(tierOfUrl('https://randomblog.test/x'), 'general');
  assert.equal(tierOfUrl('not a url'), 'general');
  const picks = [{ event: grokEv, market: g }];
  const news = [{ id: '1', title: 'T', url: 'https://news.test/1', source: 's', sourceId: 's', publishedAt: null, watchlists: [], flags: [], tier: 'tracker' }];
  const r = readSubmission({ estimates: [{ market_id: 'g', probability: 0.7, confidence: 'medium', rationale: 'r', key_risk: 'k', evidence: [
    { title: 'a', url: 'https://news.test/1', points_to: 'yes', why: '' },
    { title: 'b', url: 'https://www.bloomberg.com/x', points_to: 'no', why: '' },
  ] }] }, picks, news);
  assert.deepEqual(r.estimates[0].evidence.map(e => e.tier), ['tracker', 'reporting']);
});

test('analysts read as specialists, same six calls', () => {
  assert.match(analystPrompt('best-model', [{ event: grokEv, market: g }], [], new Date(NOW)), /benchmark analyst/);
  assert.match(analystPrompt('spacex', [{ event: grokEv, market: g }], [], new Date(NOW)), /space and regulatory analyst/);
});

test('official settlement: proposed and disputed markets are pending, whatever the price', () => {
  const raw = (status, closed = true, prices = '["1", "0"]') => normalizeMarket({ id: '1', question: 'q', slug: 's', outcomes: '["Yes", "No"]', outcomePrices: prices, closed, umaResolutionStatus: status });
  assert.equal(resolution(raw('resolved')), 1);
  assert.equal(settlementLabel(raw('resolved')), 'official');
  assert.equal(resolution(raw('proposed')), null);
  assert.equal(settlementLabel(raw('proposed')), 'proposed');
  assert.equal(resolution(raw('disputed')), null);
  assert.equal(settlementLabel(raw('disputed', false, '["0.99", "0.01"]')), 'disputed');
  assert.equal(resolution(raw(null)), 1, 'closed with no UMA status: settled automatically');
  assert.equal(settlementLabel(raw(null)), 'automatic');
  assert.equal(settlementLabel(raw(null, true, '["0.6", "0.4"]')), 'closed, not settled');
});

// ---- shown-forecast log ----
const blended = [est('g', 0.62, { analysedAt: new Date(NOW - H).toISOString(), runs: 2, evidence: [{ title: 't', url: 'u', tier: 'reporting' }, { title: 't', url: 'u', tier: 'tracker' }], validation: { ok: true, at: '', failed: [], unchecked: [] } }), est('closed', 0.5)];
const markets = [mkt('g', 'January 31', 0.21), mkt('closed', 'x', 0.5, { closed: true })];

test('shown entries carry the live price at that moment; closed markets and re-runs are skipped', () => {
  const e = shownEntries(blended, markets, 'run1', NOW);
  assert.equal(e.length, 1);
  assert.equal(e[0].price, 0.21, 'the price shown beside the estimate, not the run price');
  assert.equal(e[0].p, 0.62);
  assert.equal(e[0].tier, 'reporting');
  assert.equal(e[0].status, 'invalidated', '41 pts below the run price');
  assert.equal(e[0].valid, true);
  assert.equal(shownEntries(blended, markets, 'run1', NOW, new Set(['run1|g'])).length, 0);
});

test('the log is a hash chain: any edit, removal or reorder is caught', () => {
  const a = chain(shownEntries(blended, markets, 'run1', NOW), GENESIS, sha);
  const b = chain(shownEntries(blended, markets, 'run2', NOW + 12 * H), a.at(-1).hash, sha);
  const lines = [...a, ...b].map(x => JSON.stringify(x));
  assert.equal(verifyChain(lines, sha).ok, true);
  const edited = [...lines];
  edited[0] = edited[0].replace('"p":0.62', '"p":0.7');
  assert.match(verifyChain(edited, sha).why, /edited/);
  assert.equal(verifyChain(lines.slice(1), sha).ok, false, 'first line removed');
  assert.equal(verifyChain([lines[1], lines[0]], sha).bad, 0);
});

test('the committed shown-forecast log is intact', () => {
  const dir = 'published/forecasts';
  if (!existsSync(dir)) return;
  const files = readdirSync(dir).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort();
  const v = verifyChain(files.flatMap(f => jsonlLines(readFileSync(`${dir}/${f}`, 'utf8'))), sha);
  assert.equal(v.ok, true, `line ${(v.bad ?? 0) + 1}: ${v.why}`);
});

// ---- report card ----
const entry = (marketId, hoursBeforeEnd, p, price, over = {}) => ({
  v: 1, shownAt: new Date(Date.parse('2027-01-20T00:00:00Z') - hoursBeforeEnd * H).toISOString(), runId: 'r', marketId, eventSlug: 'e', eventTitle: 'e', label: 'l', watchlist: 'releases',
  endDate: '2027-01-20T00:00:00Z', p, price, priceAtRun: price, analysedAt: null, confidence: 'medium', tier: 'reporting', status: 'current', valid: true, prev: '', hash: '', ...over,
});

test('each horizon uses the newest entry shown in the 48h before it', () => {
  const end = Date.parse('2027-01-20T00:00:00Z');
  const list = [entry('m', 200, 0.5, 0.5), entry('m', 170, 0.6, 0.5), entry('m', 30, 0.8, 0.6), entry('m', 5, 0.9, 0.9)];
  assert.equal(entryAt(list, end, 168).p, 0.6);
  assert.equal(entryAt(list, end, 72), null, 'nothing shown 72-120h before');
  assert.equal(entryAt(list, end, 24).p, 0.8);
  assert.equal(entryAt(list, end, 0).p, 0.9);
});

test('report card: PolyWatch vs the market at the same moment, grouped, with sample warnings', () => {
  const entries = [entry('w', 30, 0.8, 0.6), entry('l', 30, 0.3, 0.4, { tier: 'general', confidence: 'high' }), entry('open', 30, 0.5, 0.5)];
  const c = scorecard(entries, new Map([['w', 1], ['l', 1], ['open', null]]));
  assert.equal(c.resolved, 2);
  const h = c.horizons.find(x => x.id === '24h');
  assert.equal(h.overall.n, 2);
  assert.ok(Math.abs(h.overall.advantage - ((0.16 - 0.04) + (0.36 - 0.49)) / 2) < 1e-9);
  assert.equal(h.overall.small, true);
  assert.deepEqual(Object.keys(h.byTier), ['general', 'reporting']);
  assert.equal(h.byConfidence.high.n, 1);
  assert.equal(h.byChecks.passed.n, 2);
  assert.equal(stat([]).advantage, null);
  assert.equal(stat([{ pw: 0.1, mkt: 0.2 }]).range, null, 'one market gives no range');
});

// ---- paper books (owner approved 2026-12-29) ----
import { newLedger, PAPER, settlement, stepLedger } from '../src/lib/paper.ts';

test('paper: officialSettle waits on a proposed or disputed result', () => {
  const m = { ...mkt('s', 'x', 1, { closed: true }), settlement: 'proposed' };
  assert.equal(settlement(m, 'yes'), 1, 'old rule');
  assert.equal(settlement(m, 'yes', true), null);
  assert.equal(settlement({ ...m, settlement: 'resolved' }, 'yes', true), 1);
});

test('paper: checkedOnly skips a read that failed the validator', () => {
  const m = mkt('c', 'January 31', 0.5);
  const e = est('c', 0.7, { priceAtRun: 0.5, analysedAt: new Date(NOW).toISOString(), runs: 1, validation: { ok: false, at: '', failed: [{ check: 'evidence', why: 'x' }], unchecked: [] } });
  const rules = { ...PAPER, start: '2026-12-01T00:00:00Z', checkedOnly: true };
  const L = stepLedger(newLedger(NOW, rules), { id: 'r1', estimates: [e] }, [m], NOW);
  assert.equal(L.open.length, 0);
  assert.equal(L.runs.at(-1).skipped['failed forecast checks'], 1);
  const L2 = stepLedger(newLedger(NOW, { ...rules, checkedOnly: false }), { id: 'r1', estimates: [e] }, [m], NOW);
  assert.equal(L2.open.length, 1);
});
