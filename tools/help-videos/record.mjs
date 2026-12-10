// Records the app (running locally against an ISOLATED demo backend — never real user data) chapter by chapter.
// Each chapter lasts as long as its narration (durations.json from tts.mjs).
// Usage: node record.mjs <workDir> <role> <lang>   (APP_URL default http://localhost:5173, API_URL default http://localhost:3001)
// Credentials: DEMO_JDG_USER/DEMO_JDG_PASS, DEMO_ACC_USER/DEMO_ACC_PASS (demo accounts on the isolated backend).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
// PLAYWRIGHT_MODULE: path to an installed playwright / playwright-core package (not a repo dependency)
const require = createRequire(path.join(here, '../../frontend/package.json'));
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const script = JSON.parse(fs.readFileSync(path.join(here, 'script.json'), 'utf8'));
const NARRATION_DELAY = 0.7;
const TAIL = 0.9; // breathing room after each chapter's narration

const APP_URL = process.env.APP_URL || 'http://localhost:5173';
const API_URL = process.env.API_URL || 'http://localhost:3001';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- in-page overlay: cursor, lower third, title card, spotlight ----------
const OVERLAY = () => {
  const css = `
  #hv-cursor{position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;
    background:rgba(99,102,241,.28);border:2px solid rgba(99,102,241,.95);box-shadow:0 2px 10px rgba(0,0,0,.25);
    z-index:2147483647;pointer-events:none;transition:transform .12s ease}
  #hv-cursor.down{transform:scale(.7);background:rgba(99,102,241,.55)}
  .hv-ripple{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:2px solid rgba(99,102,241,.9);
    z-index:2147483646;pointer-events:none;animation:hvr .55s ease-out forwards}
  @keyframes hvr{to{transform:scale(4.2);opacity:0}}
  #hv-lower{position:fixed;left:32px;bottom:32px;z-index:2147483645;pointer-events:none;display:flex;align-items:center;gap:14px;
    padding:12px 22px 12px 14px;border-radius:16px;background:rgba(15,23,42,.86);color:#fff;backdrop-filter:blur(8px);
    font:600 18px/1.2 Inter,system-ui,sans-serif;box-shadow:0 18px 40px rgba(0,0,0,.35);transform:translateY(140%);opacity:0;
    transition:transform .5s cubic-bezier(.2,.9,.25,1.15),opacity .4s}
  #hv-lower.show{transform:none;opacity:1}
  #hv-lower b{display:inline-grid;place-items:center;min-width:38px;height:38px;border-radius:11px;background:linear-gradient(135deg,#6366f1,#8b5cf6);font:800 16px/1 Inter,system-ui}
  #hv-card{position:fixed;inset:0;z-index:2147483644;display:grid;place-items:center;text-align:center;color:#fff;
    background:radial-gradient(1200px 700px at 30% 20%,rgba(139,92,246,.55),transparent 60%),radial-gradient(900px 600px at 80% 90%,rgba(56,189,248,.45),transparent 60%),#0b1020;
    opacity:0;pointer-events:none;transition:opacity .7s ease}
  #hv-card.show{opacity:1}
  #hv-card .in{transform:translateY(16px) scale(.98);transition:transform 1.1s cubic-bezier(.2,.9,.25,1)}
  #hv-card.show .in{transform:none}
  #hv-card img{width:76px;height:76px;padding:10px;background:#fff;border-radius:20px;box-shadow:0 12px 40px rgba(99,102,241,.6);margin-bottom:22px}
  #hv-card h1{font:800 54px/1.08 Inter,system-ui,sans-serif;margin:0 0 14px;letter-spacing:-.02em;max-width:1100px}
  #hv-card p{font:500 22px/1.4 Inter,system-ui,sans-serif;margin:0;opacity:.82}
  #hv-spot{position:fixed;z-index:2147483643;pointer-events:none;border-radius:14px;box-shadow:0 0 0 9999px rgba(2,6,23,.45),0 0 0 3px rgba(99,102,241,.95),0 0 30px rgba(99,102,241,.6);
    opacity:0;transition:all .45s cubic-bezier(.2,.9,.25,1)}
  #hv-spot.show{opacity:1}
  ::-webkit-scrollbar{width:0;height:0}
  [data-sonner-toaster]{display:none!important}`;
  const boot = () => {
    if (document.getElementById('hv-cursor')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    for (const id of ['hv-cursor', 'hv-lower', 'hv-card', 'hv-spot']) {
      const el = document.createElement('div'); el.id = id; document.body.appendChild(el);
    }
    const cur = document.getElementById('hv-cursor');
    window.addEventListener('mousemove', (e) => { cur.style.left = e.clientX + 'px'; cur.style.top = e.clientY + 'px'; }, true);
    window.addEventListener('mousedown', (e) => {
      cur.classList.add('down');
      const r = document.createElement('div'); r.className = 'hv-ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.body.appendChild(r); setTimeout(() => r.remove(), 600);
    }, true);
    window.addEventListener('mouseup', () => cur.classList.remove('down'), true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  new MutationObserver(boot).observe(document.documentElement, { childList: true });
};

// ---------- helpers bound to a page ----------
function makeKit(page, lang) {
  const isPl = lang === 'pl';
  const kit = {
    isPl,
    async moveTo(target, { steps = 28 } = {}) {
      const loc = typeof target === 'string' ? page.locator(target).first() : target;
      const box = await loc.boundingBox().catch(() => null);
      if (!box) return false;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
      await sleep(180);
      return true;
    },
    async click(target, opts) {
      const loc = typeof target === 'string' ? page.locator(target).first() : target;
      if (!(await kit.moveTo(loc, opts))) return false;
      await page.mouse.down(); await sleep(90); await page.mouse.up();
      await loc.click({ timeout: 2000, trial: true }).catch(() => {});
      return true;
    },
    // Click via real mouse at the element centre (keeps the visible cursor and app click handlers in sync)
    async press(target, opts) {
      const loc = typeof target === 'string' ? page.locator(target).first() : target;
      const box = await loc.boundingBox().catch(() => null);
      if (!box) return false;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: opts?.steps ?? 28 });
      await sleep(160);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { delay: 90 });
      await sleep(350);
      return true;
    },
    async spot(target, ms = 2200, pad = 8) {
      const loc = typeof target === 'string' ? page.locator(target).first() : target;
      const box = await loc.boundingBox().catch(() => null);
      if (!box) return false;
      await page.evaluate(({ b, pad }) => {
        const s = document.getElementById('hv-spot');
        Object.assign(s.style, { left: b.x - pad + 'px', top: b.y - pad + 'px', width: b.width + pad * 2 + 'px', height: b.height + pad * 2 + 'px' });
        s.classList.add('show');
      }, { b: box, pad });
      await sleep(ms);
      await page.evaluate(() => document.getElementById('hv-spot').classList.remove('show'));
      await sleep(300);
      return true;
    },
    async lower(num, title) {
      await page.evaluate(({ num, title }) => {
        const el = document.getElementById('hv-lower');
        el.innerHTML = `<b>${String(num).padStart(2, '0')}</b><span></span>`;
        el.querySelector('span').textContent = title;
        el.classList.add('show');
        clearTimeout(window.__hvLower); window.__hvLower = setTimeout(() => el.classList.remove('show'), 3200);
      }, { num, title });
    },
    async card(title, sub, show = true) {
      await page.evaluate(({ title, sub, show }) => {
        const el = document.getElementById('hv-card');
        if (show) {
          el.innerHTML = '<div class="in"><img src="/logo.png" alt=""><h1></h1><p></p></div>';
          el.querySelector('h1').textContent = title; el.querySelector('p').textContent = sub;
        }
        el.classList.toggle('show', show);
      }, { title, sub, show });
    },
    async go(tab) {
      await page.evaluate((t) => { window.location.hash = t; }, tab);
      await sleep(900);
    },
    async scroll(px, steps = 12) {
      for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, px / steps); await sleep(45); }
      await sleep(250);
    },
    async scrollTop() { await page.evaluate(() => { document.querySelectorAll('*').forEach((el) => { if (el.scrollTop) el.scrollTop = 0; }); window.scrollTo(0, 0); }); await sleep(300); },
    text: (re) => page.getByText(re).first(),
    btn: (re) => page.getByRole('button', { name: re }).first()
  };
  return kit;
}

