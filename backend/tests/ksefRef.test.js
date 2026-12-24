import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalKsefRef, ksefRefKey, removeKsefCostDoc } from '../utils/ksefRef.js';

test('vault filenames and legacy filename-derived refs map to the MF KSeF number (no duplicate restores)', () => {
  const mf = '1234563218-20260315-ABCD12345678-9A';
  assert.equal(canonicalKsefRef(mf), mf);
  assert.equal(canonicalKsefRef('ksef_1234563218_20260315_ABCD12345678_9A.xml'), mf);
  assert.equal(canonicalKsefRef('ksef_1234563218_20260315_ABCD12345678_9A'), mf);
  assert.equal(ksefRefKey('ksef_1234563218_20260315_abcd12345678_9a'), mf.toUpperCase());
  assert.equal(canonicalKsefRef('FV/1/2026'), 'FV/1/2026');
});

test('deleting a KSeF cost invoice removes only the cost document with that number', () => {
  const ref = '1234563218-20260315-ABCD12345678-9A';
  const docs = [
    { category: 'Expense', ksef_ref: ref },
    { category: 'Expense', ksefNumber: '1234563218-20260316-ABCD12345678-9B' },
    { category: 'Buyer Invoice', ksef_ref: ref },
    { category: 'Expense', manualId: 'm_1' },
  ];
  const left = removeKsefCostDoc(docs, 'ksef_1234563218_20260315_abcd12345678_9a.xml');
  assert.equal(left.length, 3);
  assert.ok(left.some(d => d.category === 'Buyer Invoice' && d.ksef_ref === ref));
  assert.ok(!left.some(d => d.category !== 'Buyer Invoice' && d.ksef_ref === ref));
});
