// 0.23.1: navigation tabs (by section) and the homepage status line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import { NAV_GROUPS, groupFor, pageFor } from '../src/lib/nav.ts';
import { deskStatus } from '../src/lib/desk.ts';

test('every page in src/app has exactly one place in the menu, and every menu link has a page', () => {
  const pages = readdirSync('src/app', { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== 'api' && existsSync(`src/app/${d.name}/page.tsx`))
    .map(d => `/${d.name}`)
    .concat('/');
  const links = NAV_GROUPS.flatMap(g => g.pages.map(p => p.href));
  assert.equal(new Set(links).size, links.length, 'a link appears twice');
  assert.deepEqual([...links].sort(), [...pages].sort());
});

test('pageFor / groupFor: "/" only matches itself, sub-paths and queries find their page', () => {
  assert.equal(pageFor('/').label, 'MARKETS');
  assert.equal(pageFor('/?open=123').label, 'MARKETS');
  assert.equal(groupFor('/breaking').id, 'markets');
  assert.equal(groupFor('/track').id, 'results');
  assert.equal(groupFor('/insights/anything').id, 'research');
  assert.equal(pageFor('/trackers'), null);
  assert.equal(groupFor('/nowhere'), null);
});

const NOW = Date.parse('2026-12-29T15:00:00Z');
const fmt = iso => iso.slice(11, 16);
const run = (finishedAt, extra = {}) => ({ id: 'r', finishedAt, complete: true, problems: [], ...extra });
const ins = (r, extra = {}) => ({ run: r, running: false, schedule: { times: [], timeZone: 'x', enabled: true, next: '2026-12-29T17:00:00Z' }, ...extra });

test('desk status: green only when the run is fresh, complete and every feed is whole', () => {
  const ok = deskStatus({ insights: ins(run('2026-12-29T13:30:00Z')), insightsError: null, marketsOk: true, marketsError: null, now: NOW, fmt });
  assert.equal(ok.tone, 'ok');
  assert.match(ok.read, /13:30 \(2h ago\) · next run 17:00/);
  const stale = deskStatus({ insights: ins(run('2026-12-28T20:00:00Z')), insightsError: null, marketsOk: true, marketsError: null, now: NOW, fmt });
  assert.equal(stale.tone, 'bad');
  assert.match(stale.read, /STALE/);
  const partial = deskStatus({ insights: ins(run('2026-12-29T13:30:00Z', { complete: false, problems: ['a'] })), insightsError: null, marketsOk: true, marketsError: null, now: NOW, fmt });
  assert.equal(partial.tone, 'warn');
  assert.match(partial.read, /INCOMPLETE \(1 problem\)/);
  const feeds = deskStatus({ insights: ins(run('2026-12-29T13:30:00Z'), { triggers: { checked: false, count: 0 } }), insightsError: null, marketsOk: false, marketsError: null, now: NOW, fmt });
  assert.equal(feeds.tone, 'warn');
  assert.deepEqual(feeds.problems, ['markets feed partial: some markets may be missing', 'news since the last run could not be checked']);
  assert.equal(deskStatus({ insights: ins(null), insightsError: null, marketsOk: true, marketsError: null, now: NOW, fmt }).tone, 'bad');
  const down = deskStatus({ insights: null, insightsError: 'HTTP 500', marketsOk: null, marketsError: 'timeout', now: NOW, fmt });
  assert.equal(down.tone, 'bad');
  assert.equal(down.read, 'Analyst reads unavailable');
});
