// Shared header/footer for the static SEO pages (Polish + English); injected at build time by vite.config.js.
// Markup reuses the landing page header/footer and app classes so visitors see the app's look before signing in.
export const SITE = 'https://your-domain.example';
export const GITHUB = 'https://github.com/nzokajohn/the-accountant';

const PAGES = {
  pl: {
    calculators: [
      ['/kalkulatory/skladka-zdrowotna-2026/', 'Kalkulator składki zdrowotnej 2026'],
      ['/kalkulatory/ryczalt-2026/', 'Kalkulator ryczałtu 2026'],
      ['/kalkulatory/zus-2026/', 'Kalkulator ZUS 2026 dla JDG'],
      ['/kalkulatory/b2b-netto-2026/', 'Kalkulator B2B netto (na rękę) 2026'],
      ['/kalkulatory/wynagrodzenia-brutto-netto/', 'Kalkulator wynagrodzeń brutto netto'],
      ['/kalkulatory/vat/', 'Kalkulator VAT'],
      ['/kalkulatory/ike-ikze-2026/', 'Kalkulator IKE i IKZE 2026'],
      ['/kalkulatory/ike-ikze-2027/', 'Limity IKE i IKZE 2027'],
      ['/kalkulatory/gra-ile-zostaje/', 'Gra: Ile zostaje?']
    ],
    guides: [
      ['/poradniki/jak-wystawic-fakture-w-ksef/', 'Jak wystawić fakturę w KSeF'],
      ['/poradniki/terminy-jpk-v7/', 'Terminy JPK_V7M i JPK_V7K'],
      ['/poradniki/mikrorachunek-podatkowy/', 'Mikrorachunek podatkowy'],
      ['/poradniki/ksef-dla-cudzoziemca-jdg/', 'KSeF i JDG dla cudzoziemca'],
      ['/poradniki/ksef-od-kiedy-obowiazkowy/', 'KSeF – od kiedy obowiązkowy'],
      ['/poradniki/ksef-od-1-stycznia-2027/', 'KSeF od 1 stycznia 2027 – lista kontrolna'],
      ['/poradniki/faktura-korygujaca-w-ksef/', 'Faktura korygująca w KSeF'],
      ['/poradniki/zwolnienie-z-vat-limit-2026/', 'Zwolnienie z VAT – limit 240 000 zł']
    ]
  },
  en: {
    calculators: [
      ['/en/calculators/health-contribution-2026/', 'Health contribution calculator 2026'],
      ['/en/calculators/ryczalt-2026/', 'Ryczałt (lump-sum tax) calculator 2026'],
      ['/en/calculators/zus-2026/', 'ZUS calculator 2026 for sole traders'],
      ['/en/calculators/b2b-net-pay-2026/', 'B2B net pay calculator 2026'],
      ['/en/calculators/salary-gross-net/', 'Salary calculator: gross to net'],
      ['/en/calculators/vat/', 'VAT calculator'],
      ['/en/calculators/ike-ikze-2026/', 'IKE and IKZE calculator 2026'],
      ['/en/calculators/ike-ikze-2027/', 'IKE and IKZE limits 2027'],
      ['/en/calculators/take-home-game/', 'Take-home game']
    ],
    guides: [
      ['/en/guides/ksef-invoice/', 'How to issue an invoice in KSeF'],
      ['/en/guides/jpk-v7-deadlines/', 'JPK_V7M and JPK_V7K deadlines'],
      ['/en/guides/tax-micro-account/', 'Tax micro-account (mikrorachunek)'],
      ['/en/guides/ksef-for-foreigners/', 'KSeF and a JDG for foreigners'],
      ['/en/guides/ksef-mandatory-dates/', 'When KSeF becomes mandatory'],
      ['/en/guides/ksef-january-2027/', 'KSeF from 1 January 2027 – checklist'],
      ['/en/guides/ksef-correction-invoice/', 'Correction invoices in KSeF'],
      ['/en/guides/vat-exemption-limit-2026/', 'VAT exemption limit 2026 (PLN 240,000)']
    ]
  }
};

