// Live calculators on the public SEO pages. Each page holds <form data-calc="..."> and <output data-out="...">.
import '../index.css';
import '../components/LandingPage.css';
import './seo.css';
import { estimateJdgMonth, estimateIkeIkze, solveInvoiceForTakeHome } from '../utils/jdgEstimate.js';
import { generateTaxMicroaccount, validateNIP, validatePESEL } from '../utils/validation.js';
import { estimateSalaryYear, solveGrossForNet, splitVat } from '../utils/salaryEstimate.js';
import { sendPageView } from '../utils/pageView.js';

const pln = (n) => `${(Number(n) || 0).toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${document.documentElement.lang === 'en' ? 'PLN' : 'zł'}`;
const EN = document.documentElement.lang === 'en';
const SCHEMES = [
  { label: EN ? 'Ryczałt 12%' : 'Ryczałt 12%', scheme: 'ryczalt', rate: 0.12 },
  { label: EN ? 'Ryczałt 8.5%' : 'Ryczałt 8,5%', scheme: 'ryczalt', rate: 0.085 },
  { label: EN ? 'Flat tax 19%' : 'Podatek liniowy 19%', scheme: 'flat', rate: 0.19 },
  { label: EN ? 'Tax scale 12/32%' : 'Skala podatkowa 12/32%', scheme: 'scale', rate: 0.12 }
];

function read(form) {
  const v = (name) => form.elements[name];
  const [scheme, rate] = String(v('scheme')?.value || 'ryczalt:0.12').split(':');
  return {
    revenue: Number(v('revenue')?.value) || 0,
    costs: Number(v('costs')?.value) || 0,
    scheme,
    rate: Number(rate) || 0.12,
    zusMode: v('zusMode')?.value || 'standard',
    sickness: Boolean(v('sickness')?.checked)
  };
}

