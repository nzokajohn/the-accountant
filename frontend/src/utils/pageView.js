// Tells the server that a public page was opened: path and traffic source only, no cookie and no identifier.
// Source = ?utm_source=..., else the referring site's hostname, else "direct".
export function pageViewPayload(loc, referrer) {
  let ref = new URLSearchParams(loc.search).get('utm_source') || 'direct';
  if (ref === 'direct' && referrer) {
    try {
      const host = new URL(referrer).hostname;
      ref = host === loc.hostname ? 'internal' : host;
    } catch { /* malformed referrer: keep "direct" */ }
  }
  return { path: loc.pathname, ref };
}

export function sendPageView() {
  try {
    const body = JSON.stringify(pageViewPayload(window.location, document.referrer));
    navigator.sendBeacon('/api/pv', new Blob([body], { type: 'application/json' }));
  } catch { /* counting must never break the page */ }
}
