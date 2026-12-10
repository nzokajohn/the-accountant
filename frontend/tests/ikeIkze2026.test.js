import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateIkeIkze } from '../src/utils/jdgEstimate.js';

test('IKZE saving uses the 2026 JDG limit and the tax rate', () => {
  const r = estimateIkeIkze({ rate: 0.32, jdg: true, ikze: 50000, ike: 0, years: 1, ret: 0 });
  assert.equal(r.ikzeLimit, 16956);
  assert.equal(r.refund, 5425.92); // 16 956 × 32%
  assert.equal(r.ikzeEnd, 15260.4); // 10% tax on withdrawal
});

test('IKE is tax-free, a normal account pays 19% on gains only', () => {
  const r = estimateIkeIkze({ rate: 0.12, jdg: false, ikze: 0, ike: 10000, years: 2, ret: 10 });
  // 10 000 × 1.1² + 10 000 × 1.1 = 23 100; gains 3 100 → 589 tax
  assert.equal(r.ikeEnd, 23100);
  assert.equal(r.plainEnd, 22511);
  assert.equal(r.ikzeLimit, 11304);
});
