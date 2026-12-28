import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateSalaryYear, solveGrossForNet, splitVat } from '../src/utils/salaryEstimate.js';

test('minimum wage 2026 on an employment contract gives the published net', () => {
  const { first } = estimateSalaryYear({ gross: 4806, year: 2026 });
  assert.deepEqual([first.pension, first.disability, first.sickness], [469.07, 72.09, 117.75]);
  assert.equal(first.health, 373.24);
  assert.equal(first.pit, 168);
  assert.equal(first.net, 3605.85);
});

test('high pay: contribution cap and the 32% rate start in the right months', () => {
  const { months } = estimateSalaryYear({ gross: 30000, year: 2026 });
  assert.equal(months[0].pension, 2928);
  assert.equal(months[9].pension, r(12600 * 0.0976)); // 282,600 cap reached in October
  assert.equal(months[10].pension, 0);
  assert.ok(months[4].pit > months[3].pit * 1.5); // 120,000 of income crossed in May
  assert.ok(months[11].net !== months[0].net);
});
const r = (n) => Math.round(n * 100) / 100;

test('under 26, student on zlecenie and dzieło follow their own rules', () => {
  assert.equal(estimateSalaryYear({ gross: 6000, under26: true }).first.pit, 0);
  assert.ok(estimateSalaryYear({ gross: 9000, under26: true }).months[11].pit > 0); // above 85,528 in the year
  assert.equal(estimateSalaryYear({ gross: 3000, contract: 'zlecenie', student: true }).first.net, 3000);
  const d = estimateSalaryYear({ gross: 5000, contract: 'dzielo' }).first;
  assert.deepEqual([d.social, d.health, d.pit, d.net], [0, 0, 480, 4520]); // 12% of 4,000
  assert.equal(estimateSalaryYear({ gross: 5000, contract: 'dzielo', kup50: true }).first.pit, 300);
});

test('net to gross round-trips, and VAT splits both ways', () => {
  const gross = solveGrossForNet({ targetNet: 3605.85, year: 2026 });
  assert.equal(gross, 4806);
  assert.deepEqual(splitVat({ amount: 100, rate: 0.23 }), { net: 100, vat: 23, gross: 123 });
  assert.deepEqual(splitVat({ amount: 123, rate: 0.23, from: 'gross' }), { net: 100, vat: 23, gross: 123 });
});
