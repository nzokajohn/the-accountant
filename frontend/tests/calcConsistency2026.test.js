// Regression checks: every screen must show the same VAT/ZUS amounts as the filed JPK (calc audit Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeYearVatSchedule } from '../src/utils/jpkGenerator.js';
import { getZusScheme } from '../src/utils/taxCalculator.js';
import { buildFiscalTransferDetails, buildPolishBankQrPayload } from '../src/utils/polishTransferQr.js';

const settings = {
  nip: '525-000-10-09', companyName: 'Jan Kowalski IT', firstName: 'Jan', lastName: 'Kowalski',
  birthDate: '1990-05-14', email: 'jan@kowalski.pl', taxOfficeCode: '1471', vatFilingPeriod: 'monthly',
  street: 'ul. Prosta 10', postalCode: '00-850', city: 'Warszawa',
};
const sale = (n, d) => ({ invoiceNumber: `FV/${n}`, issueDate: d, saleDate: d, buyerNip: '9523456786', buyerName: 'Klient', currency: 'PLN',
  items: [{ name: 'Usługa', quantity: 1, unitPrice: 10000, netPrice: 10000, vatRate: 23 }],
  summary: { net: 10000, vat: 2300, gross: 12300 }, summaryPln: { net: 10000, vat: 2300, gross: 12300 } });

test('Quarterly filer: VAT is due once, in the quarter-end month, for the whole quarter', () => {
  const invoices = [sale(1, '2026-01-10'), sale(2, '2026-02-10'), sale(3, '2026-03-10')];
  const rows = computeYearVatSchedule({ year: 2026, invoices, expenses: [], settings: { ...settings, vatFilingPeriod: 'quarterly' } });
  assert.deepEqual(rows.slice(0, 3).map(r => r.vatToPay), [0, 0, 6900]);
  assert.equal(rows[0].isDeferred, true);
  assert.equal(rows[0].vatDiff, 2300);
});

test('Purchase VAT is deducted in the month the invoice was received, as in the JPK', () => {
  const expenses = [{ invoiceNumber: 'FZ/1', issueDate: '2026-03-31', date_received: '2026-04-01', sellerNip: '9523456786', sellerName: 'Dostawca', netAmount: 1000, vatAmount: 230, vatRate: 23, category: 'Equipment' }];
  const rows = computeYearVatSchedule({ year: 2026, invoices: [sale(1, '2026-03-10'), sale(2, '2026-04-10')], expenses, settings });
  assert.equal(rows[2].vatToPay, 2300);
  assert.equal(rows[3].vatToPay, 2070);
});

test('Mały ZUS Plus is available to ryczałt taxpayers, with income = prior-year revenue × 0.5 (art. 18c ustawy o sus)', async () => {
  const st = { malyZusPlus: true, priorYearRevenue: 40000, priorYearActiveDays: 365 };
  assert.equal(getZusScheme('2020-01-01', '2026-06-01', st), 'maly_zus_plus');
  assert.equal(getZusScheme('2020-01-01', '2026-06-01', { ...st, taxScheme: 'ryczalt' }), 'maly_zus_plus');
  const { getMalyZusPlusBase } = await import('../src/utils/taxCalculator.js');
  // 40,000 × 0.5 / 365 × 30 × 0.5 = 821.92, below the floor, so the preferential base applies.
  assert.equal(getMalyZusPlusBase({ ...st, taxScheme: 'ryczalt' }, 2026), 1441.8);
  // 110,000 × 0.5 / 365 × 30 × 0.5 = 2260.27
  assert.equal(getMalyZusPlusBase({ ...st, taxScheme: 'ryczalt', priorYearRevenue: 110000 }, 2026), 2260.27);
});

test('Tax transfer titles use official symbols and period codes', () => {
  const q = buildFiscalTransferDetails({ type: 'vat', amountPln: 100, monthStr: '2026-03', settings: { nip: '5250001009', vatFilingPeriod: 'quarterly' } });
  assert.match(q.title, /VAT-7K 26K01$/);
  assert.match(buildFiscalTransferDetails({ type: 'pit', amountPln: 1, monthStr: '2026-11', settings: { nip: '5250001009', taxScheme: 'flat' } }).title, /PIT36L 26M11$/);
  assert.match(buildFiscalTransferDetails({ type: 'pit', amountPln: 1, monthStr: '2026-11', settings: { nip: '5250001009', taxScheme: 'scale' } }).title, /PIT36 26M11$/);
  assert.match(buildPolishBankQrPayload({ nrb26: '1'.repeat(26), amountPln: 12000, recipientName: 'US', title: 'x' }), /^\|PL\|1{26}\|\|/);
});

