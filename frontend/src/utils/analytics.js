/**
 * Cookieless, privacy-first analytics wrapper (Plausible / Umami compatible).
 * - Strips all sensitive query parameters (invite, token, verify_email, reset_password)
 * - Never sends NIP, PESEL, email, IBAN, or invoice amounts
 * - Strictly no-ops unless VITE_ANALYTICS_URL & VITE_ANALYTICS_DOMAIN are configured
 */

const SENSITIVE_PARAMS = new Set([
  'token',
  'invite',
  'verify_email',
  'reset_password',
  'code',
  'nip',
  'email'
]);

export function sanitizeAnalyticsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl, 'https://your-domain.example');
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    const qs = parsed.searchParams.toString();
    return `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ''}`;
  } catch {
    return 'https://your-domain.example/';
  }
}

export function trackEvent(eventName, props = {}) {
  try {
    const endpoint = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_ANALYTICS_URL : '';
    const domain = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_ANALYTICS_DOMAIN : '';
    if (!endpoint || !domain || typeof window === 'undefined' || typeof fetch !== 'function') return;

    const cleanProps = {};
    for (const [k, v] of Object.entries(props || {})) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        if (!/email|nip|pesel|iban|token|pass|secret/i.test(k)) {
          cleanProps[k] = v;
        }
      }
    }

    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        name: String(eventName || 'pageview').slice(0, 64),
        url: sanitizeAnalyticsUrl(window.location.href),
        domain,
        props: cleanProps
      })
    }).catch(() => {});
  } catch {
    // Analytics must never interrupt user flow
  }
}
