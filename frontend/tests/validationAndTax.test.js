import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateNIP, validateIBAN } from '../src/utils/validation.js';
import {
  getZusScheme,
  calculateZusSocial,
  calculateHealthInsurance,
  getStatutoryParams,
  computeMonthlyZusBreakdown,
  getPitRevenueDateYmd,
  getEffectiveExpenseTaxAmounts
} from '../src/utils/taxCalculator.js';

describe('Polish tax & identifier validation', () => {
  it('validateNIP validates checksums and rejects malformed NIPs', () => {
    assert.equal(validateNIP('5260250995'), true);
    assert.equal(validateNIP('526-025-09-95'), true);
    assert.equal(validateNIP('5260250996'), false);
    assert.equal(validateNIP('12345'), false);
    assert.equal(validateNIP('0000000000'), false);
  });

  it('validateIBAN validates Polish IBAN mod-97', () => {
    assert.equal(validateIBAN('PL61 1090 1014 0000 0712 1981 2874'), true);
    assert.equal(validateIBAN('PL61 1090 1014 0000 0712 1981 2875'), false);
  });

  it('ZUS scheme and health insurance calculations return finite non-negative numbers', () => {
    const scheme = getZusScheme('2025-01-15', '2026-03-01');
    assert.equal(scheme, 'preferential');
    const social = calculateZusSocial(scheme, false);
    assert.ok(social.total >= 0);

    const healthRyczalt = calculateHealthInsurance('ryczalt', 5000, 45000);
    const healthLiniowy = calculateHealthInsurance('liniowy', 10000, 100000);
    assert.ok(healthRyczalt > 0);
    assert.ok(healthLiniowy > 0);
  });

  it('P1-13: 2025 vs 2026 statutory parameters are year-parameterized', () => {
    const p2025 = getStatutoryParams(2025);
    const p2026 = getStatutoryParams(2026);
    assert.equal(p2025.minWage, 4666);
    assert.equal(p2026.minWage, 4806);
    assert.equal(p2025.flatTaxHealthCap, 12900);
    assert.equal(p2026.flatTaxHealthCap, 14100);
    assert.equal(p2025.carLimits.highCo2, 150000);
    assert.equal(p2026.carLimits.highCo2, 100000);
    assert.equal(p2026.kasowyPitLimit, 2000000);
    assert.equal(p2025.minHealthScaleFlat < p2026.minHealthScaleFlat, true);
  });

  it('2027 statutory parameters follow the published notices and are not a fallback', () => {
    const p = getStatutoryParams(2027);
    assert.equal(p.isFallbackYear, false);
    assert.equal(p.minWage, 4950);
    assert.equal(p.avgWage, 10033);
    assert.equal(p.zusStandardBase, Math.round(p.avgWage * 0.6 * 100) / 100);
    assert.equal(p.zusPreferentialBase, Math.round(p.minWage * 0.3 * 100) / 100);
    assert.equal(p.minHealthScaleFlat, Math.round(p.minWage * 0.09 * 100) / 100);
    assert.equal(p.ikeLimit, p.avgWage * 3);
    assert.equal(p.ikzeStandardLimit, Math.round(p.avgWage * 1.2 * 100) / 100);
    assert.equal(p.ikzeJdgLimit, Math.round(p.avgWage * 1.8 * 100) / 100);
    assert.equal(getStatutoryParams(2028).isFallbackYear, true);
    assert.equal(getStatutoryParams(2028).minWage, 4950);
  });

  it('P1-11 & P2-11: computeMonthlyZusBreakdown uses M-1 income and handles suspension', () => {
    const settings = { nip: '5260250995', openingDate: '2023-01-01', taxScheme: 'flat', sicknessOptIn: false };
    const active = computeMonthlyZusBreakdown({
      settings,
      year: 2026,
      month: 3,
      prevMonthIncomeForHealth: 20000,
      cumulativeYtdRevenue: 60000,
      cumulativeYtdSocialPaid: 3000
    });
    assert.equal(active.health, 980); // 4.9% of 20000 M-1 income

    const suspended = computeMonthlyZusBreakdown({
      settings: { ...settings, suspensionPeriods: [{ start: '2026-03-01', end: '2026-03-31' }] },
      year: 2026,
      month: 3,
      prevMonthIncomeForHealth: 20000,
      cumulativeYtdRevenue: 60000,
      cumulativeYtdSocialPaid: 3000
    });
    assert.equal(suspended.social.total, 0);
    assert.equal(suspended.health, 0);

    // January belongs to the previous health contribution year (Feb Y-1 – Jan Y)
    const janFlat = computeMonthlyZusBreakdown({ settings, year: 2026, month: 1, prevMonthIncomeForHealth: 0 });
    assert.equal(janFlat.health, 314.96);
    const janRyczalt = computeMonthlyZusBreakdown({ settings: { ...settings, taxScheme: 'ryczalt' }, year: 2026, month: 1, cumulativeYtdRevenue: 10000 });
    assert.equal(janRyczalt.health, 498.35); // ryczałt tiers follow the calendar year
    const febFlat = computeMonthlyZusBreakdown({ settings, year: 2026, month: 2, prevMonthIncomeForHealth: 0 });
    assert.equal(febFlat.health, 432.54);
  });

  it('P1-14 & P2-13: PIT revenue date uses earliest date (standard) and payment month / 2-yr fallback (Kasowy PIT)', () => {
    const inv = { issueDate: '2026-03-05', saleDate: '2026-02-28', paymentDate: '2026-03-10', isPaid: true };
    assert.equal(getPitRevenueDateYmd(inv, { kasowyPit: false }), '2026-02-28');
    assert.equal(getPitRevenueDateYmd(inv, { kasowyPit: true }), '2026-03-10');

    const unpaid = { issueDate: '2026-03-05', saleDate: '2026-03-05', isPaid: false };
    assert.equal(getPitRevenueDateYmd(unpaid, { kasowyPit: true }, '2026-03-31'), null);
    assert.equal(getPitRevenueDateYmd(unpaid, { kasowyPit: true }, '2028-04-01'), '2028-03-05');
  });

  it('P2-08 & P2-09: VAT-exempt gross KUP and 3-path passenger car KUP (purchase, lease, operating)', () => {
    // VAT-exempt taxpayer deducts gross (net + VAT) as KUP and 0 VAT
    const officeExp = { netAmount: 1000, vatAmount: 230, grossAmount: 1230, category: 'office' };
    const exemptRes = getEffectiveExpenseTaxAmounts(officeExp, { vatStatus: 'exempt', taxScheme: 'flat' });
    assert.equal(exemptRes.vatPln, 0);
    assert.equal(exemptRes.netPln, 1230);

    // 3-path passenger car KUP (2025 ICE limit = 150,000 PLN, car value = 300,000 PLN -> 50% proportion)
    const activeVatSettings = { vatStatus: 'active', taxScheme: 'flat', hasCompanyCar: true };
    const baseCar = {
      issueDate: '2025-06-15',
      category: 'car',
      netAmount: 10000,
      vatAmount: 2300,
      grossAmount: 12300,
      carUsageMode: 'mixed',
      carValuePln: 300000,
      carCo2Tier: 'ice_100k'
    };

    // 1. Purchase/depreciation: proportion ONLY (50%), NO 75% operating limit
    const purchase = getEffectiveExpenseTaxAmounts({ ...baseCar, carExpenseType: 'purchase' }, activeVatSettings);
    assert.equal(purchase.carPath, 'purchase');
    assert.equal(purchase.vatPln, 1150);
    assert.equal(purchase.netPln, 5575);

    // 2. Lease mixed: proportion (50%) on the instalment only; the 75% limit covers running costs (Art. 23 pkt 47a)
    const lease = getEffectiveExpenseTaxAmounts({ ...baseCar, carExpenseType: 'lease' }, activeVatSettings);
    assert.equal(lease.carPath, 'lease');
    assert.equal(lease.vatPln, 1150);
    assert.equal(lease.netPln, 5575);

    // 3. Operating (fuel/service): 75% mixed-use limit
    const operating = getEffectiveExpenseTaxAmounts({ ...baseCar, carExpenseType: 'operating' }, activeVatSettings);
    assert.equal(operating.carPath, 'operating');
    assert.equal(operating.vatPln, 1150);
    assert.equal(operating.netPln, 8362.5);
  });
});

describe('pageViewPayload', () => {
  it('reports path and source only: utm_source, else referring host, else direct', async () => {
    const { pageViewPayload } = await import('../src/utils/pageView.js');
    const loc = (search = '') => ({ pathname: '/kalkulatory/zus-2026/', search, hostname: 'app.example' });
    assert.deepEqual(pageViewPayload(loc(), ''), { path: '/kalkulatory/zus-2026/', ref: 'direct' });
    assert.deepEqual(pageViewPayload(loc(), 'https://www.google.com/search?q=secret'), { path: '/kalkulatory/zus-2026/', ref: 'www.google.com' });
    assert.deepEqual(pageViewPayload(loc(), 'https://app.example/poradniki/'), { path: '/kalkulatory/zus-2026/', ref: 'internal' });
    assert.deepEqual(pageViewPayload(loc('?utm_source=reddit'), 'https://www.google.com/'), { path: '/kalkulatory/zus-2026/', ref: 'reddit' });
  });
});
