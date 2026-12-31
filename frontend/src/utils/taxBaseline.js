// Registration-date-aware tax & ZUS settlement baseline (Polish JDG rules)
// - Periods older than M - 1 (before the month preceding signup): assumed closed/paid prior to signup.
// - Period M - 1 (immediately preceding signup month M):
//     * ZUS / ZUS DRA / PIT (statutory deadline: 20th of M, shifted for weekends/PL holidays):
//       assumed paid if user registered AFTER that deadline in M; open if registered on/before it.
//     * VAT / JPK_V7M (statutory deadline: 25th of M, shifted for weekends/PL holidays):
//       assumed paid if user registered AFTER that deadline in M; open if registered on/before it.
// - Manual verification window: current login month (nowM) and previous month (nowM - 1) remain manually toggleable
//   (both Mark Paid and Unmark / explicitUnpaid override).

const pad2 = (n) => String(n).padStart(2, '0');

function getEasterSundayYmd(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function getPolishHolidaySet(year) {
  const fixed = [
    `${year}-01-01`,
    `${year}-01-06`,
    `${year}-05-01`,
    `${year}-05-03`,
    `${year}-08-15`,
    `${year}-11-01`,
    `${year}-11-11`,
    ...(year >= 2025 ? [`${year}-12-24`] : []),
    `${year}-12-25`,
    `${year}-12-26`
  ];
  const easter = getEasterSundayYmd(year);
  const addUtcDays = (dt, days) => {
    const next = new Date(dt.getTime() + days * 86400000);
    return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
  };
  fixed.push(addUtcDays(easter, 0));
  fixed.push(addUtcDays(easter, 1));
  fixed.push(addUtcDays(easter, 49));
  fixed.push(addUtcDays(easter, 60));
  return new Set(fixed);
}

export function getShiftedStatutoryDeadlineYmd(dueYear, dueMonth, baseDay) {
  let dt = new Date(Date.UTC(dueYear, dueMonth - 1, baseDay));
  let holidays = getPolishHolidaySet(dueYear);
  for (let guard = 0; guard < 10; guard++) {
    const y = dt.getUTCFullYear();
    if (y !== dueYear) holidays = getPolishHolidaySet(y);
    const ymd = `${y}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    const dow = dt.getUTCDay();
    if (dow !== 0 && dow !== 6 && !holidays.has(ymd)) {
      return ymd;
    }
    dt = new Date(dt.getTime() + 86400000);
  }
  return `${dueYear}-${pad2(dueMonth)}-${pad2(baseDay)}`;
}

export function getWarsawDateParts(input) {
  if (!input) return null;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const [y, m, d] = input.trim().split('-').map(Number);
    return { year: y, month: m, day: d, ymd: input.trim(), monthStr: `${y}-${pad2(m)}` };
  }
  const parsed = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(parsed.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(parsed);
    const year = Number(parts.find(p => p.type === 'year')?.value);
    const month = Number(parts.find(p => p.type === 'month')?.value);
    const day = Number(parts.find(p => p.type === 'day')?.value);
    if (year && month && day) {
      return {
        year,
        month,
        day,
        ymd: `${year}-${pad2(month)}-${pad2(day)}`,
        monthStr: `${year}-${pad2(month)}`
      };
    }
  } catch {}
  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth() + 1;
  const day = parsed.getUTCDate();
  return { year, month, day, ymd: `${year}-${pad2(month)}-${pad2(day)}`, monthStr: `${year}-${pad2(month)}` };
}

function normalizeObligationFamily(type) {
  if (type === 'zus' || type === 'zusSocial' || type === 'zusHealth') return 'zus';
  if (type === 'vat' || type === 'jpk_sent') return type;
  if (type === 'pit' || type === 'zus_dra_sent') return type;
  return type;
}

function getBaseDeadlineDay(type) {
  return (type === 'vat' || type === 'jpk_sent') ? 25 : 20;
}

function extractExplicitPaidInfo(periodMonthStr, type, paidStatus = {}) {
  const monthRecord = paidStatus?.[periodMonthStr] || {};
  const flatVal = paidStatus?.[`${type}_${periodMonthStr}`]
    || (type.startsWith('zus') ? paidStatus?.[`zus_${periodMonthStr}`] : undefined);

  let rawVal = null;
  let timestamp = '';

  if (type === 'zus') {
    rawVal = monthRecord.zus || ((monthRecord.zusSocial && monthRecord.zusHealth) ? (monthRecord.zusSocial || true) : null) || flatVal || null;
    timestamp = monthRecord.zus_timestamp || monthRecord.zusSocial_timestamp || monthRecord.zusHealth_timestamp || '';
  } else if (type === 'zusSocial') {
    rawVal = monthRecord.zusSocial || monthRecord.zus || flatVal || null;
    timestamp = monthRecord.zusSocial_timestamp || monthRecord.zus_timestamp || '';
  } else if (type === 'zusHealth') {
    rawVal = monthRecord.zusHealth || monthRecord.zus || flatVal || null;
    timestamp = monthRecord.zusHealth_timestamp || monthRecord.zus_timestamp || '';
  } else {
    rawVal = monthRecord[type] || flatVal || null;
    timestamp = monthRecord[`${type}_timestamp`] || '';
  }

  const isExplicitPaid = Boolean(rawVal || timestamp);
  let paidDate = '';
  if (typeof rawVal === 'string' && rawVal !== 'true') {
    paidDate = rawVal;
  } else if (timestamp) {
    paidDate = timestamp;
  }

  const family = normalizeObligationFamily(type);
  const isExplicitUnpaid = Boolean(
    monthRecord[`${type}_explicitUnpaid`] || monthRecord[`${family}_explicitUnpaid`]
  );

  return { isExplicitPaid, isExplicitUnpaid, paidDate, paidTimestamp: timestamp || paidDate };
}

export function canManuallyVerifyPeriod(periodMonthStr, settings = {}, nowInput = new Date()) {
  if (!/^\d{4}-\d{2}$/.test(String(periodMonthStr || ''))) return true;
  const [pYear, pMonth] = String(periodMonthStr).split('-').map(Number);
  const periodIdx = pYear * 12 + (pMonth - 1);

  const nowParts = getWarsawDateParts(nowInput) || getWarsawDateParts(new Date());
  const nowIdx = nowParts.year * 12 + (nowParts.month - 1);

  const signupRaw = settings?.accountCreatedAt || settings?.registeredAt || settings?.consentedAt;
  const signupParts = getWarsawDateParts(signupRaw);
  if (signupParts) {
    const signupIdx = signupParts.year * 12 + (signupParts.month - 1);
    if (periodIdx < signupIdx - 1) return false;
  }
  return periodIdx >= nowIdx - 1;
}

export function getObligationSettlementState(periodMonthStr, type, settings = {}, options = {}) {
  const { amount, now = new Date() } = options;

  if (!/^\d{4}-\d{2}$/.test(String(periodMonthStr || ''))) {
    return {
      isSettled: false,
      isExplicitPaid: false,
      isAssumedHistorical: false,
      canManualToggle: true,
      paidDate: '',
      paidTimestamp: ''
    };
  }

  const [pYear, pMonth] = String(periodMonthStr).split('-').map(Number);
  const periodIdx = pYear * 12 + (pMonth - 1);
  const nowParts = getWarsawDateParts(now) || getWarsawDateParts(new Date());
  const nowIdx = nowParts.year * 12 + (nowParts.month - 1);
  const canManualToggle = canManuallyVerifyPeriod(periodMonthStr, settings, now);

  if (amount !== undefined && amount !== null && Number(amount) <= 0 && ['pit', 'vat', 'zus', 'zusSocial', 'zusHealth'].includes(type)) {
    return {
      isSettled: true,
      isExplicitPaid: false,
      isZeroDue: true,
      isAssumedHistorical: false,
      canManualToggle: false,
      paidDate: '',
      paidTimestamp: ''
    };
  }

  const explicit = extractExplicitPaidInfo(periodMonthStr, type, settings?.paidStatus);
  if (explicit.isExplicitPaid) {
    return {
      isSettled: true,
      isExplicitPaid: true,
      isAssumedHistorical: false,
      canManualToggle,
      paidDate: explicit.paidDate,
      paidTimestamp: explicit.paidTimestamp
    };
  }

  const signupRaw = settings?.accountCreatedAt || settings?.registeredAt || settings?.consentedAt;
  const signupParts = getWarsawDateParts(signupRaw);

  if (signupParts) {
    const signupIdx = signupParts.year * 12 + (signupParts.month - 1);

    if (periodIdx < signupIdx - 1) {
      return {
        isSettled: true,
        isExplicitPaid: false,
        isAssumedHistorical: true,
        canManualToggle: false,
        paidDate: '',
        paidTimestamp: ''
      };
    }

    if (periodIdx < nowIdx - 1 && periodIdx < signupIdx) {
      return {
        isSettled: true,
        isExplicitPaid: false,
        isAssumedHistorical: true,
        canManualToggle: false,
        paidDate: '',
        paidTimestamp: ''
      };
    }

    if (periodIdx === signupIdx - 1) {
      if (explicit.isExplicitUnpaid && canManualToggle) {
        return {
          isSettled: false,
          isExplicitPaid: false,
          isExplicitUnpaid: true,
          isAssumedHistorical: false,
          canManualToggle: true,
          paidDate: '',
          paidTimestamp: ''
        };
      }
      const baseDay = getBaseDeadlineDay(type);
      const deadlineYmd = getShiftedStatutoryDeadlineYmd(signupParts.year, signupParts.month, baseDay);
      if (signupParts.ymd > deadlineYmd) {
        return {
          isSettled: true,
          isExplicitPaid: false,
          isAssumedHistorical: true,
          canManualToggle,
          paidDate: '',
          paidTimestamp: ''
        };
      }
    }
  }

  return {
    isSettled: false,
    isExplicitPaid: false,
    isAssumedHistorical: false,
    canManualToggle,
    paidDate: '',
    paidTimestamp: ''
  };
}

export function isObligationSettled(periodMonthStr, type, settings = {}, options = {}) {
  return getObligationSettlementState(periodMonthStr, type, settings, options).isSettled;
}

export function buildUnmarkedPaidStatus(paidStatus = {}, periodMonthStr, type) {
  const prevMonth = { ...(paidStatus?.[periodMonthStr] || {}) };
  if (type === 'zus' || type === 'zusSocial' || type === 'zusHealth') {
    delete prevMonth.zus;
    delete prevMonth.zusSocial;
    delete prevMonth.zusHealth;
    delete prevMonth.zus_timestamp;
    delete prevMonth.zusSocial_timestamp;
    delete prevMonth.zusHealth_timestamp;
    prevMonth.zus_explicitUnpaid = true;
  } else {
    delete prevMonth[type];
    delete prevMonth[`${type}_timestamp`];
    prevMonth[`${type}_explicitUnpaid`] = true;
  }
  const next = { ...paidStatus, [periodMonthStr]: prevMonth };
  delete next[`${type}_${periodMonthStr}`];
  if (type.startsWith('zus')) delete next[`zus_${periodMonthStr}`];
  return next;
}

/**
 * Annual e-book filing (JPK_PKPIR for skala/liniowy, JPK_EWP for ryczałt; art. 24a ust. 1e ustawy o PIT,
 * art. 15 ust. 12 ustawy o ryczałcie): sent once a year by the annual-return deadline, 30 April (shifted to
 * the next business day). The first file is for 2026 and only for active VAT payers filing monthly JPK_V7M;
 * every other sole trader starts with the 2027 books.
 * Returns the reminder shown from 1 March until 14 days after the deadline, or null.
 */
// ponytail: quarterly (JPK_V7K) filers are not told apart from monthly ones — the app has no such setting.
// Add the setting and skip them for fiscal year 2026 if quarterly users appear.
export function getEbookFilingReminder(todayYmd, settings = {}) {
  const year = Number(String(todayYmd).slice(0, 4));
  const fiscalYear = year - 1;
  if (fiscalYear < 2026) return null;
  if (fiscalYear === 2026 && settings?.vatStatus === 'exempt') return null;
  const deadlineYmd = getShiftedStatutoryDeadlineYmd(year, 4, 30);
  const [, dm, dd] = deadlineYmd.split('-').map(Number);
  const end = new Date(Date.UTC(year, dm - 1, dd + 14)).toISOString().slice(0, 10);
  if (todayYmd < `${year}-03-01` || todayYmd > end) return null;
  return {
    fiscalYear,
    deadlineYmd,
    form: settings?.taxScheme === 'ryczalt' ? 'JPK_EWP' : 'JPK_PKPIR',
    overdue: todayYmd > deadlineYmd
  };
}
