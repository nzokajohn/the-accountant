import test from 'node:test';
import assert from 'node:assert/strict';
import { compareLocaleStrings, sortExpensesList } from '../src/utils/invoiceSort.js';

test('compareLocaleStrings handles Polish diacritics and natural invoice numbering', () => {
  const names = ['Żabka', 'Allegro', 'Łódź Tech', 'Ćma Studio'];
  const sorted = [...names].sort(compareLocaleStrings);
  assert.deepEqual(sorted, ['Allegro', 'Ćma Studio', 'Łódź Tech', 'Żabka']);

  const nums = ['10/06/2026', '2/06/2026', '1/06/2026'];
  assert.deepEqual([...nums].sort(compareLocaleStrings), ['1/06/2026', '2/06/2026', '10/06/2026']);
});

test('sortExpensesList sorts cleanly by date, seller, nip, payment, ksef, category, description, and amounts', () => {
  const rows = [
    { invoiceNumber: '10/06/2026', sellerName: 'Orlen', sellerNip: '7740001454', description: 'Fuel', category: 'Car', isPaid: false, ksefNumber: 'KSEF1', issueDate: '2026-06-15', netAmount: 200, vatAmount: 46, grossAmount: 246 },
    { invoiceNumber: '2/06/2026', sellerName: 'Allegro', sellerNip: '5252674798', description: 'Laptop stand', category: 'Office', isPaid: true, ksefNumber: '', issueDate: '2026-06-02', netAmount: 1000, vatAmount: 230, grossAmount: 1230 },
    { invoiceNumber: '1/06/2026', sellerName: 'Żabka', sellerNip: '5223071241', description: 'Coffee', category: 'Other', isPaid: true, ksefNumber: 'KSEF2', issueDate: '2026-06-28', netAmount: 36, vatAmount: 9, grossAmount: 45 }
  ];

  assert.deepEqual(sortExpensesList(rows, 'issueDate', 'desc').map(r => r.sellerName), ['Żabka', 'Orlen', 'Allegro']);
  assert.deepEqual(sortExpensesList(rows, 'issueDate', 'asc').map(r => r.sellerName), ['Allegro', 'Orlen', 'Żabka']);
  assert.deepEqual(sortExpensesList(rows, 'seller', 'asc').map(r => r.sellerName), ['Allegro', 'Orlen', 'Żabka']);
  assert.deepEqual(sortExpensesList(rows, 'seller', 'desc').map(r => r.sellerName), ['Żabka', 'Orlen', 'Allegro']);
  assert.deepEqual(sortExpensesList(rows, 'nip', 'asc').map(r => r.sellerNip), ['5223071241', '5252674798', '7740001454']);
  assert.deepEqual(sortExpensesList(rows, 'payment', 'asc').map(r => r.isPaid), [false, true, true]);
  assert.deepEqual(sortExpensesList(rows, 'payment', 'desc').map(r => r.isPaid), [true, true, false]);
  assert.deepEqual(sortExpensesList(rows, 'ksef', 'asc').map(r => Boolean(r.ksefNumber)), [false, true, true]);
  assert.deepEqual(sortExpensesList(rows, 'category', 'asc').map(r => r.category), ['Car', 'Office', 'Other']);
  assert.deepEqual(sortExpensesList(rows, 'vat', 'desc').map(r => r.vatAmount), [230, 46, 9]);
  assert.deepEqual(sortExpensesList(rows, 'gross', 'desc').map(r => r.grossAmount), [1230, 246, 45]);
});
