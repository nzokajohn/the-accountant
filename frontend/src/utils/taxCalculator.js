/**
 * Utility functions for Polish Sole Proprietorship (JDG) Tax and ZUS Calculations
 * Supports year-specific statutory parameters (2025, 2026, 2027; other years fall back to the nearest table).
 */
import { isReducingCorrection } from './ksefUtils.js';

export const STATUTORY_PARAMS_BY_YEAR = {
  2025: {
    year: 2025,
    minWage: 4666,
    avgWage: 8673,
    q4AvgWagePrev: 8549.18, // GUS Q4 2024 enterprise sector avg wage
    zusStandardBase: 5203.8, // 60% of 8,673 PLN
    zusPreferentialBase: 1399.8, // 30% of 4,666 PLN
    flatTaxHealthCap: 12900, // Obwieszczenie MF for 2025
    vatExemptionLimit: 200000, // Art. 113 ust. 1 ustawy o VAT (pre-2026)
    kasowyPitLimit: 1000000, // Art. 14c ustawy o PIT (2025)
    minHealthScaleFlat: 314.96, // 75% * 4,666 * 9% temporary 2025 floor
    minHealthBase: 3499.5, // 75% of 4,666
    ryczaltHealthTiers: [461.66, 769.43, 1384.97],
    carLimits: { ev: 225000, lowCo2: 150000, highCo2: 150000 },
    ikzeJdgLimit: 15611.4,
    ikzeStandardLimit: 10407.6,
    ikeLimit: 26019
  },
  2026: {
    year: 2026,
    minWage: 4806,
    avgWage: 9420,
    q4AvgWagePrev: 9228.64, // GUS Q4 2025 enterprise sector avg wage
    zusStandardBase: 5652, // 60% of 9,420 PLN
    zusPreferentialBase: 1441.8, // 30% of 4,806 PLN
    flatTaxHealthCap: 14100, // Obwieszczenie MF (Art. 30c ust. 2 pkt 2 ustawy o PIT)
    vatExemptionLimit: 240000, // Art. 113 ust. 1 ustawy o VAT (2026)
    kasowyPitLimit: 2000000, // Art. 14c ustawy o PIT (2026)
    minHealthScaleFlat: 432.54, // 100% * 4,806 * 9%
    minHealthBase: 4806,
    ryczaltHealthTiers: [498.35, 830.58, 1495.04],
    carLimits: { ev: 225000, lowCo2: 150000, highCo2: 100000 },
    ikzeJdgLimit: 16956,
    ikzeStandardLimit: 11304,
    ikeLimit: 28260
  },
  2027: {
    year: 2027,
    minWage: 4950, // Dz.U. 2026 poz. 1213
    avgWage: 10033, // prognozowane przeciętne wynagrodzenie, M.P. 2026 poz. 1098
    q4AvgWagePrev: 9228.64, // PROVISIONAL (2026 value): GUS publishes Q4 2026 in late January 2027
    zusStandardBase: 6019.8, // 60% of 10,033 PLN
    zusPreferentialBase: 1485, // 30% of 4,950 PLN
    flatTaxHealthCap: 15100, // M.P. 2026 poz. 1163
    vatExemptionLimit: 240000, // Art. 113 ust. 1 ustawy o VAT
    kasowyPitLimit: 2000000, // Art. 14c ustawy o PIT
    minHealthScaleFlat: 445.5, // 100% * 4,950 * 9%
    minHealthBase: 4950,
    ryczaltHealthTiers: [498.35, 830.58, 1495.04], // PROVISIONAL (2026 values): the 2027 tiers apply from the January contribution
    carLimits: { ev: 225000, lowCo2: 150000, highCo2: 100000 },
    ikzeJdgLimit: 18059.4, // M.P. 2026 poz. 1062
    ikzeStandardLimit: 12039.6, // M.P. 2026 poz. 1062
    ikeLimit: 30099, // M.P. 2026 poz. 1081
    // Figures not yet published when this table was added; replace them and empty this list.
    provisional: ['q4AvgWagePrev', 'ryczaltHealthTiers']
  }
};

export function getStatutoryParams(year = 2026) {
  const y = parseInt(year, 10) || 2026;
  if (STATUTORY_PARAMS_BY_YEAR[y]) {
    return { ...STATUTORY_PARAMS_BY_YEAR[y], requestedYear: y, isFallbackYear: false };
  }
  const baseYear = y < 2025 ? 2025 : 2027;
  // January 2025 still belongs to the Feb 2024 – Jan 2025 contribution year: minimum 9% of 4,242.
  const override = y === 2024 ? { minHealthScaleFlat: 381.78, minHealthBase: 4242 } : {};
  return { ...STATUTORY_PARAMS_BY_YEAR[baseYear], ...override, requestedYear: y, isFallbackYear: true };
}

// 2026 Minimum and Average wage parameters
export const MINIMUM_WAGE_2026 = STATUTORY_PARAMS_BY_YEAR[2026].minWage;
export const AVERAGE_WAGE_2026 = STATUTORY_PARAMS_BY_YEAR[2026].avgWage;
export const Q4_AVERAGE_WAGE_2025 = STATUTORY_PARAMS_BY_YEAR[2026].q4AvgWagePrev;

// 2026 ZUS Rates (Base amounts)
export const ZUS_STANDARD_BASE = STATUTORY_PARAMS_BY_YEAR[2026].zusStandardBase;
export const ZUS_PREFERENTIAL_BASE = STATUTORY_PARAMS_BY_YEAR[2026].zusPreferentialBase;

// Polish Tax Statutory Parameters (2026)
export const SCALE_THRESHOLD = 120000;
export const SCALE_BASE_TAX = 10800;
export const SCALE_ANNUAL_REDUCTION = 3600;
export const SCALE_REDUCTION = 300;
export const FLAT_TAX_HEALTH_CAP_2026 = STATUTORY_PARAMS_BY_YEAR[2026].flatTaxHealthCap;
export const VAT_EXEMPTION_LIMIT_2026 = STATUTORY_PARAMS_BY_YEAR[2026].vatExemptionLimit;
export const KASOWY_PIT_LIMIT_2026 = STATUTORY_PARAMS_BY_YEAR[2026].kasowyPitLimit;
export const CAR_LIMIT_EV_2026 = STATUTORY_PARAMS_BY_YEAR[2026].carLimits.ev;
export const CAR_LIMIT_LOW_CO2_2026 = STATUTORY_PARAMS_BY_YEAR[2026].carLimits.lowCo2;
export const CAR_LIMIT_HIGH_CO2_2026 = STATUTORY_PARAMS_BY_YEAR[2026].carLimits.highCo2;
export const MALY_ZUS_PLUS_REVENUE_LIMIT = 120000;

// 2026 Retirement Accounts (IKE / IKZE) Statutory Limits
export const IKZE_LIMIT_JDG_2026 = STATUTORY_PARAMS_BY_YEAR[2026].ikzeJdgLimit;
export const IKZE_LIMIT_STANDARD_2026 = STATUTORY_PARAMS_BY_YEAR[2026].ikzeStandardLimit;
export const IKE_LIMIT_2026 = STATUTORY_PARAMS_BY_YEAR[2026].ikeLimit;

/**
 * Checks whether a calendar month is on or after the JDG opening date month.
 * Months strictly before the opening month have 0 ZUS and 0 business obligations.
 *
 * @param {string} openingDateStr - YYYY-MM-DD
 * @param {string} calcDateStr - YYYY-MM-DD or YYYY-MM
 * @returns {boolean}
 */
export function isBusinessActiveInMonth(openingDateStr, calcDateStr) {
  if (!openingDateStr || !calcDateStr) return true;
  const openYmd = String(openingDateStr).trim();
  const calcYmd = String(calcDateStr).trim();
  const openParts = openYmd.split('-').map(Number);
  const calcParts = calcYmd.split('-').map(Number);
  if (openParts.length < 2 || calcParts.length < 2) return true;
  const [openY, openM] = openParts;
  const [calcY, calcM] = calcParts;
  if (!openY || !openM || !calcY || !calcM) return true;
  return (calcY * 12 + calcM) >= (openY * 12 + openM);
}

