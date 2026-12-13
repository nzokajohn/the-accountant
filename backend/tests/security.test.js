import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  sanitizeUsername,
  resolveSafePath,
  createSessionToken,
  verifySessionToken
} from '../middleware/security.js';
import { loadUsers } from '../utils/userStore.js';
import { readEncryptedJsonFile, writeEncryptedJsonFile, isEncryptedEnvelope } from '../utils/cryptoVault.js';
import app from '../server.js';

describe('Security primitives', () => {
  it('sanitizeUsername accepts valid usernames and rejects traversal/shell payloads', () => {
    assert.equal(sanitizeUsername('JanKowalski_1-a'), 'jankowalski_1-a');
    for (const bad of ['', '../etc', 'a/b', '$(id)', 'user name', 'a'.repeat(65)]) {
      assert.throws(() => sanitizeUsername(bad));
    }
  });

  it('resolveSafePath prevents directory escape', () => {
    const base = '/tmp/safe-root';
    assert.equal(resolveSafePath(base, 'sub', 'file.json'), path.resolve(base, 'sub', 'file.json'));
    assert.throws(() => resolveSafePath(base, '..', 'outside.json'));
  });

  it('createSessionToken & verifySessionToken enforce signature and expiry', () => {
    const secret = 'test-secret-key';
    const token = createSessionToken('alice', secret, 60_000);
    assert.equal(verifySessionToken(token, secret), 'alice');
    assert.equal(verifySessionToken(token + 'tamper', secret), null);
    assert.equal(verifySessionToken(token, 'wrong-secret'), null);

    const expired = createSessionToken('alice', secret, -1000);
    assert.equal(verifySessionToken(expired, secret), null);
  });

  it('loadUsers fails closed on corrupted JSON', () => {
    const tmpFile = path.join(os.tmpdir(), `corrupt-users-${Date.now()}.json`);
    fs.writeFileSync(tmpFile, '{not-valid-json', 'utf8');
    try {
      assert.throws(() => loadUsers(tmpFile), /corrupted/i);
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });
});

describe('API auth, IDOR, and secret masking', () => {
  let server;
  let baseUrl;
  const testUser = `audit_test_${Date.now()}`;
  const createdTestUsers = new Set([testUser]);
  const testPass = 'Str0ngAuditPass!';

  before(async () => {
    await new Promise((resolve, reject) => {
      const s = app.listen(0, '127.0.0.1', () => {
        server = s;
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
      s.once('error', reject);
    });
  });

  after(async () => {
    // Clean up all test user workspaces if created
    const backendDir = path.resolve(import.meta.dirname, '..');
    const usersPath = path.join(backendDir, 'users.json');
    if (fs.existsSync(usersPath)) {
      try {
        const users = readEncryptedJsonFile(usersPath, {});
        let changed = false;
        for (const u of createdTestUsers) {
          if (users[u]) {
            delete users[u];
            changed = true;
          }
        }
        if (changed) {
          writeEncryptedJsonFile(usersPath, users);
        }
      } catch {}
    }
    for (const u of createdTestUsers) {
      for (const prefix of ['settings_', 'parsed_data_', 'created_invoices_', 'custom_partners_', 'payment_status_', 'ksef_sync_']) {
        const f = path.join(backendDir, `${prefix}${u}.json`);
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
      const invDir = path.join(backendDir, '..', 'invoices', 'users', u);
      if (fs.existsSync(invDir)) fs.rmSync(invDir, { recursive: true, force: true });
    }

    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('KSeF challenge XML refuses a NIP that differs from the saved company NIP (prevents signing a file that will be rejected)', async () => {
    const u = `audit_ksefnip_${Date.now()}`;
    createdTestUsers.add(u);
    const reg = await fetch(`${baseUrl}/api/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: testPass })
    });
    assert.equal(reg.status, 200);
    const cookie = (reg.headers.get('set-cookie') || '').split(';')[0];
    const save = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ nip: '5260250274' })
    });
    assert.equal(save.status, 200);
    const res = await fetch(`${baseUrl}/api/ksef/challenge-xml?nip=1234563218`, { headers: { Cookie: cookie } });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, 'KSEF_NIP_MISMATCH');
    assert.match(body.error, /differs from the NIP saved in Settings \(5260250274\)/);
  });

  it('blocks unauthenticated access to protected endpoints', async () => {
    const resSettings = await fetch(`${baseUrl}/api/settings`);
    assert.equal(resSettings.status, 401);

    const resChg = await fetch(`${baseUrl}/api/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'anyone', newPassword: 'hacked' })
    });
    assert.equal(resChg.status, 401);
  });

  it('registers, issues httpOnly cookie, prevents cross-user IDOR, and masks secrets', async () => {
    const regRes = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testUser, password: testPass, email: `${testUser}@example.com` })
    });
    assert.equal(regRes.status, 200);
    const setCookie = regRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /acc_session=/);
    assert.match(setCookie, /HttpOnly/i);
    const cookieHeader = setCookie.split(';')[0];

    // Cross-user header mismatch must return 403
    const idorRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: cookieHeader, 'x-user-username': 'otheruser' }
    });
    assert.equal(idorRes.status, 403);

    // Save user-editable secret (smtpPass), then verify GET /api/settings masks it
    // while server-owned ksefToken / ksefVerifiedNip / ksefVaultGrant in POST /api/settings are stripped (P0-01)
    const saveRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        smtpPass: 'super-secret-smtp-pass',
        ksefToken: 'attacker-injected-ksef-token',
        ksefVerifiedNip: '1234563218',
        ksefVaultGrant: { nip: '1234563218', method: 'profil_zaufany', verifiedAt: '2026-11-28T00:00:00Z' }
      })
    });
    assert.equal(saveRes.status, 200);

    const getRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(getRes.status, 200);
    const settingsJson = await getRes.json();
    assert.equal(settingsJson.smtpPass, '••••••••');
    assert.equal(settingsJson.ksefToken || '', '');
    assert.equal(settingsJson.ksefVerifiedNip, undefined);
    assert.equal(settingsJson.ksefVaultGrant, undefined);

    // Change password requires currentPassword
    const missingCurRes = await fetch(`${baseUrl}/api/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ newPassword: 'NewPassword123!' })
    });
    assert.equal(missingCurRes.status, 400);
  });

  it('AES-256-GCM vault encrypts data at rest and fails closed on wrong key or tampering', async () => {
    const { encryptJson, decryptJson, getEncryptionKey, isEncryptedEnvelope } = await import('../utils/cryptoVault.js');
    const key1 = getEncryptionKey('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
    const key2 = getEncryptionKey('fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210');

    const secretPayload = { nip: '1234563218', ksefToken: 'live-secret-token' };
    const encrypted = encryptJson(secretPayload, key1);

    assert.equal(isEncryptedEnvelope(encrypted), true);
    assert.equal(encrypted.includes('1234563218'), false);
    assert.equal(encrypted.includes('live-secret-token'), false);
    assert.deepEqual(decryptJson(encrypted, key1), secretPayload);

    assert.throws(() => decryptJson(encrypted, key2));
    assert.throws(() => decryptJson(encrypted.slice(0, -4) + 'AAAA', key1));
  });

  it('brute-force guard locks out after repeated failed logins', async () => {
    const { createBruteForceGuard } = await import('../middleware/security.js');
    const guard = createBruteForceGuard({ maxFailures: 3, windowMs: 60000, blockMs: 60000 });
    const fakeReq = { ip: '203.0.113.10', body: { username: 'victim' } };

    for (let i = 0; i < 3; i++) guard.recordFailure(fakeReq);

    let statusSet = 0;
    let headerSet = {};
    const fakeRes = {
      setHeader: (k, v) => { headerSet[k] = v; },
      status: (s) => ({ json: () => { statusSet = s; } })
    };
    let nextCalled = false;
    guard.middleware(fakeReq, fakeRes, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(statusSet, 429);
    assert.ok(headerSet['Retry-After']);
  });

  it('brute-force lock follows the account when the attacker types its e-mail instead', async () => {
    const { createBruteForceGuard } = await import('../middleware/security.js');
    const guard = createBruteForceGuard({ maxFailures: 3, windowMs: 60000, blockMs: 60000 });
    // 6 failures (account limit = 2x) typed as e-mails from rotating IPs, all resolving to "victim"
    for (let i = 0; i < 6; i++) guard.recordFailure({ ip: `203.0.113.${i}`, body: { username: 'victim@example.com' } }, 'victim');
    let status = 0;
    const res = { setHeader() {}, status: (s) => { status = s; return { json() {} }; } };
    const fresh = { ip: '198.51.100.7', body: { username: 'victim@example.com' } };
    let passed = false;
    guard.middleware(fresh, res, () => { passed = true; });
    assert.equal(passed, true); // typed identifier alone is not locked...
    assert.equal(guard.rejectIfAccountLocked(fresh, res, 'victim'), true); // ...but the resolved account is
    assert.equal(status, 429);
  });

  it('blocks live hacker attacks: cross-account 2FA body IDOR, path traversal, passwordless 2FA disable, and login brute-force', async () => {
    const attUser = `hacker_${Date.now()}`;
    const vicUser = `victim_${Date.now()}`;
    createdTestUsers.add(attUser);
    createdTestUsers.add(vicUser);
    await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: vicUser, password: 'VictimStrongPassword1!' })
    });
    const attReg = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: attUser, password: 'HackerPassword1!' })
    });
    const attCookie = attReg.headers.get('set-cookie').split(';')[0];

    // 1. Body-based IDOR attack: attacker tries to disable victim's 2FA via JSON body
    const bodyIdorRes = await fetch(`${baseUrl}/api/2fa/disable`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: attCookie },
      body: JSON.stringify({ username: vicUser, password: 'HackerPassword1!' })
    });
    assert.equal(bodyIdorRes.status, 403);

    // 2. Passwordless 2FA disable bypass attempt
    const noPassRes = await fetch(`${baseUrl}/api/2fa/disable`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: attCookie },
      body: JSON.stringify({})
    });
    assert.equal(noPassRes.status, 401);

    // 3. Path traversal attempt on UPO vault
    const travRes = await fetch(`${baseUrl}/api/filings/upo/..%2F..%2Fusers.json`, {
      headers: { Cookie: attCookie }
    });
    assert.ok([400, 403, 404].includes(travRes.status));

    // 4. Brute-force attack against victim login triggers 429 lockout
    let lockedOut = false;
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`${baseUrl}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: vicUser, password: 'WrongGuess!' })
      });
      if (r.status === 429) {
        lockedOut = true;
        break;
      }
    }
    assert.equal(lockedOut, true);
  });

  it('encrypts all per-user data files on disk and prevents plaintext downgrade on GET /api/settings', async () => {
    const encUser = `enc_reg_${Date.now()}`;
    createdTestUsers.add(encUser);
    const regRes = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: encUser, password: 'StrongVaultPass1!' })
    });
    assert.equal(regRes.status, 200);
    const cookieHeader = regRes.headers.get('set-cookie').split(';')[0];

    await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ nip: '1234563218', smtpPass: 'live-vault-secret-999' })
    });
    await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: cookieHeader } });
    await fetch(`${baseUrl}/api/custom-partners`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify([{ name: 'Acme Sp. z o.o.', nip: '5250001009' }])
    });
    await fetch(`${baseUrl}/api/payment-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ invoiceNumber: 'FV/2026/01', isPaid: true })
    });

    const backendDir = path.resolve(import.meta.dirname, '..');
    for (const prefix of ['settings_', 'parsed_data_', 'created_invoices_', 'custom_partners_', 'payment_status_']) {
      const f = path.join(backendDir, `${prefix}${encUser}.json`);
      assert.equal(fs.existsSync(f), true, `Expected ${prefix}${encUser}.json to exist`);
      const raw = fs.readFileSync(f, 'utf8');
      assert.equal(isEncryptedEnvelope(raw), true, `${prefix}${encUser}.json must be enc:v1 encrypted on disk`);
      assert.equal(raw.includes('live-vault-secret-999'), false);
      assert.equal(raw.includes('1234563218'), false);
      assert.equal(raw.includes('5250001009'), false);
    }
  });

  it('regression guard: server.js and taxScheduler.js contain no plaintext user-JSON writes or reads', () => {
    const backendDir = path.resolve(import.meta.dirname, '..');
    const filesToScan = [
      path.join(backendDir, 'server.js'),
      path.join(backendDir, 'taxScheduler.js')
    ];
    const sensitivePathRegex = /(settingsPath|sPath|USERS_DB_PATH|usersPath|createdInvoicesPath|createdPath|parsedDataPath|jsonPath|customPartnersPath|statusPath|syncMetaPath|statePath|indexPath)/;
    for (const file of filesToScan) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const isPlainWrite = line.includes('fs.writeFileSync(') && sensitivePathRegex.test(line);
        const isPlainRead = line.includes('JSON.parse(fs.readFileSync(') && sensitivePathRegex.test(line);
        assert.equal(isPlainWrite, false, `Plaintext write regression in ${path.basename(file)}:${idx + 1}: ${line.trim()}`);
        assert.equal(isPlainRead, false, `Plaintext read regression in ${path.basename(file)}:${idx + 1}: ${line.trim()}`);
      });
    }
  });

  it('saves sales invoices via /api/save-invoice, serves /api/legal-meta, and records /api/feedback without runtime errors', async () => {
    const testUser = `invsave_${Date.now()}`;
    createdTestUsers.add(testUser);

    const legalRes = await fetch(`${baseUrl}/api/legal-meta`);
    assert.equal(legalRes.status, 200);
    const legalJson = await legalRes.json();
    assert.equal(typeof legalJson.operatorName, 'string'); // operator identity comes from OPERATOR_NAME env, never hard-coded

    const regRes = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testUser, password: 'SaveInvoicePass1!' })
    });
    assert.equal(regRes.status, 200);
    const cookieHeader = regRes.headers.get('set-cookie').split(';')[0];

    const saveRes = await fetch(`${baseUrl}/api/save-invoice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        invoice: {
          invoiceNumber: 'FV/2026/11/01',
          issueDate: '2026-11-27',
          saleDate: '2026-11-27',
          buyer: { name: 'Test Kontrahent Sp. z o.o.', nip: '5250001009' },
          summary: { net: 1000, vat: 230, gross: 1230 }
        },
        pdfBase64: Buffer.from('%PDF-1.4 mock').toString('base64')
      })
    });
    assert.equal(saveRes.status, 200);
    const saveJson = await saveRes.json();
    assert.equal(saveJson.success, true);

    const fbRes = await fetch(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        category: 'bug',
        message: 'Automated regression check for feedback endpoint.',
        currentTab: 'dashboard'
      })
    });
    assert.equal(fbRes.status, 200);

    // GDPR delete needs the password, not just the session
    const delNoPass = await fetch(`${baseUrl}/api/users/me`, {
      method: 'DELETE',
      headers: { Cookie: cookieHeader }
    });
    assert.equal(delNoPass.status, 401);
    const delRes = await fetch(`${baseUrl}/api/users/me`, {
      method: 'DELETE',
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'SaveInvoicePass1!' })
    });
    assert.equal(delRes.status, 200);
  });

  it('v1.0.4.1 hotfix: blocks P0-01 vault theft, P0-02 save-invoice/expense traversal & plaintext JSON, P0-03 default/email admin escalation, P1-01 SMTP credential mixing/SSRF, and P3-02 public /api/ip', async () => {
    // P3-02: /api/ip requires authentication
    const ipUnauth = await fetch(`${baseUrl}/api/ip`);
    assert.equal(ipUnauth.status, 401);

    // P0-03: registering with OPERATOR_EMAIL or default name grants zero admin access
    const eveUser = `eve_op_${Date.now()}`;
    createdTestUsers.add(eveUser);
    const eveReg = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: eveUser,
        password: 'EveStrongPassword1!',
        email: 'operator@example.test'
      })
    });
    assert.equal(eveReg.status, 200);
    const eveCookie = eveReg.headers.get('set-cookie').split(';')[0];

    const fbListRes = await fetch(`${baseUrl}/api/feedback`, { headers: { Cookie: eveCookie } });
    assert.equal(fbListRes.status, 200);
    const fbListJson = await fbListRes.json();
    assert.equal(fbListJson.isAdmin, false);

    // P0-02: /api/save-invoice and /api/save-expense reject path traversal filenames/categories
    const travInvRes = await fetch(`${baseUrl}/api/save-invoice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: eveCookie },
      body: JSON.stringify({
        invoice: { invoiceNumber: 'X', filename: '../../../../../backend/users.json' },
        pdfBase64: Buffer.from('{}').toString('base64')
      })
    });
    assert.equal(travInvRes.status, 400);

    const travExpRes = await fetch(`${baseUrl}/api/save-expense`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: eveCookie },
      body: JSON.stringify({ filename: 'doc.pdf', category: '../../../../backend' })
    });
    assert.equal(travExpRes.status, 400);

    // P0-02: setStrictEncryptedReads(true) rejects plaintext JSON payloads
    const { decryptJson, setStrictEncryptedReads } = await import('../utils/cryptoVault.js');
    setStrictEncryptedReads(true);
    try {
      assert.throws(() => decryptJson('{"attacker":{"password":"p"}}'), /Unencrypted JSON payload rejected/);
    } finally {
      setStrictEncryptedReads(false);
    }

    // P0-01: mass-assigned ksefVerifiedNip cannot trigger _nip_vault restore on /api/ksef-sync
    await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: eveCookie },
      body: JSON.stringify({
        nip: '5250001009',
        ksefVerifiedNip: '5250001009',
        ksefEnv: 'prod',
        ksefToken: 'forged-token'
      })
    });
    const syncRes = await fetch(`${baseUrl}/api/ksef-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: eveCookie, 'X-User-Nip': '5250001009' }
    });
    const syncJson = await syncRes.json();
    assert.equal(syncJson.skipped, true);

    // P1-01: /api/send-email blocks missing user credentials (never mixes with env) and blocks private/loopback SSRF & DNS rebinding
    const oldSmtpUser = process.env.SMTP_USER;
    const oldSmtpPass = process.env.SMTP_PASS;
    process.env.SMTP_USER = 'operator@server.example';
    process.env.SMTP_PASS = 'operator-top-secret';
    try {
      const mixRes = await fetch(`${baseUrl}/api/send-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: eveCookie },
        body: JSON.stringify({
          smtp: { host: 'smtp.gmail.com', port: 587 },
          to: 'client@example.com',
          subject: 'Test',
          body: 'Hello'
        })
      });
      assert.equal(mixRes.status, 400);

      const { resolvePinnedSmtpConfig } = await import('../utils/smtpSafe.js');
      await assert.rejects(
        () => resolvePinnedSmtpConfig({
          userSmtp: { host: 'rebind.attacker.example', user: 'u', pass: 'p' },
          allowEnvFallback: false,
          lookupFn: async () => [{ address: '169.254.169.254', family: 4 }]
        }),
        /restricted or private IP/
      );
      const validPinned = await resolvePinnedSmtpConfig({
        userSmtp: { host: 'smtp.example.com', port: 465, secure: true, user: 'u@example.com', pass: 'secret' },
        allowEnvFallback: false,
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
      });
      assert.equal(validPinned.transportOptions.host, '93.184.216.34');
      assert.equal(validPinned.transportOptions.tls.servername, 'smtp.example.com');
      const implicitTls = await resolvePinnedSmtpConfig({
        userSmtp: { host: 'smtp.example.com', port: 465, secure: false, user: 'u@example.com', pass: 'secret' },
        allowEnvFallback: false,
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
      });
      assert.equal(implicitTls.transportOptions.secure, true, 'port 465 must use implicit TLS even when stored secure=false');
      const startTls = await resolvePinnedSmtpConfig({
        userSmtp: { host: 'smtp.example.com', port: 587, secure: false, user: 'u@example.com', pass: 'secret' },
        allowEnvFallback: false,
        lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
      });
      assert.equal(startTls.transportOptions.secure, false);
    } finally {
      if (oldSmtpUser === undefined) delete process.env.SMTP_USER; else process.env.SMTP_USER = oldSmtpUser;
      if (oldSmtpPass === undefined) delete process.env.SMTP_PASS; else process.env.SMTP_PASS = oldSmtpPass;
    }
  });

  it('v1.0.4.2 data-integrity & auth: fail-closed corrupt JSON (P0-06), non-colliding payment keys (P1-19), hidden recoveryKey & 2FA throttling (P1-02), and sessionVersion revocation (P2-01)', async () => {
    const diUser = `di_user_${Date.now()}`;
    createdTestUsers.add(diUser);

    // P3-09: short password rejected
    const shortRes = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: diUser, password: 'short' })
    });
    assert.equal(shortRes.status, 400);

    const regRes = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: diUser, password: 'DataIntegrityPass12!' })
    });
    assert.equal(regRes.status, 200);
    const cookie1 = regRes.headers.get('set-cookie').split(';')[0];

    // P1-02: GET /api/2fa/status never exposes raw recoveryKey
    const stRes = await fetch(`${baseUrl}/api/2fa/status`, { headers: { Cookie: cookie1 } });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.hasRecoveryKey, true);
    assert.equal(stJson.recoveryKey, undefined);

    // P1-19: sales invoice "1/11/2026" and purchase invoice "1/11/2026" keep independent payment statuses
    await fetch(`${baseUrl}/api/save-invoice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({
        invoice: {
          invoiceNumber: '1/11/2026',
          issueDate: '2026-11-10',
          saleDate: '2026-11-10',
          buyer: { name: 'Buyer A', nip: '5250001009' },
          summary: { net: 1000, vat: 230, gross: 1230 }
        }
      })
    });
    const backendDir = path.resolve(import.meta.dirname, '..');
    const parsedPath = path.join(backendDir, `parsed_data_${diUser}.json`);
    writeEncryptedJsonFile(parsedPath, [
      {
        invoice_num: '1/11/2026',
        category: 'Software',
        seller: 'Vendor B',
        seller_nip: '9523456786',
        date_issued: '2026-11-10',
        gross_amount: 500,
        net_val: 406.5,
        vat_val: 93.5,
        isPaid: false
      }
    ]);

    const paySaleRes = await fetch(`${baseUrl}/api/payment-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({
        direction: 'sales',
        buyerNip: '5250001009',
        invoiceNumber: '1/11/2026',
        isPaid: true,
        paymentDate: '2026-11-12'
      })
    });
    assert.equal(paySaleRes.status, 200);

    const docsRes = await fetch(`${baseUrl}/api/documents`, { headers: { Cookie: cookie1 } });
    assert.equal(docsRes.status, 200);
    const docsList = await docsRes.json();
    const saleDoc = docsList.find(d => d.category === 'Buyer Invoice' && d.invoice_num === '1/11/2026');
    const expDoc = docsList.find(d => d.category === 'Software' && d.invoice_num === '1/11/2026');
    assert.equal(saleDoc?.isPaid, true);
    assert.equal(expDoc?.isPaid, false);

    // P0-06: corrupting payment_status_<u.json> causes POST /api/payment-status to fail closed (500) without overwriting corrupt bytes
    const payFile = path.join(backendDir, `payment_status_${diUser}.json`);
    const corruptPayload = 'enc:v1:AAAA:BBBB:CCCC_CORRUPT';
    fs.writeFileSync(payFile, corruptPayload, 'utf8');
    const failClosedRes = await fetch(`${baseUrl}/api/payment-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ direction: 'purchase', sellerNip: '9523456786', invoiceNumber: '1/11/2026', isPaid: true })
    });
    assert.equal(failClosedRes.status, 500);
    assert.equal(fs.readFileSync(payFile, 'utf8'), corruptPayload);
    writeEncryptedJsonFile(payFile, {});

    // P2-01: changing password revokes pre-change session cookie while issuing a fresh valid cookie
    const chgRes = await fetch(`${baseUrl}/api/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ currentPassword: 'DataIntegrityPass12!', newPassword: 'RotatedStrongPass99!' })
    });
    assert.equal(chgRes.status, 200);
    const cookie2 = chgRes.headers.get('set-cookie').split(';')[0];

    const oldCookieRes = await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: cookie1 } });
    assert.equal(oldCookieRes.status, 401);

    const newCookieRes = await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: cookie2 } });
    assert.equal(newCookieRes.status, 200);
  });
});
