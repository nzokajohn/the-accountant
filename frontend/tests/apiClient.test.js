import test from 'node:test';
import assert from 'node:assert/strict';
import { apiFetch, configureApiClient, ApiError } from '../src/utils/apiClient.js';
import { sanitizeAnalyticsUrl } from '../src/utils/analytics.js';

test('apiFetch sends credentials, parses JSON, captures X-Request-Id, and invokes 401/402 hooks', async () => {
  let seen401 = false;
  let seen402 = false;
  configureApiClient({
    onUnauthorized: () => { seen401 = true; },
    onPaymentRequired: () => { seen402 = true; }
  });

  try {
    // 200 OK JSON
    const okData = await apiFetch('/api/ping', {
      fetchImpl: async (_url, opts) => {
        assert.equal(opts.credentials, 'include');
        return {
          ok: true,
          status: 200,
          headers: new Map([['content-type', 'application/json'], ['x-request-id', 'req_123']]),
          json: async () => ({ pong: true })
        };
      }
    });
    assert.deepEqual(okData, { pong: true });

    // 401 triggers onUnauthorized hook and throws ApiError with requestId
    await assert.rejects(
      () => apiFetch('/api/session', {
        fetchImpl: async () => ({
          ok: false,
          status: 401,
          headers: new Map([['content-type', 'application/json'], ['x-request-id', 'req_401']]),
          json: async () => ({ error: 'Authentication required.' })
        })
      }),
      (err) => err instanceof ApiError && err.status === 401 && err.requestId === 'req_401'
    );
    assert.equal(seen401, true);

    // 402 triggers onPaymentRequired hook
    await assert.rejects(
      () => apiFetch('/api/pro-feature', {
        fetchImpl: async () => ({
          ok: false,
          status: 402,
          headers: new Map([['content-type', 'application/json']]),
          json: async () => ({ error: 'Upgrade required.', code: 'PLAN_UPGRADE_REQUIRED' })
        })
      }),
      (err) => err instanceof ApiError && err.status === 402 && err.code === 'PLAN_UPGRADE_REQUIRED'
    );
    assert.equal(seen402, true);
  } finally {
    configureApiClient({ onUnauthorized: null, onPaymentRequired: null });
  }
});

test('apiFetch aborts cleanly on timeout', async () => {
  await assert.rejects(
    () => apiFetch('/api/slow', {
      timeoutMs: 20,
      fetchImpl: (_url, opts) => new Promise((_resolve, reject) => {
        opts.signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      })
    }),
    (err) => err instanceof ApiError && err.status === 408 && err.code === 'TIMEOUT'
  );
});

test('sanitizeAnalyticsUrl strips sensitive query tokens while preserving lang/portal', () => {
  const cleaned = sanitizeAnalyticsUrl(
    'https://your-domain.example/?lang=pl&invite=secret123&verify_email=tok1&reset_password=tok2&portal=accountant'
  );
  assert.equal(cleaned, 'https://your-domain.example/?lang=pl&portal=accountant');
});