function render(form) {
  const input = read(form);
  const out = (key, value) => {
    const el = form.closest('.seo-calc').querySelector(`[data-out="${key}"]`);
    if (el) el.textContent = value;
  };
  if (form.dataset.calc === 'salary') return renderSalary(form, out);
  if (form.dataset.calc === 'vat') {
    const v = splitVat({ amount: form.elements.amount.value, rate: Number(form.elements.rate.value), from: form.elements.from.value });
    for (const k of ['net', 'vat', 'gross']) out(k, pln(v[k]));
    return;
  }
  const costsField = form.querySelector('[data-costs]');
  if (costsField) costsField.hidden = input.scheme === 'ryczalt' && form.dataset.calc !== 'b2b';
  if (costsField?.hidden) input.costs = 0; // a hidden field must not change the result

  if (form.dataset.calc === 'microaccount') {
    const id = String(form.elements.nip.value).replace(/\D/g, '');
    const isNip = id.length === 10 && validateNIP(id);
    const isPesel = id.length === 11 && validatePESEL(id);
    const valid = isNip || isPesel;
    out('iban', valid ? generateTaxMicroaccount(id) : '—');
    if (isNip) out('status', EN ? 'Valid NIP — use this number for a JDG (also if VAT-exempt)' : 'Poprawny NIP — właściwy dla JDG (także przy zwolnieniu z VAT)');
    else if (isPesel) out('status', EN ? 'Valid PESEL — only if you do not run a business or pay VAT/payroll' : 'Poprawny PESEL — wyłącznie bez działalności i poza VAT');
    else if (id.length < 10) out('status', EN ? 'Enter 10 digits (NIP) or 11 digits (PESEL)' : 'Wpisz 10 cyfr NIP lub 11 cyfr PESEL');
    else if (id.length === 10) out('status', EN ? 'Invalid NIP checksum (for PESEL keep typing to 11 digits)' : 'Błędna suma NIP (dla PESEL wpisz 11 cyfr)');
    else out('status', EN ? 'Invalid PESEL — check the 11 digits' : 'Nieprawidłowy PESEL — sprawdź 11 cyfr');
    const copy = form.closest('.seo-calc').querySelector('[data-copy]');
    copy.hidden = !valid;
    copy.textContent = EN ? 'Copy number' : 'Kopiuj numer';
    return;
  }

  if (form.dataset.calc === 'ike') {
    const r = ikeEstimate(form);
    for (const [k, v] of Object.entries(r)) out(k, pln(v));
    return;
  }

  if (form.dataset.calc === 'b2b-reverse') {
    const targetNet = Number(form.elements.targetNet?.value) || 0;
    const body = form.closest('.seo-calc').querySelector('[data-out="reverseCompare"]');
    const rows = SCHEMES.map((s) => ({ ...s, r: solveInvoiceForTakeHome({ targetNet, costs: input.costs, scheme: s.scheme, rate: s.rate, zusMode: input.zusMode, sickness: input.sickness }) }));
    const minInv = Math.min(...rows.map((x) => x.r.invoice));
    body.replaceChildren(...rows.map(({ label, r }) => {
      const tr = document.createElement('tr');
      [label, pln(r.invoice), pln(r.pit + r.zus), `${r.keepPct}%`].forEach((text, i) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (i) td.className = 'num';
        tr.appendChild(td);
      });
      if (r.invoice === minInv) tr.className = 'is-best';
      return tr;
    }));
    return;
  }

  if (form.dataset.calc === 'b2b') {
    const body = form.closest('.seo-calc').querySelector('[data-out="compare"]');
    const rows = SCHEMES.map((s) => ({ ...s, r: estimateJdgMonth({ ...input, scheme: s.scheme, rate: s.rate }) }));
    const best = Math.max(...rows.map((x) => x.r.net));
    body.replaceChildren(...rows.map(({ label, r }) => {
      const tr = document.createElement('tr');
      [label, pln(r.pit), pln(r.zus), pln(r.net), `${r.keepPct}%`].forEach((text, i) => {
        const td = document.createElement('td');
        td.textContent = text;
        if (i) td.className = 'num';
        tr.appendChild(td);
      });
      if (r.net === best) tr.className = 'is-best';
      return tr;
    }));
    return;
  }

  const r = estimateJdgMonth(input);
  out('health', pln(r.health));
  out('social', pln(r.socialTotal));
  out('zus', pln(r.zus));
  out('pit', pln(r.pit));
  out('net', pln(r.net));
  out('keep', `${r.keepPct}%`);
  for (const k of ['pension', 'disability', 'sickness', 'accident', 'fp_fs', 'base']) out(k, pln(r.social[k]));
  if (form.closest('.seo-calc').querySelector('[data-out="health"]')) healthNote(form, input, r);
  highlightRateRow(form, input, r);
  // The sign-up box at the bottom of the page repeats the visitor's own result.
  const cta = document.querySelector('[data-cta-result]');
  if (cta) {
    cta.hidden = !(r.net > 0);
    cta.textContent = EN
      ? `Your result: about ${pln(r.net)} take-home a month. With an account this is recalculated from your real invoices, with reminders before the 20th and 25th.`
      : `Twój wynik: ok. ${pln(r.net)} na rękę miesięcznie. Z kontem liczymy to z Twoich faktur i przypominamy przed 20. i 25. dniem miesiąca.`;
  }
}

// Gross ↔ net pay calculator; the math lives in utils/salaryEstimate.js.
function renderSalary(form, out) {
  const v = (name) => form.elements[name];
  const contract = v('contract').value;
  const hourly = v('period').value === 'hour';
  // Show only the options that apply to the chosen contract; a hidden option must not change the result.
  form.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(contract); });
  form.querySelector('[data-hours]').hidden = !hourly;
  const on = (name) => Boolean(v(name).checked) && !v(name).closest('[data-for]')?.hidden;
  const opts = {
    contract, year: Number(v('year').value), pit2: on('pit2'), outside: on('outside'), under26: on('under26'), ppk: on('ppk'),
    student: on('student'), zusElsewhere: on('zusElsewhere'), sickness: on('sickness'), kup50: on('kup50')
  };
  const amount = (Number(v('amount').value) || 0) * (hourly ? Number(v('hours').value) || 0 : 1);
  const gross = v('from').value === 'net' ? solveGrossForNet({ ...opts, targetNet: amount }) : amount;
  const r = estimateSalaryYear({ ...opts, gross });
  for (const k of ['gross', 'social', 'health', 'pit', 'net', 'employerCost']) out(k, pln(r.first[k]));
  out('average', pln(r.average));
  const locale = EN ? 'en-GB' : 'pl-PL';
  const row = (label, x, cls) => {
    const tr = document.createElement('tr');
    [label, pln(x.gross), pln(x.social), pln(x.health), pln(x.pit), pln(x.net)].forEach((text, i) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (i) td.className = 'num';
      tr.appendChild(td);
    });
    if (cls) tr.className = cls;
    return tr;
  };
  form.closest('.seo-calc').querySelector('[data-out="months"]').replaceChildren(
    ...r.months.map((x) => row(new Date(2026, x.month - 1, 1).toLocaleDateString(locale, { month: 'long' }), x)),
    row(EN ? 'Whole year' : 'Cały rok', r.total, 'is-best')
  );
}