test('Prior-December seed: December health uses November income, January health base uses December income', async () => {
  const { computePriorDecemberSeed, computeMonthlyZusBreakdown } = await import('../src/utils/taxCalculator.js');
  const st = { nip: '5250001009', openingDate: '2020-01-01', taxScheme: 'flat', sicknessOptIn: false };
  const inv = (d) => ({ invoiceNumber: d, issueDate: d, saleDate: d, summaryPln: { net: 30000, vat: 0, gross: 30000 }, summary: { net: 30000, vat: 0, gross: 30000 } });
  const invoices = [inv('2025-11-15'), inv('2025-12-15')];
  const { decZus, janHealthIncome } = computePriorDecemberSeed({ year: 2026, invoices, expenses: [], settings: st });
  const social = computeMonthlyZusBreakdown({ settings: st, year: 2025, month: 11 }).social.total;
  // Months before the first booked document are not in the books and are skipped, so only November's payment counts.
  const expected = computeMonthlyZusBreakdown({ settings: st, year: 2025, month: 12, prevMonthIncomeForHealth: 30000 - social }).health;
  assert.equal(decZus.health, expected);
  assert.ok(decZus.health > computeMonthlyZusBreakdown({ settings: st, year: 2025, month: 12, prevMonthIncomeForHealth: 0 }).health);
  assert.equal(janHealthIncome, Math.max(0, 30000 - social));
});

test('Health base for skala/liniowy carries a loss forward within the year (art. 81 ust. 2c)', async () => {
  const { createHealthIncomeTracker } = await import('../src/utils/taxCalculator.js');
  const next = createHealthIncomeTracker();
  assert.deepEqual([-10000, -5000, 0, 20000, 3000].map((x) => next(x)), [0, 0, 0, 5000, 3000]);
  const plain = createHealthIncomeTracker();
  assert.deepEqual([4000, 0, 2500].map((x) => plain(x)), [4000, 0, 2500]);
  // Leading months without any booked document are skipped (books started mid-year), later empty months count.
  const late = createHealthIncomeTracker();
  assert.deepEqual([[-1600, false], [-1600, false], [8000, true], [-1600, false], [5000, true]].map(([x, has]) => late(x, has)), [0, 0, 8000, 0, 3400]);
});

test('Health contribution year: ryczałt follows the calendar year, skala/liniowy February to January', async () => {
  const { computeMonthlyZusBreakdown, getStatutoryParams } = await import('../src/utils/taxCalculator.js');
  const base = { nip: '5250001009', openingDate: '2020-01-01', sicknessOptIn: false };
  const jan = (taxScheme, year) => computeMonthlyZusBreakdown({ settings: { ...base, taxScheme }, year, month: 1, cumulativeYtdRevenue: 70000 }).health;
  assert.equal(jan('ryczalt', 2026), 830.58);
  assert.equal(jan('ryczalt', 2025), 769.43);
  assert.equal(jan('scale', 2027), 432.54);
  assert.equal(jan('flat', 2026), 314.96);
  assert.equal(jan('flat', 2025), 381.78); // 9% of 4,242, the minimum for Feb 2024 – Jan 2025
  assert.equal(getStatutoryParams(2027).flatTaxHealthCap, 15100); // M.P. 2026 poz. 1163
  assert.equal(getStatutoryParams(2025).minHealthBase, 3499.5);
});

test('Employment starting or ending mid-month: social ZUS only for the days outside employment (art. 18 ust. 9)', async () => {
  const { computeMonthlyZusBreakdown, getUopPartialMonth } = await import('../src/utils/taxCalculator.js');
  const st = { nip: '5250001009', openingDate: '2020-01-01', taxScheme: 'scale', sicknessOptIn: true, uopIncome: 6000 };
  const march = (extra) => computeMonthlyZusBreakdown({ settings: { ...st, ...extra }, year: 2026, month: 3 }).social;
  assert.equal(march({ employmentEndDate: '2026-03-15' }).base, 2917.16); // 5,652 × 16/31
  assert.equal(march({ employmentStartDate: '2026-03-15' }).base, 2552.52); // 5,652 × 14/31
  assert.equal(march({ employmentStartDate: '2026-01-01' }).total, 0); // employed all month
  assert.equal(march({ employmentEndDate: '2026-02-28' }).base, 5652); // not employed in March
  assert.equal(getUopPartialMonth({ ...st, employmentEndDate: '2026-03-31' }, 2026, 3), null);
  assert.equal(getUopPartialMonth({ ...st, uopIncome: 1000, employmentEndDate: '2026-03-15' }, 2026, 3), null); // below minimum wage
});

