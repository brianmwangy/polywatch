import test from 'node:test';
import assert from 'node:assert/strict';
import { hintFor, marketTerms, matchNews, relevance, tally } from '../src/lib/signals.ts';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const mkt = (id, label, question = label) => ({
  id, question, slug: '', label, outcomes: [], yes: 0.5, endDate: null, volume: 0, volume24hr: 0, liquidity: 0,
  change24h: null, change7d: null, bestBid: null, bestAsk: null, closed: false,
});
const ev = (title, markets) => ({ id: 'e', slug: 'e', title, description: '', resolutionSource: '', watchlist: 'releases', markets, closesAt: '' });
let n = 0;
const item = (title, hoursAgo = 2, flags = []) => ({
  id: String(n++), title, url: 'https://x.com', source: 's', sourceId: 's', publishedAt: new Date(NOW - hoursAgo * 3600e3).toISOString(), watchlists: [], flags,
});

const opusEv = ev('Next Claude Opus (5.6+) released by...?', []);
const opusBy = mkt('1', 'December 22');
const opusNo = mkt('2', 'No release by December 27');
const best = ev('Which company has best AI model end of 2026?', []);
const bestOpenAI = mkt('3', 'OpenAI');
const price = ev('B200 average rental price in December 2026?', []);
const above = mkt('4', 'Above $8.40');

test('market terms: kind, subject, outcome entity with aliases, negation, above', () => {
  const t = marketTerms(opusEv, opusBy);
  assert.equal(t.kind, 'release');
  assert.deepEqual(t.subject, ['claude', 'opus']);
  assert.deepEqual(t.entity, []); // a date is not an entity
  assert.equal(marketTerms(opusEv, opusNo).negated, true);
  const b = marketTerms(best, bestOpenAI);
  assert.equal(b.kind, 'best-model');
  assert.ok(b.entity.includes('chatgpt'));
  assert.equal(marketTerms(price, above).above, true);
});

test('release hints: launched → yes, delayed → no, hard leak → strong yes, teaser → weak yes; flipped for "No release"', () => {
  const t = marketTerms(opusEv, opusBy);
  assert.deepEqual(hintFor('Anthropic launches Claude Opus 5.6', t), { direction: 'yes', strong: true, reason: 'launch reported' });
  assert.equal(hintFor('Claude Opus 5.6 delayed to January, sources say', t).direction, 'no');
  const leak = hintFor('Claude Opus 5.6 spotted in Anthropic console code', t);
  assert.equal(leak.direction, 'yes');
  assert.equal(leak.strong, true); // a hard leak: the model found in code
  assert.match(leak.reason, /hard leak/);
  const rumour = hintFor('Claude Opus 5.6 coming soon, insiders say', t);
  assert.deepEqual([rumour.direction, rumour.strong], ['yes', false]);
  assert.equal(hintFor('Claude Opus 5.6 spotted in Anthropic console code', t, ['leak']).strong, false); // flags win when given
  assert.equal(hintFor('Anthropic will release Claude Opus 5.6 next week', t).strong, false); // future tense is not a launch
  assert.equal(hintFor('Anthropic launches Claude Opus 5.6', marketTerms(opusEv, opusNo)).direction, 'no');
  assert.equal(hintFor('Gemini 4 launches today', t).direction, 'context'); // other model
});

test('best-model hints follow the outcome company and its rivals', () => {
  const t = marketTerms(best, bestOpenAI);
  assert.equal(hintFor('GPT-6 tops LMArena leaderboard', t).direction, 'yes');
  assert.equal(hintFor('GPT-6 tops LMArena leaderboard', t).strong, true);
  assert.equal(hintFor('Gemini 4 takes #1 on LMArena', t).direction, 'no');
  assert.equal(hintFor('Google releases Gemini 4', t).direction, 'no');
  assert.equal(hintFor('OpenAI hires new CFO', t).direction, 'context');
});

test('price hints use the outcome threshold side', () => {
  const t = marketTerms(price, above);
  assert.equal(hintFor('B200 rental prices surge as demand outstrips supply', t).direction, 'yes');
  assert.equal(hintFor('B200 rental prices fall 10% in December', t).direction, 'no');
});

test('relevance: unrelated news scores 0; a company market needs the company named; recency decays', () => {
  const t = marketTerms(opusEv, opusBy);
  assert.equal(relevance(item('Nvidia earnings beat estimates'), t, NOW), 0);
  assert.ok(relevance(item('Claude Opus 5.6 spotted'), t, NOW) > relevance(item('Claude Opus 5.6 spotted', 24 * 9), t, NOW));
  const tb = marketTerms(best, bestOpenAI);
  assert.ok(relevance(item('LMArena leaderboard shake-up'), tb, NOW) > 0); // leaderboard news matters for best-model
  assert.equal(relevance(item('Anthropic raises $10B'), marketTerms(ev('Will X happen?', []), mkt('5', 'OpenAI')), NOW), 0);
});

test('matchNews keeps only related headlines, best first, de-duplicated, with a tally', () => {
  const items = [
    item('Anthropic launches Claude Opus 5.6', 3, ['official', 'release']),
    item('Anthropic launches Claude Opus 5.6', 4),
    item('Claude Opus 5.6 delayed, report says', 20),
    item('Stock market closes higher'),
    item('Claude usage grows among developers', 5),
  ];
  const m = matchNews(items, opusEv, opusBy, NOW);
  assert.equal(m[0].item.title, 'Anthropic launches Claude Opus 5.6');
  assert.equal(m.length, 2); // generic "Claude usage" news names only half the subject: too loose
  assert.deepEqual(tally(m), { yes: 1, no: 1, context: 0 });
});

test('a hard leak with no clear direction is a strong CONTEXT hint on any market', () => {
  const ev = { id: 'n1', slug: 'n1', title: 'Nvidia largest company in the world on December 31?', description: '', resolutionSource: '', watchlist: 'jensen', markets: [], closesAt: '' };
  const m = { id: 'n1m', question: ev.title, slug: '', label: ev.title, outcomes: [], yes: 0.7, endDate: null, volume: 0, volume24hr: 0, liquidity: 0, change24h: null, change7d: null, bestBid: null, bestAsk: null, closed: false };
  const t = marketTerms(ev, m);
  const h = hintFor('Exclusive: Nvidia weighs Rubin price cut, people familiar say', t, ['leak', 'leak-strong']);
  assert.deepEqual([h.direction, h.strong], ['context', true]);
  assert.equal(hintFor('Exclusive: Nvidia weighs Rubin price cut, people familiar say', t, ['leak']).strong, false);
});
