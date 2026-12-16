// Daily tax game on the public pages (loaded by calc.js only where a [data-game] element exists).
import { dailyRounds, scoreGuess, scoreForm } from '../utils/taxGame.js';

const EN = document.documentElement.lang === 'en';
const root = document.querySelector('[data-game]');
// Same set for everyone on a given day in Poland.
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
const rounds = dailyRounds(today);
const scores = [];

const zl = (n) => `${Math.round(n).toLocaleString(EN ? 'en-GB' : 'pl-PL')} ${EN ? 'PLN' : 'zł'}`;
const pct = (rate) => `${(rate * 100).toLocaleString(EN ? 'en-GB' : 'pl-PL')}%`;
const PROFILE = EN
  ? { programmer: 'A programmer', designer: 'A graphic designer', architect: 'An architect', photographer: 'A photographer', marketer: 'A marketing specialist', translator: 'A translator', builder: 'A builder' }
  : { programmer: 'Programista', designer: 'Grafik', architect: 'Architekt', photographer: 'Fotograf', marketer: 'Specjalista od marketingu', translator: 'Tłumacz', builder: 'Wykonawca budowlany' };
const ZUS = EN
  ? { standard: 'full ZUS', preferential: 'reduced ZUS', start: 'start-up relief (health contribution only)' }
  : { standard: 'duży ZUS', preferential: 'mały ZUS (preferencyjny)', start: 'ulga na start (tylko zdrowotna)' };
const formName = (form, rate) => ({
  ryczalt: `${EN ? 'Ryczałt (lump sum)' : 'Ryczałt'} ${pct(rate)}`,
  scale: EN ? 'Tax scale 12/32%' : 'Skala podatkowa 12/32%',
  flat: EN ? 'Flat tax 19%' : 'Podatek liniowy 19%'
}[form]);

function question(r) {
  const who = PROFILE[r.profile];
  if (r.type === 'guess') {
    const costs = r.costs ? (EN ? `, costs ${zl(r.costs)} a month` : `, koszty ${zl(r.costs)} miesięcznie`) : '';
    return EN
      ? `${who} invoices ${zl(r.revenue)} net a month. Tax form: ${formName(r.scheme, r.rate)}, ${ZUS[r.zusMode]}${costs}. How much is left each month after tax${r.costs ? ', ZUS and costs' : ' and ZUS'}?`
      : `${who} wystawia co miesiąc faktury na ${zl(r.revenue)} netto. Forma: ${formName(r.scheme, r.rate)}, ${ZUS[r.zusMode]}${costs}. Ile zostaje miesięcznie na rękę po podatku${r.costs ? ', ZUS i kosztach' : ' i ZUS'}?`;
  }
  const costs = r.costs ? (EN ? `costs ${zl(r.costs)}` : `koszty ${zl(r.costs)}`) : (EN ? 'no costs' : 'bez kosztów');
  return EN
    ? `${who}: revenue ${zl(r.revenue)} net and ${costs} a month, full ZUS. Which tax form leaves the most?`
    : `${who}: przychód ${zl(r.revenue)} netto i ${costs} miesięcznie, duży ZUS. Która forma zostawia najwięcej na rękę?`;
}

function show(i) {
  const r = rounds[i];
  const total = scores.reduce((a, b) => a + b, 0);
  root.innerHTML = `
    <div class="seo-game-meta"><span>${EN ? 'Round' : 'Runda'} ${i + 1}/5</span><span>${total} ${EN ? 'pts' : 'pkt'}</span></div>
    <h2 id="game-q">${question(r)}</h2>
    <div data-play>${r.type === 'guess' ? `
      <label class="form-label" for="game-guess">${EN ? 'Your guess' : 'Twój typ'}: <output class="seo-game-guess" data-guess></output></label>
      <input class="seo-game-range" id="game-guess" type="range" min="0" max="${r.revenue}" step="50" value="${Math.round(r.revenue / 100) * 50}" />
      <p><button type="button" class="lp-btn lp-btn-primary" data-check>${EN ? 'Check' : 'Sprawdź'}</button></p>` : `
      <div class="seo-game-choices" role="group" aria-labelledby="game-q">${['ryczalt', 'scale', 'flat'].map((f) => `<button type="button" class="lp-btn lp-btn-outline" data-form="${f}">${formName(f, r.rate)}</button>`).join('')}</div>`}
    </div>
    <div class="seo-game-feedback" role="status" data-feedback></div>`;
  const range = root.querySelector('#game-guess');
  if (range) {
    const sync = () => { root.querySelector('[data-guess]').textContent = zl(range.value); };
    range.addEventListener('input', sync);
    sync();
    root.querySelector('[data-check]').addEventListener('click', () => answer(i, Number(range.value)));
  }
  root.querySelectorAll('[data-form]').forEach((b) => b.addEventListener('click', () => answer(i, b.dataset.form)));
}

