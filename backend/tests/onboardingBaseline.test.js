import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBankAccounts, formatPolishIban, resolvePolishBankInfo } from '../utils/polishBanks.js';
import { getObligationSettlementState, canManuallyVerifyPeriod } from '../utils/taxBaseline.js';
import { buildUnmarkedPaidStatus } from '../../frontend/src/utils/taxBaseline.js';
import { parseKsefXml } from '../ksef.js';
import { isSellerPrepaid, upsertPrepaidSeller, removePrepaidSeller } from '../utils/prepaidSellers.js';

test('normalizeBankAccounts converts raw 26-digit Biała Lista NRB strings into formatted IBAN + NBP bank/SWIFT', () => {
  const rawAccounts = [
    '61114020040000300201355387', // mBank (1140)
    '83105010251000009080001234', // ING (1050)
    '61114020040000XXXXXXXX5387'  // virtual mask — must be skipped
  ];
  const normalized = normalizeBankAccounts(rawAccounts, 'JAN KOWALSKI');
  assert.equal(normalized.length, 2);

  assert.equal(normalized[0].iban, 'PL61 1140 2004 0000 3002 0135 5387');
  assert.equal(normalized[0].bankName, 'mBank Spółka Akcyjna');
  assert.equal(normalized[0].swift, 'BREXPLPWMBK');
  assert.equal(normalized[0].currency, 'PLN');

  assert.equal(normalized[1].iban, 'PL83 1050 1025 1000 0090 8000 1234');
  assert.equal(normalized[1].bankName, 'ING Bank Śląski S.A.');
  assert.equal(normalized[1].swift, 'INGBPLPW');

  assert.equal(formatPolishIban('10102010260000110202000999'), 'PL10 1020 1026 0000 1102 0200 0999');
  assert.equal(resolvePolishBankInfo('10102010260000110202000999').bankName, 'PKO Bank Polski S.A.');
});

test('taxBaseline: signup on Nov 15 (before 20th & 25th) settles <= Sep, keeps Oct (M-1) open', () => {
  const settings = { accountCreatedAt: '2026-11-15T10:00:00Z', paidStatus: {} };
  const now = new Date('2026-11-15T10:00:00Z');

  for (const m of ['2025-12', '2026-01', '2026-06', '2026-09']) {
    const st = getObligationSettlementState(m, 'zus', settings, { amount: 1600, now });
    assert.equal(st.isSettled, true, `${m} should be auto-settled`);
    assert.equal(st.isAssumedHistorical, true);
    assert.equal(st.canManualToggle, false);
  }

  assert.equal(getObligationSettlementState('2026-10', 'zus', settings, { amount: 1600, now }).isSettled, false);
  assert.equal(getObligationSettlementState('2026-10', 'pit', settings, { amount: 900, now }).isSettled, false);
  assert.equal(getObligationSettlementState('2026-10', 'vat', settings, { amount: 2300, now }).isSettled, false);
  assert.equal(getObligationSettlementState('2026-10', 'jpk_sent', settings, { now }).isSettled, false);
});

test('taxBaseline: signup on Nov 22 (after 20th, before 25th) settles Oct ZUS/PIT, keeps Oct VAT/JPK open', () => {
  const settings = { accountCreatedAt: '2026-11-22T10:00:00Z', paidStatus: {} };
  const now = new Date('2026-11-22T10:00:00Z');

  assert.equal(getObligationSettlementState('2026-10', 'zus', settings, { amount: 1600, now }).isSettled, true);
  assert.equal(getObligationSettlementState('2026-10', 'pit', settings, { amount: 900, now }).isSettled, true);
  assert.equal(getObligationSettlementState('2026-10', 'zus_dra_sent', settings, { now }).isSettled, true);

  assert.equal(getObligationSettlementState('2026-10', 'vat', settings, { amount: 2300, now }).isSettled, false);
  assert.equal(getObligationSettlementState('2026-10', 'jpk_sent', settings, { now }).isSettled, false);
});

