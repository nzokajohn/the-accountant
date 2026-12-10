// Shared header/footer for the static SEO pages; injected at build time by vite.config.js.
// Markup reuses the landing page header/footer and app classes so visitors see the app's look before signing in.
export const SITE = 'https://your-domain.example';
export const GITHUB = 'https://github.com/nzokajohn/the-accountant';

export const PAGES = {
  calculators: [
    ['/kalkulatory/skladka-zdrowotna-2026/', 'Kalkulator składki zdrowotnej 2026'],
    ['/kalkulatory/ryczalt-2026/', 'Kalkulator ryczałtu 2026'],
    ['/kalkulatory/zus-2026/', 'Kalkulator ZUS 2026 dla JDG'],
    ['/kalkulatory/b2b-netto-2026/', 'Kalkulator B2B netto (na rękę) 2026']
  ],
  guides: [
    ['/poradniki/jak-wystawic-fakture-w-ksef/', 'Jak wystawić fakturę w KSeF'],
    ['/poradniki/terminy-jpk-v7/', 'Terminy JPK_V7M i JPK_V7K'],
    ['/poradniki/mikrorachunek-podatkowy/', 'Mikrorachunek podatkowy'],
    ['/poradniki/ksef-dla-cudzoziemca-jdg/', 'KSeF i JDG dla cudzoziemca']
  ]
};

const list = (items) => items.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('');
const ICON = (d) => `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CALC_ICON = ICON('<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><path d="M16 14v4M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M8 18h.01M12 18h.01"/>');
const BOOK_ICON = ICON('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>');

export const HEAD = `
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="robots" content="index, follow, max-snippet:-1" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <meta property="og:site_name" content="The Accountant" />
    <meta property="og:locale" content="pl_PL" />
    <meta property="og:image" content="${SITE}/og-image.png" />
    <script type="module" src="/src/seo/calc.js"></script>`;

export const HEADER = `
  <div class="lp-backdrop" aria-hidden="true"></div>
  <header class="lp-header">
    <div class="lp-container lp-header-inner">
      <a href="/?lang=pl" class="lp-brand" aria-label="The Accountant">
        <img src="/logo.png" alt="" class="lp-brand-logo" width="30" height="30" />
        <span class="lp-brand-name" translate="no">The Accountant</span>
      </a>
      <nav class="lp-header-actions" aria-label="Główna">
        <a href="/kalkulatory/" class="lp-header-acc-link lp-header-calc seo-nav-link" aria-label="Kalkulatory">${CALC_ICON}<span>Kalkulatory</span></a>
        <a href="/poradniki/" class="lp-header-acc-link lp-header-calc seo-nav-link" aria-label="Poradniki">${BOOK_ICON}<span>Poradniki</span></a>
        <a href="/?lang=pl" class="lp-btn lp-btn-primary">Zacznij</a>
      </nav>
    </div>
  </header>`;

export const DISCLAIMER = `
      <div class="glass-panel seo-disclaimer" role="note">
        <span class="badge-unified badge-unified-warning">Uwaga</span>
        <p>Kalkulatory i poradniki przygotowano z pomocą sztucznej inteligencji (AI), więc mogą zawierać błędy lub nieaktualne dane. Wyniki są szacunkowe, mają charakter wyłącznie informacyjny i nie są doradztwem podatkowym. Przed podjęciem decyzji lub złożeniem deklaracji potwierdź wszystko z księgową, biurem rachunkowym lub doradcą podatkowym.</p>
      </div>`;

export const FOOTER = `
  <footer class="lp-footer">
    <div class="lp-container">
      <div class="seo-footer-cols">
        <div><h3>Kalkulatory</h3><ul>${list(PAGES.calculators)}</ul></div>
        <div><h3>Poradniki</h3><ul>${list(PAGES.guides)}</ul></div>
        <div>
          <h3>The Accountant</h3>
          <ul>
            <li><a href="/?lang=pl">Program do księgowości JDG z KSeF</a></li>
            <li><a href="${GITHUB}" rel="noopener">Kod źródłowy na GitHub (AGPL-3.0)</a></li>
            <li><a href="${GITHUB}/blob/main/COMMERCIAL-LICENSE.md" rel="noopener">Licencja komercyjna</a></li>
            <li><a href="/terms">Regulamin</a></li>
            <li><a href="/privacy">Polityka prywatności</a></li>
          </ul>
        </div>
      </div>
      <p class="lp-footer-disclaimer">Treści przygotowane z pomocą AI, stan prawny na 2026 r. Nie stanowią doradztwa podatkowego — każde wyliczenie potwierdź z księgową lub doradcą podatkowym.</p>
    </div>
  </footer>`;

export const CTA = `
      <section class="glass-panel seo-panel">
        <h2>Licz to automatycznie co miesiąc</h2>
        <p>The Accountant prowadzi księgowość JDG: faktury w KSeF 2.0, JPK_V7, ZUS, ryczałt i PIT, po polsku i angielsku. W fazie beta korzystanie jest bezpłatne.</p>
        <p><a class="lp-btn lp-btn-primary" href="/?lang=pl">Załóż konto</a></p>
      </section>`;
