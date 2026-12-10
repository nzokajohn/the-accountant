import test from 'node:test';
import assert from 'node:assert/strict';
import { toSingleLanguageEmail } from '../src/utils/mailLanguage.js';

const subject = 'Przypomnienie o płatności za fakturę nr 1/2026 / Reminder of payment for the invoice no 1/2026';
const body = 'Szanowni Państwo,\n\nPrzypominamy o płatności.\n\nDziękujemy.\n\n-----\nDear Sir / Madame,\n\nPlease pay.\n\nThank you in advance.\n\nŻyczymy miłego dnia / Best regards,\nBiuro Kowalska\nNIP: 123';

test('Polish-only email keeps PL text and closing', () => {
  const r = toSingleLanguageEmail(subject, body, 'pl');
  assert.equal(r.subject, 'Przypomnienie o płatności za fakturę nr 1/2026');
  assert.equal(r.body, 'Szanowni Państwo,\n\nPrzypominamy o płatności.\n\nDziękujemy.\n\nŻyczymy miłego dnia,\nBiuro Kowalska\nNIP: 123');
});

test('English-only email keeps EN text (Sir / Madame not split)', () => {
  const r = toSingleLanguageEmail(subject, body, 'en');
  assert.equal(r.subject, 'Reminder of payment for the invoice no 1/2026');
  assert.equal(r.body, 'Dear Sir / Madame,\n\nPlease pay.\n\nThank you in advance.\n\nBest regards,\nBiuro Kowalska\nNIP: 123');
});

test('no language or unknown shape leaves email untouched', () => {
  assert.deepEqual(toSingleLanguageEmail(subject, body, null), { subject, body });
  assert.deepEqual(toSingleLanguageEmail('Hi', 'plain', 'pl'), { subject: 'Hi', body: 'plain' });
});