const T = {
  pl: {
    home: '/?lang=pl', appHref: '/program-do-ksiegowosci-jdg/', calcs: '/kalkulatory/', guides: '/poradniki/', calcsLabel: 'Kalkulatory', guidesLabel: 'Poradniki',
    start: 'Zacznij', nav: 'Główna', switchLabel: 'EN', switchAria: 'Switch to English',
    notice: 'Uwaga',
    disclaimer: 'Kalkulatory i poradniki przygotowano z pomocą sztucznej inteligencji (AI), więc mogą zawierać błędy lub nieaktualne dane. Wyniki są szacunkowe, mają charakter wyłącznie informacyjny i nie są doradztwem podatkowym. Przed podjęciem decyzji lub złożeniem deklaracji potwierdź wszystko z księgową, biurem rachunkowym lub doradcą podatkowym.',
    footCalcs: 'Kalkulatory', footGuides: 'Poradniki', appLink: 'Program do księgowości JDG z KSeF',
    source: 'Kod źródłowy na GitHub (AGPL-3.0)', license: 'Licencja komercyjna', terms: 'Regulamin', privacy: 'Polityka prywatności',
    footNote: 'Treści przygotowane z pomocą AI, stan prawny na 2026 r. Nie stanowią doradztwa podatkowego — każde wyliczenie potwierdź z księgową lub doradcą podatkowym.',
    ctaTitle: 'Licz to automatycznie co miesiąc',
    ctaText: 'The Accountant prowadzi księgowość JDG: faktury w KSeF 2.0, JPK_V7, ZUS, ryczałt i PIT, po polsku i angielsku. W fazie beta korzystanie jest bezpłatne.',
    ctaBtn: 'Załóż konto'
  },
  en: {
    home: '/?lang=en', appHref: '/', calcs: '/en/calculators/', guides: '/en/guides/', calcsLabel: 'Calculators', guidesLabel: 'Guides',
    start: 'Start', nav: 'Main', switchLabel: 'PL', switchAria: 'Przełącz na polski',
    notice: 'Note',
    disclaimer: 'These calculators and guides were prepared with the help of artificial intelligence (AI), so they may contain mistakes or outdated data. Results are estimates for information only and are not tax advice. Before making a decision or filing a return, confirm everything with an accountant, accounting office or tax adviser.',
    footCalcs: 'Calculators', footGuides: 'Guides', appLink: 'Polish JDG accounting app with KSeF',
    source: 'Source code on GitHub (AGPL-3.0)', license: 'Commercial license', terms: 'Terms of service', privacy: 'Privacy policy',
    footNote: 'Content prepared with the help of AI, based on 2026 Polish law. Not tax advice — confirm every figure with an accountant or tax adviser.',
    ctaTitle: 'Have it calculated every month',
    ctaText: 'The Accountant runs the books of a Polish sole proprietorship (JDG): KSeF 2.0 invoices, JPK_V7, ZUS, ryczałt and PIT, in English and Polish. Free during the beta.',
    ctaBtn: 'Create an account'
  }
};

const list = (items) => items.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('');
const ICON = (d) => `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CALC_ICON = ICON('<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><path d="M16 14v4M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M8 18h.01M12 18h.01"/>');
const BOOK_ICON = ICON('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>');

export const HEAD = (lang) => `
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="robots" content="index, follow, max-snippet:-1" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <meta property="og:site_name" content="The Accountant" />
    <meta property="og:locale" content="${lang === 'en' ? 'en_GB' : 'pl_PL'}" />
    <meta property="og:image" content="${SITE}/og-image.png" />
    <script type="module" src="/src/seo/calc.js"></script>`;

// alt = path of the same page in the other language (language switch link)
export const HEADER = (lang, alt) => {
  const t = T[lang];
  return `
  <div class="lp-backdrop" aria-hidden="true"></div>
  <header class="lp-header">
    <div class="lp-container lp-header-inner">
      <a href="${t.home}" class="lp-brand" aria-label="The Accountant">
        <img src="/logo.png" alt="" class="lp-brand-logo" width="30" height="30" />
        <span class="lp-brand-name" translate="no">The Accountant</span>
      </a>
      <nav class="lp-header-actions" aria-label="${t.nav}">
        <a href="${t.calcs}" class="lp-header-acc-link lp-header-calc seo-nav-link" aria-label="${t.calcsLabel}">${CALC_ICON}<span>${t.calcsLabel}</span></a>
        <a href="${t.guides}" class="lp-header-acc-link lp-header-calc seo-nav-link" aria-label="${t.guidesLabel}">${BOOK_ICON}<span>${t.guidesLabel}</span></a>
        <a href="${alt}" class="lp-lang-pill" hreflang="${lang === 'en' ? 'pl' : 'en'}" aria-label="${t.switchAria}">${t.switchLabel}</a>
        <a href="${t.home}" class="lp-btn lp-btn-primary">${t.start}</a>
      </nav>
    </div>
  </header>`;
};

export const DISCLAIMER = (lang) => `
      <div class="glass-panel seo-disclaimer" role="note">
        <span class="badge-unified badge-unified-warning">${T[lang].notice}</span>
        <p>${T[lang].disclaimer}</p>
      </div>`;

export const FOOTER = (lang) => {
  const t = T[lang];
  const p = PAGES[lang];
  const q = lang === 'en' ? '?lang=en' : '?lang=pl';
  return `
  <footer class="lp-footer">
    <div class="lp-container">
      <div class="seo-footer-cols">
        <div><h3>${t.footCalcs}</h3><ul>${list(p.calculators)}</ul></div>
        <div><h3>${t.footGuides}</h3><ul>${list(p.guides)}</ul></div>
        <div>
          <h3>The Accountant</h3>
          <ul>
            <li><a href="${t.appHref}">${t.appLink}</a></li>
            <li><a href="${GITHUB}" rel="noopener">${t.source}</a></li>
            <li><a href="${GITHUB}/blob/main/COMMERCIAL-LICENSE.md" rel="noopener">${t.license}</a></li>
            <li><a href="/terms${q}">${t.terms}</a></li>
            <li><a href="/privacy${q}">${t.privacy}</a></li>
          </ul>
        </div>
      </div>
      <p class="lp-footer-disclaimer">${t.footNote}</p>
    </div>
  </footer>`;
};

export const CTA = (lang) => {
  const t = T[lang];
  return `
      <section class="glass-panel seo-panel">
        <h2>${t.ctaTitle}</h2>
        <p class="seo-cta-result" data-cta-result aria-live="polite" hidden></p>
        <p>${t.ctaText}</p>
        <p><a class="lp-btn lp-btn-primary" href="${t.home}">${t.ctaBtn}</a></p>
      </section>`;
};
