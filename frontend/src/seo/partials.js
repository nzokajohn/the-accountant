// Shared header/footer for the static SEO pages; injected at build time by vite.config.js.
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

export const HEAD = `
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="index, follow, max-snippet:-1" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <meta property="og:site_name" content="The Accountant" />
    <meta property="og:locale" content="pl_PL" />
    <meta property="og:image" content="${SITE}/og-image.png" />
    <script type="module" src="/src/seo/calc.js"></script>`;

export const HEADER = `
  <header class="seo-header">
    <div class="seo-wrap">
      <a class="seo-brand" href="/?lang=pl"><img src="/favicon-32x32.png" alt="" width="32" height="32" />The Accountant</a>
      <nav class="seo-nav" aria-label="Główna">
        <a href="/kalkulatory/">Kalkulatory</a>
        <a href="/poradniki/">Poradniki</a>
        <a class="seo-cta" href="/?lang=pl">Wypróbuj za darmo</a>
      </nav>
    </div>
  </header>`;

export const FOOTER = `
  <footer class="seo-footer">
    <div class="seo-wrap">
      <div class="seo-footer-cols">
        <div><h3>Darmowe kalkulatory</h3><ul>${list(PAGES.calculators)}</ul></div>
        <div><h3>Poradniki</h3><ul>${list(PAGES.guides)}</ul></div>
        <div>
          <h3>The Accountant</h3>
          <ul>
            <li><a href="/?lang=pl">Program do księgowości JDG z KSeF</a></li>
            <li><a href="${GITHUB}" rel="noopener">Kod źródłowy na GitHub (open source, AGPL-3.0)</a></li>
            <li><a href="${GITHUB}/blob/main/COMMERCIAL-LICENSE.md" rel="noopener">Licencja komercyjna dla firm i biur rachunkowych</a></li>
          </ul>
        </div>
      </div>
      <p class="seo-note">Wyliczenia mają charakter poglądowy (stan prawny 2026). W nietypowych sytuacjach skonsultuj się z doradcą podatkowym.</p>
    </div>
  </footer>`;

export const CTA = `
      <div class="seo-card">
        <h2 style="margin-top:0">Policz to automatycznie co miesiąc</h2>
        <p>The Accountant to darmowy program do księgowości JDG: faktury w KSeF 2.0, JPK_V7, ZUS DRA, ryczałt i PIT liczone same, po polsku i angielsku.</p>
        <a class="seo-cta" href="/?lang=pl">Załóż darmowe konto</a>
      </div>`;