// ---------- chapter actions (keep each well inside its narration length) ----------
const ACTIONS = {
  jdg: {
    async intro(k, page, ctx) {
      await k.card(ctx.title, k.isPl ? 'Przewodnik krok po kroku' : 'A step-by-step guide', true);
      await sleep(ctx.dur * 1000 - 900);
      await k.card('', '', false);
    },
    async dashboard(k) {
      await k.go('dashboard');
      await k.spot('.dashboard-grid', 3400);
      await k.spot('.period-selector-pill', 1600, 6);
      await k.press('.period-selector-pill button >> nth=-1');
      await sleep(1100);
      await k.press('.period-selector-pill button >> nth=0');
      await sleep(600);
      await k.spot('.period-obligations-table', 4200);
    },
    async invoices(k, page) {
      await k.go('invoice');
      await k.press('.period-selector-pill button >> nth=0');
      await sleep(700);
      await k.spot('.table-container', 3200);
      await k.moveTo(k.text(/Nordlicht/));
      await sleep(900);
      await k.press('.period-selector-pill ~ button.btn-primary, button.btn-primary:has(svg.lucide-plus)');
      await sleep(2600);
      await k.scroll(500);
      await sleep(1600);
      await k.scroll(-500);
      await sleep(800);
      // Creator's Cancel lives in its ⋮ menu; fall back to a reload if the list still isn't back
      await page.evaluate(() => [...document.querySelectorAll('.toolbar-more-item')].find((b) => /Anuluj|Cancel/.test(b.textContent))?.click());
      await sleep(700);
      if (!(await page.locator('.period-selector-pill').count())) { await page.reload({ waitUntil: 'networkidle' }); await sleep(1200); }
    },
    async ksef(k, page) {
      await k.go('invoice');
      await k.press('.period-selector-pill button >> nth=0');
      await sleep(600);
      await k.spot(page.locator('th', { hasText: /KSeF/ }).first(), 1800, 6);
      await k.spot(page.locator('tbody tr').first(), 2600, 4);
      await k.go('expense');
      await sleep(400);
      const sync = k.btn(/KSeF/);
      if (await sync.count()) await k.spot(sync, 2200, 6);
    },
    async costs(k, page) {
      await k.go('expense');
      await k.press('.period-selector-pill button >> nth=0');
      await sleep(700);
      await k.spot('.table-container', 3000);
      await k.moveTo(k.text(/Paliwex/));
      await sleep(800);
      await k.spot(page.locator('tbody tr', { hasText: /Paliwex/ }).first(), 3400, 4);
    },
    async taxes(k, page) {
      await k.go('tax_filings');
      await sleep(900);
      for (const re of [/^JPK_V7[MK]/, /ZUS DRA/, /Paczka dla Księgowego|Accountant Pack/, /Zadania Okresu|Tasks & Deadlines/]) {
        const b = page.getByRole('button', { name: re }).first();
        if (await b.count()) { await k.press(b); await sleep(1700); }
      }
      await k.press(page.getByRole('button', { name: /^JPK_V7[MK]/ }).first());
    },
    async accountant(k, page) {
      await k.go('tax_filings');
      await sleep(500);
      const hub = page.getByRole('button', { name: /Paczka dla Księgowego|Accountant Pack/ }).first();
      if (await hub.count()) await k.press(hub);
      await sleep(1500);
      await k.scroll(400);
      await sleep(1200);
      await k.scrollTop();
    },
    async optimizer(k) {
      await k.go('optimizer');
      await sleep(900);
      await k.scroll(450);
      await sleep(1500);
      await k.scrollTop();
    },
    async settings(k, page) {
      await k.go('settings');
      await sleep(900);
      for (const re of [/^(Firma|Company)$/, /Faktury i Szablony|Invoices & Templates/, /Automatyzacja i KSeF|Automation & KSeF/, /Bezpieczeństwo|Security/]) {
        const b = page.getByRole('button', { name: re }).first();
        if (await b.count()) { await k.press(b); await sleep(1900); }
      }
    },
    // Demo-only values typed into the form; nothing is saved
    async email(k, page) {
      await k.go('settings');
      await sleep(600);
      await k.press(page.getByRole('button', { name: /^(Powiadomienia|Notifications)$/ }).first());
      await sleep(900);
      const panel = (re) => page.locator('[role=button][aria-expanded]', { hasText: re }).first();
      const smtp = panel(/SMTP/);
      if ((await smtp.getAttribute('aria-expanded')) !== 'true') await k.press(smtp);
      await sleep(900);
      await k.scroll(260);
      await sleep(500);
      const type = async (name, text) => {
        const f = page.locator(`input[name="${name}"]`).first();
        if (!(await k.press(f))) return;
        await f.fill('');
        await page.keyboard.type(text, { delay: 55 });
        await sleep(500);
      };
      await type('smtpHost', 'smtp.gmail.com');
      await k.spot('input[name="smtpPort"]', 1600, 6);
      await type('smtpUser', 'studio.nowak.demo@gmail.com');
      await type('smtpPass', 'abcdefghijklmnop');
      await sleep(4000);
      await k.spot(page.getByRole('button', { name: /Wyślij testowy e-mail|Send Test Alert/ }).first(), 2600, 6);
      await k.scrollTop();
      const rem = panel(/Przypomnienia e-mail|Email Tax & ZUS Reminders/);
      if ((await rem.getAttribute('aria-expanded')) !== 'true') await k.press(rem);
      await sleep(2200);
      const notif = panel(/Ustawienia powiadomień|Notification settings/);
      if ((await notif.getAttribute('aria-expanded')) !== 'true') await k.press(notif);
      await sleep(900);
      const auto = page.locator('label', { hasText: /Automatycznie wysyłaj miesięczne|Automatically email monthly/ }).first();
      await auto.scrollIntoViewIfNeeded().catch(() => {});
      await k.spot(auto, 3200, 8);
    },
    async outro(k, page, ctx) {
      await k.go('dashboard');
      await sleep(400);
      await k.spot('.global-top-actions', 3600, 8);
      await sleep(Math.max(0, ctx.dur * 1000 - 7000));
      await k.card(k.isPl ? 'Dziękujemy!' : 'Thank you!', 'The Accountant', true);
    }
  },
  accountant: {
    async intro(k, page, ctx) {
      await k.card(ctx.title, k.isPl ? 'Przewodnik dla biur rachunkowych' : 'A guide for accounting offices', true);
      await sleep(ctx.dur * 1000 - 900);
      await k.card('', '', false);
    },
    async clients(k, page) {
      await k.spot('.dashboard-grid, .stat-card >> xpath=..', 2600);
      await k.spot(page.locator('table').first(), 3200, 6);
      await k.press(k.btn(/^W aplikacji$|^In app$|^In-App$/i));
      await sleep(900);
      await k.press(k.btn(/^Poza aplikacją$|^Off-app$|^Off-App$/i));
      await sleep(900);
      await k.press(k.btn(/^Wszyscy$|^All$/i));
      await sleep(500);
    },
    async add(k, page) {
      await k.press(k.btn(/Zaproś klienta JDG|Invite App Client/));
      await sleep(2600);
      await page.keyboard.press('Escape');
      await sleep(700);
      await k.press(k.btn(/Dodaj klienta poza|Add Off-App Client/));
      await sleep(2600);
      await page.keyboard.press('Escape');
      await sleep(500);
    },
    async review(k, page) {
      const row = page.locator('tbody tr', { hasText: /Studio Nowak/ }).first();
      await k.moveTo(row);
      await k.press(row.getByRole('button', { name: /Otwórz|Review/ }));
      await sleep(1500);
      await k.spot(page.locator('table').first(), 2400, 6);
      const car = page.locator('tbody tr', { hasText: /Paliwex/ }).first();
      await k.spot(car, 2000, 4);
      await k.moveTo(car.getByRole('button', { name: /Zatwierdź|Approve/ }));
      await sleep(1200);
      await k.moveTo(car.locator('button').nth(1));
      await sleep(1200);
      await k.press(k.btn(/^Sprzedaż|^Sales/));
      await sleep(1600);
    },
    async closing(k, page) {
      await k.press(k.btn(/Zamknięcie i publikacja|Close & Publish/));
      await sleep(1500);
      await k.scroll(400);
      await sleep(1000);
      const pub = k.btn(/Zatwierdź i opublikuj|Confirm & Publish/);
      if (await pub.count()) await k.spot(pub, 2400, 6);
      await k.scrollTop();
    },
    async handoff(k) {
      await k.press(k.btn(/Profil i pełnomocnictwa|Profile & Proxy/));
      await sleep(1500);
      await k.scroll(380);
      await sleep(1000);
      await k.scrollTop();
    },
    async billing(k, page) {
      await k.press(page.locator('header button', { hasText: /^\s*(Moje faktury|My Billing)\s*$/ }).first());
      await sleep(1800);
    },
    async outro(k, page, ctx) {
      await k.press(page.locator('header button', { hasText: /^\s*(Ustawienia biura|Practice Settings)\s*$/ }).first());
      await sleep(1600);
      await k.spot('header button.pro-icon-btn >> nth=0', 2600, 6);
      await sleep(Math.max(0, ctx.dur * 1000 - 7000));
      await k.card(k.isPl ? 'Dziękujemy!' : 'Thank you!', 'The Accountant', true);
    }
  }
};

