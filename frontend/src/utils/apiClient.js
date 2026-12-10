import { API_BASE_URL } from './config.js';

let globalOnUnauthorized = null;
let globalOnPaymentRequired = null;

export function configureApiClient({ onUnauthorized, onPaymentRequired } = {}) {
  if (onUnauthorized !== undefined) globalOnUnauthorized = onUnauthorized;
  if (onPaymentRequired !== undefined) globalOnPaymentRequired = onPaymentRequired;
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = '', data = null, requestId = '' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
    this.requestId = requestId;
  }
}

/**
 * Centralized fetch wrapper for The Accountant frontend:
 * - Always sends HttpOnly session cookies (`credentials: 'include'`)
 * - Enforces AbortController timeout (default 30s)
 * - Normalizes JSON error bodies and captures `X-Request-Id`
 * - Invokes optional 401 (session expiry) and 402 (plan upgrade) hooks
 */
export async function apiFetch(endpoint, options = {}) {
  const {
    timeoutMs = 30000,
    headers = {},
    body,
    fetchImpl = globalThis.fetch,
    suppressAuthHook = false,
    ...rest
  } = options;

  const url = /^https?:\/\//i.test(endpoint)
    ? endpoint
    : `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const finalHeaders = { ...headers };
  if (!isFormData && body !== undefined && !finalHeaders['Content-Type'] && !finalHeaders['content-type']) {
    finalHeaders['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await fetchImpl(url, {
      ...rest,
      credentials: 'include',
      headers: finalHeaders,
      body: (!isFormData && body !== undefined && typeof body !== 'string') ? JSON.stringify(body) : body,
      signal: options.signal || controller.signal
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ApiError('Request timed out. Please try again.', { status: 408, code: 'TIMEOUT' });
    }
    throw new ApiError(err?.message || 'Network request failed.', { status: 0, code: 'NETWORK_ERROR' });
  } finally {
    if (timer) clearTimeout(timer);
  }

  const requestId = response.headers?.get?.('x-request-id') || '';
  const contentType = response.headers?.get?.('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => '');

  if (!response.ok) {
    if (response.status === 401 && !suppressAuthHook && typeof globalOnUnauthorized === 'function') {
      globalOnUnauthorized({ status: 401, endpoint, data });
    }
    if (response.status === 402 && typeof globalOnPaymentRequired === 'function') {
      globalOnPaymentRequired({ status: 402, endpoint, data });
    }
    const msg = (data && typeof data === 'object' && (data.error || data.message)) || `Request failed (${response.status})`;
    throw new ApiError(String(msg), {
      status: response.status,
      code: (data && typeof data === 'object' && data.code) || `HTTP_${response.status}`,
      data,
      requestId
    });
  }

  return data;
}
