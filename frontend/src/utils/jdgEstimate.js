// Steady-state monthly estimate for a Polish JDG (one typical month of a full year).
// Shared by the landing-page dial and the public calculator pages (/kalkulatory/*) so every
// number comes from the same statutory engine as the app (taxCalculator.js).
import { computeMonthlyZusBreakdown, calculatePitAdvance } from './taxCalculator.js';

// Opening dates that put June 2026 inside each ZUS period (ulga na start / preferencyjny / pełny).
const OPENING_BY_ZUS_MODE = { start: '2026-04-01', preferential: '2025-06-01', standard: '2020-01-01' };

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * @param {object} p
 * @param {number} p.revenue monthly net revenue (PLN)
 * @param {number} [p.costs] monthly deductible costs (ignored for ryczałt)
 * @param {'ryczalt'|'scale'|'flat'} p.scheme
 * @param {number} [p.rate] ryczałt rate, e.g. 0.12
 * @param {'start'|'preferential'|'standard'} [p.zusMode]
 * @param {boolean} [p.sickness] voluntary sickness insurance
 */
export function estimateJdgMonth({ revenue, costs = 0, scheme = 'ryczalt', rate = 0.12, zusMode = 'standard', sickness = false }) {
  const rev = Math.max(0, Number(revenue) || 0);
  const cost = scheme === 'ryczalt' ? 0 : Math.max(0, Number(costs) || 0);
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
  const net = Math.max(0, r2(rev - cost - pit - zusTotal));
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
