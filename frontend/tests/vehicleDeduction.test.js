import test from 'node:test';
import assert from 'node:assert/strict';
import { getEffectiveExpenseTaxAmounts as eff } from '../src/utils/taxCalculator.js';

// Art. 23 ust. 1 pkt 46/46a PIT: running car costs = net + non-deductible 50% VAT, then 20% / 75% / 100%
test('per-expense vehicle choice overrides the Settings default', () => {
  const settings = { hasCompanyCar: true, carUsageDefault: 'private_20' };
  const exp = { category: 'car_fuel', netAmount: 100, vatAmount: 23, grossAmount: 123, issueDate: '2026-11-17', currency: 'PLN' };
  assert.equal(eff(exp, settings).netPln, 22.3);                                        // Settings: private car 20%
  assert.equal(eff({ ...exp, vehicleDeduction: 'company_mixed' }, settings).netPln, 83.63); // company car mixed 75%
  assert.equal(eff({ ...exp, vehicleDeduction: 'company_full' }, settings).netPln, 100);    // VAT-26 100%
});
