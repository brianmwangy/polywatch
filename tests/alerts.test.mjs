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

test('leak watch covers every market (here SpaceX): a NOTAM is a hard leak and alerts unstarred', () => {
  const ship = mkt('9', 'Starship Flight 12 launches by December 31?');
  const ev = { id: 'e9', slug: 'e9', title: 'Starship Flight 12 launches by December 31?', description: '', resolutionSource: '', watchlist: 'spacex', markets: [{ ...ship, label: 'Starship Flight 12 launches by December 31?' }], closesAt: '' };
  const targets = buildTargets([ev], { focus: [], positions: [], picks: [], leaks: leakWatchIds([ev]) });
  const a = alertsFor(targets, [item('Starship Flight 12 NOTAM issued for December 28', 2, ['leak', 'leak-strong'])], NOW);
  assert.equal(a.length, 1);
  assert.deepEqual([a[0].hint.direction, a[0].hint.strong, a[0].reasons], ['yes', true, ['leak']]);
});

import { moveAlertsFor, sortAlerts, MOVE_1H } from '../src/lib/alerts.ts';

test('move alerts: an hour jump is HIGH, a day move is WATCH, small moves stay quiet', () => {
  const NOWM = Date.parse('2026-12-27T15:50:00Z');
  const item = (id, yes, change1h, change24h, o = {}) => ({
    rank: 1, eventId: `e${id}`, eventSlug: `ev-${id}`, eventTitle: 'Which artists will release a new song in 2026?', image: null, category: 'culture', watchlist: null, tags: [],
    market: { id, question: 'Q', slug: 's', label: `Artist ${id}`, outcomes: [], yes, endDate: null, volume: 0, volume24hr: 30000, liquidity: 0, change24h, change7d: null, bestBid: null, bestAsk: null, closed: false },
    change1h, change24h, change7d: null, priceBefore: yes - change24h, momentum: 'accelerating', movedInEvent: 1, query: '', ...o,
  });
  const items = [item('1', 0.425, 0.115, 0.335), item('2', 0.5, 0.01, 0.25), item('3', 0.5, 0.02, 0.05), item('4', 0.5, 0.06, 0.08)];
  const out = moveAlertsFor(items, { focus: ['4'], positions: [] }, NOWM, new Set(['e2']));
  assert.deepEqual(out.map(a => [a.marketId, a.severity]), [['1', 'high'], ['4', 'high'], ['2', 'watch']]);
  const fo = out[0];
  assert.equal(fo.kind, 'move');
  assert.equal(fo.item, null);
  assert.equal(fo.hint.direction, 'yes');
  assert.match(fo.hint.reason, /\+12 pts in the last hour/);
  assert.equal(fo.href, 'https://polymarket.com/event/ev-1');
  assert.equal(out.find(a => a.marketId === '2').href, '/?open=e2');
  assert.deepEqual(out.find(a => a.marketId === '4').reasons, ['focus', 'move']);
  // Same move, same id on the next poll; a new leg into the next 10¢ band alerts again.
  assert.equal(moveAlertsFor([items[0]], { focus: [], positions: [] }, NOWM + 180_000)[0].id, fo.id);
  assert.notEqual(moveAlertsFor([item('1', 0.61, 0.2, 0.52)], { focus: [], positions: [] }, NOWM)[0].id, fo.id);
  assert.ok(MOVE_1H === 0.1);
  assert.equal(sortAlerts([out[2], out[0]])[0].marketId, '1');
});
