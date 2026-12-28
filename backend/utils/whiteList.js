/**
 * MF Biała Lista (Wykaz podatników VAT) search client: 10 s timeout + per NIP/date cache.
 * MF moved the API from wl-api.mf.gov.pl to wykazpodatnikowvat.mf.gov.pl on 15.10.2026 and switched the old host off
 * (gov.pl/web/kas/api-wykazu-podatnikow-vat); paths and response format are unchanged.
 * The search endpoint has a small daily quota per IP, so the same NIP/date is fetched once per day.
 * Returns a minimal Response-like object ({ ok, status, json() }) so callers keep their existing handling.
 */
export const WL_API_BASE = 'https://wykazpodatnikowvat.mf.gov.pl/api';

const cache = new Map(); // `${nip}|${date}` -> { at, status, body }
const TTL_MS = 24 * 60 * 60 * 1000;

export async function wlSearchNip(nip, date) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : new Date().toISOString().slice(0, 10);
  const key = `${cleanNip}|${cleanDate}`;
  const hit = cache.get(key);
  let entry = hit && Date.now() - hit.at < TTL_MS ? hit : null;
  if (!entry) {
    const res = await fetch(`${WL_API_BASE}/search/nip/${cleanNip}?date=${cleanDate}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'TheAccountantApp/1.0' },
      signal: AbortSignal.timeout(10000)
    });
    const body = await res.text();
    entry = { at: Date.now(), status: res.status, body };
    if (res.ok || res.status === 404 || res.status === 400) {
      if (cache.size > 2000) cache.clear();
      cache.set(key, entry);
    }
  }
  return {
    ok: entry.status >= 200 && entry.status < 300,
    status: entry.status,
    json: async () => JSON.parse(entry.body),
    text: async () => entry.body
  };
}

/**
 * Official account check: GET /api/check/nip/{nip}/bank-account/{nrb}?date=
 * Resolves virtual accounts on MF's side and returns a requestId — keep it as proof of verification
 * (relevant for KUP and solidarity liability, art. 117ba Ordynacji podatkowej / art. 22p PIT).
 * Returns { assigned: boolean, requestId, requestDateTime }.
 */
export async function wlCheckAccount(nip, nrb, date) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  const cleanNrb = String(nrb || '').replace(/^PL/i, '').replace(/\D/g, '');
  if (!/^\d{10}$/.test(cleanNip) || !/^\d{26}$/.test(cleanNrb)) throw new Error('NIP must have 10 digits and account 26 digits (NRB).');
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : new Date().toISOString().slice(0, 10);
  const res = await fetch(`${WL_API_BASE}/check/nip/${cleanNip}/bank-account/${cleanNrb}?date=${cleanDate}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'TheAccountantApp/1.0' },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`White List check HTTP ${res.status}`);
  const data = await res.json();
  return {
    assigned: data?.result?.accountAssigned === 'TAK',
    requestId: data?.result?.requestId || '',
    requestDateTime: data?.result?.requestDateTime || ''
  };
}
