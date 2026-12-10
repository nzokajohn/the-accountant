/**
 * nbpRates.js — Statutory Polish NBP Table A T-1 Exchange Rate Resolver
 * Art. 31a ust. 1 ustawy o VAT & Art. 11a ust. 2 ustawy o PIT:
 * Foreign currency amounts convert using the average NBP rate announced on the
 * last business day preceding the tax-point date (saleDate || issueDate).
 */

const rateCache = new Map();

function shiftYmdDays(ymdStr, deltaDays) {
  const m = String(ymdStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  const base = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    : new Date();
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

/**
 * Fetches the official NBP Table A rate on the last business day strictly BEFORE referenceDateYmd.
 * Walks backwards up to 10 calendar days to cross weekends & Polish public holidays.
 */
export async function fetchNbpRateBeforeDate(currency, referenceDateYmd, { fetchImpl = globalThis.fetch } = {}) {
  const code = String(currency || '').trim().toUpperCase();
  if (!code || code === 'PLN') {
    return { currency: 'PLN', rate: 1, effectiveDate: referenceDateYmd || '', tableNo: 'PLN' };
  }
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new Error(`Unsupported ISO currency code: ${code}`);
  }
  const refYmd = /^\d{4}-\d{2}-\d{2}/.test(String(referenceDateYmd || ''))
    ? String(referenceDateYmd).slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const cacheKey = `${code}|${refYmd}`;
  if (rateCache.has(cacheKey)) {
    return rateCache.get(cacheKey);
  }

  let lastErr = null;
  for (let back = 1; back <= 10; back++) {
    const candidateYmd = shiftYmdDays(refYmd, -back);
    const url = `https://api.nbp.pl/api/exchangerates/rates/A/${encodeURIComponent(code)}/${candidateYmd}/?format=json`;
    try {
      const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (res.status === 404) {
        continue; // Weekend or Polish holiday — step back one more day
      }
      if (!res.ok) {
        // Server error ≠ "no table that day": stepping back would silently return an older (wrong) rate
        throw new Error(`NBP HTTP ${res.status} for ${code} on ${candidateYmd}`);
      }
      const data = await res.json();
      const entry = Array.isArray(data?.rates) ? data.rates[0] : null;
      const mid = Number(entry?.mid);
      if (mid > 0) {
        const resolved = {
          currency: code,
          rate: mid,
          effectiveDate: entry.effectiveDate || candidateYmd,
          tableNo: entry.no || '',
          requestedDate: refYmd
        };
        // Today's table appears ~12:00; for a future reference date the T-1 table may not exist yet → don't cache
        if (refYmd <= new Date().toISOString().slice(0, 10)) rateCache.set(cacheKey, resolved);
        return resolved;
      }
    } catch (err) {
      lastErr = err;
      if (/^NBP HTTP/.test(String(err?.message))) break;
    }
  }

  throw lastErr || new Error(`Could not resolve NBP Table A T-1 rate for ${code} before ${refYmd}`);
}

export function clearNbpRateCache() {
  rateCache.clear();
}
