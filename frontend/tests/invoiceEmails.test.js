import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInvoiceEmail, getInvoicePaidTotal, getInvoiceRemaining } from '../src/utils/invoiceEmails.js';
import { toSingleLanguageEmail } from '../src/utils/mailLanguage.js';

const settings = { companyName: 'Firma Test', nip: '1234563218', street: 'ul. Prosta 10', postalCode: '00-850', city: 'Warszawa', bankAccount: '61109010140000071219812874' };
const inv = { invoiceNumber: '1/12/2026', issueDate: '2026-12-01', dueDate: '2026-12-15', currency: 'PLN', summary: { gross: 1230 }, payments: [{ amount: 500 }, { amount: 230 }] };

test('partial payments: paid total and remaining', () => {
  assert.equal(getInvoicePaidTotal(inv), 730);
  assert.equal(getInvoiceRemaining(inv), 500);
  assert.equal(getInvoicePaidTotal({ paidAmount: 100 }), 100); // legacy single amount
});

test('reminder shows remaining, not full gross', () => {
  const { body } = buildInvoiceEmail('reminder', inv, settings);
  assert.match(body, /Pozostała kwota do zapłaty: 500,00 PLN/);
  assert.match(body, /61 1090 1014 0000 0712 1981 2874/);
  assert.match(body, /ul\. Prosta 10, 00-850 Warszawa/);
});

test('thank-you uses this payment amount; every template splits into PL and EN', () => {
  assert.match(buildInvoiceEmail('thankyou', inv, settings, { amount: 230 }).body, /230,00 PLN do faktury nr 1\/12\/2026/);
  for (const kind of ['invoice', 'reminder', 'call', 'thankyou', 'cyclic']) {
    const { subject, body } = buildInvoiceEmail(kind, inv, settings);
    const pl = toSingleLanguageEmail(subject, body, 'pl');
    const en = toSingleLanguageEmail(subject, body, 'en');
    assert.notEqual(pl.body, body, `${kind} PL split`);
    assert.doesNotMatch(en.body, /Szanowni/, `${kind} EN has no Polish`);
  }
});
