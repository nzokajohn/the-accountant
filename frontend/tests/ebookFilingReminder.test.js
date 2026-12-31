import test from 'node:test';
import assert from 'node:assert/strict';
import { getEbookFilingReminder } from '../src/utils/taxBaseline.js';

test('e-book reminder: 2026 books only for active VAT payers, due 30 April 2027', () => {
  assert.equal(getEbookFilingReminder('2027-02-28', {}), null);
  assert.deepEqual(getEbookFilingReminder('2027-03-01', { taxScheme: 'liniowy' }),
    { fiscalYear: 2026, deadlineYmd: '2027-04-30', form: 'JPK_PKPIR', overdue: false });
  assert.equal(getEbookFilingReminder('2027-04-10', { vatStatus: 'exempt' }), null);
  assert.equal(getEbookFilingReminder('2027-05-03', { taxScheme: 'ryczalt' }).overdue, true);
  assert.equal(getEbookFilingReminder('2027-05-15', {}), null);
});

test('e-book reminder: 2027 books for everyone, 30 April 2028 is a Sunday so the deadline is 2 May', () => {
  const r = getEbookFilingReminder('2028-04-10', { vatStatus: 'exempt', taxScheme: 'ryczalt' });
  assert.deepEqual(r, { fiscalYear: 2027, deadlineYmd: '2028-05-02', form: 'JPK_EWP', overdue: false });
  assert.equal(getEbookFilingReminder('2026-04-10', {}), null);
});
