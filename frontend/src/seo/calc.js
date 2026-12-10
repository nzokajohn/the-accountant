// Live calculators on the public SEO pages. Each page holds <form data-calc="..."> and <output data-out="...">.
import '../index.css';
import '../components/LandingPage.css';
import './seo.css';
import { estimateJdgMonth } from '../utils/jdgEstimate.js';

// Same theme as the landing page (light by default, remembers the visitor's choice).
try {
  if (localStorage.getItem('landing_theme') === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
} catch { /* storage blocked */ }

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
  const costsField = form.querySelector('[data-costs]');
  if (costsField) costsField.hidden = input.scheme === 'ryczalt' && form.dataset.calc !== 'b2b';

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
}

document.querySelectorAll('form[data-calc]').forEach((form) => {
  form.addEventListener('input', () => render(form));
  form.addEventListener('submit', (e) => e.preventDefault());
  render(form);
});
