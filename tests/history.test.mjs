import assert from 'node:assert/strict';
import test from 'node:test';

import { historyUrl, newsMoves, parseHistory, priceAt, yRange } from '../src/lib/history.ts';

const H = 3_600_000;

test('parseHistory reads v2 data points', () => {
  const pts = parseHistory({ data: [{ timestamp: 200, price: 0.6, resolution_seconds: 3600 }, { timestamp: 100, price: 0.5 }, { timestamp: 50, price: -1 }] });
  assert.deepEqual(pts, [{ t: 100_000, p: 0.5 }, { t: 200_000, p: 0.6 }]);
});

test('parseHistory still reads the retired CLOB shape, converts seconds to ms, sorts and drops junk', () => {
  const pts = parseHistory({ history: [{ t: 200, p: 0.6 }, { t: 100, p: 0.5 }, { t: 'x', p: 0.1 }, { t: 300, p: 1.5 }] });
  assert.deepEqual(pts, [{ t: 100_000, p: 0.5 }, { t: 200_000, p: 0.6 }]);
  assert.deepEqual(parseHistory(null), []);
  assert.deepEqual(parseHistory({ history: 'no' }), []);
});

test('priceAt takes the last point at or before t', () => {
  const pts = [{ t: 10, p: 0.1 }, { t: 20, p: 0.2 }, { t: 30, p: 0.3 }];
  assert.equal(priceAt(pts, 5), null);
  assert.equal(priceAt(pts, 10), 0.1);
  assert.equal(priceAt(pts, 25), 0.2);
  assert.equal(priceAt(pts, 99), 0.3);
});

test('newsMoves measures the move in the hours after each headline', () => {
  const pts = Array.from({ length: 25 }, (_, i) => ({ t: i * H, p: i < 10 ? 0.4 : 0.6 }));
  const moves = newsMoves(pts, [
    { t: 8 * H, item: 'launch' }, // 0.4 -> 0.6 within 6h
    { t: 2 * H, item: 'quiet' }, // flat
    { t: 22 * H, item: 'late' }, // window runs past the data: partial
    { t: 99 * H, item: 'outside' },
  ]);
  assert.deepEqual(moves.map(m => m.item), ['quiet', 'launch', 'late']);
  assert.ok(Math.abs(moves[1].move - 0.2) < 1e-9);
  assert.equal(moves[0].move, 0);
  assert.equal(moves[2].partial, true);
  assert.equal(moves[1].partial, false);
  assert.deepEqual(newsMoves([pts[0]], [{ t: 0, item: 'x' }]), []);
});

test('yRange pads and clamps; historyUrl picks the fidelity', () => {
  const [lo, hi] = yRange([{ t: 1, p: 0.5 }, { t: 2, p: 0.5 }]);
  assert.ok(lo < 0.5 && hi > 0.5);
  assert.deepEqual(yRange([{ t: 1, p: 0 }, { t: 2, p: 1 }]), [0, 1]);
  assert.equal(historyUrl('123', '1w'), 'https://data-api.polymarket.com/v2/prices-history?token_id=123&interval=1w&bucket_seconds=3600');
});
