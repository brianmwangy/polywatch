import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyNews, fetchSource, flagsFor, mergeNews, parseFeed, parseHn, parseHuggingFace, parseReddit, parseX } from '../src/lib/news.ts';
import { eventQuery } from '../src/lib/query.ts';
import { xQuery } from '../src/lib/sources.ts';

const src = (over = {}) => ({ id: 's', name: 'Src', kind: 'rss', target: '', watchlists: [], ttlMin: 10, ...over });

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>Introducing GPT-6</title><link>https://openai.com/index/gpt-6</link><guid>g1</guid><pubDate>Fri, 18 Dec 2026 17:00:00 GMT</pubDate></item>
<item><title>No link here</title></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item>
</channel></rss>`;

const GOOGLE = `<?xml version="1.0"?><rss><channel>
<item><title>Leaked strings in app code suggest Claude Opus 5.6 is imminent - The Verge</title><link>https://news.google.com/x</link><pubDate>Sat, 19 Dec 2026 08:00:00 GMT</pubDate><source url="https://theverge.com">The Verge</source></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Starship flight 16 stacked</title><link href="https://www.reddit.com/r/spacex/1"/><id>t3_1</id><updated>2026-12-19T06:00:00+00:00</updated><author><name>/u/someone</name></author></entry>
</feed>`;

test('parseFeed reads RSS, skips items without a web link, and flags official releases', () => {
  const out = parseFeed(RSS, src({ id: 'openai-news', name: 'OpenAI News', watchlists: ['openai'], official: true }));
  assert.equal(out.length, 1);
  assert.equal(out[0].title, 'Introducing GPT-6');
  assert.equal(out[0].publishedAt, '2026-12-18T17:00:00.000Z');
  assert.deepEqual(out[0].flags, ['official', 'release']);
  assert.ok(out[0].watchlists.includes('openai') && out[0].watchlists.includes('releases'));
});

test('parseFeed moves the Google News publisher out of the title and spots a leak', () => {
  const [n] = parseFeed(GOOGLE, src({ kind: 'google-news', watchlists: ['releases'] }));
  assert.equal(n.title, 'Leaked strings in app code suggest Claude Opus 5.6 is imminent');
  assert.equal(n.publisher, 'The Verge');
  assert.ok(n.flags.includes('leak'));
});

test('parseFeed reads Atom (Reddit) and refuses an HTML page', () => {
  const [n] = parseFeed(ATOM, src({ kind: 'reddit', name: 'r/spacex', watchlists: ['spacex'] }));
  assert.equal(n.url, 'https://www.reddit.com/r/spacex/1');
  assert.equal(n.publisher, '/u/someone');
  assert.deepEqual(n.watchlists, ['spacex']);
  assert.throws(() => parseFeed('<!DOCTYPE html><html></html>', src()), /HTML/);
});

test('parseHn keeps only watchlist stories unless it is a targeted search', () => {
  const json = {
    hits: [
      { objectID: '1', title: 'Nvidia unveils Rubin GPUs', url: 'https://n.com', points: 300, created_at: '2026-12-19T01:00:00Z' },
      { objectID: '2', title: 'A history of the teapot', points: 90, created_at: '2026-12-19T01:00:00Z' },
    ],
  };
  const kept = parseHn(json, src({ kind: 'hn' }));
  assert.deepEqual(kept.map(n => n.id), ['hn:1']);
  assert.ok(kept[0].watchlists.includes('jensen'));
  assert.equal(kept[0].score, 300);
  assert.equal(parseHn(json, src({ kind: 'hn' }), true).length, 2);
  assert.equal(parseHn(json, src({ kind: 'hn' }), true)[1].url, 'https://news.ycombinator.com/item?id=2');
  assert.throws(() => parseHn({}, src()), /Hacker News/);
});

test('parseHuggingFace and parseX', () => {
  const [m] = parseHuggingFace([{ id: 'Qwen/Qwen4-72B', createdAt: '2026-12-19T00:00:00Z' }], src({ watchlists: ['releases'], official: true }));
  assert.equal(m.url, 'https://huggingface.co/Qwen/Qwen4-72B');
  assert.ok(m.flags.includes('official'));

  const x = parseX(
    {
      data: [{ id: '99', text: 'Grok 5 is rolling out today', created_at: '2026-12-19T09:00:00Z', author_id: 'u1', public_metrics: { like_count: 5000 } }],
      includes: { users: [{ id: 'u1', username: 'xai' }] },
    },
    src({ kind: 'x', watchlists: ['musk'] }),
  );
  assert.equal(x[0].url, 'https://x.com/xai/status/99');
  assert.equal(x[0].publisher, '@xai');
  assert.equal(x[0].score, 5000);
  assert.ok(x[0].watchlists.includes('musk') && x[0].flags.includes('release'));
  assert.ok(x[0].flags.includes('official')); // @xai is a first-party account
  assert.deepEqual(parseX({ meta: { result_count: 0 } }, src({ kind: 'x' })), []);
  assert.throws(() => parseX({ title: 'Unauthorized', detail: 'Unauthorized' }, src({ kind: 'x' })), /Unauthorized/);
});

test('parseReddit reads the JSON listing and skips pinned posts', () => {
  const json = {
    data: {
      children: [
        { data: { id: 'a', title: 'Pinned rules', permalink: '/r/LocalLLaMA/a', stickied: true } },
        { data: { id: 'b', title: 'Qwen 4 weights leaked?', permalink: '/r/LocalLLaMA/b', created_utc: 1766131200, score: 812, author: 'x' } },
      ],
    },
  };
  const out = parseReddit(json, src({ kind: 'reddit', watchlists: ['releases'] }));
  assert.deepEqual(out.map(n => n.id), ['reddit:b']);
  assert.equal(out[0].url, 'https://www.reddit.com/r/LocalLLaMA/b');
  assert.equal(out[0].publishedAt, '2025-12-19T08:00:00.000Z');
  assert.ok(out[0].flags.includes('leak'));
  assert.throws(() => parseReddit({}, src()), /Reddit/);
});

test('keyed sources refuse to run without their keys', async () => {
  await assert.rejects(fetchSource(src({ kind: 'reddit', target: 'spacex' })), /REDDIT_CLIENT_ID/);
  await assert.rejects(fetchSource(src({ kind: 'x', target: 'q' })), /X_BEARER_TOKEN/);
});

test('classifyNews and flagsFor', () => {
  assert.deepEqual(classifyNews('Gemini 4 tops LMArena leaderboard', []).sort(), ['best-model']);
  assert.ok(classifyNews('Google releases Gemini 4', []).includes('releases'));
  assert.deepEqual(classifyNews('Weather today', ['spacex']), ['spacex']);
  assert.deepEqual(flagsFor('Weather today', 'general'), []);
});

test('mergeNews de-duplicates near-identical headlines and sorts newest first', () => {
  const a = { id: 'a', title: 'OpenAI launches X!', publishedAt: '2026-12-19T01:00:00Z', watchlists: ['openai'], flags: [] };
  const b = { id: 'b', title: 'OpenAI launches X', publishedAt: '2026-12-19T02:00:00Z', watchlists: ['releases'], flags: ['official'] };
  const c = { id: 'c', title: 'Other', publishedAt: '2026-12-19T03:00:00Z', watchlists: [], flags: [] };
  const out = mergeNews([[a], [b, c]]);
  assert.deepEqual(out.map(n => n.id), ['c', 'a']);
  assert.deepEqual(out[1].watchlists.sort(), ['openai', 'releases']);
  assert.deepEqual(out[1].flags, ['official']);
});

test('eventQuery keeps the distinctive words of a market', () => {
  assert.equal(eventQuery('Next Claude Opus (5.6+) released by...?'), 'Claude Opus');
  assert.equal(eventQuery('Grok 5 released by...?'), 'Grok');
  assert.equal(eventQuery('SpaceX Starship Flight Test 16?'), 'SpaceX Starship Flight Test');
  assert.equal(eventQuery('Which company has best AI model end of 2026?', 'Google'), 'Google');
  assert.equal(eventQuery('Jensen Huang out as NVIDIA CEO again by...?'), 'Jensen Huang NVIDIA CEO');
  assert.equal(eventQuery('Will OpenAI’s valuation hit __ by December 31?'), 'OpenAI valuation hit');
});

test('xQuery builds one recent-search query per account list', () => {
  assert.equal(xQuery(['OpenAI', 'sama']), '(from:OpenAI OR from:sama) -is:retweet -is:reply');
});

test('X since_id helpers: newest id and a rolling merge', async () => {
  const { newestXId, mergeX } = await import('../src/lib/news.ts');
  const now = Date.parse('2026-12-20T00:00:00Z');
  const x = (id, daysAgo) => ({ id: `x:${id}`, title: id, url: '', source: 'X', sourceId: 'x', publishedAt: new Date(now - daysAgo * 864e5).toISOString(), watchlists: [], flags: [] });
  assert.equal(newestXId([x('99', 0), x('1000', 0), x('999', 0)]), '1000');
  assert.equal(newestXId([]), undefined);
  const merged = mergeX([x('5', 0)], [x('5', 0), x('4', 1), x('3', 9)], now);
  assert.deepEqual(merged.map(n => n.id), ['x:5', 'x:4']); // de-duplicated, 9-day-old post dropped
});

test('parseTelegram reads a public channel preview page (newest first) and grades a tracker post', async () => {
  const { parseTelegram } = await import('../src/lib/news.ts');
  const src = { id: 'tg-testingcatalog', name: 'Telegram · TestingCatalog', kind: 'telegram', target: 'testingcatalog', watchlists: ['releases'], leaks: 'tracker', ttlMin: 15 };
  const post = (n, text, t) =>
    `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message" data-post="testingcatalog/${n}"><div class="tgme_widget_message_text js-message_text" dir="auto">${text}</div><time datetime="${t}" class="time">x</time></div></div>`;
  const html = `<div class="tgme_channel_info"></div>${post(7066, 'Old &amp; quiet post', '2026-12-21T17:00:00+00:00')}${post(7067, 'Claude Opus 5.6 model IDs spotted in Claude Code build<br/>Launch soon?', '2026-12-21T18:40:00+00:00')}`;
  const out = parseTelegram(html, src);
  assert.equal(out.length, 2);
  assert.equal(out[0].id, 'tg:testingcatalog/7067');
  assert.equal(out[0].url, 'https://t.me/testingcatalog/7067');
  assert.equal(out[0].title, 'Claude Opus 5.6 model IDs spotted in Claude Code build Launch soon?');
  assert.ok(out[0].flags.includes('leak-strong'));
  assert.equal(out[1].title, 'Old & quiet post');
  assert.throws(() => parseTelegram('<html>nothing</html>', src), /not a Telegram preview page/);
});

