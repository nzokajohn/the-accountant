// Gross ↔ net pay for an employee in Poland: employment contract (umowa o pracę), contract of mandate
// (umowa zlecenie) and contract for specific work (umowa o dzieło). Twelve months of one year, so the
// 30× contribution cap and the 120,000 PLN tax threshold show up in the right month.
// Yearly figures come from the same statutory table as the rest of the app (taxCalculator.js).
import { getStatutoryParams } from './taxCalculator.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const TAX_THRESHOLD = 120000; // art. 27 ust. 1 ustawy o PIT
const MONTHLY_TAX_REDUCTION = 300; // 1/12 of 3,600 PLN, with PIT-2 filed
const YOUTH_RELIEF_LIMIT = 85528; // art. 21 ust. 1 pkt 148 ustawy o PIT

/**
 * @param {object} p
 * @param {number} p.gross monthly gross pay (PLN)
 * @param {'uop'|'zlecenie'|'dzielo'} [p.contract]
 * @param {number} [p.year]
 * @param {boolean} [p.pit2] PIT-2 filed with this employer (employment contract)
 * @param {boolean} [p.outside] work outside the place of residence (costs 300 instead of 250)
 * @param {boolean} [p.under26] under 26: no PIT up to 85,528 PLN of revenue a year
 * @param {boolean} [p.ppk] employee saves in PPK (2% + 1.5% from the employer)
 * @param {boolean} [p.student] zlecenie: pupil or student under 26 (no ZUS, no health, no PIT)
 * @param {boolean} [p.zusElsewhere] zlecenie: social ZUS paid on another contract (health only here)
 * @param {boolean} [p.sickness] zlecenie: voluntary sickness insurance
 * @param {boolean} [p.kup50] dzieło: 50% author's costs instead of 20%
 */
export function estimateSalaryYear({ gross, contract = 'uop', year = 2026, pit2 = true, outside = false, under26 = false, ppk = false, student = false, zusElsewhere = false, sickness = true, kup50 = false }) {
  const g = Math.max(0, Number(gross) || 0);
  const params = getStatutoryParams(year);
  const capLimit = 30 * params.avgWage; // yearly cap for pension and disability contributions
  const uop = contract === 'uop';
  const dzielo = contract === 'dzielo';
  const noLevies = contract === 'zlecenie' && student;
  const hasSocial = uop || (contract === 'zlecenie' && !student && !zusElsewhere);
  const hasSickness = uop || (hasSocial && sickness);
  const hasHealth = !dzielo && !noLevies;
  const youth = under26 && !dzielo;

  const months = [];
  let cumGross = 0;
  let cumIncome = 0;
  for (let m = 1; m <= 12; m++) {
    const capped = hasSocial ? Math.min(g, Math.max(0, capLimit - cumGross)) : 0;
    const pension = r2(capped * 0.0976);
    const disability = r2(capped * 0.015);
    const sick = hasSickness ? r2(g * 0.0245) : 0;
    const social = r2(pension + disability + sick);
    const afterSocial = r2(g - social);
    let health = hasHealth ? r2(afterSocial * 0.09) : 0;

    const costs = uop
      ? Math.min(afterSocial, outside ? 300 : 250)
      : r2(afterSocial * (dzielo && kup50 ? 0.5 : 0.2));
    const employerPpk = uop && ppk ? r2(g * 0.015) : 0; // taxed as the employee's income
    const fullBase = Math.round(Math.max(0, afterSocial - costs + employerPpk));
    const reduction = uop && pit2 ? MONTHLY_TAX_REDUCTION : 0;

    // Under 26: revenue up to the yearly limit is tax-free; only the part above it is taxed.
    const taxedShare = noLevies ? 0 : (youth && g > 0 ? Math.max(0, cumGross + g - YOUTH_RELIEF_LIMIT) / g : 1);
    const base = Math.round(fullBase * Math.min(1, taxedShare));
    const lowPart = Math.min(base, Math.max(0, TAX_THRESHOLD - cumIncome));
    const pit = base > 0 ? Math.max(0, Math.round(lowPart * 0.12 + (base - lowPart) * 0.32 - reduction)) : 0;

    // Health contribution may not exceed the advance worked out under the 31.12.2021 rules
    // (17%, monthly reduction 43.76) — art. 83 ust. 2b ustawy o świadczeniach opieki zdrowotnej.
    if (hasHealth) health = Math.min(health, Math.max(0, r2(fullBase * 0.17 - (reduction ? 43.76 : 0))));

    const employeePpk = uop && ppk ? r2(g * 0.02) : 0;
    const net = r2(g - social - health - pit - employeePpk);
    const employerCost = r2(g
      + (hasSocial ? r2(capped * 0.0976) + r2(capped * 0.065) + r2(g * 0.0167) : 0)
      + (hasSocial && g >= params.minWage ? r2(g * 0.0245) + r2(g * 0.001) : 0) // Fundusz Pracy + FGŚP
      + employerPpk);

    months.push({ month: m, gross: g, pension, disability, sickness: sick, social, health, pit, ppk: employeePpk, net, employerCost });
    cumGross += g;
    cumIncome += base;
  }
  const sum = (k) => r2(months.reduce((s, x) => s + x[k], 0));
  const total = Object.fromEntries(['gross', 'pension', 'disability', 'sickness', 'social', 'health', 'pit', 'ppk', 'net', 'employerCost'].map((k) => [k, sum(k)]));
  return { months, first: months[0], total, average: r2(total.net / 12) };
}

// Gross pay that gives the wanted net in the first month of the year (bisection; net grows with gross).
export function solveGrossForNet({ targetNet, ...rest }) {
  const target = Math.max(0, Number(targetNet) || 0);
  let lo = 0;
  let hi = Math.max(1000, target * 3);
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (estimateSalaryYear({ ...rest, gross: mid }).first.net < target) lo = mid; else hi = mid;
  }
  // Prefer a whole-złoty gross when it gives exactly the wanted net (4,806 rather than 4,805.99).
  const whole = Math.round(hi);
  return Math.abs(estimateSalaryYear({ ...rest, gross: whole }).first.net - target) < 0.005 ? whole : r2(hi);
}

// VAT from a net or a gross amount. rate as a fraction, e.g. 0.23.
export function splitVat({ amount, rate = 0.23, from = 'net' }) {
  const a = Math.max(0, Number(amount) || 0);
  const net = from === 'gross' ? r2(a / (1 + rate)) : r2(a);
  const gross = from === 'gross' ? r2(a) : r2(a * (1 + rate));
  return { net, vat: r2(gross - net), gross };
}
