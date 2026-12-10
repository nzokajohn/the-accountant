import crypto from 'crypto';
import express from 'express';
import { PLANS, isCommercialBillingActive, resolveEffectivePlan } from '../utils/plans.js';
import { patchEncryptedJsonFile, readEncryptedJsonForUpdate } from '../utils/cryptoVault.js';
import { resolveSafePath } from '../middleware/security.js';
import { logger } from '../utils/logger.js';

const WEBHOOK_TOLERANCE_SEC = 300; // 5 minutes per Stripe spec
const MAX_STORED_EVENTS = 2000;

/**
 * Verifies Stripe `Stripe-Signature` header (`t=<ts>,v1=<hex_hmac>`) against raw request Buffer
 * using constant-time comparison (`crypto.timingSafeEqual`).
 */
export function verifyStripeWebhookSignature(rawBodyBuf, sigHeader, webhookSecret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!Buffer.isBuffer(rawBodyBuf) || !sigHeader || !webhookSecret) {
    return { valid: false, reason: 'Missing payload, signature, or secret.' };
  }
  const parts = String(sigHeader).split(',').map(p => p.trim());
  let timestamp = '';
  const signatures = [];
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || signatures.length === 0) {
    return { valid: false, reason: 'Malformed Stripe-Signature header.' };
  }
  if (Math.abs(nowSec - tsNum) > WEBHOOK_TOLERANCE_SEC) {
    return { valid: false, reason: 'Stripe webhook timestamp outside tolerance window.' };
  }

  const signedPayload = `${timestamp}.${rawBodyBuf.toString('utf8')}`;
  const expectedHex = crypto
    .createHmac('sha256', String(webhookSecret))
    .update(signedPayload, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  for (const candidate of signatures) {
    if (!/^[0-9a-fA-F]{64}$/.test(candidate)) continue;
    const candBuf = Buffer.from(candidate, 'hex');
    if (candBuf.length === expectedBuf.length && crypto.timingSafeEqual(candBuf, expectedBuf)) {
      return { valid: true };
    }
  }
  return { valid: false, reason: 'Invalid Stripe webhook signature.' };
}

function resolvePlanIdFromStripePrice(priceId, env = process.env) {
  if (!priceId) return 'jdg_pro';
  for (const plan of Object.values(PLANS)) {
    if (plan.stripePriceEnv && env[plan.stripePriceEnv] === priceId) {
      return plan.id;
    }
  }
  return 'jdg_pro';
}

function getBillingEventsPath(baseDir) {
  return resolveSafePath(baseDir, 'billing_events.json');
}

function getOperatorInvoicesPath(baseDir) {
  return resolveSafePath(baseDir, 'billing_operator_invoices.json');
}

