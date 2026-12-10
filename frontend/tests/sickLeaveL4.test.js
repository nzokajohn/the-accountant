import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMonthlyZusBreakdown,
  getMonthSickLeaveInfo,
  getActiveDaysInYear,
  getStatutoryParams
} from '../src/utils/taxCalculator.js';

const baseSettings = {
  nip: '1234567890',
  openingDate: '2020-01-01', // Standard ZUS
  taxScheme: 'ryczalt',
  ryczaltRate: 0.12,
  sicknessOptIn: true,
  socialExempt: false
};

test('L4 partial month pro-rates ZUS Social (art. 18 ust. 9-10) and keeps Health 100% indivisible', () => {
  const full = computeMonthlyZusBreakdown({
    settings: baseSettings,
    year: 2026,
    month: 6, // 30 days
    cumulativeYtdRevenue: 50000
  });

  // 10 calendar days of L4 in June (30 days -> 20 billable days)
  const withL4 = computeMonthlyZusBreakdown({
    settings: {
      ...baseSettings,
      sickLeavePeriods: [
        { id: 'ezla_1', start: '2026-06-01', end: '2026-06-10', eligibleForBenefit: true, benefitCode: '313', certificateNumber: 'ZZ100001', status: 'active' }
      ]
    },
    year: 2026,
    month: 6,
    cumulativeYtdRevenue: 50000
  });

  const params = getStatutoryParams(2026);
  const expectedBase = Math.round((params.zusStandardBase * 20 / 30) * 100) / 100;
  assert.equal(withL4.sickLeave.hasSickLeave, true);
  assert.equal(withL4.sickLeave.sickDays, 10);
  assert.equal(withL4.sickLeave.eligibleSickDays, 10);
  assert.equal(withL4.sickLeave.billableSocialDays, 20);
  assert.equal(withL4.sickLeave.proRatedApplied, true);
  assert.equal(withL4.sickLeave.requiresZusRsa, true);
  assert.equal(withL4.social.base, expectedBase);
  assert.ok(withL4.social.total < full.social.total);
  // FP/FS still charged on reduced base when full-month base >= minWage (art. 104 ust. 1 pkt 2 & ust. 3)
  assert.equal(withL4.social.fp_fs, Math.round(expectedBase * 0.0245 * 100) / 100);
  // Health insurance is indivisible (niepodzielna)
  assert.equal(withL4.health, full.health);
  assert.ok(withL4.health > 0);
});

test('L4 full calendar month zeroes ZUS Social but keeps Health 100% full', () => {
  const full = computeMonthlyZusBreakdown({
    settings: baseSettings,
    year: 2026,
    month: 4, // 30 days
    cumulativeYtdRevenue: 50000
  });

  const fullMonthL4 = computeMonthlyZusBreakdown({
    settings: {
      ...baseSettings,
      sickLeavePeriods: [
        { id: 'ezla_full', start: '2026-04-01', end: '2026-04-30', eligibleForBenefit: true, benefitCode: '313', status: 'active' }
      ]
    },
    year: 2026,
    month: 4,
    cumulativeYtdRevenue: 50000
  });

  assert.equal(fullMonthL4.sickLeave.proRatedApplied, true);
  assert.equal(fullMonthL4.sickLeave.billableSocialDays, 0);
  assert.equal(fullMonthL4.social.total, 0);
  assert.equal(fullMonthL4.social.base, 0);
  assert.equal(fullMonthL4.health, full.health);
  assert.equal(fullMonthL4.total, full.health);
});

test('L4 without sicknessOptIn does NOT reduce ZUS Social for standard code 313', () => {
  const noOpt = { ...baseSettings, sicknessOptIn: false };
  const withoutL4 = computeMonthlyZusBreakdown({ settings: noOpt, year: 2026, month: 5, cumulativeYtdRevenue: 40000 });
  const withL4 = computeMonthlyZusBreakdown({
    settings: {
      ...noOpt,
      sickLeavePeriods: [{ start: '2026-05-05', end: '2026-05-14', eligibleForBenefit: true, benefitCode: '313' }]
    },
    year: 2026,
    month: 5,
    cumulativeYtdRevenue: 40000
  });

  assert.equal(withL4.sickLeave.hasSickLeave, true);
  assert.equal(withL4.sickLeave.proRatedApplied, false);
  assert.equal(withL4.sickLeave.ineligibleReason, 'no_sickness_opt_in');
  assert.equal(withL4.social.total, withoutL4.social.total);
});