test('taxBaseline: signup on Nov 27 settles all Dec 2025..Oct 2026 obligations while preserving manual override on Oct & Nov', () => {
  const settings = { accountCreatedAt: '2026-11-27T13:10:36.287Z', paidStatus: {} };
  const now = new Date('2026-11-27T14:00:00Z');

  assert.equal(getObligationSettlementState('2025-12', 'vat', settings, { amount: 1200, now }).isSettled, true);
  assert.equal(getObligationSettlementState('2026-10', 'zus', settings, { amount: 1600, now }).isSettled, true);
  assert.equal(getObligationSettlementState('2026-10', 'pit', settings, { amount: 900, now }).isSettled, true);
  assert.equal(getObligationSettlementState('2026-10', 'vat', settings, { amount: 2300, now }).isSettled, true);
  assert.equal(getObligationSettlementState('2026-10', 'jpk_sent', settings, { now }).isSettled, true);
  assert.equal(getObligationSettlementState('2026-11', 'vat', settings, { amount: 500, now }).isSettled, false);

  // Manual verification window check: only M (2026-11) and M-1 (2026-10) can be manually toggled
  assert.equal(canManuallyVerifyPeriod('2026-09', settings, now), false);
  assert.equal(canManuallyVerifyPeriod('2026-10', settings, now), true);
  assert.equal(canManuallyVerifyPeriod('2026-11', settings, now), true);

  // Explicit unmark on 2026-10 re-opens VAT for manual verification
  const unmarkedPaidStatus = buildUnmarkedPaidStatus({}, '2026-10', 'vat');
  const reopened = getObligationSettlementState(
    '2026-10',
    'vat',
    { ...settings, paidStatus: unmarkedPaidStatus },
    { amount: 2300, now }
  );
  assert.equal(reopened.isSettled, false);
});

test('taxBaseline: respects weekend statutory deadline shift (Sept 20, 2026 is Sunday -> deadline Monday Sept 21)', () => {
  const signupMonday = { accountCreatedAt: '2026-09-21T12:00:00Z', paidStatus: {} };
  const signupTuesday = { accountCreatedAt: '2026-09-22T09:00:00Z', paidStatus: {} };
  assert.equal(
    getObligationSettlementState('2026-08', 'zus', signupMonday, { amount: 1600, now: new Date('2026-09-21T12:00:00Z') }).isSettled,
    false
  );
  assert.equal(
    getObligationSettlementState('2026-08', 'zus', signupTuesday, { amount: 1600, now: new Date('2026-09-22T09:00:00Z') }).isSettled,
    true
  );
});

test('KSeF cost XML without <Zaplacono> stays unpaid globally until user opts seller into prepaidSellers', () => {
  const sampleGoogleXml = `<?xml version="1.0" encoding="UTF-8"?>
  <Faktura xmlns="http://crd.gov.pl/wzor/2023/06/29/12648/">
    <Naglowek><DataWytworzeniaFa>2026-11-01T08:15:00Z</DataWytworzeniaFa></Naglowek>
    <Podmiot1><DaneIdentyfikacyjne><NIP>5252822767</NIP><Nazwa>Google Cloud Poland Sp. z o.o.</Nazwa></DaneIdentyfikacyjne></Podmiot1>
    <Podmiot2><DaneIdentyfikacyjne><NIP>1234563218</NIP><Nazwa>ACME TEST JDG</Nazwa></DaneIdentyfikacyjne></Podmiot2>
    <Fa>
      <KodWaluty>PLN</KodWaluty>
      <P_1>2026-11-01</P_1>
      <P_2>GCPLD0005312672</P_2>
      <P_13_1>10.08</P_13_1>
      <P_14_1>2.32</P_14_1>
      <P_15>12.40</P_15>
      <RodzajFaktury>VAT</RodzajFaktury>
      <FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Google Workspace / Cloud</P_7><P_9A>10.08</P_9A><P_11>10.08</P_11><P_12>23</P_12></FaWiersz>
      <Platnosc><RachunekBankowy><NrRB>PL10103015080000000819654002</NrRB></RachunekBankowy></Platnosc>
    </Fa>
  </Faktura>`;
  const parsed = parseKsefXml(sampleGoogleXml, '5252822767-20261101-77A5E60000B0-5A', 'Subject2');
  // Globally neutral: never assume paid when KSeF omits <Zaplacono>
  assert.equal(parsed.isPaid, false);
  assert.equal(isSellerPrepaid(parsed, []), false);

  // Once user marks seller as Prepaid, matches all invoices from that seller NIP (and removes cleanly)
  const rules = upsertPrepaidSeller([], parsed);
  assert.equal(rules.length, 1);
  assert.equal(isSellerPrepaid({ sellerNip: 'PL 525-282-27-67', sellerName: 'Google Cloud Poland' }, rules), true);
  assert.equal(isSellerPrepaid({ sellerNip: '1111111111', sellerName: 'Other Vendor' }, rules), false);

  const afterRemove = removePrepaidSeller(rules, { sellerNip: '5252822767' });
  assert.equal(isSellerPrepaid(parsed, afterRemove), false);
});


