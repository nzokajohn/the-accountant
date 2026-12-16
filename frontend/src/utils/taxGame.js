// Daily tax game for the public pages: five rounds, the same for every visitor on a given day.
// Rounds 1, 3, 5: guess the monthly take-home. Rounds 2, 4: pick the tax form that leaves the most.
// Every answer comes from estimateJdgMonth, the same engine as the calculators.
import { estimateJdgMonth } from './jdgEstimate.js';

export const PROFILES = [
  { id: 'programmer', rate: 0.12 },
  { id: 'designer', rate: 0.14 },
  { id: 'architect', rate: 0.14 },
  { id: 'photographer', rate: 0.15 },
  { id: 'marketer', rate: 0.15 },
  { id: 'translator', rate: 0.17 },
  { id: 'builder', rate: 0.055 }
];
const FORMS = ['ryczalt', 'scale', 'flat'];
const ZUS_MODES = ['standard', 'standard', 'standard', 'preferential', 'start'];

// mulberry32: small seeded generator, so a date always gives the same rounds.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// estimateJdgMonth ignores costs on ryczałt (they do not lower the tax), but the money is still spent,
// so take them off here to compare the forms fairly.
function netOf(p, scheme) {
  const r = estimateJdgMonth({ revenue: p.revenue, costs: p.costs, scheme, rate: p.rate, zusMode: p.zusMode });
  return scheme === 'ryczalt' ? { ...r, net: Math.max(0, r.net - p.costs) } : r;
}

/** @param {string} ymd date as YYYY-MM-DD */
export function dailyRounds(ymd) {
  const next = rng(Number(String(ymd).replace(/\D/g, '')) || 1);
  const pick = (list) => list[Math.floor(next() * list.length)];
  const revenue = () => 6000 + Math.floor(next() * 69) * 500; // 6,000 – 40,000
  const costs = (rev, share) => Math.floor((rev * next() * share) / 500) * 500;
  const rounds = [];
  for (let i = 0; i < 5; i++) {
    const profile = pick(PROFILES);
    if (i % 2 === 0) {
      const scheme = pick(FORMS);
      const rev = revenue();
      const p = { profile: profile.id, rate: profile.rate, revenue: rev, costs: scheme === 'ryczalt' ? 0 : costs(rev, 0.3), zusMode: pick(ZUS_MODES) };
      const r = netOf(p, scheme);
      rounds.push({ type: 'guess', ...p, scheme, answer: Math.round(r.net), pit: r.pit, zus: Math.round(r.zus) });
    } else {
      // Skip near-ties so the best form is a clear answer. ponytail: 50 tries is far more than ever needed.
      for (let tries = 0; tries < 50; tries++) {
        const rev = revenue();
        const p = { profile: profile.id, rate: profile.rate, revenue: rev, costs: costs(rev, 0.6), zusMode: 'standard' };
        const nets = Object.fromEntries(FORMS.map((f) => [f, Math.round(netOf(p, f).net)]));
        const order = [...FORMS].sort((a, b) => nets[b] - nets[a]);
        if (nets[order[0]] - nets[order[1]] >= 150 || tries === 49) {
          rounds.push({ type: 'form', ...p, nets, order });
          break;
        }
      }
    }
  }
  return rounds;
}

// Guess: 100 points for exact, 0 once the guess is 20% of the invoice away.
export function scoreGuess(round, guess) {
  const off = Math.abs((Number(guess) || 0) - round.answer) / round.revenue;
  return Math.max(0, Math.round(100 - off * 500));
}

// Form: 100 for the best form, 40 for the second, 0 for the worst.
export function scoreForm(round, form) {
  return [100, 40, 0][round.order.indexOf(form)] ?? 0;
}
