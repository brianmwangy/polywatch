import assert from 'node:assert/strict';
import test from 'node:test';

import { parsePositions, totals, valuePosition } from '../src/lib/portfolio.ts';

const pos = (over = {}) => ({
  id: 'p1',
  marketId: 'm1',
  eventSlug: 'ev',
  title: 'Will X happen?',
  outcome: 'Yes',
  entryPrice: 0.4,
  shares: 25,
  openedAt: '2026-12-19T00:00:00Z',
  ...over,
});
const mkt = (yes, closed = false) => ({
  id: 'm1',
  outcomes: [
    { label: 'Yes', price: yes },
    { label: 'No', price: 1 - yes },
  ],
  closed,
});

test('valuePosition prices the side held at the current price', () => {
  const yes = valuePosition(pos(), mkt(0.6));
  assert.equal(yes.cost, 10);
  assert.ok(Math.abs(yes.value - 15) < 1e-9);
  assert.ok(Math.abs(yes.pnl - 5) < 1e-9);
  assert.ok(Math.abs(yes.pnlPct - 0.5) < 1e-9);

  const no = valuePosition(pos({ outcome: 'no', entryPrice: 0.6 }), mkt(0.6));
  assert.ok(Math.abs(no.pnl - (0.4 * 25 - 15)) < 1e-9);
});

test('an unpriced position is left out of totals and counted, never valued at zero', () => {
  const rows = [valuePosition(pos(), mkt(1, true)), valuePosition(pos({ id: 'p2', marketId: 'gone' }), undefined)];
  assert.equal(rows[0].closed, true);
  assert.equal(rows[1].value, null);
  const t = totals(rows);
  assert.equal(t.unpriced, 1);
  assert.equal(t.cost, 10);
  assert.equal(t.value, 25);
  assert.equal(t.pnl, 15);
});

test('parsePositions drops malformed entries and bad JSON', () => {
  assert.deepEqual(parsePositions(null), []);
  assert.deepEqual(parsePositions('not json'), []);
  assert.deepEqual(parsePositions('{"a":1}'), []);
  const ok = parsePositions(JSON.stringify([pos(), pos({ id: 'x', entryPrice: 2 }), pos({ id: 'y', shares: 0 }), { id: 'z' }]));
  assert.deepEqual(ok.map(p => p.id), ['p1']);
});
