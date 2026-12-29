// Refinements Step 3 (0.17.0): source tiers, hedged leaks, context checks and
// same-story clustering. The two false positives from the outside review are
// cases here so they can't come back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leakGrade } from '../src/lib/leaks.ts';
import { clusterNews, flagsFor, mergeNews, sameStory } from '../src/lib/news.ts';
import { tierOf } from '../src/lib/sources.ts';
import { contextMiss, marketTerms, matchNews, versionMismatch, versionsIn } from '../src/lib/signals.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const mkt = (id, label, question = label) => ({
  id, question, slug: '', label, outcomes: [], yes: 0.5, endDate: null, volume: 0, volume24hr: 0, liquidity: 0,
  change24h: null, change7d: null, bestBid: null, bestAsk: null, closed: false,
});
const ev = (title, resolutionSource = '') => ({ id: 'e', slug: 'e', title, description: '', resolutionSource, watchlist: 'releases', markets: [], closesAt: '' });
let n = 0;
const item = (title, over = {}) => ({
  id: String(n++), title, url: `https://x.test/${n}`, source: 'Google News', sourceId: 'gn', publishedAt: new Date(NOW - 2 * 3600e3).toISOString(), watchlists: [], flags: [], ...over,
});

test('tierOf: official, code/data, credible reporting, tracker, general', () => {
  assert.equal(tierOf({ kind: 'rss', official: true }), 'official');
  assert.equal(tierOf({ kind: 'x' }, '@OpenAI'), 'official');
  assert.equal(tierOf({ kind: 'x' }, '@testingcatalog'), 'tracker');
  assert.equal(tierOf({ kind: 'x' }, '@someone'), 'general');
  assert.equal(tierOf({ kind: 'openrouter', leaks: 'code' }), 'data');
  assert.equal(tierOf({ kind: 'rss', leaks: 'code' }), 'data');
  assert.equal(tierOf({ kind: 'telegram', leaks: 'tracker' }), 'tracker');
  assert.equal(tierOf({ kind: 'google-news' }, 'Reuters'), 'reporting');
  assert.equal(tierOf({ kind: 'google-news' }, 'TestingCatalog'), 'tracker');
  assert.equal(tierOf({ kind: 'google-news' }, 'cryptoblog.io'), 'general');
  assert.equal(tierOf({ kind: 'hn' }), 'general');
});

test('hedged tracker posts are weak (review case: a speculative Telegram post graded HARD LEAK)', () => {
  assert.equal(leakGrade('Hearing Grok 5 could drop this week', undefined, 'tracker'), 'weak');
  assert.equal(leakGrade('Gemini 4 coming soon?', undefined, 'tracker'), 'weak');
  assert.equal(leakGrade('Grok 5 might be coming soon', undefined, 'tracker'), 'weak');
  assert.equal(leakGrade('Gemini 4 Pro is coming to AI Studio soon', undefined, 'tracker'), 'strong');
  // A concrete find stays hard even when the post asks about timing.
  assert.equal(leakGrade('Claude Opus 5.6 model IDs spotted in Claude Code build. Launch soon?', undefined, 'tracker'), 'strong');
  assert.equal(leakGrade('Rumoured Grok 5 strings found in xAI app code'), 'weak');
  assert.equal(leakGrade('Exclusive: OpenAI could delay GPT-6, sources say', 'Reuters'), 'weak');
});

test('flagsFor: only data and tracker tiers make a HARD LEAK alone; reporting and general make an unconfirmed claim', () => {
  const t = 'Grok 5 references found in xAI web app strings';
  assert.deepEqual(flagsFor(t, 'data'), ['leak', 'leak-strong']);
  assert.deepEqual(flagsFor(t, 'tracker'), ['leak', 'leak-strong']);
  assert.deepEqual(flagsFor(t, 'reporting'), ['leak', 'leak-claim']);
  assert.deepEqual(flagsFor(t, 'general'), ['leak', 'leak-claim']);
  assert.deepEqual(flagsFor('Anthropic launches Claude Opus 5.6', 'official'), ['official', 'release']);
});

test('sameStory: syndicated rewrites cluster, other versions and other stories do not', () => {
  assert.ok(sameStory('OpenAI launches GPT-6 with longer memory', 'OpenAI launches GPT-6, its new model with longer memory'));
  assert.ok(sameStory('Nvidia to delay Rubin shipments to 2027, sources say', 'Nvidia delays Rubin shipments to 2027: sources'));
  assert.ok(!sameStory('OpenAI launches GPT-6', 'OpenAI launches GPT-5.5'));
  assert.ok(!sameStory('SpaceX Starship flight set for Friday', 'Tesla shares fall after delivery miss'));
});