test('Wakacje składkowe supports multi-year selections (2026-12 and 2027-01) and getSystemSecret encrypts CEIDG_API_TOKEN at rest', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { isWakacjeSkladkoweForMonth, isSocialExemptForMonth } = await import('../../frontend/src/utils/taxCalculator.js');
  const { getSystemSecret, isEncryptedEnvelope } = await import('../utils/cryptoVault.js');

  const multiYearSettings = { wakacjeSkladkoweMonth: '2026-12, 2027-01' };
  assert.equal(isWakacjeSkladkoweForMonth(multiYearSettings, '2026-12'), true);
  assert.equal(isSocialExemptForMonth(multiYearSettings, '2026-12'), true);
  assert.equal(isWakacjeSkladkoweForMonth(multiYearSettings, '2027-01'), true);
  assert.equal(isSocialExemptForMonth(multiYearSettings, '2027-01'), true);
  assert.equal(isWakacjeSkladkoweForMonth(multiYearSettings, '2027-02'), false);

  const tmpVault = path.join(os.tmpdir(), `sys_secrets_test_${Date.now()}.json`);
  try {
    process.env.TEST_CEIDG_TOK = 'eyJ_sample_secret_token_123';
    const firstRead = getSystemSecret('TEST_CEIDG_TOK', tmpVault);
    assert.equal(firstRead, 'eyJ_sample_secret_token_123');

    const rawOnDisk = fs.readFileSync(tmpVault, 'utf8');
    assert.equal(isEncryptedEnvelope(rawOnDisk), true, 'Secret on disk must be AES-256-GCM encrypted (enc:v1:...)');
    assert.equal(rawOnDisk.includes('eyJ_sample_secret_token_123'), false, 'Plaintext token must never appear on disk');

    delete process.env.TEST_CEIDG_TOK;
    const vaultOnlyRead = getSystemSecret('TEST_CEIDG_TOK', tmpVault);
    assert.equal(vaultOnlyRead, 'eyJ_sample_secret_token_123');
  } finally {
    if (fs.existsSync(tmpVault)) fs.unlinkSync(tmpVault);
  }
});

test('P1-15: taxScheduler getAdjustedDeadlineYmd shifts weekends and Polish public holidays', async () => {
  const { getAdjustedDeadlineYmd } = await import('../taxScheduler.js');
  // Nov 2026 VAT due Dec 25, 2026 (Christmas Friday) + Dec 26 (Sat) + Dec 27 (Sun) -> Mon 2026-12-28
  assert.equal(getAdjustedDeadlineYmd(2026, 11, 25), '2026-12-28');
  // Dec 2025 PIT/ZUS due Jan 20, 2026 (Tuesday) -> 2026-01-20
  assert.equal(getAdjustedDeadlineYmd(2025, 12, 20), '2026-01-20');
  // May 2026 PIT/ZUS due Jun 20, 2026 (Saturday) -> Mon 2026-06-22
  assert.equal(getAdjustedDeadlineYmd(2026, 5, 20), '2026-06-22');
});
