import test from 'node:test';
import assert from 'node:assert/strict';
import { setExpenseCategory } from '../utils/expenseCategory.js';

test('a category chosen by the user is stored on the cost document and marked manual', () => {
  const docs = [
    { filename: 'ksef_a.xml', category: 'Software', expense_category: 'Software' },
    { filename: 'ksef_a.xml', category: 'Buyer Invoice' },
    { filename: 'ksef_b.xml', category: 'Car', expense_category: 'Car' },
  ];
  assert.equal(setExpenseCategory(docs, 'ksef_a.xml', 'Other'), true);
  assert.deepEqual(docs[0], { filename: 'ksef_a.xml', category: 'Other', expense_category: 'Other', categoryManual: true });
  assert.equal(docs[1].category, 'Buyer Invoice');
  assert.equal(docs[2].categoryManual, undefined);
  assert.equal(setExpenseCategory(docs, 'missing.xml', 'Car'), false);
});