test('clusterNews: counts reports and independent sources; a claim needs a second independent outlet, one of them credible', () => {
  const claim = 'Grok 5 references found in xAI web app strings';
  const one = clusterNews([
    item(claim, { publisher: 'Reuters', tier: 'reporting', flags: ['leak', 'leak-claim'] }),
    item(`${claim} today`, { publisher: 'Reuters', tier: 'reporting', flags: ['leak', 'leak-claim'] }),
  ]);
  assert.equal(one.length, 1);
  assert.deepEqual(one[0].cluster && [one[0].cluster.reports, one[0].cluster.sources], [2, 1]);
  assert.ok(one[0].flags.includes('leak-claim') && !one[0].flags.includes('leak-strong'), 'one outlet twice is one source');

  const two = clusterNews([
    item(claim, { publisher: 'Reuters', tier: 'reporting', flags: ['leak', 'leak-claim'] }),
    item(`${claim}, report says`, { publisher: 'smallblog.io', tier: 'general', flags: ['leak', 'leak-claim'] }),
  ]);
  assert.ok(two[0].flags.includes('leak-strong') && !two[0].flags.includes('leak-claim'));
  assert.equal(two[0].publisher, 'Reuters', 'the most trusted report leads');

  const gossip = clusterNews([
    item(claim, { publisher: 'a.io', tier: 'general', flags: ['leak', 'leak-claim'] }),
    item(`${claim}, report`, { publisher: 'b.io', tier: 'general', flags: ['leak', 'leak-claim'] }),
  ]);
  assert.ok(!gossip[0].flags.includes('leak-strong'), 'general sources alone never confirm');

  const apart = clusterNews([item(claim, { publishedAt: '2026-12-20T00:00:00Z' }), item(claim + ' again', { publishedAt: '2026-12-28T00:00:00Z' })]);
  assert.equal(apart.length, 2, 'more than 24h apart: separate stories');
});

test('mergeNews clusters too, keeping the newest-first order', () => {
  const out = mergeNews([
    [item('OpenAI launches GPT-6 with longer memory', { publisher: 'The Verge', tier: 'reporting' })],
    [item('OpenAI launches GPT-6, its new model with longer memory', { publisher: 'CNBC', tier: 'reporting' }), item('Unrelated story about Starlink pricing')],
  ]);
  assert.equal(out.length, 2);
  assert.equal(out.find(x => x.cluster)?.cluster.sources, 2);
});

test('versions: "5.6+" means that or later; "Grok 5" refuses Grok 4.8', () => {
  const opus = versionsIn('Next Claude Opus (5.6+) released by...?');
  assert.deepEqual(opus, [{ family: 'opus', version: [5, 6], plus: true }]);
  assert.equal(versionMismatch(opus, 'Claude Opus 5.7 spotted in console'), false);
  assert.equal(versionMismatch(opus, 'Claude Opus 5.5 gets cheaper'), true);
  const grok = versionsIn('Grok 5 released by...?');
  assert.equal(versionMismatch(grok, 'xAI ships Grok 4.8'), true);
  assert.equal(versionMismatch(grok, 'Grok 5.1 is out'), false);
  assert.equal(versionMismatch(grok, 'xAI teases Grok'), false, 'no version named: still fits');
  assert.equal(versionMismatch(versionsIn('Gemini 3.5 released by...?'), 'Gemini 3 tops LMArena'), true);
  // Polymarket's own titles: "Next Grok Model (4.8+)".
  assert.deepEqual(versionsIn('Next Grok Model (4.8+) released by...?'), [{ family: 'grok', version: [4, 8], plus: true }]);
  assert.deepEqual(versionsIn('Next Fable Model (5.3+) released by...?'), [{ family: 'fable', version: [5, 3], plus: true }]);
});

test('context checks: crypto talk, model version and resolution source (review case: a Grok crypto price post read as a release signal)', () => {
  const grok = ev('Grok 5 released by...?');
  const by = mkt('g', 'December 31');
  const t = marketTerms(grok, by);
  assert.equal(contextMiss('Grok price prediction: $GROK could rally 300% after Grok 5 launch', t), 'crypto or token talk');
  assert.equal(contextMiss('Grok memecoin soars as Musk teases Grok 5', t), 'crypto or token talk');
  assert.equal(contextMiss('xAI launches Grok 4.8', t), 'another model version');
  assert.equal(contextMiss('xAI launches Grok 5', t), null);
  const matched = matchNews([item('Grok price prediction: $GROK could rally 300% after Grok 5 launch'), item('xAI launches Grok 5')], grok, by, NOW);
  assert.deepEqual(matched.map(m => m.item.title), ['xAI launches Grok 5']);
  // A crypto market keeps its crypto news.
  assert.equal(contextMiss('Bitcoin price prediction for 2027', marketTerms(ev('Bitcoin above $150K by December 31?'), mkt('b', 'Yes'))), null);
  // A status-page market takes outage news only.
  const status = marketTerms(ev('ChatGPT down again by December 31?', 'https://status.openai.com'), mkt('s', 'Yes'));
  assert.equal(contextMiss('ChatGPT gets a new memory feature', status), "doesn't fit the resolution source");
  assert.equal(contextMiss('ChatGPT outage hits millions of users', status), null);
});
