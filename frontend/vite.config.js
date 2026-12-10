import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
import { HEAD, HEADER, FOOTER, CTA, DISCLAIMER } from './src/seo/partials.js';

// Static SEO pages: every <section>/<slug>/index.html (plus each section's own index.html) is a build entry.
const seoEntries = Object.fromEntries(['kalkulatory', 'poradniki'].flatMap((dir) => {
  const root = resolve(here, dir);
  if (!existsSync(root)) return [];
  const slugs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  return [[dir, resolve(root, 'index.html')], ...slugs.map((slug) => [`${dir}/${slug}`, resolve(root, slug, 'index.html')])];
}));

const seoPartials = {
  name: 'seo-partials',
  // 'pre' so Vite still bundles the <script> injected by HEAD.
  transformIndexHtml: { order: 'pre', handler: (html) => html
    .replace('<!--seo-head-->', HEAD)
    .replace('<!--seo-header-->', HEADER)
    .replace('<!--seo-footer-->', FOOTER)
    .replace('<!--seo-cta-->', CTA)
    .replace('<!--seo-disclaimer-->', DISCLAIMER) }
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
