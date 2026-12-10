import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MASKED_SECRET,
  isValidEmail,
  validateAccountantAutoSendPrereqs,
  parseStrictNumber,
  guardNumericKeyDown,
  sanitizeDecimalInput,
  sanitizeDigitsInput,
  validateInvoiceItems,
  validateExpenseAmounts
} from '../src/utils/inputValidation.js';

describe('inputValidation', () => {
  it('enforces accountant email + SMTP prerequisites for auto-email to accountant', () => {
    const bothMissing = validateAccountantAutoSendPrereqs({}, { lang: 'en' });
    assert.equal(bothMissing.ok, false);
    assert.equal(bothMissing.missingAccountantEmail, true);
    assert.equal(bothMissing.missingSmtp, true);
    assert.match(bothMissing.message, /Accountant email/i);
    assert.match(bothMissing.message, /SMTP/i);

    const onlyEmail = validateAccountantAutoSendPrereqs({ accountantEmail: 'ksiegowa@biuro.pl' });
    assert.equal(onlyEmail.ok, false);
    assert.equal(onlyEmail.missingAccountantEmail, false);
    assert.equal(onlyEmail.missingSmtp, true);

    const onlySmtp = validateAccountantAutoSendPrereqs({
      smtpHost: 'smtp.gmail.com',
      smtpUser: 'u@example.com',
      smtpPass: MASKED_SECRET
    });
    assert.equal(onlySmtp.ok, false);
    assert.equal(onlySmtp.missingAccountantEmail, true);
    assert.equal(onlySmtp.missingSmtp, false);

    const ready = validateAccountantAutoSendPrereqs({
      accountantEmail: 'ksiegowa@biuro.pl',
      smtpHost: 'smtp.gmail.com',
      smtpUser: 'u@example.com',
      smtpPass: MASKED_SECRET
    });
    assert.equal(ready.ok, true);
    assert.equal(ready.missing.length, 0);
  });

  it('blocks letters and scientific notation in numeric inputs and triggers reject alarm', () => {
    let prevented = false;
    let alarmMsg = '';
    guardNumericKeyDown(
      { key: 'a', currentTarget: { value: '12' }, preventDefault: () => { prevented = true; } },
      { allowDecimal: true, onReject: (m) => { alarmMsg = m; } }
    );
    assert.equal(prevented, true);
    assert.ok(alarmMsg.length > 0);

    let ePrevented = false;
    guardNumericKeyDown(
      { key: 'e', currentTarget: { value: '12' }, preventDefault: () => { ePrevented = true; } },
      { allowDecimal: true }
    );
    assert.equal(ePrevented, true);

    let digitPrevented = false;
    guardNumericKeyDown(
      { key: '5', currentTarget: { value: '12' }, preventDefault: () => { digitPrevented = true; } },
      { allowDecimal: true }
    );
    assert.equal(digitPrevented, false);

    let dotPrevented = false;
    guardNumericKeyDown(
      { key: '.', currentTarget: { value: '12.5' }, preventDefault: () => { dotPrevented = true; } },
      { allowDecimal: true }
    );
    assert.equal(dotPrevented, true);
  });

  it('sanitizes pasted decimals & digits and rejects non-numeric invoice/expense values', () => {
    assert.equal(sanitizeDecimalInput('1250,45 PLN', { maxDecimals: 2 }), '1250.45');
    assert.equal(sanitizeDecimalInput('abc', { maxDecimals: 2 }), '');
    assert.equal(sanitizeDigitsInput('587abc', { maxLength: 5 }), '587');

    assert.equal(parseStrictNumber('1200,50').value, 1200.5);
    assert.equal(parseStrictNumber('twelve').valid, false);
    assert.equal(isValidEmail('acct@example.pl'), true);
    assert.equal(isValidEmail('not-an-email'), false);

    assert.equal(validateInvoiceItems([{ name: 'Consulting', qty: '2', netPrice: '500.50', discount: '0' }]).valid, true);
    assert.equal(validateInvoiceItems([{ name: 'Consulting', qty: 'abc', netPrice: '500', discount: '0' }]).valid, false);
    assert.equal(validateInvoiceItems([{ name: 'Consulting', qty: '0', netPrice: '500', discount: '0' }]).valid, false);
    assert.equal(validateInvoiceItems([{ name: '', qty: '1', netPrice: '500', discount: '0' }]).valid, false);
    assert.equal(validateInvoiceItems([{ name: 'Consulting', qty: '1', netPrice: '500', discount: '150' }]).valid, false);

    assert.equal(validateExpenseAmounts({ netAmount: '100', vatAmount: '23', grossAmount: '123', vatRate: '23', exchangeRate: '1' }).valid, true);
    assert.equal(validateExpenseAmounts({ netAmount: 'abc', vatAmount: '23', grossAmount: '123' }).valid, false);
    assert.equal(validateExpenseAmounts({ netAmount: '100', vatRate: '150' }).valid, false);
  });
});