function parseYmdToUtcMs(ymd) {
  const parts = String(ymd || '').trim().split('-').map(Number);
  if (parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

function utcMsToYmd(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Normalizes all business suspension (zawieszenie) periods from user settings and CEIDG fields.
 * Returned periods use inclusive [start, end] dates (end === '' means ongoing suspension).
 *
 * @param {object} [settings=null]
 * @returns {Array<{ start: string, end: string }>}
 */
export function getNormalizedSuspensionPeriods(settings = null) {
  if (!settings || typeof settings !== 'object') return [];
  const periods = [];
  const seen = new Set();

  const pushPeriod = (startRaw, endRaw, endIsResumption = false) => {
    const start = String(startRaw || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return;
    let end = String(endRaw || '').trim().slice(0, 10);
    if (end && !/^\d{4}-\d{2}-\d{2}$/.test(end)) end = '';
    if (end && endIsResumption) {
      const startMs = parseYmdToUtcMs(start);
      const resMs = parseYmdToUtcMs(end);
      if (startMs !== null && resMs !== null && resMs > startMs) {
        end = utcMsToYmd(resMs - 86400000);
      }
    }
    const key = `${start}|${end}`;
    if (!seen.has(key)) {
      seen.add(key);
      periods.push({ start, end });
    }
  };

  if (Array.isArray(settings.suspensionPeriods)) {
    for (const p of settings.suspensionPeriods) {
      if (p && typeof p === 'object') {
        pushPeriod(p.start, p.end, Boolean(p.endIsResumption));
      }
    }
  }
  if (settings.suspensionDate) {
    // CEIDG dataWznowienia is the first active day back, so last suspended day is resumptionDate - 1 day
    pushPeriod(settings.suspensionDate, settings.resumptionDate || '', Boolean(settings.resumptionDate));
  }

  return periods.sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Returns suspension breakdown for a specific calendar month.
 * Under Polish law, a full calendar month of suspension means 0 ZUS social & 0 health insurance
 * and no ZUS DRA filing required for that month.
 *
 * @param {object} settings
 * @param {number} year
 * @param {number} month - 1..12
 * @returns {{ isFullySuspended: boolean, isPartiallySuspended: boolean, suspendedDays: number, activeDays: number, totalDays: number, period: { start: string, end: string } | null }}
 */
export function getMonthSuspensionInfo(settings, year, month) {
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const periods = getNormalizedSuspensionPeriods(settings);
  if (periods.length === 0) {
    return { isFullySuspended: false, isPartiallySuspended: false, suspendedDays: 0, activeDays: totalDays, totalDays, period: null };
  }

  const mStartMs = Date.UTC(year, month - 1, 1);
  const mEndMs = Date.UTC(year, month - 1, totalDays);
  let suspendedDays = 0;
  let matchedPeriod = null;

  for (let d = 1; d <= totalDays; d++) {
    const dayMs = Date.UTC(year, month - 1, d);
    for (const p of periods) {
      const pStartMs = parseYmdToUtcMs(p.start);
      const pEndMs = p.end ? parseYmdToUtcMs(p.end) : Number.POSITIVE_INFINITY;
      if (pStartMs !== null && dayMs >= pStartMs && dayMs <= pEndMs) {
        suspendedDays++;
        if (!matchedPeriod) matchedPeriod = p;
        break;
      }
    }
  }

  // Also handle open-ended CEIDG status='Zawieszony' without dates only if period matched
  const activeDays = Math.max(0, totalDays - suspendedDays);
  const isFullySuspended = suspendedDays >= totalDays;
  const isPartiallySuspended = suspendedDays > 0 && suspendedDays < totalDays;
  void mStartMs; void mEndMs;

  return {
    isFullySuspended,
    isPartiallySuspended,
    suspendedDays,
    activeDays,
    totalDays,
    period: matchedPeriod
  };
}

export function isMonthFullySuspended(settings, year, month) {
  return getMonthSuspensionInfo(settings, year, month).isFullySuspended;
}

/**
 * Normalizes active (non-cancelled) L4 / e-ZLA sick leave periods from user settings.
 * Returned periods use inclusive [start, end] YYYY-MM-DD dates.
 *
 * @param {object} [settings=null]
 * @returns {Array<{ id: string, start: string, end: string, eligibleForBenefit: boolean, certificateNumber: string, benefitCode: string, source: string, status: string, notes: string }>}
 */
export function getNormalizedSickLeavePeriods(settings = null) {
  if (!settings || typeof settings !== 'object' || !Array.isArray(settings.sickLeavePeriods)) return [];
  const periods = [];
  const seen = new Set();

  for (const raw of settings.sickLeavePeriods) {
    if (!raw || typeof raw !== 'object') continue;
    const status = String(raw.status || 'active').trim().toLowerCase();
    if (status === 'cancelled' || status === 'anulowane') continue;

    const start = String(raw.start || '').trim().slice(0, 10);
    const end = String(raw.end || raw.start || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) continue;
    const startMs = parseYmdToUtcMs(start);
    const endMs = parseYmdToUtcMs(end);
    if (startMs === null || endMs === null || endMs < startMs) continue;

    const cert = String(raw.certificateNumber || '').trim().toUpperCase();
    const benefitCode = String(raw.benefitCode || '313').trim() || '313';
    const eligibleForBenefit = raw.eligibleForBenefit !== false;
    const dedupKey = cert ? `cert:${cert}` : `${start}|${end}|${benefitCode}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    periods.push({
      id: String(raw.id || (cert ? `ezla_${cert}` : `l4_${start}_${end}`)),
      start,
      end,
      eligibleForBenefit,
      certificateNumber: cert,
      benefitCode,
      source: String(raw.source || 'manual'),
      status: 'active',
      notes: String(raw.notes || '')
    });
  }

  return periods.sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Computes L4 / e-ZLA sick-leave impact for a specific calendar month under Polish law
 * (art. 18 ust. 9-10 ustawy o systemie ubezpieczeń społecznych):
 * - ZUS Social base is pro-rated only for days covered by a benefit-eligible L4
 *   when the entrepreneur has voluntary sickness insurance (sicknessOptIn) OR
 *   holds an accident benefit (code 314, mandatory ubezpieczenie wypadkowe).
 * - Health insurance (składka zdrowotna) is indivisible (niepodzielna) and is NEVER reduced by L4.
 *
 * @param {object} settings
 * @param {number} year
 * @param {number} month - 1..12
 * @param {object} [opts]
 */
export function getMonthSickLeaveInfo(settings, year, month, opts = {}) {
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const periods = getNormalizedSickLeavePeriods(settings);
  const empty = {
    hasSickLeave: false,
    sickDays: 0,
    eligibleSickDays: 0,
    billableSocialDays: totalDays,
    totalDays,
    proRatedApplied: false,
    ineligibleReason: '',
    requiresZusRsa: false,
    benefitCodes: [],
    periods: []
  };
  if (periods.length === 0) return empty;

  const suspPeriods = getNormalizedSuspensionPeriods(settings);
  const sicknessOptIn = opts.sicknessOptIn !== undefined ? Boolean(opts.sicknessOptIn) : (settings?.sicknessOptIn !== false);
  const firstBillableDay = Number(opts.firstBillableDay) || 1; // e.g., mid-month Ulga -> Preferential transition

  let sickDays = 0;
  let eligibleSickDays = 0;
  let activeBillableDaysBeforeL4 = 0;
  let sawAnyIneligibleByOptIn = false;
  let sawAnyIneligibleByFlag = false;
  const matchedPeriodsMap = new Map();
  const benefitCodesSet = new Set();

  for (let d = 1; d <= totalDays; d++) {
    const dayMs = Date.UTC(year, month - 1, d);
    let isSuspended = false;
    for (const sp of suspPeriods) {
      const spStart = parseYmdToUtcMs(sp.start);
      const spEnd = sp.end ? parseYmdToUtcMs(sp.end) : Number.POSITIVE_INFINITY;
      if (spStart !== null && dayMs >= spStart && dayMs <= spEnd) {
        isSuspended = true;
        break;
      }
    }

    const isBillableCalendarDay = !isSuspended && d >= firstBillableDay;
    if (isBillableCalendarDay) activeBillableDaysBeforeL4++;

    let dayHasSick = false;
    let dayHasEligibleSick = false;
    for (const p of periods) {
      const pStart = parseYmdToUtcMs(p.start);
      const pEnd = parseYmdToUtcMs(p.end);
      if (pStart !== null && pEnd !== null && dayMs >= pStart && dayMs <= pEnd) {
        dayHasSick = true;
        matchedPeriodsMap.set(p.id, p);
        benefitCodesSet.add(p.benefitCode);
        const qualifiesByInsurance = sicknessOptIn || p.benefitCode === '314';
        if (!p.eligibleForBenefit) {
          sawAnyIneligibleByFlag = true;
        } else if (!qualifiesByInsurance) {
          sawAnyIneligibleByOptIn = true;
        } else {
          dayHasEligibleSick = true;
        }
      }
    }

    if (dayHasSick) sickDays++;
    if (dayHasEligibleSick && isBillableCalendarDay) eligibleSickDays++;
  }

  if (sickDays === 0) return empty;

  const scheme = opts.scheme || 'standard';
  const isSocialExempt = Boolean(opts.isSocialExempt);
  let ineligibleReason = '';
  let effectiveEligibleSickDays = eligibleSickDays;

  if (scheme === 'start' && firstBillableDay <= 1 && !opts.hasUlgaTransition) {
    ineligibleReason = 'ulga_na_start';
    effectiveEligibleSickDays = 0;
  } else if (isSocialExempt) {
    ineligibleReason = 'social_exempt';
    effectiveEligibleSickDays = 0;
  } else if (effectiveEligibleSickDays === 0) {
    ineligibleReason = sawAnyIneligibleByOptIn ? 'no_sickness_opt_in' : (sawAnyIneligibleByFlag ? 'not_eligible_benefit' : '');
  }

  const proRatedApplied = effectiveEligibleSickDays > 0;
  const billableSocialDays = Math.max(0, activeBillableDaysBeforeL4 - effectiveEligibleSickDays);

  return {
    hasSickLeave: true,
    sickDays,
    eligibleSickDays: effectiveEligibleSickDays,
    billableSocialDays,
    totalDays,
    proRatedApplied,
    ineligibleReason,
    requiresZusRsa: proRatedApplied,
    benefitCodes: Array.from(benefitCodesSet),
    periods: Array.from(matchedPeriodsMap.values())
  };
}

/**
 * Checks whether a specific YYYY-MM-DD date falls within a CEIDG business suspension period.
 * Also handles ceidgStatus containing 'zawiesz' when no explicit resumptionDate is present.
 *
 * @param {object} settings
 * @param {string} dateStr - YYYY-MM-DD
 * @returns {{ suspended: boolean, period: { start: string, end: string } | null }}
 */
export function isDateDuringSuspension(settings, dateStr) {
  const ymd = String(dateStr || '').trim().slice(0, 10);
  const dayMs = parseYmdToUtcMs(ymd);
  const periods = getNormalizedSuspensionPeriods(settings);

  if (dayMs !== null) {
    for (const p of periods) {
      const pStartMs = parseYmdToUtcMs(p.start);
      const pEndMs = p.end ? parseYmdToUtcMs(p.end) : Number.POSITIVE_INFINITY;
      if (pStartMs !== null && dayMs >= pStartMs && dayMs <= pEndMs) {
        return { suspended: true, period: p };
      }
    }
  }

  const statusLower = String(settings?.ceidgStatus || '').toLowerCase();
  if (statusLower.includes('zawiesz') && !settings?.resumptionDate && periods.length === 0) {
    return { suspended: true, period: { start: settings?.suspensionDate || '', end: '' } };
  }

  return { suspended: false, period: null };
}

/**
 * Calculates how many calendar days a business was active in a given calendar year
 * based on its openingDate and any suspension periods (Art. 18c ust. 1 & 4 ustawy o sus).
 *
 * @param {string} openingDateStr - YYYY-MM-DD
 * @param {number} year - e.g. 2025
 * @param {object} [settings=null] - optional settings with suspensionPeriods / suspensionDate
 * @returns {number} Active days in that year (0..365/366)
 */
export function getActiveDaysInYear(openingDateStr, year, settings = null) {
  let activeStartMs = Date.UTC(year, 0, 1);
  const endOfYearMs = Date.UTC(year, 11, 31);

  if (openingDateStr) {
    const parts = String(openingDateStr).trim().split('-').map(Number);
    if (parts.length >= 3 && parts[0] && parts[1] && parts[2]) {
      const [openY, openM, openD] = parts;
      if (openY > year) return 0;
      if (openY === year) {
        const openUtc = Date.UTC(year, openM - 1, openD);
        if (openUtc > endOfYearMs) return 0;
        activeStartMs = Math.max(activeStartMs, openUtc);
      }
    }
  }

  const periods = getNormalizedSuspensionPeriods(settings);
  if (periods.length === 0) {
    return Math.max(0, Math.floor((endOfYearMs - activeStartMs) / 86400000) + 1);
  }

  let activeDays = 0;
  for (let ms = activeStartMs; ms <= endOfYearMs; ms += 86400000) {
    let isSuspended = false;
    for (const p of periods) {
      const pStartMs = parseYmdToUtcMs(p.start);
      const pEndMs = p.end ? parseYmdToUtcMs(p.end) : Number.POSITIVE_INFINITY;
      if (pStartMs !== null && ms >= pStartMs && ms <= pEndMs) {
        isSuspended = true;
        break;
      }
    }
    if (!isSuspended) activeDays++;
  }
  return activeDays;
}

/**
 * Calculates the Mały ZUS Plus monthly assessment base (Art. 18c ust. 2 ustawy o sus):
 * `(priorYearIncome / daysActiveInPriorYear) * 30 * 0.5`, clamped between 30% of minimum wage (1,441.80 PLN)
 * and 60% of average wage (5,652.00 PLN).
 *
 * @param {object} settings
 * @param {number} [calcYear=2026]
 * @returns {number}
 */
export function getMalyZusPlusBase(settings, calcYear = 2026) {
  const params = getStatutoryParams(calcYear);
  if (!settings) return params.zusStandardBase;
  const customBase = Number(settings.malyZusPlusBase);
  if (customBase > 0) {
    return Math.min(params.zusStandardBase, Math.max(params.zusPreferentialBase, Math.round(customBase * 100) / 100));
  }
  // Ryczałt: income for Mały ZUS Plus is prior-year revenue × 0.5 (art. 18c ust. 4 ustawy o sus).
  // ponytail: assumes last year was on ryczałt too when no income was entered.
  const priorIncome = Number(settings.priorYearIncome)
    || (settings.taxScheme === 'ryczalt' ? (Number(settings.priorYearRevenue) || 0) * 0.5 : 0);
  if (priorIncome <= 0) return params.zusPreferentialBase;
  const priorYear = (Number(calcYear) || 2026) - 1;
  const daysActivePriorYear = Number(settings.priorYearActiveDays) || getActiveDaysInYear(settings.openingDate, priorYear, settings);
  if (daysActivePriorYear <= 0) return params.zusStandardBase;
  const avgMonthlyIncome = (priorIncome / daysActivePriorYear) * 30;
  const rawBase = Math.round(avgMonthlyIncome * 0.5 * 100) / 100;
  return Math.min(params.zusStandardBase, Math.max(params.zusPreferentialBase, rawBase));
}

/**
 * Checks statutory Mały ZUS Plus eligibility for a given calculation date (Art. 18c ust. 1 & ust. 11 ustawy o sus):
 * 1. Business must have operated for >= 60 calendar days in the prior calendar year.
 * 2. Prior-year revenue (if provided) must not exceed 120,000 PLN pro-rated by active days in the prior year.
 * 3. Cannot exceed 36 months of Mały ZUS Plus within a 60-month window after Ulga na Start + Preferential ZUS.
 */
export function isEligibleForMalyZusPlus(openingDateStr, calcDateStr, settings = null) {
  if (!settings?.malyZusPlus) return false;
  const calcParts = String(calcDateStr || '2026-01-01').split('-').map(Number);
  const calcYear = calcParts[0] || 2026;
  const priorYear = calcYear - 1;

  if (openingDateStr) {
    const activeDaysPrior = Number(settings.priorYearActiveDays) || getActiveDaysInYear(openingDateStr, priorYear, settings);
    if (activeDaysPrior < 60) return false; // Statutory minimum 60 calendar days in prior year
    const isLeap = (priorYear % 4 === 0 && priorYear % 100 !== 0) || (priorYear % 400 === 0);
    const proRatedLimit = Math.round((MALY_ZUS_PLUS_REVENUE_LIMIT * activeDaysPrior) / (isLeap ? 366 : 365) * 100) / 100;
    const priorRev = Number(settings.priorYearRevenue) || 0;
    if (priorRev > proRatedLimit) return false;
  }
  return true;
}

/**
 * Calculates the ZUS scheme type based on JDG opening date and calculation date.
 * 
 * @param {string} openingDateStr - YYYY-MM-DD
 * @param {string} calcDateStr - YYYY-MM-DD
 * @param {object} [settings=null] - User settings (for Mały ZUS Plus)
 * @returns {'inactive' | 'start' | 'preferential' | 'maly_zus_plus' | 'standard'}
 */
/**
 * Art. 18c ust. 11 ustawy o sus: Mały ZUS Plus for max 36 months within any 60-month window.
 * Counted from the user's actual MZP start (settings.malyZusPlusStartDate, YYYY-MM[-DD]).
 * ponytail: assumes continuous use since start; record a new start date after a break.
 * Without a start date the user's MZP election is trusted.
 */
export function isWithinMalyZusPlusWindow(settings, calcY, calcM) {
  const raw = String(settings?.malyZusPlusStartDate || '').trim();
  const m = raw.match(/^(\d{4})-(\d{2})/);
  if (!m) return true;
  // From 1 January 2026 the 36-in-60 count starts afresh: months used before 2026 are not counted.
  const fresh = calcY >= 2026 && Number(m[1]) < 2026;
  const k = fresh ? (calcY - 2026) * 12 + (calcM - 1) : (calcY - Number(m[1])) * 12 + (calcM - Number(m[2]));
  return k >= 0 && (k % 60) < 36;
}

/**
 * Mid-month opening: Ulga na start (art. 18 ust. 1 Prawo przedsiębiorców) runs to the end of the 6th full
 * calendar month after the opening month, so preferential ZUS starts on the 1st of the next month. Always null.
 */
export function getUlgaTransitionPartialMonth(openingDateStr, year, month) {
  // ZUS counts 6 full calendar months and does not count the opening month when it is not full
  // (its example: opened 7 May, relief until 30 November), so there is no partial preferential month.
  // ponytail: callers keep their partial-month plumbing; remove it if this never returns a value again.
  void openingDateStr; void year; void month;
  return null;
}

export function getZusScheme(openingDateStr, calcDateStr, settings = null) {
  if (!openingDateStr) return settings?.malyZusPlus ? 'maly_zus_plus' : 'standard';
  
  const openParts = String(openingDateStr).trim().split('-').map(Number);
  const calcParts = String(calcDateStr || '2026-01-01').trim().split('-').map(Number);
  if (openParts.length < 2 || calcParts.length < 2) {
    return settings?.malyZusPlus ? 'maly_zus_plus' : 'standard';
  }
  const [openY, openM, openD = 1] = openParts;
  const [calcY, calcM] = calcParts;
  if (!Number.isFinite(openY) || !Number.isFinite(openM) || !Number.isFinite(calcY) || !Number.isFinite(calcM)) {
    return settings?.malyZusPlus ? 'maly_zus_plus' : 'standard';
  }

  // Diff in calendar months
  const diffMonths = (calcY - openY) * 12 + (calcM - openM);
  
  if (diffMonths < 0) return 'inactive'; // Before company was opened
  
  // Calculate if opened on 1st day of month
  const openedOnFirst = openD === 1;
  
  // Ulga na start:
  // - Opened on 1st: 6 full months
  // - Opened after 1st: opening partial month + 6 full months (total 7 calendar months)
  const ulgaNaStartMonths = openedOnFirst ? 6 : 7;
  const preferentialEndMonths = ulgaNaStartMonths + 24;
  
  if (diffMonths < ulgaNaStartMonths) {
    return 'start';
  } else if (diffMonths < preferentialEndMonths) {
    return 'preferential';
  } else if (
    isEligibleForMalyZusPlus(openingDateStr, calcDateStr, settings) &&
    isWithinMalyZusPlusWindow(settings, calcY, calcM)
  ) {
    return 'maly_zus_plus';
  } else {
    return 'standard';
  }
}

/**
 * Checks if a specific month is exempt from JDG ZUS Social contributions
 * due to an active Employment Contract (Umowa o Pracę - UoP) with salary >= minimum wage
 * or active social exemption with valid date range.
 * 
 * @param {object} settings 
 * @param {string} monthDateStr - YYYY-MM or YYYY-MM-DD
 * @returns {boolean}
 */
export function isUopExemptForMonth(settings, monthDateStr) {
  if (!settings) return false;
  const uopGross = Number(settings.uopIncome) || 0;
  const hasUopConfig = Boolean(settings.socialExempt || uopGross > 0);
  if (!hasUopConfig) return false;

  const calcYear = parseInt(String(monthDateStr || '2026-01').slice(0, 4), 10) || 2026;
  const params = getStatutoryParams(calcYear);
  const qualifies = uopGross >= params.minWage || settings.socialExempt;
  if (!qualifies) return false;

  const targetDate = new Date(monthDateStr.length === 7 ? `${monthDateStr}-01` : monthDateStr);

  if (settings.employmentStartDate) {
    const startDate = new Date(settings.employmentStartDate.length === 7 ? `${settings.employmentStartDate}-01` : settings.employmentStartDate);
    if (targetDate < startDate) return false;
  }

  if (settings.employmentEndDate) {
    const endDate = new Date(settings.employmentEndDate.length === 7 ? `${settings.employmentEndDate}-28` : settings.employmentEndDate);
    if (targetDate > endDate) return false;
  }

  return true;
}

/**
 * Employment that starts or ends inside the month (day-precise dates): social contributions are due only for
 * the days outside employment, with the base reduced in proportion (art. 18 ust. 9–10 ustawy o sus).
 * Returns { activeDays, totalDays } for the billable days, or null when the whole month is one way or the other.
 */
export function getUopPartialMonth(settings, year, month) {
  if (!settings) return null;
  const uopGross = Number(settings.uopIncome) || 0;
  if (!(settings.socialExempt || uopGross >= getStatutoryParams(year).minWage)) return null;
  const ms = `${year}-${String(month).padStart(2, '0')}`;
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dayIn = (d) => (typeof d === 'string' && d.length === 10 && d.startsWith(ms) ? Number(d.slice(8)) : 0);
  const startDay = dayIn(settings.employmentStartDate);
  const endDay = dayIn(settings.employmentEndDate);
  const activeDays = (startDay > 1 ? startDay - 1 : 0) + (endDay && endDay < totalDays ? totalDays - endDay : 0);
  return activeDays > 0 ? { activeDays, totalDays } : null;
}

export function isWakacjeSkladkoweForMonth(settings, monthDateStr) {
  if (!settings || !settings.wakacjeSkladkoweMonth || !monthDateStr) return false;
  const monthKey = String(monthDateStr).slice(0, 7); // YYYY-MM
  const rawSetting = String(settings.wakacjeSkladkoweMonth).trim();
  if (!rawSetting) return false;
  const tokens = rawSetting.split(',').map(s => s.trim()).filter(Boolean);
  for (const settingVal of tokens) {
    if (settingVal === monthKey) return true;
    if (settingVal.length === 2 && monthKey.endsWith(`-${settingVal}`)) return true;
  }
  return false;
}

export function isSocialExemptForMonth(settings, monthDateStr) {
  return isUopExemptForMonth(settings, monthDateStr) || isWakacjeSkladkoweForMonth(settings, monthDateStr);
}

/**
 * Calculates monthly ZUS social contributions (year-aware & supports partial/full suspension pro-rating).
 */
export function calculateZusSocial(scheme, sicknessOptIn = true, settings = null, year = 2026, monthSuspension = null) {
  if (scheme === 'start' || scheme === 'inactive' || monthSuspension?.isFullySuspended) {
    return {
      base: 0,
      pension: 0,
      disability: 0,
      sickness: 0,
      accident: 0,
      fp_fs: 0,
      total: 0
    };
  }

  const params = getStatutoryParams(year);
  const rawBase = scheme === 'preferential'
    ? params.zusPreferentialBase
    : (scheme === 'maly_zus_plus' ? getMalyZusPlusBase(settings, params.year) : params.zusStandardBase);
  const base = (monthSuspension?.isPartiallySuspended && monthSuspension.totalDays > 0 && rawBase > 0)
    ? Math.round((rawBase * monthSuspension.activeDays / monthSuspension.totalDays) * 100) / 100
    : rawBase;

  const pension = Math.round(base * 0.1952 * 100) / 100;
  const disability = Math.round(base * 0.0800 * 100) / 100;
  const sickness = sicknessOptIn ? Math.round(base * 0.0245 * 100) / 100 : 0;
  const accident = Math.round(base * 0.0167 * 100) / 100;
  // FP threshold is tested on the full-month base, before day pro-rating (art. 104 ust. 1 pkt 2 ustawy o promocji zatrudnienia)
  const fp_fs = rawBase >= params.minWage ? Math.round(base * 0.0245 * 100) / 100 : 0;
  const total = Math.round((pension + disability + sickness + accident + fp_fs) * 100) / 100;

  return { base, pension, disability, sickness, accident, fp_fs, total };
}

function normalizeCalcYmd(dStr) {
  const raw = String(dStr || '').trim().split('T')[0];
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const m = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : raw;
}

/**
 * Statutory PIT Revenue Date (Art. 14 ust. 1c & Art. 14c Kasowy PIT):
 * - Kasowy PIT eligible B2B non-fixed-asset: paymentDate when paid, or issueDate + 24 months fallback.
 * - Standard PIT: earliest of saleDate, issueDate, or prior paymentDate.
 */
export function getPitRevenueDateYmd(inv, settings = null, referenceDateYmd = null) {
  if (!inv) return null;
  const saleYmd = normalizeCalcYmd(inv.saleDate || inv.date_delivery || '');
  const issueYmd = normalizeCalcYmd(inv.issueDate || inv.date_issued || '');
  const payYmd = (inv.isPaid || String(inv.status || '').toLowerCase() === 'paid')
    ? normalizeCalcYmd(inv.paymentDate || '')
    : '';
  // Art. 14 ust. 1m PIT: a correction lowering revenue is recognised on its own issue date
  if (isReducingCorrection(inv)) return issueYmd || saleYmd || null;
  const standardCandidates = [saleYmd, issueYmd, payYmd].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const standardYmd = standardCandidates[0] || issueYmd || saleYmd || null;

  if (!settings?.kasowyPit) return standardYmd;
  if (inv.isB2C === true || inv.isB2c === true || String(inv.buyerType || '').toLowerCase() === 'b2c' || inv.isFixedAssetSale === true) {
    return standardYmd;
  }

  if (inv.isPaid || String(inv.status || '').toLowerCase() === 'paid') {
    return payYmd || standardYmd;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueYmd)) return null;
  const twoYearsDate = new Date(`${issueYmd}T00:00:00Z`);
  if (Number.isNaN(twoYearsDate.getTime())) return null;
  twoYearsDate.setUTCFullYear(twoYearsDate.getUTCFullYear() + 2);
  const twoYearYmd = twoYearsDate.toISOString().slice(0, 10);
  if (referenceDateYmd) {
    const refYmd = normalizeCalcYmd(referenceDateYmd);
    if (refYmd && refYmd < twoYearYmd) return null;
  }
  return twoYearYmd;
}

export function getPitExpenseDateYmd(exp, settings = null) {
  if (!exp) return null;
  const issueYmd = normalizeCalcYmd(exp.date_issued || exp.issueDate || '');
  if (!settings?.kasowyPit) return issueYmd || null;
  if (!exp.isPaid) return null;
  const payYmd = normalizeCalcYmd(exp.paymentDate || '');
  return payYmd || issueYmd || null;
}

export function isInvoiceRecognizedForPit(inv, settings, referenceDateYmd = null) {
  if (!inv) return false;
  if (!settings?.kasowyPit) return true;
  if (inv.isPaid || String(inv.status || '').toLowerCase() === 'paid') return true;
  if (inv.isB2C === true || inv.isB2c === true || String(inv.buyerType || '').toLowerCase() === 'b2c' || inv.isFixedAssetSale === true) {
    return true;
  }
  const rawIssue = normalizeCalcYmd(inv.issueDate || inv.date_issued || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawIssue)) return false;
  const issueDate = new Date(`${rawIssue}T00:00:00Z`);
  if (Number.isNaN(issueDate.getTime())) return false;
  issueDate.setUTCFullYear(issueDate.getUTCFullYear() + 2);
  const twoYearYmd = issueDate.toISOString().slice(0, 10);
  const checkYmd = normalizeCalcYmd(referenceDateYmd) || new Date().toISOString().slice(0, 10);
  return checkYmd >= twoYearYmd;
}

export function isExpenseRecognizedForPit(exp, settings) {
  if (!exp) return false;
  if (!settings?.kasowyPit) return true;
  return Boolean(exp.isPaid);
}

/**
 * Passenger Car (Samochód osobowy) & VAT-Exempt KUP Calculator (P2-08, P2-09):
 * 1. VAT-exempt taxpayers (vatStatus === 'exempt' || vatPayer === false): 0 VAT recovery; full gross enters KUP base.
 * 2. Three distinct statutory KUP paths under Art. 23 ust. 1 ustawy o PIT:
 *    - 'purchase' (pkt 4): Purchased asset depreciation -> carLimit/carValue proportion ONLY (NO 75% operating limit).
 *    - 'lease' (pkt 47a + pkt 46a): Leasing -> carLimit/carValue proportion on capital part (100% on interest),
 *      then 75% mixed-use limit applied to the installment when usageMode !== 'business_100' (100% if VAT-26 business_100).
 *    - 'operating' (pkt 46a / pkt 47): Running costs (fuel, repairs, insurance, tires, parking) ->
 *      75% mixed-use (or 20% private_20, 100% business_100); optional AC insurance >150k capped per pkt 47.
 */
export function isFixedAssetAboveLimit(exp, netPln = null) {
  if (!exp || !(exp.isFixedAsset || exp.assetType === 'fixed')) return false;
  const net = netPln !== null ? netPln : Number(exp.netAmount ?? exp.net_pln ?? 0);
  return Number(net) > 10000;
}

export const VEHICLE_DEDUCTION_TO_USAGE = { company_mixed: 'mixed', private_mixed: 'private_20', company_full: 'business_100' };
const USAGE_TO_VEHICLE_DEDUCTION = { mixed: 'company_mixed', private_20: 'private_mixed', private: 'private_mixed', business_100: 'company_full' };
/** Value for the Expenses-form vehicle selector: the expense's own choice, else the Settings default. */
export const defaultVehicleDeduction = (exp, settings) =>
  exp?.vehicleDeduction || USAGE_TO_VEHICLE_DEDUCTION[exp?.carUsageMode || settings?.carUsageDefault] || 'company_mixed';

export function getEffectiveExpenseTaxAmounts(exp, settings = null) {
  if (!exp) return { netPln: 0, vatPln: 0, rawNetPln: 0, rawVatPln: 0, isCarAdjusted: false };

  const parsedNet = Number(exp.netAmount !== undefined ? exp.netAmount : (exp.net_pln !== undefined ? exp.net_pln : (exp.net_val || 0)));
  const parsedVat = Number(exp.vatAmount !== undefined ? exp.vatAmount : (exp.vat_pln !== undefined ? exp.vat_pln : (exp.vat_val || 0)));
  const rawNetPln = Number.isFinite(parsedNet) ? parsedNet : 0;
  const rawVatPln = Number.isFinite(parsedVat) ? parsedVat : 0;
  const isVatExemptTaxpayer = settings?.vatStatus === 'exempt' || settings?.vatPayer === false;

  // Art. 22a/22d PIT: a fixed asset above 10,000 PLN net is depreciated, not expensed at once.
  // ponytail: depreciation schedule (ewidencja ŚT) is not modelled; the cost enters KUP only via the accountant's write-offs.
  if (isFixedAssetAboveLimit(exp, rawNetPln)) {
    return {
      netPln: 0,
      vatPln: isVatExemptTaxpayer ? 0 : rawVatPln,
      rawNetPln,
      rawVatPln,
      isCarAdjusted: false,
      isFixedAsset: true
    };
  }

  const cat = String(exp.category || exp.expense_category || '').toLowerCase();
  const isCarCategory = cat === 'car' || cat.startsWith('car_') || cat === 'vehicle' || cat === 'samochod';
  const carEnabled = settings?.hasCompanyCar !== false && settings?.carUsageDefault !== 'none';

  if (!isCarCategory || !carEnabled) {
    if (isVatExemptTaxpayer) {
      return {
        netPln: Math.round((rawNetPln + rawVatPln) * 100) / 100,
        vatPln: 0,
        rawNetPln,
        rawVatPln,
        isCarAdjusted: false
      };
    }
    return { netPln: rawNetPln, vatPln: rawVatPln, rawNetPln, rawVatPln, isCarAdjusted: false };
  }

  const expYear = parseInt(String(exp.issueDate || exp.date_issued || exp.saleDate || '2026').slice(0, 4), 10) || 2026;
  const params = getStatutoryParams(expYear);
  // Per-expense choice from the Expenses form (vehicleDeduction) overrides the Settings default
  const usageMode = exp.carUsageMode || VEHICLE_DEDUCTION_TO_USAGE[exp.vehicleDeduction] || settings?.carUsageDefault || 'mixed';
  const co2Tier = exp.carCo2Tier || settings?.carCo2Tier || 'ice_100k';
  const carLimit = co2Tier === 'ev_225k'
    ? params.carLimits.ev
    : (co2Tier === 'phev_150k' ? params.carLimits.lowCo2 : params.carLimits.highCo2);

  const deductibleVat = isVatExemptTaxpayer
    ? 0
    : Math.round(rawVatPln * (usageMode === 'business_100' ? 1.0 : 0.5) * 100) / 100;
  const unrecoveredVat = Math.round((rawVatPln - deductibleVat) * 100) / 100;
  const costBaseWithUnrecoveredVat = rawNetPln + unrecoveredVat;

  const text = `${exp.description || ''} ${exp.seller || ''}`;
  const carValue = Number(exp.carValuePln || settings?.carValuePln || 0);
  const isPurchase = exp.carExpenseType === 'purchase' || exp.carExpenseType === 'depreciation'
    || Boolean(exp.isCarPurchaseDepreciation)
    || /\b(amortyzacja\s*samochod|wykup\s*samochodu\s*na\s*środek\s*trwały|zakup\s*pojazdu)\b/i.test(text);
  const isLease = !isPurchase && (
    exp.carExpenseType === 'lease'
    || Boolean(exp.isCarLease)
    || Boolean(exp.isCarLeaseOrPurchase)
    || /\b(leasing|rata leasingowa|najem długoterminowy)\b/i.test(text)
  );
  const isAcInsurance = exp.carExpenseType === 'insurance_ac' || Boolean(exp.isAcInsurance) || /\b(autocasco|\bac\b)\b/i.test(text);
  const carPath = isPurchase ? 'purchase' : (isLease ? 'lease' : 'operating');

  // A combustion car entered in the fixed-asset register before 2026 keeps the 150,000 limit for depreciation;
  // leases follow the new limit from 2026 whatever their start date.
  const keepsOldLimit = isPurchase && co2Tier === 'ice_100k' && expYear >= 2026
    && Boolean(exp.carInRegisterBefore2026 ?? settings?.carInRegisterBefore2026);
  const appliedLimit = keepsOldLimit ? getStatutoryParams(2025).carLimits.highCo2 : carLimit;
  const capRatio = (carValue > appliedLimit && appliedLimit > 0) ? Math.min(1, appliedLimit / carValue) : 1;
  const mixedOperatingFactor = (usageMode === 'private_20' || usageMode === 'private')
    ? 0.20
    : (usageMode === 'business_100' ? 1.0 : 0.75);

  let deductibleNet = costBaseWithUnrecoveredVat;
  if (carPath === 'purchase') {
    // Path 1: Purchased asset depreciation -> statutory value proportion only, NO 75% limit
    deductibleNet = Math.round(costBaseWithUnrecoveredVat * capRatio * 100) / 100;
  } else if (carPath === 'lease') {
    // Path 2: Leased vehicle -> proportion cap on the capital part only (art. 23 ust. 1 pkt 47a). The 75% mixed-use
    // limit (pkt 46a) covers running costs, not the lease instalment.
    const capPart = Number(exp.carCapitalPartPln);
    const intPart = Number(exp.carInterestPartPln);
    const afterValueCap = (Number.isFinite(capPart) && capPart >= 0 && Number.isFinite(intPart) && intPart >= 0 && rawNetPln > 0)
      ? costBaseWithUnrecoveredVat * (((capPart * capRatio) + intPart) / (capPart + intPart || rawNetPln))
      : costBaseWithUnrecoveredVat * capRatio;
    deductibleNet = Math.round(afterValueCap * 100) / 100;
  } else {
    // Path 3: Running/operating costs (fuel, repairs, insurance, tires) -> 75% mixed / 20% private / 100% VAT-26
    const acCap = (isAcInsurance && carValue > 150000) ? Math.min(1, 150000 / carValue) : 1;
    deductibleNet = Math.round(costBaseWithUnrecoveredVat * acCap * mixedOperatingFactor * 100) / 100;
  }

  return {
    netPln: deductibleNet,
    vatPln: deductibleVat,
    rawNetPln,
    rawVatPln,
    isCarAdjusted: isVatExemptTaxpayer || usageMode !== 'business_100' || ((carPath === 'purchase' || carPath === 'lease') && carValue > appliedLimit) || (isAcInsurance && carValue > 150000),
    carPath,
    usageMode,
    carLimit: appliedLimit
  };
}

/**
 * Calculates monthly Health Insurance (Składka Zdrowotna) — year-aware (2025/2026).
 * For 'scale' and 'flat', pass prior month (M-1) income per Art. 81 ust. 2c Health Care Act.
 */
export function calculateHealthInsurance(taxScheme, prevMonthIncomeOrRevenue, cumulativeYtdRevenue = 0, cumulativeYtdSocialPaid = 0, year = 2026) {
  const params = getStatutoryParams(year);
  const minHealth = params.minHealthScaleFlat;

  if (taxScheme === 'scale') {
    const calculated = Math.round(Math.max(0, Number(prevMonthIncomeOrRevenue) || 0) * 0.09 * 100) / 100;
    return Math.max(calculated, minHealth);
  }

  if (taxScheme === 'flat') {
    const calculated = Math.round(Math.max(0, Number(prevMonthIncomeOrRevenue) || 0) * 0.049 * 100) / 100;
    return Math.max(calculated, minHealth);
  }

  if (taxScheme === 'ryczalt') {
    const effectiveRevenue = Math.max(0, cumulativeYtdRevenue - cumulativeYtdSocialPaid);
    const [t1, t2, t3] = params.ryczaltHealthTiers;
    if (effectiveRevenue <= 60000) return t1;
    if (effectiveRevenue <= 300000) return t2;
    return t3;
  }

  return minHealth;
}

/**
 * Canonical monthly ZUS Social + Health calculator shared across Dashboard, TaxFilingsTab, and taxScheduler (P2-11).
 */
/**
 * Prior-year December seed shared by every yearly schedule (Dashboard, Tax Filings, Accountant Portal, scheduler).
 * - December health uses November income (art. 81 ust. 2b ustawy o świadczeniach); ryczałt tier uses the full
 *   prior-year revenue minus social ZUS paid (art. 81 ust. 2h), not December alone.
 * - janHealthIncome: December income after the social ZUS paid in December, the January health base.
 * Income for month M = revenue − costs − social ZUS paid in M (the M−1 contribution), as in the main loops.
 */
export function computePriorDecemberSeed({ year, invoices = [], expenses = [], settings = {} }) {
  const y = (parseInt(year, 10) || 2026) - 1;
  const monthStats = (m) => {
    const ms = `${y}-${String(m).padStart(2, '0')}`;
    const rev = invoices.filter((inv) => {
      const d = getPitRevenueDateYmd(inv, settings, `${ms}-28`);
      return d && d.startsWith(ms);
    }).reduce((sum, inv) => sum + (Number(inv?.summaryPln?.net ?? inv?.summary?.net ?? inv?.netAmount) || 0), 0);
    const cost = expenses.filter((exp) => {
      const d = getPitExpenseDateYmd(exp, settings);
      return d && d.startsWith(ms);
    }).reduce((sum, exp) => sum + getEffectiveExpenseTaxAmounts(exp, settings).netPln, 0);
    return { rev, cost };
  };
  const socialDue = (m) => computeMonthlyZusBreakdown({ settings, year: y, month: m }).social.total;
  let cumRev = 0;
  let cumSocialPaid = 0;
  let prevSocial = 0; // social paid in January belongs to the year before
  const healthIncomeOf = createHealthIncomeTracker();
  let novIncome = 0;
  let decIncome = 0;
  for (let m = 1; m <= 12; m++) {
    const s = monthStats(m);
    cumRev += s.rev;
    cumSocialPaid += prevSocial;
    const income = healthIncomeOf(s.rev - s.cost - prevSocial, s.rev !== 0 || s.cost !== 0);
    if (m === 11) novIncome = income;
    if (m === 12) decIncome = income;
    prevSocial = socialDue(m);
  }
  const decZus = computeMonthlyZusBreakdown({
    settings,
    year: y,
    month: 12,
    prevMonthIncomeForHealth: novIncome,
    cumulativeYtdRevenue: cumRev,
    cumulativeYtdSocialPaid: cumSocialPaid
  });
  return { decZus, janHealthIncome: decIncome };
}

/**
 * Monthly health-contribution income for skala/liniowy (art. 81 ust. 2c): income counted from the start of
 * the year, less the income already declared for earlier months. A loss month therefore lowers the base of
 * the following months instead of being dropped. Call once per month, January first, with that month's
 * revenue − costs − social contributions paid; returns the base for the next month's contribution.
 * hasRecords = the month has any revenue or cost booked. Leading months without records are skipped: they are
 * usually months before the books were started in the app, and counting them as losses would understate the base.
 * ponytail: a genuinely idle start of the year is skipped too (slightly higher base); add a setting if needed.
 */
export function createHealthIncomeTracker() {
  let cumulative = 0;
  let declared = 0;
  let started = false;
  return (monthIncome, hasRecords = true) => {
    if (!started && !hasRecords) return 0;
    started = true;
    cumulative += Number(monthIncome) || 0;
    const income = Math.max(0, Math.round((cumulative - declared) * 100) / 100);
    declared += income;
    return income;
  };
}

export function computeMonthlyZusBreakdown({
  settings = null,
  year = 2026,
  month = 1,
  prevMonthIncomeForHealth = 0,
  cumulativeYtdRevenue = 0,
  cumulativeYtdSocialPaid = 0
} = {}) {
  const y = parseInt(year, 10) || 2026;
  const m = parseInt(month, 10) || 1;
  const monthStr = `${y}-${String(m).padStart(2, '0')}`;
  const calcDate = `${monthStr}-01`;
  const hasNip = Boolean(String(settings?.nip || '').replace(/\D/g, '').trim());
  const openingDate = settings?.openingDate || '';
  const activeInMonth = Boolean(hasNip || !openingDate) && isBusinessActiveInMonth(openingDate, monthStr);
  const suspension = getMonthSuspensionInfo(settings, y, m);

  if (!activeInMonth || (openingDate && !isBusinessActiveInMonth(openingDate, monthStr))) {
    return {
      scheme: 'inactive',
      isActive: false,
      suspension,
      sickLeave: getMonthSickLeaveInfo(settings, y, m, { scheme: 'inactive', isSocialExempt: true }),
      isSocialExempt: true,
      social: { base: 0, pension: 0, disability: 0, sickness: 0, accident: 0, fp_fs: 0, total: 0 },
      health: 0,
      total: 0
    };
  }

  const scheme = getZusScheme(openingDate, calcDate, settings);
  const uopPartial = getUopPartialMonth(settings, y, m);
  const isSocialExempt = isWakacjeSkladkoweForMonth(settings, monthStr)
    || (isUopExemptForMonth(settings, monthStr) && !uopPartial)
    || suspension.isFullySuspended;
  const sicknessOptIn = settings?.sicknessOptIn !== false;
  const ulgaTransition = scheme === 'start' ? getUlgaTransitionPartialMonth(openingDate, y, m) : null;
  const effectiveSocialScheme = ulgaTransition ? 'preferential' : scheme;
  const firstBillableDay = ulgaTransition
    ? Math.max(1, ulgaTransition.totalDays - ulgaTransition.activeDays + 1)
    : 1;

  const sickLeave = getMonthSickLeaveInfo(settings, y, m, {
    scheme: effectiveSocialScheme,
    isSocialExempt,
    sicknessOptIn,
    firstBillableDay,
    hasUlgaTransition: Boolean(ulgaTransition)
  });

  let social;
  if (isSocialExempt || effectiveSocialScheme === 'start') {
    social = { base: 0, pension: 0, disability: 0, sickness: 0, accident: 0, fp_fs: 0, total: 0 };
  } else if (sickLeave.proRatedApplied) {
    // Art. 18 ust. 9-10 ustawy o sus: pro-rate ZUS Social by non-sick, non-suspended active days.
    // Note: Health insurance below stays 100% full (indivisible / niepodzielna).
    social = sickLeave.billableSocialDays <= 0
      ? { base: 0, pension: 0, disability: 0, sickness: 0, accident: 0, fp_fs: 0, total: 0 }
      : calculateZusSocial(effectiveSocialScheme, sicknessOptIn, settings, y, {
          isFullySuspended: false,
          isPartiallySuspended: true,
          activeDays: sickLeave.billableSocialDays,
          totalDays: sickLeave.totalDays
        });
  } else if (uopPartial) {
    // ponytail: sick leave in the same month is handled by the branch above and wins; combine if it ever matters.
    social = calculateZusSocial(effectiveSocialScheme, sicknessOptIn, settings, y, { isPartiallySuspended: true, ...uopPartial });
  } else if (ulgaTransition) {
    social = calculateZusSocial('preferential', sicknessOptIn, settings, y, { isPartiallySuspended: true, ...ulgaTransition });
  } else {
    social = calculateZusSocial(scheme, sicknessOptIn, settings, y, suspension);
  }

  const taxScheme = settings?.taxScheme || 'ryczalt';
  const health = suspension.isFullySuspended || scheme === 'inactive'
    ? 0
    // P1-11: for skala/liniowy the contribution year runs Feb Y – Jan Y+1, so January uses the previous year's floor.
    // Ryczałt tiers follow the calendar year (art. 81 ust. 2e), so January already uses the new year's amounts.
    : calculateHealthInsurance(taxScheme, prevMonthIncomeForHealth, cumulativeYtdRevenue, cumulativeYtdSocialPaid, (m === 1 && taxScheme !== 'ryczalt') ? y - 1 : y);

  return {
    scheme,
    isActive: true,
    suspension,
    sickLeave,
    isSocialExempt,
    social,
    health,
    total: Math.round((social.total + health) * 100) / 100
  };
}

export function calculatePitAdvance({
  taxScheme,
  revenueYtd,
  expensesYtd = 0,
  socialPaidYtd = 0,
  healthPaidYtd = 0,
  previousPitPaidYtd = 0,
  ryczaltRate = 0.085,
  year = 2026
}) {
  const params = getStatutoryParams(year);
  const safeNum = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
  const safeRev = safeNum(revenueYtd);
  const safeExp = safeNum(expensesYtd);
  const safeSocial = safeNum(socialPaidYtd);
  const safeHealth = safeNum(healthPaidYtd);
  const safePrevPit = safeNum(previousPitPaidYtd);
  const rawRate = Number(ryczaltRate);
  const safeRate = (Number.isFinite(rawRate) && rawRate > 0 && rawRate <= 1) ? rawRate : 0.085;

  let base = 0;
  let taxYtd = 0;

  if (taxScheme === 'scale') {
    base = Math.round(Math.max(0, safeRev - safeExp - safeSocial));
    if (base <= SCALE_THRESHOLD) {
      taxYtd = Math.max(0, base * 0.12 - SCALE_ANNUAL_REDUCTION);
    } else {
      taxYtd = SCALE_BASE_TAX + (base - SCALE_THRESHOLD) * 0.32;
    }
  } else if (taxScheme === 'flat') {
    const deductibleHealth = Math.min(params.flatTaxHealthCap, safeHealth);
    base = Math.round(Math.max(0, safeRev - safeExp - safeSocial - deductibleHealth));
    taxYtd = base * 0.19;
  } else if (taxScheme === 'ryczalt') {
    const deductibleHealth = safeHealth * 0.5;
    base = Math.round(Math.max(0, safeRev - safeSocial - deductibleHealth));
    taxYtd = base * safeRate;
  }

  taxYtd = Math.round(taxYtd);
  const advanceDue = Math.max(0, taxYtd - safePrevPit);

  return {
    base,
    taxYtd,
    advanceDue,
    deductibleSocial: safeSocial,
    deductibleHealth: taxScheme === 'flat' ? Math.min(params.flatTaxHealthCap, safeHealth) : (taxScheme === 'ryczalt' ? safeHealth * 0.5 : 0)
  };
}

function extractNormalizedPkdCodes(settings) {
  const rawList = [];
  if (Array.isArray(settings?.pkdCodes)) {
    for (const entry of settings.pkdCodes) {
      if (typeof entry === 'string') rawList.push(entry);
      else if (entry && typeof entry === 'object') rawList.push(entry.code || entry.pkd || '');
    }
  }
  if (settings?.mainPkd) rawList.push(String(settings.mainPkd));
  if (settings?.pkd) rawList.push(...String(settings.pkd).split(/[,;\s]+/));

  const seen = new Set();
  const normalized = [];
  for (const raw of rawList) {
    const clean = String(raw || '').trim().toUpperCase();
    const match = clean.match(/^(\d{2})\.?(\d{2})\.?([A-Z])?/);
    if (!match) continue;
    const code = match[3] ? `${match[1]}.${match[2]}.${match[3]}` : `${match[1]}.${match[2]}`;
    if (!seen.has(code)) {
      seen.add(code);
      normalized.push(code);
    }
  }
  return normalized;
}

// Polish PKD Section A agricultural production (crop/livestock/hunting): 01.1x–01.5x and 01.7x.
// 01.6x (agricultural support services) and all divisions >= 02 are non-agricultural business activities.
function isPurelyAgriculturalPkd(code) {
  return /^01\.(1|2|3|4|5|7)\d/.test(String(code || ''));
}

/**
 * Determines whether the taxpayer qualifies for the higher IKZE statutory cap (1.8x average salary:
 * 16,956 PLN in 2026) under Art. 13a ust. 1a of the IKE/IKZE Act + Art. 8 ust. 6 of the ZUS Act
 * (non-agricultural business activity / pozarolnicza działalność gospodarcza), vs standard 1.2x cap (11,304 PLN).
 */
export function getIkzeEligibility(settings, year = 2026) {
  const params = getStatutoryParams(year);
  const override = String(settings?.ikzeActivityType || 'auto').trim().toLowerCase();

  if (override === 'non_agricultural') {
    return {
      isNonAgricultural: true,
      limit: params.ikzeJdgLimit,
      ikeLimit: params.ikeLimit,
      multiplier: '1.8x',
      source: 'override',
      reason: 'override_non_agricultural',
      detectedPkd: ''
    };
  }
  if (override === 'standard' || override === 'agricultural') {
    return {
      isNonAgricultural: false,
      limit: params.ikzeStandardLimit,
      ikeLimit: params.ikeLimit,
      multiplier: '1.2x',
      source: 'override',
      reason: 'override_standard',
      detectedPkd: ''
    };
  }

  const openStr = String(settings?.openingDate || '').trim();
  if (openStr && openStr.slice(0, 10) > `${year}-12-31`) {
    return {
      isNonAgricultural: false,
      limit: params.ikzeStandardLimit,
      ikeLimit: params.ikeLimit,
      multiplier: '1.2x',
      source: 'auto',
      reason: 'not_opened_in_year',
      detectedPkd: ''
    };
  }

  if (openStr) {
    const activeDays = getActiveDaysInYear(openStr, year, settings);
    if (activeDays <= 0) {
      return {
        isNonAgricultural: false,
        limit: params.ikzeStandardLimit,
        ikeLimit: params.ikeLimit,
        multiplier: '1.2x',
        source: 'auto',
        reason: 'suspended_full_year',
        detectedPkd: ''
      };
    }
  }

  const pkds = extractNormalizedPkdCodes(settings);
  if (pkds.length > 0) {
    const nonAgriPkd = pkds.find(code => !isPurelyAgriculturalPkd(code));
    if (nonAgriPkd) {
      return {
        isNonAgricultural: true,
        limit: params.ikzeJdgLimit,
        ikeLimit: params.ikeLimit,
        multiplier: '1.8x',
        source: 'auto',
        reason: 'pkd_non_agricultural',
        detectedPkd: nonAgriPkd
      };
    }
    return {
      isNonAgricultural: false,
      limit: params.ikzeStandardLimit,
      ikeLimit: params.ikeLimit,
      multiplier: '1.2x',
      source: 'auto',
      reason: 'pkd_agricultural_only',
      detectedPkd: pkds[0]
    };
  }

  // CEIDG registration covers pozarolnicza działalność gospodarcza by default
  return {
    isNonAgricultural: true,
    limit: params.ikzeJdgLimit,
    ikeLimit: params.ikeLimit,
    multiplier: '1.8x',
    source: 'auto',
    reason: 'ceidg_jdg',
    detectedPkd: ''
  };
}

/**
 * Computes annual IKZE contributions, deductible amount (16,956 PLN for active non-agricultural JDG
 * or 11,304 PLN standard/agricultural in 2026), and remaining statutory limit.
 */
export function getIkzeAnnualSummary(settings, year = 2026) {
  const eligibility = getIkzeEligibility(settings, year);
  const limit = eligibility.limit;
  if (!settings?.ikzeEnabled) {
    return {
      enabled: false,
      totalPaid: 0,
      deductible: 0,
      limit,
      remainingLimit: limit,
      isOverLimit: false,
      entryCount: 0,
      isNonAgricultural: eligibility.isNonAgricultural,
      eligibility
    };
  }

  const targetYearStr = String(year);
  const validDatePrefix = new RegExp(`^${targetYearStr}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\\d|3[01]))?$`);
  const logs = Array.isArray(settings.ikzeContributions) ? settings.ikzeContributions : [];
  const yearLogs = logs.filter(e => {
    const amt = Number(e?.amount);
    return validDatePrefix.test(String(e?.date || '').trim()) && Number.isFinite(amt) && amt > 0;
  });

  let totalPaid = 0;
  if (yearLogs.length > 0) {
    totalPaid = yearLogs.reduce((sum, e) => sum + Number(e.amount), 0);
  } else {
    const perDeposit = Number(settings.ikzeAmountPerDeposit);
    const freq = settings.ikzeFrequency || 'monthly';
    if (Number.isFinite(perDeposit) && perDeposit > 0) {
      if (freq === 'twice_monthly') totalPaid = perDeposit * 24;
      else if (freq === 'monthly') totalPaid = perDeposit * 12;
      else totalPaid = perDeposit;
    }
  }

  totalPaid = Math.round(totalPaid * 100) / 100;
  const deductible = Math.min(limit, totalPaid);
  const remainingLimit = Math.max(0, Math.round((limit - totalPaid) * 100) / 100);
  return {
    enabled: true,
    totalPaid,
    deductible,
    limit,
    remainingLimit,
    isOverLimit: totalPaid > limit,
    entryCount: yearLogs.length,
    isNonAgricultural: eligibility.isNonAgricultural,
    eligibility
  };
}

/**
 * Computes annual IKE contributions and remaining statutory limit (year-aware).
 */
export function getIkeAnnualSummary(settings, year = 2026) {
  const limit = getStatutoryParams(year).ikeLimit;
  if (!settings?.ikeEnabled) {
    return { enabled: false, totalPaid: 0, limit, remainingLimit: limit, isOverLimit: false, entryCount: 0 };
  }

  const targetYearStr = String(year);
  const validDatePrefix = new RegExp(`^${targetYearStr}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\\d|3[01]))?$`);
  const logs = Array.isArray(settings.ikeContributions) ? settings.ikeContributions : [];
  const yearLogs = logs.filter(e => {
    const amt = Number(e?.amount);
    return validDatePrefix.test(String(e?.date || '').trim()) && Number.isFinite(amt) && amt > 0;
  });

  let totalPaid = 0;
  if (yearLogs.length > 0) {
    totalPaid = yearLogs.reduce((sum, e) => sum + Number(e.amount), 0);
  } else {
    const perDeposit = Number(settings.ikeAmountPerDeposit);
    const freq = settings.ikeFrequency || 'monthly';
    if (Number.isFinite(perDeposit) && perDeposit > 0) {
      if (freq === 'twice_monthly') totalPaid = perDeposit * 24;
      else if (freq === 'monthly') totalPaid = perDeposit * 12;
      else totalPaid = perDeposit;
    }
  }

  totalPaid = Math.round(totalPaid * 100) / 100;
  const remainingLimit = Math.max(0, Math.round((limit - totalPaid) * 100) / 100);
  return {
    enabled: true,
    totalPaid,
    limit,
    remainingLimit,
    isOverLimit: totalPaid > limit,
    entryCount: yearLogs.length
  };
}

/**
 * Run a full simulation comparing Scale, Flat, and Ryczałt.
 * 
 * @param {number} annualRevenue 
 * @param {number} annualExpenses 
 * @param {string} openingDateStr 
 * @param {boolean} sicknessOptIn 
 * @param {number} ryczaltRate 
 * @param {object} [settings=null] 
 * @returns {object} Comparison results
 */
export function simulateTaxDifference(annualRevenue, annualExpenses, openingDateStr, sicknessOptIn = true, ryczaltRate = 0.085, settings = null) {
  const safeRev = Number.isFinite(Number(annualRevenue)) ? Math.max(0, Number(annualRevenue)) : 0;
  const safeExp = Number.isFinite(Number(annualExpenses)) ? Math.max(0, Number(annualExpenses)) : 0;
  const rawRate = Number(ryczaltRate);
  const safeRate = (Number.isFinite(rawRate) && rawRate > 0 && rawRate <= 1) ? rawRate : 0.085;
  annualRevenue = safeRev;
  annualExpenses = safeExp;
  ryczaltRate = safeRate;

  let annualSocial = 0;
  let activeMonths = 0;
  for (let m = 1; m <= 12; m++) {
    const mDate = `2026-${String(m).padStart(2, '0')}-01`;
    if (openingDateStr && !isBusinessActiveInMonth(openingDateStr, mDate)) continue;
    activeMonths++;
    if (settings && isSocialExemptForMonth(settings, mDate)) continue;
    const mScheme = getZusScheme(openingDateStr, mDate, settings);
    annualSocial += calculateZusSocial(mScheme, sicknessOptIn, settings).total;
  }
  annualSocial = Math.round(annualSocial * 100) / 100;
  const effectiveMonths = Math.max(1, activeMonths);
  const ikzeSummary = getIkzeAnnualSummary(settings, 2026);
  const ikzeDeductible = ikzeSummary.deductible || 0;

  // Estimate annual UoP taxable base so Tax Scale simulation doesn't double-count
  // the 30,000 PLN tax-free allowance or 120,000 PLN 12% bracket when user also has Employment (UoP).
  let uopMonths = 0;
  const uopMonthlyGross = Number(settings?.uopIncome) || 0;
  if (uopMonthlyGross > 0) {
    for (let m = 1; m <= 12; m++) {
      const mDate = `2026-${String(m).padStart(2, '0')}-01`;
      if (isUopExemptForMonth(settings, mDate) || uopMonthlyGross < MINIMUM_WAGE_2026) {
        // Respect employmentStartDate / employmentEndDate even for part-time UoP
        const targetD = new Date(mDate);
        const afterStart = !settings?.employmentStartDate || targetD >= new Date(settings.employmentStartDate.length === 7 ? `${settings.employmentStartDate}-01` : settings.employmentStartDate);
        const beforeEnd = !settings?.employmentEndDate || targetD <= new Date(settings.employmentEndDate.length === 7 ? `${settings.employmentEndDate}-28` : settings.employmentEndDate);
        if (afterStart && beforeEnd) uopMonths++;
      }
    }
  }
  const uopAnnualTaxable = uopMonths > 0
    ? Math.max(0, Math.round(uopMonthlyGross * uopMonths * (1 - 0.1371) - uopMonths * 250))
    : 0;
  const calcScalePit = (base) => {
    if (base <= 30000) return 0;
    if (base <= 120000) return Math.max(0, base * 0.12 - 3600);
    return 10800 + (base - 120000) * 0.32;
  };

  // 1. Scale Tax Simulation (incremental PIT on top of UoP if present)
  const scaleSocialPaid = annualSocial;
  const scaleBase = Math.round(Math.max(0, annualRevenue - annualExpenses - scaleSocialPaid - ikzeDeductible));
  const scaleHealthPaid = activeMonths > 0
    ? calculateHealthInsurance('scale', Math.max(0, (annualRevenue - annualExpenses - scaleSocialPaid) / effectiveMonths)) * activeMonths
    : 0;

  const scaleTax = Math.max(0, calcScalePit(uopAnnualTaxable + scaleBase) - calcScalePit(uopAnnualTaxable));
  const scaleNet = annualRevenue - annualExpenses - scaleSocialPaid - scaleHealthPaid - scaleTax;

  // 2. Flat Tax Simulation
  const flatSocialPaid = annualSocial;
  const flatHealthPaid = activeMonths > 0
    ? calculateHealthInsurance('flat', Math.max(0, (annualRevenue - annualExpenses - flatSocialPaid) / effectiveMonths)) * activeMonths
    : 0;
  const flatDeductibleHealth = Math.min(FLAT_TAX_HEALTH_CAP_2026, flatHealthPaid);
  const flatBase = Math.round(Math.max(0, annualRevenue - annualExpenses - flatSocialPaid - flatDeductibleHealth - ikzeDeductible));
  const flatTax = flatBase * 0.19;
  const flatNet = annualRevenue - annualExpenses - flatSocialPaid - flatHealthPaid - flatTax;

  // 3. Ryczałt Simulation (active months of flat-tier health insurance based on effective revenue minus social ZUS)
  const ryczaltSocialPaid = annualSocial;
  const ryczaltHealthPaid = activeMonths > 0
    ? calculateHealthInsurance('ryczalt', 0, annualRevenue, ryczaltSocialPaid) * activeMonths
    : 0;
  const ryczaltDeductibleHealth = ryczaltHealthPaid * 0.5;
  const ryczaltBase = Math.round(Math.max(0, annualRevenue - ryczaltSocialPaid - ryczaltDeductibleHealth - ikzeDeductible));
  const ryczaltTax = ryczaltBase * ryczaltRate;
  const ryczaltNet = annualRevenue - annualExpenses - ryczaltSocialPaid - ryczaltHealthPaid - ryczaltTax;

  return [
    {
      name: 'Tax Scale',
      tax: Math.round(scaleTax),
      social: Math.round(scaleSocialPaid),
      health: Math.round(scaleHealthPaid),
      net: Math.round(scaleNet),
      details: '12%/32% Tax rates. Includes 30,000 PLN tax-free limit. Health insurance is 9% of income (non-deductible).'
    },
    {
      name: 'Flat Tax',
      tax: Math.round(flatTax),
      social: Math.round(flatSocialPaid),
      health: Math.round(flatHealthPaid),
      net: Math.round(flatNet),
      details: '19% Flat tax rate. Health insurance is 4.9% of income (deductible up to 14,100 PLN/year in 2026).'
    },
    {
      name: 'Lump-sum Tax',
      tax: Math.round(ryczaltTax),
      social: Math.round(ryczaltSocialPaid),
      health: Math.round(ryczaltHealthPaid),
      net: Math.round(ryczaltNet),
      details: `Tax based on revenue (${(ryczaltRate * 100).toFixed(1)}% rate). Expenses cannot be deducted. Health insurance is flat-rate based on revenue reduced by paid social contributions.`
    }
  ];
}

/**
 * Calculates Annual ZUS Health Insurance Reconciliation (Roczne rozliczenie).
 * Determines the final annual health liability based on tax regime and compares it
 * to what was already paid/due for the active months.
 * Supports:
 * - Ryczałt: 3 revenue brackets (<60k, 60k-300k, >300k PLN) based on revenue minus paid social security
 * - Skala Podatkowa: 9% of annual net income (min. 432.54 PLN/mo)
 * - Podatek Liniowy: 4.9% of annual net income (min. 432.54 PLN/mo)
 * 
 * @param {string|object} taxSchemeOrOptions - 'scale' | 'flat' | 'ryczalt' or options object
 * @param {number} [totalAnnualRevenue=0] - Total YTD revenue for the year
 * @param {number} [monthsActive=0] - Number of months the business was active
 * @param {number} [healthPaidYtd=0] - Total health insurance accumulated/paid YTD
 * @param {number} [totalAnnualExpenses=0] - Total YTD expenses (for Scale / Flat)
 * @param {number} [totalSocialPaid=0] - Total YTD social contributions deducted (for Scale / Flat / Ryczałt)
 * @returns {object} Reconciliation details { isDeficit, isSurplus, difference, annualLiability, finalTierAmount, niedoplata, nadplata }
 */
export function calculateZusAnnualReconciliation(
  taxSchemeOrOptions,
  totalAnnualRevenue = 0,
  monthsActive = 0,
  healthPaidYtd = 0,
  totalAnnualExpenses = 0,
  totalSocialPaid = 0,
  year = 2026
) {
  let scheme = taxSchemeOrOptions;
  let rev = totalAnnualRevenue;
  let exp = totalAnnualExpenses;
  let soc = totalSocialPaid;
  let months = monthsActive;
  let paid = healthPaidYtd;
  let targetYear = year;

  if (typeof taxSchemeOrOptions === 'object' && taxSchemeOrOptions !== null) {
    scheme = taxSchemeOrOptions.taxScheme || 'ryczalt';
    rev = taxSchemeOrOptions.totalAnnualRevenue || 0;
    exp = taxSchemeOrOptions.totalAnnualExpenses || 0;
    soc = taxSchemeOrOptions.totalSocialPaid || 0;
    months = taxSchemeOrOptions.monthsActive || 0;
    paid = taxSchemeOrOptions.healthPaidYtd || 0;
    targetYear = taxSchemeOrOptions.year || year;
  }

  if (!months || months <= 0) {
    return {
      isDeficit: false,
      isSurplus: false,
      difference: 0,
      annualLiability: 0,
      finalTierAmount: 0,
      niedoplata: 0,
      nadplata: 0
    };
  }

  const params = getStatutoryParams(targetYear);
  const minMonthlyHealth = params.minHealthScaleFlat;
  const minAnnualHealth = Math.round(minMonthlyHealth * months * 100) / 100;
  let annualLiability = 0;
  let finalTierAmount = 0;

  if (scheme === 'ryczalt') {
    const effectiveRevenue = Math.max(0, rev - soc);
    const [t1, t2, t3] = params.ryczaltHealthTiers;
    if (effectiveRevenue <= 60000) finalTierAmount = t1;
    else if (effectiveRevenue <= 300000) finalTierAmount = t2;
    else finalTierAmount = t3;
    annualLiability = Math.round(finalTierAmount * months * 100) / 100;
  } else if (scheme === 'scale') {
    const annualIncome = Math.max(0, rev - exp - soc);
    annualLiability = Math.max(minAnnualHealth, Math.round(annualIncome * 0.09 * 100) / 100);
    finalTierAmount = Math.round((annualLiability / months) * 100) / 100;
  } else if (scheme === 'flat') {
    const annualIncome = Math.max(0, rev - exp - soc);
    annualLiability = Math.max(minAnnualHealth, Math.round(annualIncome * 0.049 * 100) / 100);
    finalTierAmount = Math.round((annualLiability / months) * 100) / 100;
  } else {
    annualLiability = minAnnualHealth;
    finalTierAmount = minMonthlyHealth;
  }

  const diff = Math.round((annualLiability - paid) * 100) / 100;

  return {
    isDeficit: diff > 0,
    isSurplus: diff < 0,
    difference: Math.abs(diff),
    annualLiability,
    finalTierAmount,
    niedoplata: diff > 0 ? diff : 0,
    nadplata: diff < 0 ? Math.abs(diff) : 0
  };
}

/**
 * Calculates the statutory 12-month lock status for quarterly VAT (Art. 99 ust. 5 VAT Act)
 * @param {Object} params
 * @param {string} params.vatFilingPeriod - 'monthly' | 'quarterly'
 * @param {string} params.vatFilingPeriodStartDate - 'YYYY-MM-DD'
 * @param {string} params.openingDate - 'YYYY-MM-DD'
 * @param {number} params.currentYear
 * @param {number} params.currentMonth - 1..12
 * @returns {Object} lock status
 */
export function getVatLockStatus({
  vatFilingPeriod = 'monthly',
  vatFilingPeriodStartDate = '',
  openingDate = '',
  currentYear = new Date().getFullYear(),
  currentMonth = new Date().getMonth() + 1
} = {}) {
  const isQuarterly = vatFilingPeriod === 'quarterly';
  const rawStartDate = vatFilingPeriodStartDate || openingDate || '2025-01-01';
  const startYear = parseInt(rawStartDate.substring(0, 4), 10) || 2025;
  const startMonth = parseInt(rawStartDate.substring(5, 7), 10) || 1;

  const monthsElapsed = Math.max(0, (currentYear - startYear) * 12 + (currentMonth - startMonth));
  const quartersElapsed = Math.floor(monthsElapsed / 3);
  const minLockMonths = 12; // 4 quarters per Art. 99 ust. 5
  const isLocked = isQuarterly && monthsElapsed < minLockMonths;
  const monthsRemaining = Math.max(0, minLockMonths - monthsElapsed);
  const quartersRemaining = Math.ceil(monthsRemaining / 3);
  const isApproachingExpiry = isQuarterly && monthsElapsed >= 9 && monthsElapsed < minLockMonths;
  const isEligibleToSwitch = !isQuarterly || monthsElapsed >= minLockMonths;

  return {
    isQuarterly,
    startDate: rawStartDate,
    monthsElapsed,
    quartersElapsed,
    isLocked,
    monthsRemaining,
    quartersRemaining,
    isApproachingExpiry,
    isEligibleToSwitch
  };
}

/**
 * Multi-year (e.g. 30+ year) Polish IKE & IKZE compound wealth projection.
 * Models:
 *  - IKZE: annual contributions (capped at 16,956 PLN JDG 2026) + immediate annual PIT tax refund,
 *    optional refund reinvestment into taxable/IKE, minus 10% flat exit tax at retirement (age 65).
 *  - IKE: annual contributions (capped at 28,260 PLN 2026), 0% Belka tax on gains at retirement (age 60).
 *  - Standard Taxable Brokerage: same out-of-pocket contributions with 19% Belka tax applied to gains.
 */
export function projectRetirementWealth({
  annualIkze = 0,
  annualIke = 0,
  years = 30,
  annualReturnRate = 0.07,
  taxScheme = 'ryczalt',
  ryczaltRate = 0.085,
  annualTaxableIncome = 150000,
  reinvestIkzeRefund = true,
  hasJdg = true,
  annualPitDue = null
} = {}) {
  const safeYears = Math.max(1, Math.min(50, Math.round(Number(years) || 30)));
  const r = Math.max(0, Math.min(0.25, Number(annualReturnRate) || 0));
  const ikzeCap = hasJdg ? IKZE_LIMIT_JDG_2026 : IKZE_LIMIT_STANDARD_2026;
  const ikzeAnnual = Math.max(0, Math.min(ikzeCap, Number(annualIkze) || 0));
  const ikeAnnual = Math.max(0, Math.min(IKE_LIMIT_2026, Number(annualIke) || 0));

  let marginalPitRate = 0.12;
  if (taxScheme === 'ryczalt') {
    marginalPitRate = Number(ryczaltRate) > 0 && Number(ryczaltRate) <= 1 ? Number(ryczaltRate) : 0.085;
  } else if (taxScheme === 'flat') {
    marginalPitRate = 0.19;
  } else if (taxScheme === 'scale') {
    marginalPitRate = Number(annualTaxableIncome) > SCALE_THRESHOLD ? 0.32 : 0.12;
  }

  // The IKZE deduction can only give back tax that is actually due (no income or a loss → no refund).
  const pitCap = annualPitDue === null || annualPitDue === undefined ? Infinity : Math.max(0, Number(annualPitDue) || 0);
  const annualIkzeTaxRefund = Math.round(Math.min(ikzeAnnual * marginalPitRate, pitCap) * 100) / 100;

  let ikzeGross = 0;
  let ikeGross = 0;
  let refundPotGross = 0;
  let taxableGross = 0;
  let totalContributed = 0;
  const timeline = [];

  for (let yr = 1; yr <= safeYears; yr++) {
    ikzeGross = (ikzeGross + ikzeAnnual) * (1 + r);
    ikeGross = (ikeGross + ikeAnnual) * (1 + r);
    if (reinvestIkzeRefund) {
      refundPotGross = (refundPotGross + annualIkzeTaxRefund) * (1 + r);
    }
    const yearlyOutOfPocket = ikzeAnnual + ikeAnnual;
    totalContributed += yearlyOutOfPocket;
    taxableGross = (taxableGross + yearlyOutOfPocket) * (1 + r);

    const ikzeNetAfterExitTax = Math.round(ikzeGross * 0.90 * 100) / 100; // 10% flat exit PIT at 65
    const refundContribTotal = reinvestIkzeRefund ? annualIkzeTaxRefund * yr : 0;
    const refundNet = reinvestIkzeRefund
      ? Math.round((refundContribTotal + Math.max(0, refundPotGross - refundContribTotal) * 0.81) * 100) / 100
      : Math.round(annualIkzeTaxRefund * yr * 100) / 100;
    const ikeNet = Math.round(ikeGross * 100) / 100; // 0% Belka at 60
    const combinedNet = Math.round((ikzeNetAfterExitTax + ikeNet + refundNet) * 100) / 100;
    const taxableNet = Math.round((totalContributed + Math.max(0, taxableGross - totalContributed) * 0.81) * 100) / 100;

    timeline.push({
      year: yr,
      totalContributed: Math.round(totalContributed),
      ikzeGross: Math.round(ikzeGross),
      ikzeNet: Math.round(ikzeNetAfterExitTax),
      ikeNet: Math.round(ikeNet),
      refundNet: Math.round(refundNet),
      combinedNet: Math.round(combinedNet),
      taxableNet: Math.round(taxableNet),
      taxAdvantage: Math.round(combinedNet - taxableNet)
    });
  }

  const last = timeline[timeline.length - 1];
  return {
    years: safeYears,
    annualReturnRate: r,
    marginalPitRate,
    annualIkze: ikzeAnnual,
    annualIke: ikeAnnual,
    annualIkzeTaxRefund,
    totalContributed: last.totalContributed,
    finalIkzeGross: last.ikzeGross,
    finalIkzeNet: last.ikzeNet,
    finalIkeNet: last.ikeNet,
    finalRefundNet: last.refundNet,
    combinedRetirementNet: last.combinedNet,
    standardTaxableNet: last.taxableNet,
    totalTaxAdvantage: last.taxAdvantage,
    timeline
  };
}


/**
 * VAT subject exemption limit for a year (art. 113 ust. 1 and 9 ustawy o VAT). In the year the business
 * starts, the limit is reduced in proportion to the days left in the year, counting the opening day.
 */
export function getVatExemptionLimitForYear(year, openingDateStr = '') {
  const y = parseInt(year, 10) || 2026;
  const limit = getStatutoryParams(y).vatExemptionLimit;
  const m = String(openingDateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m || Number(m[1]) !== y) return limit;
  const daysInYear = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 86400000;
  const daysLeft = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, Number(m[2]) - 1, Number(m[3]))) / 86400000;
  return Math.round((limit * daysLeft / daysInYear) * 100) / 100;
}

/**
 * Solidarity levy (danina solidarnościowa, art. 30h ustawy o PIT): 4% of income above 1,000,000 PLN.
 * Income = skala/liniowy income less social contributions; declared separately on DSF-1 by 30 April.
 */
export function calculateSolidarityLevy(incomeAfterSocial) {
  return Math.max(0, Math.round(((Number(incomeAfterSocial) || 0) - 1000000) * 0.04));
}
