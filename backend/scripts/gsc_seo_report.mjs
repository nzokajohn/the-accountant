import fs from 'fs';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '..');
const CLIENT_PATH = path.join(BACKEND_DIR, 'gsc-oauth-client.json');
const TOKEN_PATH = path.join(BACKEND_DIR, 'gsc-token.json');
const SCOPE = 'https://www.googleapis.com/auth/webmasters';

function readOAuthClient() {
  if (!fs.existsSync(CLIENT_PATH)) {
    throw new Error(`Missing OAuth client file: ${CLIENT_PATH}`);
  }
  const raw = JSON.parse(fs.readFileSync(CLIENT_PATH, 'utf8'));
  const cfg = raw.installed || raw.web;
  if (!cfg?.client_id || !cfg?.client_secret) {
    throw new Error('Invalid OAuth client JSON: missing client_id or client_secret');
  }
  return cfg;
}

function saveToken(tokenData) {
  const existing = fs.existsSync(TOKEN_PATH) ? JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8')) : {};
  const merged = {
    ...existing,
    ...tokenData,
    obtained_at: Date.now()
  };
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(merged, null, 2), { mode: 0o600 });
  return merged;
}

async function authorizeInteractive(cfg) {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(16).toString('hex');

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/favicon.ico') {
          res.writeHead(204);
          res.end();
          return;
        }
        const err = url.searchParams.get('error');
        if (err) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`<h2>Authorization failed: ${err}</h2>`);
          server.close();
          reject(new Error(`OAuth error: ${err}`));
          return;
        }
        const code = url.searchParams.get('code');
        const retState = url.searchParams.get('state');
        if (!code || retState !== state) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('Invalid callback state or missing code.');
          return;
        }

        const redirectUri = `http://127.0.0.1:${server.address().port}`;
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: cfg.client_id,
            client_secret: cfg.client_secret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code',
            code_verifier: verifier
          })
        });
        const tokenJson = await tokenRes.json();
        if (!tokenRes.ok || !tokenJson.access_token) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end('Token exchange failed: ' + JSON.stringify(tokenJson));
          server.close();
          reject(new Error(tokenJson.error_description || tokenJson.error || 'Token exchange failed'));
          return;
        }

        const saved = saveToken(tokenJson);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>Google Search Console authorized!</h2><p>You can close this tab and return to Antigravity.</p>');
        server.close();
        resolve(saved);
      } catch (e) {
        server.close();
        reject(e);
      }
    });

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const redirectUri = `http://127.0.0.1:${port}`;
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', cfg.client_id);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', SCOPE);
      authUrl.searchParams.set('access_type', 'offline');
      authUrl.searchParams.set('prompt', 'consent');
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('code_challenge', challenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');

      console.log('\n=== AUTHORIZE GOOGLE SEARCH CONSOLE ===');
      console.log(authUrl.toString());
      console.log('=======================================\n');
      if (process.platform === 'darwin') {
        execFile('open', [authUrl.toString()], () => {});
      }
    });
  });
}

async function getAccessToken(cfg) {
  if (!fs.existsSync(TOKEN_PATH)) {
    const tok = await authorizeInteractive(cfg);
    return tok.access_token;
  }
  const tok = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
  const expiresAt = (tok.obtained_at || 0) + ((tok.expires_in || 3600) * 1000) - 60_000;
  if (tok.access_token && Date.now() < expiresAt) {
    return tok.access_token;
  }
  if (!tok.refresh_token) {
    const fresh = await authorizeInteractive(cfg);
    return fresh.access_token;
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.client_id,
      client_secret: cfg.client_secret,
      refresh_token: tok.refresh_token,
      grant_type: 'refresh_token'
    })
  });
  const json = await res.json();
  if (!res.ok || !json.access_token) {
    const fresh = await authorizeInteractive(cfg);
    return fresh.access_token;
  }
  saveToken(json);
  return json.access_token;
}

async function gscFetch(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) {
    throw new Error(`GSC API ${res.status} (${url}): ${data?.error?.message || text}`);
  }
  return data;
}

function daysAgoYmd(n) {
  const d = new Date(Date.now() - n * 86400_000);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const cfg = readOAuthClient();
  const token = await getAccessToken(cfg);

  const sitesData = await gscFetch('https://www.googleapis.com/webmasters/v3/sites', token);
  const sites = sitesData.siteEntry || [];
  console.log('Verified Search Console properties:', sites.map(s => `${s.siteUrl} (${s.permissionLevel})`));

  const argSite = process.argv.find(a => a.startsWith('--site='))?.slice(7);
  const targetSite = argSite
    || sites.find(s => s.siteUrl.includes('your-domain.example'))?.siteUrl
    || sites[0]?.siteUrl;

  if (!targetSite) {
    console.log('No Search Console properties found for this Google account.');
    return;
  }

  console.log(`\n--- Report for: ${targetSite} ---`);
  const encSite = encodeURIComponent(targetSite);

  try {
    const sitemaps = await gscFetch(`https://www.googleapis.com/webmasters/v3/sites/${encSite}/sitemaps`, token);
    console.log('\nSitemaps:', JSON.stringify(sitemaps.sitemap || [], null, 2));
  } catch (e) {
    console.log('\nSitemaps error:', e.message);
  }

  const startDate = daysAgoYmd(90);
  const endDate = daysAgoYmd(1);

  const queries = await gscFetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encSite}/searchAnalytics/query`, token, {
    method: 'POST',
    body: JSON.stringify({ startDate, endDate, dimensions: ['query'], rowLimit: 50 })
  });
  console.log(`\nTop Queries (${startDate} .. ${endDate}):`, JSON.stringify(queries.rows || [], null, 2));

  const pages = await gscFetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encSite}/searchAnalytics/query`, token, {
    method: 'POST',
    body: JSON.stringify({ startDate, endDate, dimensions: ['page'], rowLimit: 30 })
  });
  console.log(`\nTop Pages (${startDate} .. ${endDate}):`, JSON.stringify(pages.rows || [], null, 2));

  const countries = await gscFetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encSite}/searchAnalytics/query`, token, {
    method: 'POST',
    body: JSON.stringify({ startDate, endDate, dimensions: ['country'], rowLimit: 15 })
  });
  console.log(`\nCountries (${startDate} .. ${endDate}):`, JSON.stringify(countries.rows || [], null, 2));

  if (process.argv.includes('--inspect-sitemap')) {
    const smPath = path.resolve(BACKEND_DIR, '..', 'frontend', 'public', 'sitemap.xml');
    const xml = fs.readFileSync(smPath, 'utf8');
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
    console.log(`\nInspecting ${urls.length} sitemap URLs...`);
    for (const u of urls) {
      try {
        const r = await gscFetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', token, {
          method: 'POST',
          body: JSON.stringify({ inspectionUrl: u, siteUrl: targetSite })
        });
        const idx = r.inspectionResult?.indexStatusResult || {};
        console.log(`${idx.verdict || '?'} | ${idx.coverageState || '?'} | ${u}`);
      } catch (e) {
        console.log(`ERR | ${e.message} | ${u}`);
      }
    }
    return;
  }

  const inspectUrl = targetSite.startsWith('sc-domain:')
    ? `https://your-domain.example/`
    : targetSite;
  try {
    const inspection = await gscFetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', token, {
      method: 'POST',
      body: JSON.stringify({ inspectionUrl: inspectUrl, siteUrl: targetSite })
    });
    console.log(`\nURL Inspection (${inspectUrl}):`, JSON.stringify(inspection.inspectionResult?.indexStatusResult || inspection, null, 2));
  } catch (e) {
    console.log('\nURL Inspection error:', e.message);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
