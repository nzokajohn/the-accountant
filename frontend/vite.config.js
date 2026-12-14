import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
import { HEAD, HEADER, FOOTER, CTA, DISCLAIMER } from './src/seo/partials.js';

// Static SEO pages: every <section>/<slug>/index.html (plus each section's own index.html) is a build entry.
const seoEntries = Object.fromEntries(['kalkulatory', 'poradniki', 'en/calculators', 'en/guides', 'program-do-ksiegowosci-jdg'].flatMap((dir) => {
  const root = resolve(here, dir);
  if (!existsSync(root)) return [];
  const slugs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  return [[dir, resolve(root, 'index.html')], ...slugs.map((slug) => [`${dir}/${slug}`, resolve(root, slug, 'index.html')])];
}));

// Partials follow the page's <html lang> and data-alt (same page in the other language).
const seoPartials = {
  name: 'seo-partials',
  // 'pre' so Vite still bundles the <script> injected by HEAD.
  transformIndexHtml: { order: 'pre', handler: (html) => {
    if (!html.includes('<!--seo-head-->')) return html;
    const lang = /<html lang="en"/.test(html) ? 'en' : 'pl';
    const alt = html.match(/data-alt="([^"]+)"/)?.[1] || (lang === 'en' ? '/kalkulatory/' : '/en/calculators/');
    return html
      .replace('<!--seo-head-->', HEAD(lang))
      .replace('<!--seo-header-->', HEADER(lang, alt))
      .replace('<!--seo-footer-->', FOOTER(lang))
      .replace('<!--seo-cta-->', CTA(lang))
      .replace('<!--seo-disclaimer-->', DISCLAIMER(lang));
  } }
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), seoPartials],
  build: {
    rolldownOptions: {
      input: { main: resolve(here, 'index.html'), ...seoEntries },
      output: {
        // Emit .mjs assets (PDF.js worker) as .js: nginx's default mime.types has no .mjs entry and serves it as
        // application/octet-stream, which browsers refuse to run as a worker (X-Content-Type-Options: nosniff).
        assetFileNames: (assetInfo) => {
          const name = assetInfo.names?.[0] || assetInfo.name || '';
          return name.endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]';
        },
        manualChunks(id) {
          if (id.includes('node_modules/jspdf') || id.includes('node_modules/html2canvas')) {
            return 'pdf-vendor';
          }
          if (id.includes('node_modules/jszip')) {
            return 'zip-vendor';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'icons-vendor';
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-vendor';
          }
        }
      }
    }
  }
});
