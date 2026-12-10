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

test('Mały ZUS Plus is not available to ryczałt taxpayers (art. 18c ustawy o sus)', () => {
  const st = { malyZusPlus: true, priorYearRevenue: 40000, priorYearActiveDays: 365 };
  assert.equal(getZusScheme('2020-01-01', '2026-06-01', st), 'maly_zus_plus');
  assert.equal(getZusScheme('2020-01-01', '2026-06-01', { ...st, taxScheme: 'ryczalt' }), 'standard');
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
  const expected = computeMonthlyZusBreakdown({ settings: st, year: 2025, month: 12, prevMonthIncomeForHealth: 30000 - social }).health;
  assert.equal(decZus.health, expected);
  assert.ok(decZus.health > computeMonthlyZusBreakdown({ settings: st, year: 2025, month: 12, prevMonthIncomeForHealth: 0 }).health);
  assert.equal(janHealthIncome, Math.max(0, 30000 - social));
});
