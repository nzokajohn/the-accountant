// Steady-state monthly estimate for a Polish JDG (one typical month of a full year).
// Shared by the landing-page dial and the public calculator pages (/kalkulatory/*) so every
// number comes from the same statutory engine as the app (taxCalculator.js).
import { computeMonthlyZusBreakdown, calculatePitAdvance, getStatutoryParams } from './taxCalculator.js';

// Opening dates that put June 2026 inside each ZUS period (ulga na start / preferencyjny / pełny).
const OPENING_BY_ZUS_MODE = { start: '2026-04-01', preferential: '2025-06-01', standard: '2020-01-01' };

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * @param {object} p
 * @param {number} p.revenue monthly net revenue (PLN)
 * @param {number} [p.costs] monthly business costs (on ryczałt they do not lower the tax, but still reduce net)
 * @param {'ryczalt'|'scale'|'flat'} p.scheme
 * @param {number} [p.rate] ryczałt rate, e.g. 0.12
 * @param {'start'|'preferential'|'standard'} [p.zusMode]
 * @param {boolean} [p.sickness] voluntary sickness insurance
 */
export function estimateJdgMonth({ revenue, costs = 0, scheme = 'ryczalt', rate = 0.12, zusMode = 'standard', sickness = false }) {
  const rev = Math.max(0, Number(revenue) || 0);
  const spent = Math.max(0, Number(costs) || 0);
  const cost = scheme === 'ryczalt' ? 0 : spent; // deductible part
  const settings = {
    nip: '0000000000',
    openingDate: OPENING_BY_ZUS_MODE[zusMode] || OPENING_BY_ZUS_MODE.standard,
    taxScheme: scheme,
    ryczaltRate: rate,
    sicknessOptIn: Boolean(sickness)
  };
  // Ryczałt health tier follows annual revenue; skala/liniowy health base is income after social ZUS
  // (art. 81 ust. 2b and 2h ustawy o świadczeniach opieki zdrowotnej).
  const zusArgs = { settings, year: 2026, month: 6, cumulativeYtdRevenue: rev * 12, cumulativeYtdSocialPaid: 0 };
  const socialOnly = computeMonthlyZusBreakdown({ ...zusArgs, prevMonthIncomeForHealth: rev - cost }).social.total;
  const zus = computeMonthlyZusBreakdown({ ...zusArgs, cumulativeYtdSocialPaid: socialOnly * 12, prevMonthIncomeForHealth: Math.max(0, rev - cost - socialOnly) });
  const pitYear = calculatePitAdvance({
    taxScheme: scheme,
    ryczaltRate: rate,
    revenueYtd: rev * 12,
    expensesYtd: cost * 12,
    socialPaidYtd: zus.social.total * 12,
    healthPaidYtd: zus.health * 12,
    year: 2026
  });
  const pit = Math.round((pitYear.taxYtd || 0) / 12);
  const zusTotal = r2(zus.total);
  const net = Math.max(0, r2(rev - spent - pit - zusTotal));
  return {
    social: zus.social,
    socialTotal: r2(zus.social.total),
    health: r2(zus.health),
    zus: zusTotal,
    pit,
    net,
    keepPct: rev > 0 ? Math.round((net / rev) * 1000) / 10 : 0
  };
}

/**
 * IKE / IKZE estimate for the public calculator: yearly IKZE tax saving and value at retirement
 * compared with the same payments on a normal account (19% capital gains tax).
 * ponytail: fixed yearly return, payments at the start of each year, gains tax charged once at the end.
 * @param {object} p
 * @param {number} p.rate tax rate the IKZE payment is deducted at (0.12/0.32 scale, 0.19 flat, ryczałt rate)
 * @param {boolean} p.jdg higher IKZE limit for the self-employed
 * @param {number} p.ikze yearly IKZE payment (capped at the limit)
 * @param {number} p.ike yearly IKE payment (capped at the limit)
 * @param {number} p.years years until withdrawal
 * @param {number} p.ret expected yearly return in percent
 */
export function estimateIkeIkze({ rate = 0, jdg = true, ikze = 0, ike = 0, years = 0, ret = 0, year = 2026 }) {
  const limits = getStatutoryParams(year);
  const IKE_LIMIT = limits.ikeLimit;
  const ikzeLimit = jdg ? limits.ikzeJdgLimit : limits.ikzeStandardLimit;
  const ikzeYear = Math.min(Math.max(0, Number(ikze) || 0), ikzeLimit);
  const ikeYear = Math.min(Math.max(0, Number(ike) || 0), IKE_LIMIT);
  const n = Math.min(50, Math.max(0, Math.round(Number(years) || 0)));
  const r = Math.max(0, Number(ret) || 0) / 100;
  const fv = (yearly) => (r ? yearly * (((1 + r) ** n - 1) / r) * (1 + r) : yearly * n);
  const refund = r2(ikzeYear * (Number(rate) || 0));
  const ikzeEnd = r2(fv(ikzeYear) * 0.9);
  const ikeEnd = r2(fv(ikeYear));
  const plainGross = fv(ikzeYear + ikeYear);
  const plainEnd = r2(plainGross - Math.max(0, plainGross - (ikzeYear + ikeYear) * n) * 0.19);
  return { refund, ikzeLimit, ikeLimit: IKE_LIMIT, ikzeEnd, ikeEnd, plainEnd, gain: r2(ikzeEnd + ikeEnd + refund * n - plainEnd) };
}

/**
 * Finds the minimum monthly net invoice needed to keep at least targetNet take-home pay.
 * Reuses estimateJdgMonth so ZUS, health brackets, and PIT rules stay identical.
 */
export function solveInvoiceForTakeHome({ targetNet, costs = 0, scheme = 'ryczalt', rate = 0.12, zusMode = 'standard', sickness = false }) {
  const goal = Math.max(0, Number(targetNet) || 0);
  const cost = Math.max(0, Number(costs) || 0);
  if (goal <= 0 && cost <= 0) return { invoice: 0, ...estimateJdgMonth({ revenue: 0, costs: 0, scheme, rate, zusMode, sickness }) };
  let lo = 0;
  let hi = Math.max(10000, (goal + cost + 5000) * 2.5);
  while (estimateJdgMonth({ revenue: hi, costs, scheme, rate, zusMode, sickness }).net < goal && hi < 1e7) {
    hi *= 2;
  }
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (estimateJdgMonth({ revenue: mid, costs, scheme, rate, zusMode, sickness }).net >= goal) hi = mid;
    else lo = mid;
  }
  // Net pay is not strictly increasing: it drops by up to ~665 zł where the ryczałt health tier changes and
  // wobbles by 1 zł from PIT rounding, so bisection can stop above a cheaper answer or 1 zł short.
  // Search the 2000 zł below it for the lowest whole-złoty invoice that really reaches the goal.
  const reaches = (x) => estimateJdgMonth({ revenue: x, costs, scheme, rate, zusMode, sickness }).net >= goal;
  const top = Math.ceil(hi) + 2;
  let invoice = top;
  for (let x = Math.max(0, top - 2000); x < top; x += 20) {
    if (!reaches(x)) continue;
    invoice = x;
    while (invoice > 0 && reaches(invoice - 1)) invoice--;
    break;
  }
  while (invoice < top && !reaches(invoice)) invoice++;
  return { invoice, ...estimateJdgMonth({ revenue: invoice, costs, scheme, rate, zusMode, sickness }) };
}
