import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getIkzeEligibility, getIkzeAnnualSummary } from '../src/utils/taxCalculator.js';

describe('IKZE non-agricultural business eligibility (Art. 13a ust. 1a IKE/IKZE Act)', () => {
  it('grants higher 16,956 PLN (1.8x) limit for non-agricultural PKD JDG in 2026', () => {
    const res = getIkzeEligibility({ openingDate: '2024-03-01', mainPkd: '62.01.Z' }, 2026);
    assert.equal(res.isNonAgricultural, true);
    assert.equal(res.limit, 16956);
    assert.equal(res.ikeLimit, 28260);
    assert.equal(res.reason, 'pkd_non_agricultural');
    assert.equal(res.detectedPkd, '62.01.Z');
  });

  it('applies standard 11,304 PLN (1.2x) limit when only agricultural production PKD (01.1x-01.5x/01.7x) is registered', () => {
    const res = getIkzeEligibility({ openingDate: '2024-01-01', pkdCodes: [{ code: '01.11.Z' }, { code: '01.41.Z' }] }, 2026);
    assert.equal(res.isNonAgricultural, false);
    assert.equal(res.limit, 11304);
    assert.equal(res.reason, 'pkd_agricultural_only');
    assert.equal(res.detectedPkd, '01.11.Z');
  });

  it('grants higher 16,956 PLN limit if taxpayer runs non-agricultural PKD alongside agricultural PKD or 01.6x services', () => {
    const mixed = getIkzeEligibility({ openingDate: '2024-01-01', pkdCodes: ['01.11.Z', '70.22.Z'] }, 2026);
    assert.equal(mixed.isNonAgricultural, true);
    assert.equal(mixed.limit, 16956);
    assert.equal(mixed.detectedPkd, '70.22.Z');

    const agroService = getIkzeEligibility({ openingDate: '2024-01-01', mainPkd: '01.61.Z' }, 2026);
    assert.equal(agroService.isNonAgricultural, true);
    assert.equal(agroService.limit, 16956);
  });

  it('drops to standard 11,304 PLN limit if JDG is suspended for the entire year or not opened yet', () => {
    const suspended = getIkzeEligibility({
      openingDate: '2023-01-01',
      mainPkd: '62.01.Z',
      suspensionPeriods: [{ start: '2026-01-01', end: '2026-12-31' }]
    }, 2026);
    assert.equal(suspended.isNonAgricultural, false);
    assert.equal(suspended.limit, 11304);
    assert.equal(suspended.reason, 'suspended_full_year');

    const futureOpen = getIkzeEligibility({ openingDate: '2027-01-01', mainPkd: '62.01.Z' }, 2026);
    assert.equal(futureOpen.isNonAgricultural, false);
    assert.equal(futureOpen.limit, 11304);
    assert.equal(futureOpen.reason, 'not_opened_in_year');
  });

  it('respects explicit user override and caps IKZE deduction in getIkzeAnnualSummary', () => {
    const summary = getIkzeAnnualSummary({
      ikzeEnabled: true,
      ikzeActivityType: 'standard',
      openingDate: '2024-01-01',
      mainPkd: '62.01.Z',
      ikzeContributions: [{ date: '2026-06-15', amount: 15000 }]
    }, 2026);
    assert.equal(summary.isNonAgricultural, false);
    assert.equal(summary.limit, 11304);
    assert.equal(summary.deductible, 11304);
    assert.equal(summary.isOverLimit, true);
  });
});
