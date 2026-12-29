import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inconsistencies } from '../src/lib/consistency.ts';

const m = (id, label, endDate) => ({ id, label, endDate });
const est = p => ({ probability: p });

test('exclusive outcomes may not add up to more than 100% (+15)', () => {
  const e = { title: 'Best AI model end of 2026?', exclusive: true, markets: [m('1', 'OpenAI'), m('2', 'Google'), m('3', 'xAI')] };
  assert.equal(inconsistencies([e], new Map([['1', est(0.8)], ['2', est(0.3)], ['3', est(0.02)]])).size, 0); // 112%
  const bad = inconsistencies([e], new Map([['1', est(0.9)], ['2', est(0.3)]])); // 120%
  assert.equal(bad.size, 2);
  assert.match(bad.get('1'), /add up to 120%/);
});

test('"by date" ladders may not fall as the date gets later', () => {
  const e = { title: 'Next Grok model released by...?', exclusive: false, markets: [m('2', 'January 15', '2027-01-15T00:00:00Z'), m('1', 'December 31', '2026-12-31T00:00:00Z')] };
  assert.equal(inconsistencies([e], new Map([['1', est(0.57)], ['2', est(0.88)]])).size, 0);
  assert.equal(inconsistencies([e], new Map([['1', est(0.57)], ['2', est(0.56)]])).size, 0); // within 2 pts
  const bad = inconsistencies([e], new Map([['1', est(0.7)], ['2', est(0.5)]]));
  assert.deepEqual([...bad.keys()].sort(), ['1', '2']);
  // Not a "by" event and not exclusive: no check.
  assert.equal(inconsistencies([{ ...e, title: 'What will Jensen say?' }], new Map([['1', est(0.7)], ['2', est(0.5)]])).size, 0);
});
