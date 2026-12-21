import test from 'node:test';
import assert from 'node:assert/strict';
import { publishedXState, sinceFor, stepXFeed, X_FEED_STALE_H } from '../src/lib/xFeed.ts';
import { xSources } from '../src/lib/sources.ts';

const NOW = Date.parse('2026-12-21T19:00:00Z');
const post = (id, h = 1) => ({ id: `x:${id}`, title: `post ${id}`, url: 'https://x.com', source: 'X', sourceId: 'x-leaks', publishedAt: new Date(NOW - h * 3600e3).toISOString(), watchlists: [], flags: [] });

test('stepXFeed keeps since_id, counts only new posts and skips quiet rounds', () => {
  const first = stepXFeed(null, [{ id: 'x-leaks', items: [post('100'), post('99')] }], NOW);
  assert.equal(first.fresh, 2);
  assert.ok(first.changed);
  assert.equal(sinceFor(first.feed, 'x-leaks'), '100');
  const quiet = stepXFeed(first.feed, [{ id: 'x-leaks', items: [] }], NOW + 3600e3);
  assert.equal(quiet.changed, false);
  assert.equal(quiet.feed.updated, first.feed.updated);
  const more = stepXFeed(quiet.feed, [{ id: 'x-leaks', items: [post('101', 0)] }], NOW + 7200e3);
  assert.deepEqual([more.fresh, more.feed.sources['x-leaks'].items.length, sinceFor(more.feed, 'x-leaks')], [1, 3, '101']);
  const failed = stepXFeed(more.feed, [{ id: 'x-leaks', error: 'X HTTP 429' }], NOW + 3 * 3600e3);
  assert.ok(failed.changed);
  assert.equal(failed.feed.sources['x-leaks'].items.length, 3); // posts kept while failing
});

test('publishedXState says when the feed is stale, and marks a query the workflow skips as off', () => {
  const { feed } = stepXFeed(null, [{ id: 'x-leaks', items: [post('1')] }], NOW);
  assert.equal(publishedXState(feed, 'x-leaks', NOW + 3600e3).error, undefined);
  assert.match(publishedXState(feed, 'x-leaks', NOW + (X_FEED_STALE_H + 1) * 3600e3).error, /no new X posts/);
  assert.equal(publishedXState(feed, 'x-openai', NOW).off, true); // not read by the workflow: off, not a failure
});

test('xSources: leak trackers first; X_WATCHLISTS keeps a subset', () => {
  assert.equal(xSources(60)[0].id, 'x-leaks');
  assert.match(xSources(60)[0].target, /from:testingcatalog/);
  assert.deepEqual(xSources(60, 'leaks,openai').map(s => s.id), ['x-leaks', 'x-openai']);
});
