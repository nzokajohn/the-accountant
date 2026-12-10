import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchNbpRateBeforeDate, clearNbpRateCache } from '../src/utils/nbpRates.js';

const seq = (responses) => { let i = 0; return async () => responses[i++] ?? { status: 404, ok: false }; };
const okRate = { status: 200, ok: true, json: async () => ({ rates: [{ mid: 4.25, effectiveDate: '2026-11-27', no: '231/A/NBP/2026' }] }) };

test('NBP T-1: steps back over weekends/holidays (404) only; a server error is never replaced by an older rate', async () => {
  clearNbpRateCache();
  const r = await fetchNbpRateBeforeDate('EUR', '2026-11-30', { fetchImpl: seq([{ status: 404, ok: false }, { status: 404, ok: false }, okRate]) });
  assert.equal(r.rate, 4.25);
  clearNbpRateCache();
  await assert.rejects(
    fetchNbpRateBeforeDate('EUR', '2026-11-30', { fetchImpl: seq([{ status: 503, ok: false }, okRate]) }),
    /NBP HTTP 503/
  );
});
