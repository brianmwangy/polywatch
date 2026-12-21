import test from 'node:test';
import assert from 'node:assert/strict';
import { alertsFor, buildTargets, leakWatchIds } from '../src/lib/alerts.ts';

const NOW = Date.parse('2026-12-20T09:00:00Z');
const mkt = (id, label, yes = 0.6) => ({
  id, question: label, slug: '', label, outcomes: [], yes, endDate: null, volume: 0, volume24hr: 0, liquidity: 0,
  change24h: null, change7d: null, bestBid: null, bestAsk: null, closed: false,
});
const opus = mkt('1', 'December 22');
const ev1 = { id: 'e1', slug: 'e1', title: 'Next Claude Opus (5.6+) released by...?', description: '', resolutionSource: '', watchlist: 'releases', markets: [opus], closesAt: '' };
let n = 0;
const item = (title, hoursAgo, flags = []) => ({
  id: String(n++), title, url: 'https://x', source: 's', sourceId: 's', publishedAt: new Date(NOW - hoursAgo * 3600e3).toISOString(), watchlists: [], flags,
});

test('alerts: strong, direct and fresh only; severity by strength and age', () => {
  const targets = [{ event: ev1, market: opus, reasons: ['focus'] }];
  const a = alertsFor(
    targets,
    [
      item('Anthropic launches Claude Opus 5.6', 2), // strong, fresh → HIGH
      item('Claude Opus 5.6 delayed to January', 10), // strong, 10h → WATCH
      item('Claude Opus 5.6 spotted in console code', 3), // weak, no official/leak flag → none
      item('Claude Opus 5.6 spotted in console code, insiders say', 3, ['leak']), // weak but leak source → WATCH
      item('Anthropic launches Claude Opus 5.6 (old)', 30), // too old
      item('Claude Opus review roundup', 1), // context → none
    ],
    NOW,
  );
  assert.deepEqual(a.map(x => [x.item.title.slice(0, 30), x.severity, x.hint.direction]), [
    ['Anthropic launches Claude Opus', 'high', 'yes'],
    ['Claude Opus 5.6 spotted in con', 'watch', 'yes'],
    ['Claude Opus 5.6 delayed to Jan', 'watch', 'no'],
  ]);
  assert.deepEqual(a[0].reasons, ['focus']);
});

test('buildTargets merges reasons and skips markets not in the window', () => {
  const t = buildTargets([ev1], { focus: ['1', '99'], positions: ['1'], picks: ['1'] });
  assert.equal(t.length, 1);
  assert.deepEqual(t[0].reasons, ['focus', 'position', 'pick']);
});

test('leak watch: any open release market alerts on a hard leak only, once per headline', () => {
  const jan = mkt('2', 'January 31');
  const ev = { ...ev1, markets: [opus, jan] };
  const targets = buildTargets([ev], { focus: [], positions: [], picks: [], leaks: leakWatchIds([ev]) });
  assert.deepEqual(targets.map(t => t.reasons), [['leak'], ['leak']]);
  const a = alertsFor(
    targets,
    [
      item('Claude Opus 5.6 model IDs spotted in Claude Code build', 1, ['leak', 'leak-strong']),
      item('Claude Opus 5.6 coming soon, insiders say', 1, ['leak']), // weak: no alert on a leak-only market
    ],
    NOW,
  );
  assert.equal(a.length, 1);
  assert.deepEqual([a[0].severity, a[0].hint.direction, a[0].reasons], ['high', 'yes', ['leak']]);
});