function answer(i, value) {
  const r = rounds[i];
  const points = r.type === 'guess' ? scoreGuess(r, value) : scoreForm(r, value);
  scores.push(points);
  root.querySelector('[data-play]').remove();
  let html;
  if (r.type === 'guess') {
    html = EN
      ? `<p><strong>${zl(r.answer)}</strong> is left. Your guess: ${zl(value)} (off by ${zl(Math.abs(value - r.answer))}).</p><p>Income tax ${zl(r.pit)}, ZUS with health ${zl(r.zus)}${r.costs ? `, costs ${zl(r.costs)}` : ''}.</p>`
      : `<p>Zostaje <strong>${zl(r.answer)}</strong>. Twój typ: ${zl(value)} (różnica ${zl(Math.abs(value - r.answer))}).</p><p>Podatek ${zl(r.pit)}, ZUS ze zdrowotną ${zl(r.zus)}${r.costs ? `, koszty ${zl(r.costs)}` : ''}.</p>`;
  } else {
    const lost = (r.nets[r.order[0]] - r.nets[value]) * 12;
    html = `<ul class="seo-game-result">${r.order.map((f, n) => `<li${n === 0 ? ' class="is-best"' : ''}>${formName(f, r.rate)}: ${zl(r.nets[f])}${f === value ? (EN ? ' – your pick' : ' – Twój wybór') : ''}</li>`).join('')}</ul>`
      + (lost > 0 ? `<p>${EN ? `Your pick leaves ${zl(lost)} less a year than the best form.` : `Twój wybór zostawia o ${zl(lost)} mniej rocznie niż najlepsza forma.`}</p>` : '');
  }
  const last = i === rounds.length - 1;
  const fb = root.querySelector('[data-feedback]');
  fb.innerHTML = `${html}<p><strong>+${points} ${EN ? 'pts' : 'pkt'}</strong></p>
    <p><button type="button" class="lp-btn lp-btn-primary" data-next>${last ? (EN ? 'See your score' : 'Zobacz wynik') : (EN ? 'Next round' : 'Następna runda')}</button></p>`;
  const next = fb.querySelector('[data-next]');
  next.addEventListener('click', () => (last ? finish() : show(i + 1)));
  next.focus();
}

function finish() {
  const total = scores.reduce((a, b) => a + b, 0);
  const squares = scores.map((s) => (s >= 80 ? '🟩' : s >= 40 ? '🟨' : '🟥')).join('');
  const url = `${location.origin}${location.pathname}?utm_source=share`;
  const share = `${EN ? 'Take-home game' : 'Ile zostaje?'} ${today}: ${total}/500 ${squares}\n${url}`;
  root.innerHTML = `
    <h2>${EN ? 'Your score' : 'Twój wynik'}: ${total}/500</h2>
    <p class="seo-game-squares" aria-hidden="true">${squares}</p>
    <p>${EN ? 'Everyone gets the same five rounds today. Send your score and see who knows Polish taxes better.' : 'Dziś wszyscy mają te same pięć rund. Wyślij wynik i sprawdź, kto lepiej zna podatki.'}</p>
    <p class="seo-game-share" data-share></p>
    <p><button type="button" class="lp-btn lp-btn-primary" data-copy-share>${EN ? 'Copy score' : 'Kopiuj wynik'}</button></p>
    <p>${EN ? 'A new set appears tomorrow.' : 'Nowy zestaw pojawi się jutro.'}</p>`;
  const box = root.querySelector('[data-share]');
  box.textContent = share;
  root.querySelector('[data-copy-share]').addEventListener('click', async (e) => {
    try {
      await navigator.clipboard.writeText(share);
      e.target.textContent = EN ? 'Copied' : 'Skopiowano';
    } catch {
      // Clipboard blocked: select the text so it can be copied by hand.
      getSelection().selectAllChildren(box);
    }
  });
  const cta = document.querySelector('[data-cta-result]');
  if (cta) {
    cta.textContent = EN
      ? `You scored ${total}/500 today. The app works these numbers out for you every month.`
      : `Twój dzisiejszy wynik to ${total}/500. Program liczy to za Ciebie co miesiąc.`;
    cta.hidden = false;
  }
  root.querySelector('h2').setAttribute('tabindex', '-1');
  root.querySelector('h2').focus();
}

show(0);