test('L4 accident benefit (code 314) pro-rates ZUS Social even when sicknessOptIn is false', () => {
  const noOpt = { ...baseSettings, sicknessOptIn: false };
  const withoutL4 = computeMonthlyZusBreakdown({ settings: noOpt, year: 2026, month: 5, cumulativeYtdRevenue: 40000 });
  const withAccidentL4 = computeMonthlyZusBreakdown({
    settings: {
      ...noOpt,
      sickLeavePeriods: [{ start: '2026-05-01', end: '2026-05-10', eligibleForBenefit: true, benefitCode: '314' }]
    },
    year: 2026,
    month: 5,
    cumulativeYtdRevenue: 40000
  });

  assert.equal(withAccidentL4.sickLeave.proRatedApplied, true);
  assert.equal(withAccidentL4.sickLeave.eligibleSickDays, 10);
  assert.ok(withAccidentL4.social.total < withoutL4.social.total);
});

test('L4 with eligibleForBenefit=false (90-day waiting period) or status=cancelled does not reduce ZUS', () => {
  const baseline = computeMonthlyZusBreakdown({ settings: baseSettings, year: 2026, month: 7, cumulativeYtdRevenue: 40000 });

  const waiting = computeMonthlyZusBreakdown({
    settings: {
      ...baseSettings,
      sickLeavePeriods: [{ start: '2026-07-01', end: '2026-07-10', eligibleForBenefit: false, benefitCode: '313' }]
    },
    year: 2026,
    month: 7,
    cumulativeYtdRevenue: 40000
  });
  assert.equal(waiting.sickLeave.proRatedApplied, false);
  assert.equal(waiting.sickLeave.ineligibleReason, 'not_eligible_benefit');
  assert.equal(waiting.social.total, baseline.social.total);

  const cancelled = computeMonthlyZusBreakdown({
    settings: {
      ...baseSettings,
      sickLeavePeriods: [{ start: '2026-07-01', end: '2026-07-10', eligibleForBenefit: true, status: 'cancelled' }]
    },
    year: 2026,
    month: 7,
    cumulativeYtdRevenue: 40000
  });
  assert.equal(cancelled.sickLeave.hasSickLeave, false);
  assert.equal(cancelled.social.total, baseline.social.total);
});

test('Overlapping CEIDG suspension and L4 do not double-subtract days, and multi-month L4 splits cleanly', () => {
  const settings = {
    ...baseSettings,
    suspensionPeriods: [{ start: '2026-08-01', end: '2026-08-10' }], // 10 suspended days
    sickLeavePeriods: [{ start: '2026-08-06', end: '2026-09-05', eligibleForBenefit: true, benefitCode: '313' }]
  };
  // August (31 days): 1..10 suspended (10d), 11..31 sick (21 non-suspended sick days) => 0 billable days!
  const aug = computeMonthlyZusBreakdown({ settings, year: 2026, month: 8, cumulativeYtdRevenue: 40000 });
  assert.equal(aug.sickLeave.eligibleSickDays, 21);
  assert.equal(aug.sickLeave.billableSocialDays, 0);
  assert.equal(aug.social.total, 0);
  assert.ok(aug.health > 0); // partial suspension + L4 still owes full health!

  // September (30 days): 1..5 sick (5d) => 25 billable days
  const sep = getMonthSickLeaveInfo(settings, 2026, 9, { scheme: 'standard', sicknessOptIn: true });
  assert.equal(sep.sickDays, 5);
  assert.equal(sep.eligibleSickDays, 5);
  assert.equal(sep.billableSocialDays, 25);

  // L4 does NOT reduce active business days for Mały ZUS Plus (art. 18c ust. 1 ustawy o sus)
  const activeWithL4 = getActiveDaysInYear('2020-01-01', 2026, {
    ...baseSettings,
    sickLeavePeriods: [{ start: '2026-08-01', end: '2026-08-31', eligibleForBenefit: true }]
  });
  assert.equal(activeWithL4, 365);
});
