import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import { registerAuthRoutes, dispatchVerificationEmail } from '../routes/authRoutes.js';
import { setPlatformEmailTestHook } from '../utils/emailProvider.js';
import { loadUsers, saveUsers, patchUsers } from '../utils/userStore.js';
import { hashPassword, verifyPassword } from '../totp.js';
import { createSessionToken, requireAuth } from '../middleware/security.js';

function startMiniAuthApp(tmpDir) {
  const usersPath = path.join(tmpDir, 'users.json');
  const getUsers = () => loadUsers(usersPath);
  const mutateUsers = (fn) => patchUsers(usersPath, fn);
  const app = express();
  app.use(express.json());
  const noopLimiter = (_req, _res, next) => next();

  app.use('/api/auth/resend-verification', requireAuth(undefined, {
    getSessionVersion: (u) => Number(getUsers()?.[u]?.sessionVersion) || 1
  }));
  app.use('/api/auth/revoke-all-sessions', requireAuth(undefined, {
    getSessionVersion: (u) => Number(getUsers()?.[u]?.sessionVersion) || 1
  }));

  registerAuthRoutes(app, {
    baseDir: tmpDir,
    loadUsers: getUsers,
    patchUsers: mutateUsers,
    authLimiter: noopLimiter
  });

  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, usersPath, getUsers });
    });
  });
}

test('Auth lifecycle: verify email, enforce unique verified email (409), anti-enumeration forgot-password, single-use reset, and revoke-all-sessions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-life-'));
  const sentEmails = [];
  setPlatformEmailTestHook((mail) => sentEmails.push(mail));
  const { server, baseUrl, usersPath, getUsers } = await startMiniAuthApp(tmpDir);

  try {
    saveUsers(usersPath, {
      alice: { password: hashPassword('OldPassword123!'), email: 'alice@example.pl', emailVerified: false, sessionVersion: 1 },
      bob: { password: hashPassword('BobPassword123!'), email: 'alice@example.pl', emailVerified: false, sessionVersion: 1 }
    });

    // 1. Forgot-password before email is verified -> returns 202 anti-enumeration AND sends ZERO emails
    const preReset = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.pl' })
    });
    assert.equal(preReset.status, 202);
    assert.equal(sentEmails.length, 0);

    // 2. Dispatch verification email to alice and verify it
    const dispatched = await dispatchVerificationEmail({
      baseDir: tmpDir,
      req: { protocol: 'https', headers: { host: 'your-domain.example' } },
      username: 'alice',
      email: 'alice@example.pl',
      lang: 'pl'
    });
    assert.equal(sentEmails.length, 1);

    const verifyRes = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: dispatched.token })
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(getUsers().alice.emailVerified, true);

    // 3. Reusing the same verification token must fail (400)
    const replayVerify = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: dispatched.token })
    });
    assert.equal(replayVerify.status, 400);

    // 4. Bob trying to verify the same email must fail with 409 conflict
    const bobDispatch = await dispatchVerificationEmail({
      baseDir: tmpDir,
      req: { protocol: 'https', headers: { host: 'your-domain.example' } },
      username: 'bob',
      email: 'alice@example.pl'
    });
    const bobVerify = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: bobDispatch.token })
    });
    assert.equal(bobVerify.status, 409);

    // 5. Forgot-password for unknown email returns identical 202 without sending mail
    const unknownReset = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.pl' })
    });
    assert.equal(unknownReset.status, 202);
    const countBefore = sentEmails.length;

    // 6. Forgot-password for verified alice sends 15-min reset link
    const aliceForgot = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.pl' })
    });
    assert.equal(aliceForgot.status, 202);
    assert.equal(sentEmails.length, countBefore + 1);
    const resetMail = sentEmails[sentEmails.length - 1];
    const tokenMatch = resetMail.text.match(/reset_password=([A-Za-z0-9_-]+)/);
    assert.ok(tokenMatch, 'Reset link token must be present in email');

    // 7. Reset password consumes token, updates password, and increments sessionVersion
    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tokenMatch[1], newPassword: 'BrandNewPassword99!' })
    });
    assert.equal(resetRes.status, 200);
    const updatedAlice = getUsers().alice;
    assert.equal(verifyPassword('BrandNewPassword99!', updatedAlice.password), true);
    assert.equal(updatedAlice.sessionVersion, 2);

    // Reusing reset token must fail (400)
    const replayReset = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tokenMatch[1], newPassword: 'AnotherPassword99!' })
    });
    assert.equal(replayReset.status, 400);

    // 8. Revoke-all-sessions invalidates old session token
    const validBearer = createSessionToken('alice', undefined, 60000, updatedAlice.sessionVersion);
    const revokeRes = await fetch(`${baseUrl}/api/auth/revoke-all-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validBearer}` },
      body: JSON.stringify({ includeCurrent: false })
    });
    assert.equal(revokeRes.status, 200);
    const revokeBody = await revokeRes.json();
    assert.equal(revokeBody.sessionVersion, 3);

    // Old bearer token must now return 401
    const staleAttempt = await fetch(`${baseUrl}/api/auth/revoke-all-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${validBearer}` },
      body: JSON.stringify({})
    });
    assert.equal(staleAttempt.status, 401);
  } finally {
    setPlatformEmailTestHook(null);
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
