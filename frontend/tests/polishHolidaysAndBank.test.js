import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftPolishDeadlineToBusinessDay, getPolishHolidays } from '../src/utils/polishHolidays.js';
import { validateREGON, validatePESEL, generateTaxMicroaccount, validateTaxMicroaccount } from '../src/utils/validation.js';
import { parseBankStatement } from '../src/utils/bankStatementParser.js';
import { generateJpkFaXml } from '../src/utils/jpkGenerator.js';

test('shiftPolishDeadlineToBusinessDay shifts weekend and Polish public holidays', () => {
  const h2026 = getPolishHolidays(2026);
  assert.equal(h2026.has('2026-12-24'), true);
  // 2026-12-25 is Friday (Christmas) -> 26th Sat -> 27th Sun -> shifts to Monday 2026-12-28
  assert.equal(shiftPolishDeadlineToBusinessDay('2026-12-25'), '2026-12-28');
  // 2026-09-20 is Sunday -> shifts to Monday 2026-09-21
  assert.equal(shiftPolishDeadlineToBusinessDay('2026-09-20'), '2026-09-21');
});

test('validateREGON, validatePESEL, and generateTaxMicroaccount work for valid Polish IDs', () => {
  assert.equal(validateREGON('000331501'), true);
  assert.equal(validateREGON('123456789'), false);
  assert.equal(validatePESEL('44051401359'), true);
  assert.equal(validatePESEL('12345678901'), false);
  assert.equal(validatePESEL('00000000000'), false);
  assert.ok(generateTaxMicroaccount('5250005834').startsWith('PL'));
  assert.equal(generateTaxMicroaccount('5261040828'), 'PL16 1010 0071 2222 5261 0408 2800');
  const peselAcc = generateTaxMicroaccount('44051401359');
  assert.equal(validateTaxMicroaccount(peselAcc), true);
  assert.equal(peselAcc.replace(/^PL|\s/g, '')[13], '1');
});

test('parseBankStatement handles mBank semicolon CSV with # headers', () => {
  const mBankCsv = [
    '#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Kwota',
    '2026-10-15;2026-10-15;PRZELEW ZEWNĘTRZNY;FV/10/2026;ACME SP Z O O;1230,00 PLN',
    '2026-10-16;2026-10-16;OPŁATA;SUBSKRYPCJA;GITHUB;-45,50 PLN'
  ].join('\n');
  const txs = parseBankStatement(mBankCsv);
  assert.equal(txs.length, 2);
  assert.equal(txs[0].amount, 1230);
  assert.equal(txs[0].direction, 'in');
  assert.equal(txs[1].amount, -45.5);
  assert.equal(txs[1].direction, 'out');
});

test('generateJpkFaXml returns deprecated audit-only stub (P3-08 UI button hidden)', () => {
  const res = generateJpkFaXml({
    invoices: [{ invoiceNumber: 'FV/1/2026', issueDate: '2026-10-10', buyer: { name: 'Klient', nip: '5250005834' }, summaryPln: { net: 100, vat: 0, gross: 100 }, isVatMargin: true }],
    settings: { nip: '5250005834', companyName: 'Test JDG' },
    dateFrom: '2026-10-01',
    dateTo: '2026-10-31'
  });
  assert.equal(res.count, 1);
  assert.ok(res.filename.startsWith('JPK_FA_4_'));
  assert.ok(res.xml.includes('<DataWytworzeniaJPK>'));
});
