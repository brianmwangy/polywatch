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

test('sold and settled positions are realized; open ones are marked to market', async () => {
  const { closePosition, reopenPosition, sharesFor } = await import('../src/lib/portfolio.ts');
  // $10 at 40c = 25 shares.
  assert.equal(sharesFor(10, 0.4), 25);
  assert.equal(sharesFor(10, 0), 0);
  assert.equal(sharesFor(-1, 0.5), 0);

  const sold = closePosition(pos(), 0.7, '2026-12-20T00:00:00Z');
  assert.equal(closePosition(pos(), 1.5, 'x').exitPrice, undefined);
  const rows = [
    valuePosition(sold, mkt(0.2)), // sold at 70c: +7.5 realized, live price ignored
    valuePosition(pos({ id: 'w' }), mkt(0.995, true)), // settled Yes: +15
    valuePosition(pos({ id: 'l', outcome: 'No', entryPrice: 0.6 }), mkt(0.995, true)), // settled No: -15
    valuePosition(pos({ id: 'o' }), mkt(0.5)), // open: +2.5 unrealized
  ];
  assert.deepEqual(rows.map(r => r.status), ['sold', 'won', 'lost', 'open']);
  assert.equal(rows[1].price, 1);
  assert.equal(rows[2].price, 0);
  const t = totals(rows);
  assert.ok(Math.abs(t.realized - 7.5) < 1e-9);
  assert.ok(Math.abs(t.unrealized - 2.5) < 1e-9);
  assert.equal(t.openCost, 10);
  assert.equal(t.wins, 2);
  assert.equal(t.losses, 1);
  assert.ok(Math.abs(t.pnl - 10) < 1e-9);

  const back = reopenPosition(sold);
  assert.equal(back.exitPrice, undefined);
  assert.equal(valuePosition(back, mkt(0.2)).status, 'open');
  // A stored sale survives a round trip; a bad exit price is dropped.
  assert.deepEqual(parsePositions(JSON.stringify([sold, { ...sold, id: 'bad', exitPrice: 3 }])).map(p => p.id), ['p1']);
});