// Reads the IKE / IKZE form; the math lives in utils/jdgEstimate.js.
function ikeEstimate(form) {
  const v = (name) => form.elements[name];
  return estimateIkeIkze({
    rate: parseFloat(v('taxRate').value),
    jdg: v('jdg').checked,
    ikze: Number(v('ikze').value),
    ike: Number(v('ike').value),
    years: Number(v('years').value),
    ret: Number(v('ret').value),
    year: Number(form.dataset.year) || 2026
  });
}

// One line under the results that says which health rule produced the number.
function healthNote(form, input, r) {
  const calc = form.closest('.seo-calc');
  let note = calc.querySelector('.seo-health-note');
  if (!note) {
    note = document.createElement('p');
    note.className = 'seo-health-note';
    note.setAttribute('aria-live', 'polite');
    calc.querySelector('.dashboard-grid').after(note);
  }
  if (input.scheme === 'ryczalt') {
    const yearly = pln(input.revenue * 12);
    note.textContent = EN
      ? `Ryczałt: fixed health amount set by annual revenue (here ${yearly} a year), not by income.`
      : `Ryczałt: stała kwota zależna od rocznego przychodu (tu ${yearly} rocznie), a nie od dochodu.`;
    return;
  }
  const pct = input.scheme === 'flat' ? 0.049 : 0.09;
  const income = Math.max(0, input.revenue - input.costs - r.socialTotal);
  const pctLabel = input.scheme === 'flat' ? (EN ? '4.9%' : '4,9%') : '9%';
  const formName = input.scheme === 'flat' ? (EN ? 'Flat tax' : 'Podatek liniowy') : (EN ? 'Tax scale' : 'Skala podatkowa');
  note.textContent = r.health > Math.round(income * pct * 100) / 100 + 0.01
    ? (EN
      ? `${formName}: minimum applies – ${pctLabel} of your income (${pln(income)}) is below the ${pln(r.health)} monthly minimum.`
      : `${formName}: obowiązuje minimum – ${pctLabel} Twojego dochodu (${pln(income)}) to mniej niż minimalne ${pln(r.health)} miesięcznie.`)
    : (EN
      ? `${formName}: ${pctLabel} of income after social contributions (${pln(income)}).`
      : `${formName}: ${pctLabel} dochodu po odliczeniu składek społecznych (${pln(income)}).`);
}

// Mark the row of the reference table that matches the current choice (health rates or ZUS stages).
// ponytail: row order is fixed by the generated pages (ryczałt tiers, scale, flat / start, preferential, full).
function highlightRateRow(form, input, r) {
  const table = [...document.querySelectorAll('.seo-main table')].find((t) => !t.closest('.seo-calc'));
  if (!table) return;
  let index = -1;
  if (form.dataset.calc === 'health') {
    if (input.scheme === 'ryczalt') index = r.health < 600 ? 0 : r.health < 1200 ? 1 : 2;
    else index = input.scheme === 'scale' ? 3 : 4;
  } else if (form.dataset.calc === 'zus') {
    index = ['start', 'preferential', 'standard'].indexOf(input.zusMode);
  }
  table.querySelectorAll('tbody tr').forEach((tr, i) => tr.classList.toggle('is-current', i === index));
}

// Salary calculator opens on the current year when the table has it.
document.querySelectorAll('select[data-current-year]').forEach((sel) => {
  const y = String(new Date().getFullYear());
  if ([...sel.options].some((o) => o.value === y)) sel.value = y;
});

document.querySelectorAll('form[data-calc]').forEach((form) => {
  form.addEventListener('input', () => render(form));
  form.addEventListener('submit', (e) => e.preventDefault());
  render(form);
});

document.querySelectorAll('[data-copy]').forEach((btn) => btn.addEventListener('click', async () => {
  const el = btn.closest('.seo-calc').querySelector(`[data-out="${btn.dataset.copy}"]`);
  try {
    await navigator.clipboard.writeText(el.textContent.replace(/\s/g, ''));
    btn.textContent = EN ? 'Copied' : 'Skopiowano';
  } catch {
    // Clipboard blocked: select the number so it can be copied by hand.
    getSelection().selectAllChildren(el);
  }
}));

if (document.querySelector('[data-game]')) import('./game.js');

sendPageView();
