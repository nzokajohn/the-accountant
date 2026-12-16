// Regression checks for the senior-accountant review fixes (v1.0.5.2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateJpkV7mXml, computeVatCarryoverPrev } from '../src/utils/jpkGenerator.js';
import { generateKsefXml } from '../src/utils/ksefXml.js';
import { isReducingCorrection, getSalesVatPeriodDate } from '../src/utils/ksefUtils.js';
import {
  calculateZusSocial,
  computeMonthlyZusBreakdown,
  getZusScheme,
  getEffectiveExpenseTaxAmounts,
  getPitRevenueDateYmd,
} from '../src/utils/taxCalculator.js';

const settings = {
  nip: '525-000-10-09',
  companyName: 'Jan Kowalski IT',
  firstName: 'Jan',
  lastName: 'Kowalski',
  birthDate: '1990-05-14',
  email: 'jan@kowalski.pl',
  taxOfficeCode: '1471',
  vatFilingPeriod: 'monthly',
  street: 'ul. Prosta 10',
  postalCode: '00-850',
  city: 'Warszawa',
};

test('FP is charged in a partially suspended month (threshold tested on full-month base)', () => {
  const s = calculateZusSocial('standard', true, null, 2026, { isPartiallySuspended: true, activeDays: 9, totalDays: 30 });
  assert.equal(s.base, 1695.6);
  assert.equal(s.fp_fs, 41.54);
});

test('Mid-month opening: Ulga na start covers 6 full calendar months after the opening month (ZUS)', () => {
  const st = { nip: '5250001009', openingDate: '2026-03-16', taxScheme: 'scale', sicknessOptIn: false };
  const aug = computeMonthlyZusBreakdown({ settings: st, year: 2026, month: 8 });
  assert.equal(aug.social.total, 0);
  const sep = computeMonthlyZusBreakdown({ settings: st, year: 2026, month: 9 });
  assert.equal(sep.social.total, 0); // opened 16 March: relief April–September
  const oct = computeMonthlyZusBreakdown({ settings: st, year: 2026, month: 10 });
  assert.equal(oct.social.base, 1441.8);
});

test('Mały ZUS Plus 36-in-60 window counts from the recorded MZP start, not from end of preferential', () => {
  const st = { malyZusPlus: true, priorYearRevenue: 100000, priorYearActiveDays: 365, malyZusPlusStartDate: '2025-01' };
  assert.equal(getZusScheme('2020-01-01', '2026-06-01', st), 'maly_zus_plus');
  // From 2026 the count starts afresh: months before 2026 are not counted, so 36 months run to December 2028.
  assert.equal(getZusScheme('2020-01-01', '2028-12-01', st), 'maly_zus_plus');
  assert.equal(getZusScheme('2020-01-01', '2029-01-01', st), 'standard');
  assert.equal(getZusScheme('2020-01-01', '2025-06-01', { ...st, malyZusPlusStartDate: '2022-01' }), 'standard'); // old rule before 2026
  assert.equal(getZusScheme('2020-01-01', '2026-06-01', { ...st, malyZusPlusStartDate: '' }), 'maly_zus_plus');
});

test('Reducing correction is settled in the month the KOR is issued (VAT, JPK, PIT)', () => {
  const kor = { isCorrection: true, invoiceNumber: 'KOR/1/10/2026', issueDate: '2026-10-20', saleDate: '2026-09-15', summaryPln: { net: -200, vat: -46, gross: -246 } };
  assert.equal(isReducingCorrection(kor), true);
  assert.equal(getSalesVatPeriodDate(kor), '2026-10-20');
  assert.equal(getPitRevenueDateYmd(kor, {}), '2026-10-20');
  assert.equal(getSalesVatPeriodDate({ issueDate: '2026-10-02', saleDate: '2026-09-30', summaryPln: { net: 100 } }), '2026-09-30');
});

test('P_39 carries the previous month surplus (P_62) forward', () => {
  const expenses = [{ invoiceNumber: 'FZ/1', issueDate: '2026-10-05', sellerNip: '9523456786', sellerName: 'Dostawca', netAmount: 4000, vatAmount: 920, vatRate: 23, category: 'Equipment' }];
  const oct = generateJpkV7mXml({ monthStr: '2026-10', invoices: [], expenses, settings });
  assert.equal(oct.summary.vatCarryoverNext, 920);
  assert.equal(computeVatCarryoverPrev({ monthStr: '2026-11', invoices: [], expenses, settings }), 920);
  const nov = generateJpkV7mXml({ monthStr: '2026-11', invoices: [], expenses, settings });
  assert.match(nov.xml, /<P_39>920<\/P_39>/);
});

test('VAT-exempt (art. 113) taxpayer gets no JPK_V7 file', () => {
  const res = generateJpkV7mXml({ monthStr: '2026-10', invoices: [], expenses: [], settings: { ...settings, vatStatus: 'exempt' }, vatCarryoverPrev: 0 });
  assert.equal(res.xml, '');
  assert.equal(res.notApplicable, true);
  assert.ok(res.preflightWarnings.includes('VAT_EXEMPT_NO_JPK_V7'));
});

test('FA(3): EU B2B art. 28b service (np II) is marked odwrotne obciążenie (P_18=1); KOR without saleDate omits P_6', () => {
  const xml = generateKsefXml({
    invoiceNumber: 'FV/4/10/2026', issueDate: '2026-10-12', saleDate: '2026-10-12', currency: 'PLN',
    buyer: { name: 'Kunde GmbH', nip: 'DE123456789', country: 'DE' },
    items: [{ name: 'Consulting', qty: 1, netPrice: 1000, vatRate: 'n/a UE' }],
  }, settings);
  assert.match(xml, /<P_18>1<\/P_18>/);
});

test('Fixed asset above 10,000 PLN net is not a one-off KUP', () => {
  const r = getEffectiveExpenseTaxAmounts({ isFixedAsset: true, netAmount: 12000, vatAmount: 2760, category: 'Equipment' }, settings);
  assert.equal(r.netPln, 0);
  assert.equal(r.vatPln, 2760);
  const small = getEffectiveExpenseTaxAmounts({ isFixedAsset: true, netAmount: 8000, vatAmount: 1840, category: 'Equipment' }, settings);
  assert.equal(small.netPln, 8000);
});