test('parseOpenRouter lists only new models and marks stealth ones', async () => {
  const { parseOpenRouter } = await import('../src/lib/news.ts');
  const src = { id: 'openrouter', name: 'OpenRouter · new models', kind: 'openrouter', target: 'models', watchlists: ['releases'], leaks: 'code', ttlMin: 30 };
  const now = Date.parse('2026-12-21T19:00:00Z');
  const s = now / 1000;
  const out = parseOpenRouter(
    {
      data: [
        { id: 'anthropic/claude-opus-5.6', name: 'Anthropic: Claude Opus 5.6', created: s - 3600 },
        { id: 'openrouter/aurora-alpha', name: 'Aurora Alpha', created: s - 7200, description: 'This is a cloaked model provided to the community for feedback.' },
        { id: 'old/model', name: 'Old', created: s - 30 * 86400 },
      ],
    },
    src,
    now,
  );
  assert.deepEqual(out.map(n => n.title), [
    'OpenRouter lists Anthropic: Claude Opus 5.6 (anthropic/claude-opus-5.6)',
    'OpenRouter lists stealth model Aurora Alpha (openrouter/aurora-alpha)',
  ]);
  assert.ok(out.every(n => n.flags.includes('leak-strong')));
  assert.throws(() => parseOpenRouter({}, src, now), /unexpected OpenRouter/);
});
