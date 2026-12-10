import test from 'node:test';
import assert from 'node:assert/strict';
import { runHandoffPreflight, explainBookkeepingStatus } from '../src/utils/handoffPreflight.js';

test('runHandoffPreflight flags missing NIP, missing NBP FX, and >15k cash expenses', () => {
  const res = runHandoffPreflight({
    invoices: [{ invoiceNumber: 'FV/1', buyer: { name: 'NoNip' } }],
    expenses: [
      { currency: 'EUR', exchangeRate: 1, grossAmount: 500 },
      { currency: 'PLN', grossAmount: 20000, paymentMethod: 'cash', sellerNip: '5250005834' }
    ],
    settings: { nip: '' },
    lang: 'en'
  });
  assert.equal(res.status, 'blocked');
  assert.equal(res.blockers.length, 3);
  assert.equal(res.warnings.length, 1);
});

test('explainBookkeepingStatus explains Car 75% KUP and Ryczalt expense exclusion', () => {
  const carKpir = explainBookkeepingStatus(
    { category: 'Car', grossAmount: 300, sellerNip: '5250005834' },
    'expense',
    { taxScheme: 'flat', isVatPayer: true },
    'en'
  );
  assert.equal(carKpir.includedInTaxBook, true);
  assert.equal(carKpir.badge, 'KPiR 75%');

  const ryczaltExp = explainBookkeepingStatus(
    { category: 'Software', grossAmount: 100, sellerNip: '5250005834' },
    'expense',
    { taxScheme: 'ryczalt', isVatPayer: true },
    'pl'
  );
  assert.equal(ryczaltExp.includedInTaxBook, false);
  assert.equal(ryczaltExp.includedInJpk, true);
});
