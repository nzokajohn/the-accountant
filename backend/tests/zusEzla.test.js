import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import zlib from 'zlib';
import {
  extractZipEntries,
  parseEzlaXml,
  parseEzlaCsv,
  parseEzlaPdfText,
  parseEzlaBuffer,
  mergeSickLeavePeriods,
  fetchPueZusEzlaReports
} from '../utils/zusEzla.js';
import { sanitizeClientSettingsForAccountant } from '../utils/accountantStore.js';

// Helper to build a genuine WinZip AE-2 AES-256 encrypted ZIP archive in-memory for testing
function buildWinZipAes256Zip(entries, password) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const plainBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const deflated = zlib.deflateRawSync(plainBuf);

    // AES-256: keyLen=32, saltLen=16
    const salt = crypto.randomBytes(16);
    const derived = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, 1000, 66, 'sha1');
    const encKey = derived.subarray(0, 32);
    const hmacKey = derived.subarray(32, 64);
    const pwdVerify = derived.subarray(64, 66);

    const ciphertext = Buffer.allocUnsafe(deflated.length);
    const counter = Buffer.alloc(16);
    counter[0] = 1;
    for (let pos = 0; pos < deflated.length; pos += 16) {
      const cipher = crypto.createCipheriv('aes-256-ecb', encKey, null);
      cipher.setAutoPadding(false);
      const ks = cipher.update(counter);
      const end = Math.min(16, deflated.length - pos);
      for (let i = 0; i < end; i++) ciphertext[pos + i] = deflated[pos + i] ^ ks[i];
      for (let j = 0; j < 16; j++) {
        counter[j] = (counter[j] + 1) & 0xff;
        if (counter[j] !== 0) break;
      }
    }
    const authCode = crypto.createHmac('sha1', hmacKey).update(ciphertext).digest().subarray(0, 10);
    const payload = Buffer.concat([salt, pwdVerify, ciphertext, authCode]);

    // Extra field 0x9901 (WinZip AE-2, AES-256=3, actual method=8 deflate)
    const extra = Buffer.alloc(11);
    extra.writeUInt16LE(0x9901, 0);
    extra.writeUInt16LE(7, 2);
    extra.writeUInt16LE(2, 4); // AE-2
    extra.write('AE', 6, 'ascii');
    extra.writeUInt8(3, 8); // AES-256
    extra.writeUInt16LE(8, 9); // Deflate

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(51, 4);
    lfh.writeUInt16LE(0x0001, 6); // encrypted
    lfh.writeUInt16LE(99, 8); // WinZip AES
    lfh.writeUInt32LE(0, 14); // CRC=0 for AE-2
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(plainBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(extra.length, 28);

    localParts.push(lfh, nameBuf, extra, payload);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(51, 4);
    cdh.writeUInt16LE(51, 6);
    cdh.writeUInt16LE(0x0001, 8);
    cdh.writeUInt16LE(99, 10);
    cdh.writeUInt32LE(0, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(plainBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(extra.length, 30);
    cdh.writeUInt32LE(offset, 42);

    cdParts.push(cdh, nameBuf, extra);
    offset += lfh.length + nameBuf.length + extra.length + payload.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

const SAMPLE_EZLA_XML = `<?xml version="1.0" encoding="UTF-8"?>
<raportEzla>
  <dokumentyEzla>
    <daneDokumentu>
      <seria>ZZ</seria>
      <numer>101001</numer>
      <status>Wystawione</status>
      <okresZwolnienia>
        <dataOd>2026-06-01</dataOd>
        <dataDo>2026-06-10</dataDo>
      </okresZwolnienia>
      <czyAnulowane>Nie</czyAnulowane>
    </daneDokumentu>
  </dokumentyEzla>
  <dokumentyEzla>
    <daneDokumentu>
      <seria>AA</seria>
      <numer>202002</numer>
      <status>Anulowane</status>
      <okresZwolnienia>
        <dataOd>2026-07-02</dataOd>
        <dataDo>2026-07-05</dataDo>
      </okresZwolnienia>
      <czyAnulowane>Tak</czyAnulowane>
    </daneDokumentu>
  </dokumentyEzla>
</raportEzla>`;

test('parseEzlaXml extracts active and cancelled ZUS e-ZLA documents', () => {
  const records = parseEzlaXml(SAMPLE_EZLA_XML);
  assert.equal(records.length, 2);
  assert.equal(records[0].certificateNumber, 'ZZ101001');
  assert.equal(records[0].start, '2026-06-01');
  assert.equal(records[0].end, '2026-06-10');
  assert.equal(records[0].status, 'active');
  assert.equal(records[0].benefitCode, '313');

  assert.equal(records[1].certificateNumber, 'AA202002');
  assert.equal(records[1].status, 'cancelled');
});

test('parseEzlaCsv extracts PUE ZUS semicolon CSV with DD.MM.YYYY dates', () => {
  const csv = [
    'Seria;Numer;Status;Data od;Data do;Rodzaj zwolnienia',
    'AB;554433;Wystawione;05.05.2026;14.05.2026;Zasiłek chorobowy',
    'CD;998877;Wystawione;20.05.2026;25.05.2026;Wypadek przy pracy'
  ].join('\n');
  const records = parseEzlaCsv(csv);
  assert.equal(records.length, 2);
  assert.equal(records[0].certificateNumber, 'AB554433');
  assert.equal(records[0].start, '2026-05-05');
  assert.equal(records[0].end, '2026-05-14');
  assert.equal(records[0].benefitCode, '313');
  assert.equal(records[1].certificateNumber, 'CD998877');
  assert.equal(records[1].benefitCode, '314');
});

test('parseEzlaPdfText extracts certificate number and date span from PUE PDF text', () => {
  const text = 'ZUS Zaświadczenie lekarskie e-ZLA Seria i numer: ZX 7766554 Okres niezdolności do pracy: od 03.08.2026 do 12.08.2026';
  const records = parseEzlaPdfText(text);
  assert.equal(records.length, 1);
  assert.equal(records[0].certificateNumber, 'ZX7766554');
  assert.equal(records[0].start, '2026-08-03');
  assert.equal(records[0].end, '2026-08-12');
});

test('extractZipEntries decrypts WinZip AES-256 e-ZLA ZIP and rejects wrong passwords', async () => {
  const zipBuf = buildWinZipAes256Zip([{ name: 'raport_ezla.xml', content: SAMPLE_EZLA_XML }], 'ZusSecretZip!2026');

  // Wrong password fails closed
  assert.throws(
    () => extractZipEntries(zipBuf, 'WrongPass'),
    (err) => err.code === 'WRONG_ZIP_PASSWORD'
  );
  // Missing password fails closed
  assert.throws(
    () => extractZipEntries(zipBuf, ''),
    (err) => err.code === 'ZIP_PASSWORD_REQUIRED'
  );

  // Correct password parses XML inside
  const parsed = await parseEzlaBuffer({
    buffer: zipBuf,
    filename: 'raport_ezla.zip',
    mimeType: 'application/zip',
    zipPassword: 'ZusSecretZip!2026'
  });
  assert.equal(parsed.periods.length, 2);
  assert.equal(parsed.periods[0].certificateNumber, 'ZZ101001');
});

test('fetchPueZusEzlaReports executes B2B SOAP call, decrypts AES-256 ZIP report, and handles error 101', async () => {
  const zipBuf = buildWinZipAes256Zip([{ name: 'ezla.xml', content: SAMPLE_EZLA_XML }], 'ZipPass99!');
  const soapSuccess = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <PobierzRaportyResponse>
      <kod>0</kod>
      <opis>SUKCES</opis>
      <raporty>
        <raport>
          <dataWygenerowania>2026-06-11</dataWygenerowania>
          <zawartosc>${zipBuf.toString('base64')}</zawartosc>
        </raport>
      </raporty>
    </PobierzRaportyResponse>
  </soapenv:Body>
</soapenv:Envelope>`;

  let capturedUrl = '';
  let capturedHeaders = {};
  let capturedBody = '';

  const res = await fetchPueZusEzlaReports({
    login: 'b2b@example.pl',
    servicePass: 'SvcPass!1',
    nip: '123-456-32-18',
    zipPass: 'ZipPass99!',
    dataOd: '2020-01-01', // should be clamped to last 29 days
    fetchImpl: async (url, opts) => {
      capturedUrl = url;
      capturedHeaders = opts.headers;
      capturedBody = opts.body;
      return { ok: true, status: 200, text: async () => soapSuccess };
    }
  });

  assert.ok(capturedUrl.includes('pue.zus.pl:8500'));
  assert.ok(capturedHeaders.Authorization.startsWith('Basic '));
  assert.ok(capturedBody.includes('<nip>1234563218</nip>'));
  assert.ok(!capturedBody.includes('<dataOd>2020-01-01</dataOd>'), 'Old dataOd must be clamped within 30-day ZUS window');
  assert.equal(res.zusCode, '0');
  assert.equal(res.reportCount, 1);
  assert.equal(res.periods.length, 2);
  assert.equal(res.periods[0].source, 'pue_soap');

  // Verify ZUS 101 auth error propagation
  const soapErr101 = `<Envelope><Body><PobierzRaportyResponse><kod>101</kod><opis>Nieprawidłowy login, hasło lub NIP</opis></PobierzRaportyResponse></Body></Envelope>`;
  await assert.rejects(
    () => fetchPueZusEzlaReports({
      login: 'bad@example.pl',
      servicePass: 'wrong',
      nip: '1234563218',
      zipPass: 'ZipPass99!',
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => soapErr101 })
    }),
    (err) => err.code === 'ZUS_CODE_101' && err.status === 401
  );
});

test('mergeSickLeavePeriods preserves manual eligibleForBenefit=false and applies ZUS cancellations', () => {
  const existing = [
    { id: 'ezla_ZZ101001', start: '2026-06-01', end: '2026-06-10', eligibleForBenefit: false, certificateNumber: 'ZZ101001', benefitCode: '313', status: 'active' }
  ];
  const incoming = [
    { id: 'ezla_ZZ101001', start: '2026-06-01', end: '2026-06-10', eligibleForBenefit: true, certificateNumber: 'ZZ101001', benefitCode: '313', status: 'cancelled' },
    { id: 'ezla_NEW99', start: '2026-07-01', end: '2026-07-05', eligibleForBenefit: true, certificateNumber: 'NEW99', benefitCode: '313', status: 'active' }
  ];
  const merged = mergeSickLeavePeriods(existing, incoming);
  assert.equal(merged.periods.length, 2);
  assert.equal(merged.added, 1);
  assert.equal(merged.cancelled, 1);
  const first = merged.periods.find(p => p.certificateNumber === 'ZZ101001');
  assert.equal(first.status, 'cancelled');
  assert.equal(first.eligibleForBenefit, false);
});

test('sanitizeClientSettingsForAccountant strips PUE ZUS credentials but keeps sickLeavePeriods', () => {
  const sanitized = sanitizeClientSettingsForAccountant({
    companyName: 'Test JDG',
    zusEzlaLogin: 'secret@example.pl',
    zusEzlaServicePass: 'supersecret1',
    zusEzlaZipPass: 'supersecret2',
    sickLeavePeriods: [{ id: 'l4_1', start: '2026-06-01', end: '2026-06-05', eligibleForBenefit: true }]
  });
  assert.equal(sanitized.zusEzlaLogin, undefined);
  assert.equal(sanitized.zusEzlaServicePass, undefined);
  assert.equal(sanitized.zusEzlaZipPass, undefined);
  assert.equal(sanitized.sickLeavePeriods.length, 1);
});