async function login(context, role) {
  const user = role === 'accountant' ? process.env.DEMO_ACC_USER : process.env.DEMO_JDG_USER;
  const pass = role === 'accountant' ? process.env.DEMO_ACC_PASS : process.env.DEMO_JDG_PASS;
  if (!user || !pass) throw new Error('Set DEMO_*_USER / DEMO_*_PASS for the demo accounts');
  const res = await context.request.post(`${API_URL}/api/login`, { data: { username: user, password: pass } });
  if (!res.ok()) throw new Error(`demo login failed: ${res.status()}`);
  return user;
}

// UI language comes from the account's settings (server merges partial updates)
async function setLanguage(context, lang) {
  const res = await context.request.post(`${API_URL}/api/settings`, { data: { language: lang } });
  if (!res.ok()) throw new Error(`could not set demo language: ${res.status()}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [workDir, role, lang] = process.argv.slice(2);
  const key = `${role}-${lang}`;
  const durations = JSON.parse(fs.readFileSync(path.join(workDir, 'durations.json'), 'utf8'))[key].chapters;
  const recDir = path.join(workDir, 'rec', key);
  fs.rmSync(recDir, { recursive: true, force: true });
  fs.mkdirSync(recDir, { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3, locale: lang === 'pl' ? 'pl-PL' : 'en-GB', timezoneId: 'Europe/Warsaw', colorScheme: 'light' });
  const user = await login(context, role);
  await setLanguage(context, lang);
  await context.addInitScript(({ user, role, lang, setup }) => {
    try {
      localStorage.setItem('username', user);
      localStorage.setItem('user_role', role);
      localStorage.setItem('app_ui_lang', lang);
      localStorage.setItem('last_user_activity', String(Date.now()));
      localStorage.removeItem('inactivity_locked');
      for (const [k, v] of Object.entries(setup || {})) localStorage.setItem(k, v);
    } catch {}
  }, { user, role, lang, setup: JSON.parse(process.env.DEMO_LOCALSTORAGE || '{}') });
  await context.addInitScript(OVERLAY);
  const page = await context.newPage();
  page.setDefaultTimeout(2500);
  await page.goto(`${APP_URL}/#${role === 'accountant' ? '' : 'dashboard'}`, { waitUntil: 'networkidle' });
  await sleep(2500);
  await page.mouse.move(720, 420);

  // Screencast capture
  const cdp = await context.newCDPSession(page);
  const frames = [];
  let t0 = null;
  let n = 0;
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const ts = metadata.timestamp;
    if (t0 === null) t0 = ts;
    const file = `f${String(n++).padStart(6, '0')}.jpg`;
    fs.writeFileSync(path.join(recDir, file), Buffer.from(data, 'base64'));
    frames.push({ file, t: ts - t0 });
    await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  // Tiny always-changing pixel so the screencast keeps emitting frames even on static screens
  await page.evaluate(() => {
    const d = document.createElement('div');
    Object.assign(d.style, { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', zIndex: 2147483647, pointerEvents: 'none' });
    document.body.appendChild(d);
    let on = false; setInterval(() => { on = !on; d.style.background = on ? 'rgba(0,0,0,.01)' : 'rgba(0,0,0,.02)'; }, 50);
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  while (t0 === null) await sleep(20);
  // Screencast timestamps are epoch seconds, so chapter marks share the frames' clock
  const now = () => Date.now() / 1000 - t0;

  const chapterTimes = {};
  const k = makeKit(page, lang);
  const { chapters, title } = script[role];
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const start = now();
    chapterTimes[ch.id] = start;
    const dur = durations[ch.id] + NARRATION_DELAY + TAIL;
    if (i > 0 && ch.id !== 'outro') await k.lower(i, ch.title[lang]);
    try {
      await ACTIONS[role][ch.id](k, page, { dur, title: title[lang] });
    } catch (err) {
      console.warn(`chapter ${ch.id}:`, err.message);
    }
    const left = start + dur - now();
    if (left > 0) await sleep(left * 1000);
    else console.warn(`chapter ${ch.id} actions overran narration by ${(-left).toFixed(1)}s`);
  }
  await sleep(2500);
  const end = now();
  await cdp.send('Page.stopScreencast');
  await sleep(300);
  await browser.close();

  fs.writeFileSync(path.join(recDir, 'timeline.json'), JSON.stringify({ version: Date.now().toString(36), end, chapters: chapterTimes, frames }, null, 1));
  console.log(`${key}: ${frames.length} frames, ${end.toFixed(1)}s`);
}
