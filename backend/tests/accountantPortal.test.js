import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  requireAuth,
  createSessionToken,
  SESSION_COOKIE_NAME
} from '../middleware/security.js';
import { writeEncryptedJsonFile, setStrictEncryptedReads } from '../utils/cryptoVault.js';
import {
  sanitizeClientSettingsForAccountant,
  createClientInvite,
  acceptClientInvite,
  requestTerminationByClient,
  acceptTerminationByAccountant,
  evaluateCeidgAutoHandoff,
  listIncomingRequestsForAccountant,
  acceptIncomingRequestByAccountant,
  listActiveClientsForAccountant,
  readAccountantLinks
} from '../utils/accountantStore.js';
import { registerAccountantRoutes } from '../routes/accountantRoutes.js';

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'acc-portal-test-'));
}

async function apiJson(baseUrl, route, { method = 'GET', user, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (user) {
    const token = createSessionToken(user);
    headers.Cookie = `${SESSION_COOKIE_NAME}=${token}`;
    headers['x-user-username'] = user;
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

test('sanitizeClientSettingsForAccountant strips all secrets while preserving statutory JDG metadata', () => {
  const sanitized = sanitizeClientSettingsForAccountant({
    companyName: 'Alpha IT Sp. JDG',
    nip: '5250001009',
    openingDate: '2024-03-01',
    mainPkd: '62.01.Z',
    pkdCodes: ['62.01.Z', '62.02.Z'],
    sicknessOptIn: true,
    taxScheme: 'ryczalt',
    ryczaltRate: 0.12,
    ksefToken: 'SECRET_KSEF_TOKEN',
    smtpPass: 'SECRET_SMTP_PASS',
    gusApiKey: 'SECRET_GUS',
    geminiApiKey: 'SECRET_GEMINI_KEY',
    twoFactorSecret: 'JBSWY3DPEHPK3PXP',
    recoveryKey: 'ACC-1111-2222-3333-4444',
    customSecretField: 'SHOULD_STRIP'
  });

  assert.equal(sanitized.companyName, 'Alpha IT Sp. JDG');
  assert.equal(sanitized.openingDate, '2024-03-01');
  assert.deepEqual(sanitized.pkdCodes, ['62.01.Z', '62.02.Z']);
  assert.equal(sanitized.sicknessOptIn, true);
  assert.equal(sanitized.ksefToken, undefined);
  assert.equal(sanitized.smtpPass, undefined);
  assert.equal(sanitized.gusApiKey, undefined);
  assert.equal(sanitized.geminiApiKey, undefined);
  assert.equal(sanitized.twoFactorSecret, undefined);
  assert.equal(sanitized.recoveryKey, undefined);
  assert.equal(sanitized.customSecretField, undefined);
});

test('two-step termination and CEIDG auto-handoff match by NIP, email, or Polish name+surname', () => {
  const tmpDir = makeTmpDir();
  try {
    const users = {
      jdg_one: { username: 'jdg_one', role: 'jdg', email: 'owner1@jdg.pl' },
      acc_a: { username: 'acc_a', role: 'accountant', practiceName: 'Biuro A', email: 'biuroa@tax.pl' },
      acc_b: { username: 'acc_b', role: 'accountant', practiceName: 'Biuro B Kowalska', email: 'anna.kowalska@biurob.pl' }
    };
    writeEncryptedJsonFile(path.join(tmpDir, 'settings_acc_a.json'), {
      companyName: 'Biuro A',
      nip: '1111111111',
      firstName: 'Marek',
      lastName: 'Nowak',
      companyEmail: 'biuroa@tax.pl'
    });
    writeEncryptedJsonFile(path.join(tmpDir, 'settings_acc_b.json'), {
      companyName: 'Biuro B Kowalska',
      nip: '2222222222',
      firstName: 'Anna',
      lastName: 'Żółtowska',
      companyEmail: 'anna.kowalska@biurob.pl'
    });

    // 1. Accountant A invites JDG1 and JDG1 accepts
    const invA = createClientInvite(tmpDir, {
      accountantUsername: 'acc_a',
      accountantFirmName: 'Biuro A',
      accountantNip: '1111111111',
      targetNip: '5250001009'
    });
    acceptClientInvite(tmpDir, {
      token: invA.token,
      clientUsername: 'jdg_one',
      clientSettings: { nip: '5250001009', accountantNip: '1111111111' }
    });

    // 2. While linked to A, JDG1 cannot silently accept B's invite without terminating A first
    const invB = createClientInvite(tmpDir, {
      accountantUsername: 'acc_b',
      accountantFirmName: 'Biuro B Kowalska',
      accountantNip: '2222222222',
      targetNip: '5250001009'
    });
    assert.throws(
      () => acceptClientInvite(tmpDir, { token: invB.token, clientUsername: 'jdg_one', clientSettings: {} }),
      (err) => err.status === 409 && err.code === 'ACTIVE_ACCOUNTANT_EXISTS'
    );

    // 3. CEIDG auto-handoff must NOT trigger while A is still active
    const blockedAuto = evaluateCeidgAutoHandoff(tmpDir, users, {
      clientUsername: 'jdg_one',
      clientSettings: { companyName: 'JDG One', nip: '5250001009', accountantNip: '2222222222' }
    });
    assert.equal(blockedAuto, null);

    // 4. JDG1 sends termination notice to A -> A accepts termination
    const pendingTerm = requestTerminationByClient(tmpDir, {
      clientUsername: 'jdg_one',
      message: 'Switching to local Polish accounting office.'
    });
    assert.equal(pendingTerm.terminationRequested, true);
    assert.equal(pendingTerm.terminationMessage, 'Switching to local Polish accounting office.');

    acceptTerminationByAccountant(tmpDir, { clientUsername: 'jdg_one', accountantUsername: 'acc_a' });
    assert.equal(listActiveClientsForAccountant(tmpDir, 'acc_a').length, 0);

    // 5. While CEIDG still lists A, do NOT re-request A
    const noRepeatA = evaluateCeidgAutoHandoff(tmpDir, users, {
      clientUsername: 'jdg_one',
      clientSettings: { companyName: 'JDG One', nip: '5250001009', accountantNip: '1111111111', accountantSource: 'ceidg' }
    });
    assert.equal(noRepeatA, null);

    // 5b. Unverified manual Settings edit (without accountantSource === 'ceidg') must NOT spoof CEIDG handoff
    const blockedManual = evaluateCeidgAutoHandoff(tmpDir, users, {
      clientUsername: 'jdg_one',
      clientSettings: { companyName: 'JDG One', nip: '5250001009', accountantName: 'Zoltowska Anna' }
    });
    assert.equal(blockedManual, null);

    // 6. CEIDG updates proxy to Accountant B (matched by reversed name without diacritics!)
    const autoReq = evaluateCeidgAutoHandoff(tmpDir, users, {
      clientUsername: 'jdg_one',
      clientSettings: { companyName: 'JDG One', nip: '5250001009', accountantName: 'Zoltowska Anna', accountantSource: 'ceidg' }
    });
    assert.ok(autoReq);
    assert.equal(autoReq.accountantUsername, 'acc_b');
    assert.equal(autoReq.matchedBy, 'name');
    assert.equal(autoReq.source, 'ceidg_auto');

    // Idempotent: calling again does not duplicate
    const autoReq2 = evaluateCeidgAutoHandoff(tmpDir, users, {
      clientUsername: 'jdg_one',
      clientSettings: { companyName: 'JDG One', nip: '5250001009', accountantName: 'Zoltowska Anna', accountantSource: 'ceidg' }
    });
    assert.equal(autoReq2.id, autoReq.id);
    assert.equal(listIncomingRequestsForAccountant(tmpDir, 'acc_b').length, 1);

    // 7. Accountant B accepts -> only an invitation; no access until JDG1 approves it
    const pending = acceptIncomingRequestByAccountant(tmpDir, {
      requestId: autoReq.id,
      accountantUsername: 'acc_b'
    });
    assert.equal(pending.status, 'pending_client_approval');
    assert.equal(listActiveClientsForAccountant(tmpDir, 'acc_b').length, 0);
    const newLink = acceptClientInvite(tmpDir, { token: pending.inviteToken, clientUsername: pending.clientUsername });
    assert.equal(newLink.accountantUsername, 'acc_b');
    assert.equal(newLink.ceidgVerified, false);
    assert.equal(listActiveClientsForAccountant(tmpDir, 'acc_b').length, 1);
    assert.equal(listIncomingRequestsForAccountant(tmpDir, 'acc_b').length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('fail closed on corrupt accountant_links.json', () => {
  const tmpDir = makeTmpDir();
  setStrictEncryptedReads(true);
  try {
    fs.writeFileSync(path.join(tmpDir, 'accountant_links.json'), '{not-valid-encrypted-json', 'utf8');
    assert.throws(() => readAccountantLinks(tmpDir));
  } finally {
    setStrictEncryptedReads(false);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP E2E: strict isolation across 3 JDGs & 2 Accountants, live data sharing, off-app clients, and controlled handover', async () => {
  const tmpDir = makeTmpDir();
  const invDir = path.join(tmpDir, 'invoices');
  fs.mkdirSync(invDir, { recursive: true });

  const users = {
    jdg_alpha: { username: 'jdg_alpha', role: 'jdg', email: 'alpha@jdg.pl' },
    jdg_beta: { username: 'jdg_beta', role: 'jdg', email: 'beta@jdg.pl' },
    jdg_gamma: { username: 'jdg_gamma', role: 'jdg', email: 'gamma@jdg.pl' },
    acc_one: { username: 'acc_one', role: 'accountant', practiceName: 'Biuro One', email: 'one@biuro.pl' },
    acc_two: { username: 'acc_two', role: 'accountant', practiceName: 'Biuro Two', email: 'two@biuro.pl' }
  };

  // Seed JDG & Accountant encrypted settings + documents
  writeEncryptedJsonFile(path.join(tmpDir, 'settings_acc_one.json'), {
    companyName: 'Biuro One',
    nip: '3333333333',
    companyEmail: 'one@biuro.pl'
  });
  writeEncryptedJsonFile(path.join(tmpDir, 'settings_acc_two.json'), {
    companyName: 'Biuro Two',
    nip: '4444444444',
    companyEmail: 'two@biuro.pl'
  });
  writeEncryptedJsonFile(path.join(tmpDir, 'settings_jdg_alpha.json'), {
    companyName: 'Alpha Consulting JDG',
    nip: '5250001009',
    openingDate: '2025-01-15',
    mainPkd: '62.01.Z',
    pkdCodes: ['62.01.Z', '70.22.Z'],
    sicknessOptIn: true,
    taxScheme: 'ryczalt',
    ryczaltRate: 0.12,
    ksefToken: 'TOP_SECRET_KSEF_ALPHA',
    smtpPass: 'TOP_SECRET_SMTP_ALPHA'
  });
  // Seed real production flat-Array format for parsed_data_<user>.json!
  writeEncryptedJsonFile(path.join(tmpDir, 'parsed_data_jdg_alpha.json'), [
    {
      id: 'exp_1',
      filename: 'orlen_2026_11.xml',
      invoice_num: 'FV/COST/1',
      counterparty: 'Orlen S.A.',
      date_issued: '2026-11-10',
      net_pln: 200,
      vat_pln: 46,
      gross_pln: 246,
      category: 'Car',
      expense_category: 'Car'
    }
  ]);
  writeEncryptedJsonFile(path.join(tmpDir, 'created_invoices_jdg_alpha.json'), [
    {
      id: 'inv_1',
      invoiceNumber: '1/11/2026',
      issueDate: '2026-11-28',
      saleDate: '2026-11-28',
      buyer: { name: 'Client Corp', nip: '9999999999' },
      summaryPln: { net: 10000, vat: 2300, gross: 12300 }
    }
  ]);
  writeEncryptedJsonFile(path.join(tmpDir, 'settings_jdg_beta.json'), {
    companyName: 'Beta Studio JDG',
    nip: '5250002008',
    ksefToken: 'TOP_SECRET_KSEF_BETA'
  });

  const app = express();
  app.use(express.json());
  const authMw = requireAuth(undefined, {
    getUserRole: (u) => users[u]?.role || 'jdg'
  });
  app.use('/api', (req, res, next) => {
    if (req.path === '/health' || req.path.startsWith('/invites/preview/')) return next();
    return authMw(req, res, next);
  });
  registerAccountantRoutes(app, {
    baseDir: tmpDir,
    invoicesBaseDir: invDir,
    loadUsers: () => users,
    lookupPkdByNip: null,
    authLimiter: (_req, _res, next) => next()
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Role guards: JDG blocked from accountant portal; Accountant blocked from client routes
    const jdgBlocked = await apiJson(baseUrl, '/api/accountant/clients', { user: 'jdg_alpha' });
    assert.equal(jdgBlocked.status, 403);
    const accBlocked = await apiJson(baseUrl, '/api/client/accountant', { user: 'acc_one' });
    assert.equal(accBlocked.status, 403);

    // 2. Accountant One invites jdg_alpha (by NIP); jdg_alpha sees invite & accepts
    const invRes = await apiJson(baseUrl, '/api/accountant/invites', {
      method: 'POST',
      user: 'acc_one',
      body: { targetNip: '5250001009', clientLabel: 'Alpha' }
    });
    assert.equal(invRes.status, 201);
    const token = invRes.json.invite.token;

    // Public invite preview works without auth
    const prevRes = await apiJson(baseUrl, `/api/invites/preview/${token}`);
    assert.equal(prevRes.status, 200);
    assert.equal(prevRes.json.accountantFirmName, 'Biuro One');

    const clientAccRes = await apiJson(baseUrl, '/api/client/accountant', { user: 'jdg_alpha' });
    assert.equal(clientAccRes.status, 200);
    assert.equal(clientAccRes.json.pendingInvites.length, 1);

    const acceptRes = await apiJson(baseUrl, '/api/client/accountant/accept', {
      method: 'POST',
      user: 'jdg_alpha',
      body: { token }
    });
    assert.equal(acceptRes.status, 200);

    // 3. Isolation check: acc_one sees ONLY jdg_alpha; acc_two sees 0 clients and gets 403 on jdg_alpha
    const rosterOne = await apiJson(baseUrl, '/api/accountant/clients?month=2026-11', { user: 'acc_one' });
    assert.equal(rosterOne.json.linked.length, 1);
    assert.equal(rosterOne.json.linked[0].clientUsername, 'jdg_alpha');

    const rosterTwo = await apiJson(baseUrl, '/api/accountant/clients?month=2026-11', { user: 'acc_two' });
    assert.equal(rosterTwo.json.linked.length, 0);

    const crossAccess = await apiJson(baseUrl, '/api/accountant/clients/jdg_alpha/workspace', { user: 'acc_two' });
    assert.equal(crossAccess.status, 403);
    const unlinkedBeta = await apiJson(baseUrl, '/api/accountant/clients/jdg_beta/workspace', { user: 'acc_one' });
    assert.equal(unlinkedBeta.status, 403);

    // 4. acc_one sees ALL statutory details of jdg_alpha live with secrets stripped
    const wsRes = await apiJson(baseUrl, '/api/accountant/clients/jdg_alpha/workspace', { user: 'acc_one' });
    assert.equal(wsRes.status, 200);
    assert.equal(wsRes.json.settings.openingDate, '2025-01-15');
    assert.deepEqual(wsRes.json.settings.pkdCodes, ['62.01.Z', '70.22.Z']);
    assert.equal(wsRes.json.settings.ksefToken, undefined);
    assert.equal(wsRes.json.settings.smtpPass, undefined);
    assert.equal(wsRes.json.invoices.length, 1);
    assert.equal(wsRes.json.expenses.length, 1);

    // 5. acc_one approves expense & publishes verified monthly PIT/VAT/ZUS -> jdg_alpha sees it immediately
    const patchExp = await apiJson(baseUrl, '/api/accountant/clients/jdg_alpha/expenses/exp_1', {
      method: 'PATCH',
      user: 'acc_one',
      body: {
        category: 'Car',
        vehicleDeduction: 'company_mixed',
        accountantApproved: true,
        monthStr: '2026-11',
        docNote: { flag: 'approved', note: 'Verified 75% KUP' }
      }
    });
    assert.equal(patchExp.status, 200);
    assert.equal(patchExp.json.expense.accountantApproved, true);

    const pubRes = await apiJson(baseUrl, '/api/accountant/clients/jdg_alpha/closing/2026-11/publish', {
      method: 'POST',
      user: 'acc_one',
      body: { pit: 950, vat: 2277, zus: 1251.44, notes: 'Ready to pay by 20th' }
    });
    assert.equal(pubRes.status, 200);

    const jdgClosing = await apiJson(baseUrl, '/api/client/closing', { user: 'jdg_alpha' });
    assert.equal(jdgClosing.json.closing['2026-11'].status, 'published');
    assert.equal(jdgClosing.json.closing['2026-11'].publishedAmounts.pit, 950);

    // 6. Managed (off-app) client created by acc_one is strictly invisible to acc_two
    const mcRes = await apiJson(baseUrl, '/api/accountant/managed-clients', {
      method: 'POST',
      user: 'acc_one',
      body: { companyName: 'Off-App Bakery JDG', nip: '7777777777', ksefProxyAuthorized: true, upl1Signed: true }
    });
    assert.equal(mcRes.status, 201);
    const mcId = mcRes.json.summary.clientId;
    const mcCross = await apiJson(baseUrl, `/api/accountant/managed-clients/${mcId}/workspace`, { user: 'acc_two' });
    assert.equal(mcCross.status, 404);

    // 7. Controlled Two-Step Termination + CEIDG Auto-Handoff to acc_two
    const directRevokeBlocked = await apiJson(baseUrl, '/api/client/accountant/revoke', {
      method: 'POST',
      user: 'jdg_alpha'
    });
    assert.equal(directRevokeBlocked.status, 409);

    const reqTerm = await apiJson(baseUrl, '/api/client/accountant/request-termination', {
      method: 'POST',
      user: 'jdg_alpha',
      body: { message: 'Moving to Biuro Two next month.' }
    });
    assert.equal(reqTerm.status, 200);
    assert.equal(reqTerm.json.linked.terminationRequested, true);

    // Update jdg_alpha's CEIDG proxy to acc_two's NIP (simulating official CEIDG sync)
    writeEncryptedJsonFile(path.join(tmpDir, 'settings_jdg_alpha.json'), {
      companyName: 'Alpha Consulting JDG',
      nip: '5250001009',
      openingDate: '2025-01-15',
      accountantNip: '4444444444',
      accountantName: 'Biuro Two',
      accountantSource: 'ceidg'
    });

    // acc_one accepts termination -> link closes AND CEIDG auto-handoff fires immediately for acc_two!
    const accTerm = await apiJson(baseUrl, '/api/accountant/clients/jdg_alpha/accept-termination', {
      method: 'POST',
      user: 'acc_one',
      body: {}
    });
    assert.equal(accTerm.status, 200);
    assert.ok(accTerm.json.autoHandoffRequest);
    assert.equal(accTerm.json.autoHandoffRequest.accountantUsername, 'acc_two');

    // acc_one immediately loses access
    const accOneRevoked = await apiJson(baseUrl, '/api/accountant/clients/jdg_alpha/workspace', { user: 'acc_one' });
    assert.equal(accOneRevoked.status, 403);

    // acc_two sees incoming CEIDG request and clicks Accept -> jdg_alpha now appears in acc_two's roster!
    const incomingTwo = await apiJson(baseUrl, '/api/accountant/incoming-requests', { user: 'acc_two' });
    assert.equal(incomingTwo.json.requests.length, 1);
    const reqId = incomingTwo.json.requests[0].id;

    const acceptTwo = await apiJson(baseUrl, `/api/accountant/incoming-requests/${reqId}/accept`, {
      method: 'POST',
      user: 'acc_two'
    });
    assert.equal(acceptTwo.status, 200);
    assert.equal(acceptTwo.json.linked.status, 'pending_client_approval');

    // No access until jdg_alpha approves the invitation in their own account
    const wsTwoBefore = await apiJson(baseUrl, '/api/accountant/clients/jdg_alpha/workspace', { user: 'acc_two' });
    assert.equal(wsTwoBefore.status, 403);
    const approve = await apiJson(baseUrl, '/api/client/accountant/accept', {
      method: 'POST',
      user: 'jdg_alpha',
      body: { token: acceptTwo.json.linked.inviteToken }
    });
    assert.equal(approve.status, 200);
    assert.equal(approve.json.linked.accountantUsername, 'acc_two');

    const wsTwo = await apiJson(baseUrl, '/api/accountant/clients/jdg_alpha/workspace', { user: 'acc_two' });
    assert.equal(wsTwo.status, 200);
    assert.equal(wsTwo.json.settings.companyName, 'Alpha Consulting JDG');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
