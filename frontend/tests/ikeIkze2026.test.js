import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateIkeIkze, solveInvoiceForTakeHome, estimateJdgMonth } from '../src/utils/jdgEstimate.js';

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

test('solveInvoiceForTakeHome finds net invoice >= target monthly take-home', () => {
  const res = solveInvoiceForTakeHome({ targetNet: 10000, costs: 1000, scheme: 'ryczalt', rate: 0.12, zusMode: 'standard' });
  assert.ok(res.invoice > 10000);
  assert.ok(res.net >= 10000);
  // Costs are spent under every form: on ryczałt they leave the tax unchanged and come off the take-home.
  const noCosts = estimateJdgMonth({ revenue: 15000, costs: 0, scheme: 'ryczalt', rate: 0.12 });
  const withCosts = estimateJdgMonth({ revenue: 15000, costs: 1000, scheme: 'ryczalt', rate: 0.12 });
  assert.equal(withCosts.pit, noCosts.pit);
  assert.equal(withCosts.net, noCosts.net - 1000);
  assert.ok(res.invoice > solveInvoiceForTakeHome({ targetNet: 10000, costs: 0, scheme: 'ryczalt', rate: 0.12 }).invoice + 1000);
  // Just above a ryczałt health tier: the cheapest invoice sits below the tier, not above it.
  const tier = solveInvoiceForTakeHome({ targetNet: 21000, costs: 0, scheme: 'ryczalt', rate: 0.12, zusMode: 'standard' });
  assert.ok(tier.net >= 21000);
  assert.ok(tier.invoice < 27000);
});
