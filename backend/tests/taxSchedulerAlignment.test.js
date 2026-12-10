import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeEncryptedJsonFile } from '../utils/cryptoVault.js';
import { calculateSettlementDataForYear, buildUnifiedHtmlEmail } from '../taxScheduler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, '..');
const TEST_USER = 'test_sched_align_99';

const cleanup = () => {
  for (const name of [`parsed_data_${TEST_USER}.json`, `created_invoices_${TEST_USER}.json`]) {
    const p = path.join(backendDir, name);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
};

describe('taxScheduler alignment with Dashboard (VAT, Costs, ZUS grosze, signature)', () => {
  afterEach(cleanup);

  it('counts categorized expenses (Office/Software/Car), deduplicates created invoices, and preserves exact ZUS grosze', () => {
    cleanup();
    // Sales invoice exists in BOTH parsed_data and created_invoices -> must NOT be double-counted
    writeEncryptedJsonFile(path.join(backendDir, `parsed_data_${TEST_USER}.json`), [
      {
        category: 'Buyer Invoice',
        invoice_num: 'FV/11/2026',
        date_issued: '2026-11-10',
        date_delivery: '2026-11-10',
        currency: 'PLN',
        net_val: 12000,
        vat_val: 2760,
        gross_amount: 14760,
        net_pln: 12000,
        vat_pln: 2760,
        gross_amount_pln: 14760
      },
      {
        category: 'Office',
        expense_category: 'Office',
        invoice_num: 'COST/1/2026',
        seller: 'Office Supplies Sp. z o.o.',
        seller_nip: '5250001009',
        date_issued: '2026-11-12',
        currency: 'PLN',
        net_val: 1000,
        vat_val: 230,
        gross_amount: 1230,
        net_pln: 1000,
        vat_pln: 230,
        gross_amount_pln: 1230
      },
      {
        category: 'Software',
        expense_category: 'Software',
        invoice_num: 'COST/2/2026',
        seller: 'Cloud Host Sp. z o.o.',
        seller_nip: '5260001008',
        date_issued: '2026-11-18',
        currency: 'PLN',
        net_val: 354,
        vat_val: 81.42,
        gross_amount: 435.42,
        net_pln: 354,
        vat_pln: 81.42,
        gross_amount_pln: 435.42
      }
    ]);
    writeEncryptedJsonFile(path.join(backendDir, `created_invoices_${TEST_USER}.json`), [
      {
        invoiceNumber: 'FV/11/2026',
        issueDate: '2026-11-10',
        saleDate: '2026-11-10',
        currency: 'PLN',
        summary: { net: 12000, vat: 2760, gross: 14760 },
        summaryPln: { net: 12000, vat: 2760, gross: 14760 }
      }
    ]);

    const settings = {
      nip: '9512345675',
      openingDate: '2025-01-01',
      taxScheme: 'ryczalt',
      ryczaltRate: 0.085,
      vatStatus: 'active',
      sicknessOptIn: false
    };

    const yearData = calculateSettlementDataForYear(TEST_USER, settings, 2026);
    const nov = yearData.find(m => m.num === 11);

    assert.equal(nov.revenue, 12000, 'Should NOT double-count invoice present in both parsed_data and created_invoices');
    assert.equal(nov.costs, 1354, 'Should include Office + Software expenses, not only Accountant Payment');
    // Output VAT = 2760, Input VAT = round(230 + 81.42) = 311 -> JPK_V7M P_51 = 2449
    assert.equal(nov.vatToPay, 2449, 'Should deduct input VAT per JPK_V7M Art. 63 § 1 rounding');
    // ZUS must retain exact grosze (not rounded to integer)
    assert.notEqual(nov.zus % 1, 0, 'ZUS should preserve exact grosze precision');

    const html = buildUnifiedHtmlEmail({
      companyName: 'Private JDG Name',
      nip: '9512345675',
      monthName: 'November',
      year: 2026,
      revenue: nov.revenue,
      cumulativeRevenue: nov.cumulativeRevenue,
      costs: nov.costs,
      cumulativeCosts: nov.cumulativeCosts,
      incomeInMonth: nov.revenue - nov.costs,
      cumulativeIncome: nov.cumulativeRevenue - nov.cumulativeCosts,
      vatRefund: nov.vatRefund,
      vatToPay: nov.vatToPay,
      pitTaxName: 'RYCZAŁT',
      pitAmount: nov.pit,
      isPitPaid: false,
      pitDeadline: '12/21/2026',
      vatAmount: nov.vatToPay,
      isVatPaid: false,
      vatDeadline: '12/28/2026',
      zusAmount: nov.zus,
      isZusPaid: false,
      zusDeadline: '12/21/2026',
      zusAccount: 'PL00',
      taxMicroaccount: 'PL11',
      settings: { ...settings, city: 'Warszawa', companyEmail: 'private@me.pl', website: 'private.pl' }
    });

    assert.ok(html.includes('Operating Costs'), 'Email statement should show Operating Costs row');
    assert.ok(html.includes('1 354,00 PLN'), 'Email should display exact monthly costs');
    assert.ok(html.includes('10 646,00 PLN'), 'Email should display net operating income (rev - costs)');
    assert.ok(html.includes('2 449,00 PLN'), 'Email should display exact VAT-7 due');
    const footer = html.slice(html.indexOf('Best Regards,'));
    assert.ok(footer.includes('The Accountant'));
    assert.ok(!footer.includes('Private JDG Name'));
    assert.ok(!footer.includes('private@me.pl'));
  });
});
