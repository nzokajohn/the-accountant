import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { encryptPlainFilesUnder, readEncryptedFile, writeEncryptedFile, sendStoredFileAsAttachment } from '../utils/cryptoVault.js';
import { resolveKsefEnv, getKsefQrHost } from '../ksef.js';

test('document files are encrypted at rest, migrated once, and read back intact', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'filevault-'));
  try {
    const legacy = path.join(dir, 'sales', 'ksef_xmls', 'a.xml');
    fs.mkdirSync(path.dirname(legacy), { recursive: true });
    fs.writeFileSync(legacy, '<Faktura>Zażółć</Faktura>');
    assert.equal(readEncryptedFile(legacy).toString(), '<Faktura>Zażółć</Faktura>'); // legacy plaintext still readable
    assert.equal(encryptPlainFilesUnder(dir), 1);
    assert.equal(encryptPlainFilesUnder(dir), 0); // idempotent
    assert.ok(!fs.readFileSync(legacy).includes('Faktura'));
    assert.equal(fs.statSync(legacy).mode & 0o777, 0o600);
    assert.equal(readEncryptedFile(legacy).toString(), '<Faktura>Zażółć</Faktura>');

    const pdf = path.join(dir, 'x.pdf');
    writeEncryptedFile(pdf, Buffer.from('%PDF-1.7 test'));
    const raw = fs.readFileSync(pdf);
    raw[raw.length - 1] ^= 1; // tamper
    fs.writeFileSync(pdf, raw);
    assert.throws(() => readEncryptedFile(pdf), /integrity/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stored files are always served as sandboxed downloads with a safe type', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'filevault-'));
  try {
    const f = path.join(dir, 'p_t_x.html');
    writeEncryptedFile(f, '<script>alert(1)</script>');
    const headers = {};
    let body;
    const res = { setHeader: (k, v) => { headers[k.toLowerCase()] = v; }, attachment: (n) => { headers['content-disposition'] = `attachment; filename="${n}"`; }, send: (b) => { body = b; return res; } };
    sendStoredFileAsAttachment(res, f);
    assert.equal(headers['content-type'], 'application/octet-stream');
    assert.equal(headers['content-security-policy'], 'sandbox');
    assert.match(headers['content-disposition'], /^attachment/);
    assert.equal(body.toString(), '<script>alert(1)</script>');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('one KSeF environment rule: production is always prod, elsewhere first valid choice wins', () => {
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';
    assert.equal(resolveKsefEnv('test', 'demo'), 'test');
    assert.equal(resolveKsefEnv('', 'demo'), 'demo');
    assert.equal(resolveKsefEnv('bogus', undefined), 'prod');
    assert.equal(getKsefQrHost('test'), 'https://qr-test.ksef.mf.gov.pl');
    process.env.NODE_ENV = 'production';
    assert.equal(resolveKsefEnv('test'), 'prod');
    assert.equal(getKsefQrHost('test'), 'https://qr.ksef.mf.gov.pl');
  } finally {
    process.env.NODE_ENV = prev;
  }
});