test('VAT exemption limit is pro-rated in the opening year; solidarity levy is 4% above 1,000,000', async () => {
  const { getVatExemptionLimitForYear, calculateSolidarityLevy } = await import('../src/utils/taxCalculator.js');
  assert.equal(getVatExemptionLimitForYear(2026, '2020-05-01'), 240000);
  assert.equal(getVatExemptionLimitForYear(2026, '2026-01-01'), 240000);
  assert.equal(getVatExemptionLimitForYear(2026, '2026-07-01'), 120986.3); // 240,000 × 184/365
  assert.equal(getVatExemptionLimitForYear(2025, '2025-12-31'), 547.95); // 200,000 × 1/365
  assert.equal(calculateSolidarityLevy(1000000), 0);
  assert.equal(calculateSolidarityLevy(1250000), 10000);
});

test('Combustion car in the register before 2026 keeps the 150,000 depreciation limit; leases do not', async () => {
  const { getEffectiveExpenseTaxAmounts } = await import('../src/utils/taxCalculator.js');
  const st = { vatStatus: 'active', hasCompanyCar: true, carUsageDefault: 'business_100', carCo2Tier: 'ice_100k', carValuePln: 200000 };
  const exp = (type) => ({ category: 'car', carExpenseType: type, issueDate: '2026-03-10', netAmount: 4000, vatAmount: 0 });
  assert.equal(getEffectiveExpenseTaxAmounts(exp('depreciation'), st).netPln, 2000);
  assert.equal(getEffectiveExpenseTaxAmounts(exp('depreciation'), { ...st, carInRegisterBefore2026: true }).netPln, 3000);
  assert.equal(getEffectiveExpenseTaxAmounts(exp('lease'), { ...st, carInRegisterBefore2026: true }).netPln, 2000);
});

test('KPiR export follows cash-basis PIT: unpaid documents are not booked', async () => {
  const { generateJpkIncomeLedgerXml } = await import('../src/utils/jpkGenerator.js');
  const settings = { nip: '5250001009', taxOfficeCode: '1435', taxScheme: 'scale', companyName: 'Test', firstName: 'Jan', lastName: 'Kowalski', kasowyPit: true };
  const inv = (n, paid) => ({ invoiceNumber: n, issueDate: '2026-03-10', saleDate: '2026-03-10', isPaid: paid, paymentDate: paid ? '2026-04-02' : '', buyer: { name: 'ACME' }, summaryPln: { net: 1000, vat: 230, gross: 1230 }, summary: { net: 1000, vat: 230, gross: 1230 } });
  const exp = (n, paid) => ({ invoiceNumber: n, date_issued: '2026-03-12', isPaid: paid, paymentDate: paid ? '2026-03-20' : '', netAmount: 500, vatAmount: 115, seller: 'Dostawca' });
  const args = { year: 2026, invoices: [inv('FV/PAID', true), inv('FV/UNPAID', false)], expenses: [exp('K/PAID', true), exp('K/UNPAID', false)] };
  const cash = generateJpkIncomeLedgerXml({ ...args, settings }).xml;
  assert.ok(cash.includes('FV/PAID') && cash.includes('K/PAID'));
  assert.ok(!cash.includes('FV/UNPAID') && !cash.includes('K/UNPAID'));
  assert.ok(cash.includes('2026-04-02')); // booked on the payment date
  const accrual = generateJpkIncomeLedgerXml({ ...args, settings: { ...settings, kasowyPit: false } }).xml;
  assert.ok(accrual.includes('FV/UNPAID') && accrual.includes('K/UNPAID'));
});

test('KSeF number used as the transfer title is read from every stored field and validated', async () => {
  const { formatKsefReferenceNumber } = await import('../src/utils/ksefUtils.js');
  const ksef = '5265877635-20260115-0100E0B6B4C5-1A';
  assert.equal(formatKsefReferenceNumber({ ksef_ref: ksef }), ksef);
  assert.equal(formatKsefReferenceNumber({ ksefReference: ksef }), ksef);
  assert.equal(formatKsefReferenceNumber({ invoiceNumber: 'FV/1/2026' }), '');
  assert.equal(formatKsefReferenceNumber({ ksefNumber: 'not-a-number' }), '');
});
