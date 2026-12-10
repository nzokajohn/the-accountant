import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import { registerBillingWebhookRoute, registerBillingRoutes } from '../routes/billingRoutes.js';
import { loadUsers, saveUsers, patchUsers } from '../utils/userStore.js';
import { readEncryptedJsonFile } from '../utils/cryptoVault.js';
import { resolveEffectivePlan } from '../utils/plans.js';

function signStripePayload(payloadStr, secret, ts = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${payloadStr}`, 'utf8').digest('hex');
  return `t=${ts},v1=${sig}`;
}

function startBillingApp(tmpDir, env) {
  const usersPath = path.join(tmpDir, 'users.json');
  const getUsers = () => loadUsers(usersPath);
  const mutateUsers = (fn) => patchUsers(usersPath, fn);
  const app = express();

  // Mount raw-body webhook BEFORE json parser & auth gate (mirrors server.js)
  registerBillingWebhookRoute(app, { baseDir: tmpDir, patchUsers: mutateUsers, env });

  app.use(express.json());
  app.use('/api/billing', (req, _res, next) => {
    req.authUser = 'alice';
    next();
  });
  registerBillingRoutes(app, { loadUsers: getUsers, patchUsers: mutateUsers, env });

  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, usersPath, getUsers });
    });
  });
}

test('Stripe webhook verifies HMAC raw-body (400 on bad sig), enforces idempotency, handles downgrade & never fabricates NrKSeF', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'billing-test-'));
  const secret = 'whsec_test_secret_1234567890';
  const liveEnv = {
    OPERATOR_MODE: 'registered_business',
    OPERATOR_NIP: '1234563218',
    OPERATOR_VAT_ACTIVE: 'true',
    STRIPE_SECRET_KEY: 'sk_test_fake',
    STRIPE_WEBHOOK_SECRET: secret,
    STRIPE_PRICE_JDG_PRO_MONTHLY: 'price_jdg_pro_1'
  };

  const { server, baseUrl, usersPath, getUsers } = await startBillingApp(tmpDir, liveEnv);
  try {
    saveUsers(usersPath, {
      alice: { password: 'scrypt$salt$hash', email: 'alice@example.pl', emailVerified: true, role: 'jdg', sessionVersion: 1 }
    });

    // 1. Invalid signature MUST return 400 (never 401)
    const badRes = await fetch(`${baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=12345,v1=deadbeef' },
      body: JSON.stringify({ id: 'evt_bad', type: 'checkout.session.completed', data: { object: {} } })
    });
    assert.equal(badRes.status, 400);

    // 2. Valid checkout.session.completed upgrades alice to jdg_pro
    const checkoutPayload = JSON.stringify({
      id: 'evt_checkout_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          customer: 'cus_alice_1',
          subscription: 'sub_alice_1',
          client_reference_id: 'alice',
          metadata: { username: 'alice', planId: 'jdg_pro' }
        }
      }
    });
    const okRes = await fetch(`${baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripePayload(checkoutPayload, secret) },
      body: checkoutPayload
    });
    assert.equal(okRes.status, 200);
    assert.equal(getUsers().alice.subscription.planId, 'jdg_pro');
    assert.equal(getUsers().alice.subscription.status, 'active');

    // 3. Replaying same event ID is idempotent
    const dupRes = await fetch(`${baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripePayload(checkoutPayload, secret) },
      body: checkoutPayload
    });
    assert.equal(dupRes.status, 200);
    const dupBody = await dupRes.json();
    assert.equal(dupBody.duplicate, true);

    // 4. invoice.paid queues Polish VAT invoice WITHOUT fabricating NrKSeF
    const paidPayload = JSON.stringify({
      id: 'evt_paid_1',
      type: 'invoice.paid',
      data: {
        object: {
          id: 'in_123',
          customer: 'cus_alice_1',
          amount_paid: 4900,
          currency: 'pln',
          customer_tax_ids: [{ type: 'eu_vat', value: 'PL5252344078' }]
        }
      }
    });
    const paidRes = await fetch(`${baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripePayload(paidPayload, secret) },
      body: paidPayload
    });
    assert.equal(paidRes.status, 200);
    const opInvoices = readEncryptedJsonFile(path.join(tmpDir, 'billing_operator_invoices.json'), []);
    assert.equal(opInvoices.length, 1);
    assert.equal(opInvoices[0].ksefReferenceNumber, null);
    assert.equal(opInvoices[0].buyerNip, '5252344078');

    // 5. customer.subscription.deleted downgrades cleanly while preserving 5-year statutory archiving right
    const delPayload = JSON.stringify({
      id: 'evt_del_1',
      type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_alice_1', customer: 'cus_alice_1', status: 'canceled' } }
    });
    const delRes = await fetch(`${baseUrl}/api/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripePayload(delPayload, secret) },
      body: delPayload
    });
    assert.equal(delRes.status, 200);
    const effective = resolveEffectivePlan(getUsers().alice, liveEnv);
    assert.equal(effective.planId, 'jdg_starter');
    assert.equal(effective.plan.features.historicalExportsAlwaysAllowed, true);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('private_beta mode blocks live paid checkout (403) and keeps all users on beta_free', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'billing-beta-'));
  const betaEnv = { OPERATOR_MODE: 'private_beta' };
  const { server, baseUrl, usersPath } = await startBillingApp(tmpDir, betaEnv);
  try {
    saveUsers(usersPath, {
      alice: { password: 'scrypt$salt$hash', email: 'alice@example.pl', emailVerified: true, role: 'jdg', sessionVersion: 1 }
    });
    const statusRes = await fetch(`${baseUrl}/api/billing/status`);
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(statusBody.planId, 'beta_free');
    assert.equal(statusBody.billingLive, false);

    const checkoutRes = await fetch(`${baseUrl}/api/billing/checkout-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId: 'jdg_pro' })
    });
    assert.equal(checkoutRes.status, 403);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
