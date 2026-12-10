import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadUsers, saveUsers, patchUsers, patchUsersAsync, invalidateUsersCache } from '../utils/userStore.js';
import { redactPiiString, sanitizeLogMeta } from '../utils/logger.js';

test('patchUsersAsync serializes concurrent async mutations without losing updates', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-lock-'));
  const dbPath = path.join(dir, 'users.json');
  try {
    saveUsers(dbPath, {
      alice: { password: 'scrypt$salt$hash', sessionVersion: 1, passkeys: [] }
    });

    await Promise.all([
      patchUsersAsync(dbPath, async (users) => {
        await new Promise(r => setTimeout(r, 25));
        users.bob = { password: 'scrypt$salt$hash2', sessionVersion: 1 };
        return users;
      }),
      patchUsersAsync(dbPath, async (users) => {
        await new Promise(r => setTimeout(r, 10));
        users.charlie = { password: 'scrypt$salt$hash3', sessionVersion: 1 };
        return users;
      }),
      patchUsersAsync(dbPath, async (users) => {
        users.alice.sessionVersion = 2;
        return users;
      })
    ]);

    invalidateUsersCache(dbPath);
    const finalUsers = loadUsers(dbPath);
    assert.ok(finalUsers.alice && finalUsers.bob && finalUsers.charlie);
    assert.equal(finalUsers.alice.sessionVersion, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loadUsers cache serves fresh clones and fails closed on corrupted vault', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-corrupt-'));
  const dbPath = path.join(dir, 'users.json');
  try {
    saveUsers(dbPath, {
      alice: { password: 'scrypt$salt$hash', sessionVersion: 1 }
    });
    const first = loadUsers(dbPath);
    first.alice.sessionVersion = 999; // Mutating caller's copy must NOT pollute cache
    const second = loadUsers(dbPath);
    assert.equal(second.alice.sessionVersion, 1);

    // Corrupt file externally -> must fail closed (throw), never return {}
    fs.writeFileSync(dbPath, 'enc:v1:CORRUPTED_CIPHERTEXT:BROKEN', 'utf8');
    assert.throws(() => loadUsers(dbPath), /corrupted/i);
    assert.throws(() => patchUsers(dbPath, (u) => u), /Invalid|Malformed|Unsupported|corrupted/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('structured logger redacts NIP, PESEL, IBAN, emails, tokens, and secret keys', () => {
  const scrubbed = redactPiiString(
    'User jan@firma.pl NIP 1234563218 PESEL 90010112345 IBAN PL61109010140000071219812874 Bearer secretToken123'
  );
  assert.ok(!scrubbed.includes('jan@firma.pl'));
  assert.ok(!scrubbed.includes('1234563218'));
  assert.ok(!scrubbed.includes('90010112345'));
  assert.ok(!scrubbed.includes('PL61109010140000071219812874'));
  assert.ok(!scrubbed.includes('secretToken123'));

  const meta = sanitizeLogMeta({
    ksefToken: 'live-token-xyz',
    smtpPass: 'my-pass',
    nested: { authorization: 'Bearer abc', safeCount: 4 }
  });
  assert.equal(meta.ksefToken, '[REDACTED]');
  assert.equal(meta.smtpPass, '[REDACTED]');
  assert.equal(meta.nested.authorization, '[REDACTED]');
  assert.equal(meta.nested.safeCount, 4);
});