async function callStripeFormApi(pathSuffix, paramsObj, { secretKey, fetchImpl = globalThis.fetch }) {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(paramsObj || {})) {
    if (v !== undefined && v !== null && v !== '') {
      form.append(k, String(v));
    }
  }
  const resp = await fetchImpl(`https://api.stripe.com/v1${pathSuffix}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form.toString()
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data?.error?.message || `Stripe API returned HTTP ${resp.status}`;
    const err = new Error(msg);
    err.status = 502;
    throw err;
  }
  return data;
}

/**
 * MUST be mounted BEFORE `app.use('/api', ...)` so raw Buffer reaches Stripe signature verification
 * without triggering global JSON parsing or session-cookie `401` rejection.
 */
export function registerBillingWebhookRoute(app, { baseDir, patchUsers, env = process.env }) {
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json', limit: '512kb' }),
    (req, res) => {
      const webhookSecret = String(env.STRIPE_WEBHOOK_SECRET || '').trim();
      if (!webhookSecret) {
        return res.status(503).json({ error: 'Billing webhook is not configured.' });
      }
      const sigHeader = req.headers['stripe-signature'];
      const check = verifyStripeWebhookSignature(req.body, sigHeader, webhookSecret);
      if (!check.valid) {
        return res.status(400).json({ error: check.reason || 'Invalid webhook signature.' });
      }

      let event;
      try {
        event = JSON.parse(req.body.toString('utf8'));
      } catch {
        return res.status(400).json({ error: 'Invalid JSON in webhook body.' });
      }

      const eventId = String(event?.id || '').trim();
      const eventType = String(event?.type || '').trim();
      if (!eventId || !eventType) {
        return res.status(400).json({ error: 'Missing Stripe event id or type.' });
      }

      // Idempotency pre-check (read-only fail-closed) BEFORE mutating user/invoice state;
      // eventId is recorded AFTER downstream mutations succeed so a transient 500 never drops Stripe retries.
      const eventsPath = getBillingEventsPath(baseDir);
      const existingEvents = readEncryptedJsonForUpdate(eventsPath, { processedIds: [] });
      const existingList = Array.isArray(existingEvents?.processedIds) ? existingEvents.processedIds : [];
      if (existingList.includes(eventId)) {
        return res.json({ received: true, duplicate: true });
      }

      const obj = event?.data?.object || {};
      const customerId = String(obj.customer || '').trim();
      const metaUsername = String(obj.metadata?.username || obj.client_reference_id || '').trim().toLowerCase();

      const findTargetUsername = (users) => {
        if (metaUsername && users[metaUsername]) return metaUsername;
        if (customerId) {
          for (const [uname, u] of Object.entries(users)) {
            if (u?.subscription?.stripeCustomerId === customerId) return uname;
          }
        }
        return null;
      };

      if (eventType === 'checkout.session.completed') {
        const planId = String(obj.metadata?.planId || 'jdg_pro');
        const subId = String(obj.subscription || '');
        patchUsers((users) => {
          const uname = findTargetUsername(users);
          if (!uname) return users;
          users[uname].subscription = {
            ...(users[uname].subscription || {}),
            planId: PLANS[planId] ? planId : 'jdg_pro',
            status: 'active',
            stripeCustomerId: customerId || users[uname].subscription?.stripeCustomerId || '',
            stripeSubscriptionId: subId || users[uname].subscription?.stripeSubscriptionId || '',
            updatedAt: new Date().toISOString()
          };
          return users;
        });
      } else if (eventType === 'customer.subscription.updated' || eventType === 'customer.subscription.deleted') {
        const priceId = obj.items?.data?.[0]?.price?.id || '';
        const mappedPlanId = eventType === 'customer.subscription.deleted'
          ? 'jdg_starter'
          : (obj.metadata?.planId && PLANS[obj.metadata.planId] ? obj.metadata.planId : resolvePlanIdFromStripePrice(priceId, env));
        const subStatus = eventType === 'customer.subscription.deleted' ? 'canceled' : String(obj.status || 'active');
        patchUsers((users) => {
          const uname = findTargetUsername(users);
          if (!uname) return users;
          users[uname].subscription = {
            ...(users[uname].subscription || {}),
            planId: mappedPlanId,
            status: subStatus,
            stripeCustomerId: customerId || users[uname].subscription?.stripeCustomerId || '',
            stripeSubscriptionId: String(obj.id || users[uname].subscription?.stripeSubscriptionId || ''),
            currentPeriodEnd: obj.current_period_end ? new Date(obj.current_period_end * 1000).toISOString() : null,
            cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end),
            updatedAt: new Date().toISOString()
          };
          return users;
        });
      } else if (eventType === 'invoice.payment_failed') {
        patchUsers((users) => {
          const uname = findTargetUsername(users);
          if (!uname) return users;
          users[uname].subscription = {
            ...(users[uname].subscription || {}),
            status: 'past_due',
            updatedAt: new Date().toISOString()
          };
          return users;
        });
      } else if (eventType === 'invoice.paid') {
        // Queue operator Polish VAT FA(3) invoice record without EVER fabricating NrKSeF (AGENTS.md §3)
        const amountPaid = Number(obj.amount_paid || 0) / 100;
        const currency = String(obj.currency || 'pln').toUpperCase();
        const buyerTaxIds = Array.isArray(obj.customer_tax_ids) ? obj.customer_tax_ids : [];
        const buyerNip = String(buyerTaxIds.find(t => /eu_vat|pl/i.test(t.type || ''))?.value || '').replace(/\D/g, '');
        patchEncryptedJsonFile(getOperatorInvoicesPath(baseDir), [], (list = []) => {
          const arr = Array.isArray(list) ? list : [];
          arr.push({
            stripeInvoiceId: String(obj.id || eventId),
            stripeCustomerId: customerId,
            amountPaid,
            currency,
            buyerNip,
            operatorVatActive: String(env.OPERATOR_VAT_ACTIVE || 'false').toLowerCase() === 'true',
            ksefStatus: 'pending_mf_submission',
            ksefReferenceNumber: null, // Never fabricated before real MF KSeF acceptance
            recordedAt: new Date().toISOString()
          });
          return arr;
        });
      }

      // Mark eventId processed ONLY after downstream vault writes succeeded
      patchEncryptedJsonFile(eventsPath, { processedIds: [] }, (store = { processedIds: [] }) => {
        const list = Array.isArray(store.processedIds) ? store.processedIds : [];
        if (list.includes(eventId)) return store;
        return { processedIds: [...list, eventId].slice(-MAX_STORED_EVENTS), lastEventAt: new Date().toISOString() };
      });

      logger.info('Stripe webhook processed', { eventId, eventType });
      return res.json({ received: true });
    }
  );
}

/**
 * Authenticated billing endpoints mounted inside the protected `/api` surface.
 */
export function registerBillingRoutes(app, { loadUsers, patchUsers, env = process.env, fetchImpl = globalThis.fetch }) {
  app.get('/api/billing/status', (req, res) => {
    try {
      const users = loadUsers();
      const userRec = users?.[req.authUser] || {};
      const effective = resolveEffectivePlan(userRec, env);
      return res.json({
        ...effective,
        role: userRec.role === 'accountant' ? 'accountant' : 'jdg',
        hasStripeCustomer: Boolean(userRec?.subscription?.stripeCustomerId),
        operatorMode: String(env.OPERATOR_MODE || 'private_beta'),
        availablePlans: Object.values(PLANS).map(p => ({
          id: p.id,
          audience: p.audience,
          pricePlnMonthly: p.pricePlnMonthly,
          features: p.features
        }))
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load billing status.' });
    }
  });

  app.post('/api/billing/checkout-session', async (req, res) => {
    if (!isCommercialBillingActive(env)) {
      return res.status(403).json({
        error: 'The Accountant is currently in Free Open Beta. Paid subscriptions are not active yet.',
        code: 'BILLING_IN_BETA'
      });
    }

    const planId = String(req.body?.planId || '').trim();
    const targetPlan = PLANS[planId];
    if (!targetPlan || !targetPlan.stripePriceEnv) {
      return res.status(400).json({ error: 'Invalid paid plan selected.' });
    }
    const priceId = String(env[targetPlan.stripePriceEnv] || '').trim();
    if (!priceId) {
      return res.status(503).json({ error: 'Selected plan price is not configured on Stripe.' });
    }

    let users;
    try {
      users = loadUsers();
    } catch (err) {
      logger.error('Failed to read users vault for checkout', { requestId: req.requestId, err });
      return res.status(500).json({ error: 'Failed to load account profile.' });
    }
    const userRec = users?.[req.authUser];
    if (!userRec) return res.status(404).json({ error: 'Account not found.' });
    if (!userRec.emailVerified) {
      return res.status(400).json({ error: 'Please verify your email address before starting a paid subscription.' });
    }

    const publicBase = String(env.APP_PUBLIC_URL || 'http://localhost:5173').replace(/\/$/, '');
    try {
      const session = await callStripeFormApi('/checkout/sessions', {
        mode: 'subscription',
        'line_items[0][price]': priceId,
        'line_items[0][quantity]': '1',
        'tax_id_collection[enabled]': 'true',
        'consent_collection[terms_of_service]': 'required',
        'payment_method_types[0]': 'card',
        'payment_method_types[1]': 'blik',
        'payment_method_types[2]': 'p24',
        customer: userRec.subscription?.stripeCustomerId || '',
        customer_email: userRec.subscription?.stripeCustomerId ? '' : userRec.email,
        client_reference_id: req.authUser,
        'metadata[username]': req.authUser,
        'metadata[planId]': planId,
        success_url: `${publicBase}/#settings`,
        cancel_url: `${publicBase}/#settings`
      }, { secretKey: env.STRIPE_SECRET_KEY, fetchImpl });

      if (session?.customer) {
        patchUsers((latest) => {
          if (latest[req.authUser]) {
            latest[req.authUser].subscription = {
              ...(latest[req.authUser].subscription || {}),
              stripeCustomerId: String(session.customer)
            };
          }
          return latest;
        });
      }

      return res.json({ url: session.url, sessionId: session.id });
    } catch (err) {
      logger.error('Stripe checkout session failed', { requestId: req.requestId, err });
      return res.status(502).json({ error: err?.message || 'Could not start checkout session.' });
    }
  });

  app.post('/api/billing/portal-session', async (req, res) => {
    if (!isCommercialBillingActive(env)) {
      return res.status(403).json({ error: 'Billing portal is unavailable during Free Open Beta.', code: 'BILLING_IN_BETA' });
    }
    let users;
    try {
      users = loadUsers();
    } catch (err) {
      logger.error('Failed to read users vault for billing portal', { requestId: req.requestId, err });
      return res.status(500).json({ error: 'Failed to load account profile.' });
    }
    const customerId = users?.[req.authUser]?.subscription?.stripeCustomerId;
    if (!customerId) {
      return res.status(400).json({ error: 'No active Stripe billing profile found for this account.' });
    }
    const publicBase = String(env.APP_PUBLIC_URL || 'http://localhost:5173').replace(/\/$/, '');
    try {
      const portal = await callStripeFormApi('/billing_portal/sessions', {
        customer: customerId,
        return_url: `${publicBase}/#settings`
      }, { secretKey: env.STRIPE_SECRET_KEY, fetchImpl });
      return res.json({ url: portal.url });
    } catch (err) {
      logger.error('Stripe portal session failed', { requestId: req.requestId, err });
      return res.status(502).json({ error: err?.message || 'Could not open billing portal.' });
    }
  });
}
